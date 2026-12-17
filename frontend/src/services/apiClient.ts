/**
 * Typed HTTP API client for WinterVault 0.1 (WP10).
 *
 * Implements API_CONTRACT.md:
 * - Canonical endpoints: /health, /v1/network, /v1/weather,
 *   /v1/scenario/templates, /v1/optimize, /v1/simulate.
 * - Strict { data, request_id } and { error, request_id } envelope handling.
 * - 128 KiB request payload limit check.
 * - 29s client AbortController timeout.
 * - Bounded retry policy (max 2 retries, 500ms & 1500ms backoff) ONLY for
 *   read-only GET or transient transport/infrastructure errors (429, 502,
 *   503 SERVICE_UNAVAILABLE, 504, network drop).
 * - NEVER auto-retries 400, 401, 403, 404, 413, 422, 500, 503 SOLVER_TIMEOUT,
 *   or HTTP 200 solver statuses (infeasible, timeout, error).
 * - Production builds forcibly disable mock mode and never fall back to mocks.
 */

import type {
  ApiError,
  ApiErrorEnvelope,
  ApiSuccessEnvelope,
  ErrorCode,
  HealthResponse,
  NetworkSeed,
  OptimizationRequest,
  OptimizationResult,
  Plan,
  Scenario,
  SimulateRequest,
  WeatherResource,
} from "@contracts/ts/index";
import {
  CLIENT_TIMEOUT_MS,
  getApiBaseUrl,
  isMockApiEnabled,
  MAX_REQUEST_BODY_BYTES,
  MAX_TRANSIENT_RETRIES,
  RETRY_BACKOFF_MS,
} from "./config";
import { dispatchDevMockRequest, getMockPreset } from "./mockFixtures";

export interface ApiCallResult<T> {
  data: T;
  requestId: string;
}

export class WinterVaultApiError extends Error {
  public readonly apiError: ApiError;
  public readonly httpStatus: number;
  public readonly requestId: string;
  public readonly retryable: boolean;

  constructor(params: {
    apiError: ApiError;
    httpStatus: number;
    requestId: string;
    retryable: boolean;
  }) {
    super(params.apiError.message);
    this.name = "WinterVaultApiError";
    this.apiError = params.apiError;
    this.httpStatus = params.httpStatus;
    this.requestId = params.requestId;
    this.retryable = params.retryable;
  }
}

export interface ApiClientOptions {
  baseUrl?: string;
  useMock?: boolean;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  retryBackoffMs?: readonly number[];
}

export interface RequestOptions {
  signal?: AbortSignal;
}

function isErrorEnvelope(payload: unknown): payload is ApiErrorEnvelope {
  return (
    typeof payload === "object" &&
    payload !== null &&
    "error" in payload &&
    typeof (payload as ApiErrorEnvelope).error === "object" &&
    (payload as ApiErrorEnvelope).error !== null
  );
}

function isSuccessEnvelope<T>(payload: unknown): payload is ApiSuccessEnvelope<T> {
  return typeof payload === "object" && payload !== null && "data" in payload;
}

function defaultErrorCodeForStatus(status: number): ErrorCode {
  switch (status) {
    case 400:
      return "MALFORMED_JSON";
    case 401:
      return "UNAUTHORIZED";
    case 403:
      return "FORBIDDEN";
    case 404:
      return "NOT_FOUND";
    case 413:
      return "PAYLOAD_TOO_LARGE";
    case 422:
      return "INVALID_INPUT";
    case 429:
      return "RATE_LIMITED";
    case 503:
      return "SERVICE_UNAVAILABLE";
    case 504:
      return "GATEWAY_TIMEOUT";
    default:
      return "INTERNAL_ERROR";
  }
}

export function isRetryableHttpFailure(status: number, code: ErrorCode): boolean {
  // Deterministic solver timeouts and client/validation errors are NEVER auto-retried.
  if (code === "SOLVER_TIMEOUT") {
    return false;
  }
  if (status === 429 || status === 502 || status === 504) {
    return true;
  }
  if (status === 503 && code === "SERVICE_UNAVAILABLE") {
    return true;
  }
  return false;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function mergeSignals(
  externalSignal: AbortSignal | undefined,
  timeoutMs: number
): { signal: AbortSignal; cleanup: () => void; didTimeout: () => boolean } {
  const controller = new AbortController();
  let timedOut = false;

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(new DOMException("Client request timed out", "TimeoutError"));
  }, timeoutMs);

  const onExternalAbort = () => {
    controller.abort(externalSignal?.reason);
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      clearTimeout(timer);
      controller.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    didTimeout: () => timedOut,
    cleanup: () => {
      clearTimeout(timer);
      externalSignal?.removeEventListener("abort", onExternalAbort);
    },
  };
}

export class WinterVaultApiClient {
  private readonly baseUrl: string;
  private readonly useMock: boolean;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly retryBackoffMs: readonly number[];

  constructor(options: ApiClientOptions = {}) {
    this.baseUrl = (options.baseUrl ?? getApiBaseUrl()).replace(/\/+$/, "");
    // Production builds hard-force useMock = false even if passed in options
    this.useMock = import.meta.env.PROD
      ? false
      : (options.useMock ?? isMockApiEnabled());
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.timeoutMs = options.timeoutMs ?? CLIENT_TIMEOUT_MS;
    this.retryBackoffMs = options.retryBackoffMs ?? RETRY_BACKOFF_MS;
  }

  public isUsingMock(): boolean {
    return this.useMock;
  }

  public getBaseUrl(): string {
    return this.baseUrl;
  }

  public getHealth(options?: RequestOptions): Promise<ApiCallResult<HealthResponse>> {
    return this.request<HealthResponse>("GET", "/health", undefined, options);
  }

  public getNetwork(options?: RequestOptions): Promise<ApiCallResult<NetworkSeed>> {
    return this.request<NetworkSeed>("GET", "/v1/network", undefined, options);
  }

  public getWeather(options?: RequestOptions): Promise<ApiCallResult<WeatherResource>> {
    return this.request<WeatherResource>("GET", "/v1/weather", undefined, options);
  }

  public getScenarioTemplates(
    options?: RequestOptions
  ): Promise<ApiCallResult<Scenario[]>> {
    return this.request<Scenario[]>("GET", "/v1/scenario/templates", undefined, options);
  }

  public optimize(
    payload: OptimizationRequest,
    options?: RequestOptions
  ): Promise<ApiCallResult<OptimizationResult>> {
    return this.request<OptimizationResult>("POST", "/v1/optimize", payload, options);
  }

  public simulate(
    payload: SimulateRequest,
    options?: RequestOptions
  ): Promise<ApiCallResult<Plan>> {
    return this.request<Plan>("POST", "/v1/simulate", payload, options);
  }

  private async request<T>(
    method: "GET" | "POST",
    path: string,
    payload?: unknown,
    options?: RequestOptions
  ): Promise<ApiCallResult<T>> {
    let serializedBody: string | undefined;

    if (method === "POST") {
      serializedBody = JSON.stringify(payload);
      const byteLength = new TextEncoder().encode(serializedBody).byteLength;
      if (byteLength > MAX_REQUEST_BODY_BYTES) {
        throw new WinterVaultApiError({
          httpStatus: 413,
          requestId: "client-preflight-413",
          retryable: false,
          apiError: {
            code: "PAYLOAD_TOO_LARGE",
            message: `Request body (${byteLength} bytes) exceeds the 128 KiB (${MAX_REQUEST_BODY_BYTES} bytes) API limit.`,
            details: [
              {
                path: "/",
                reason: `Payload size ${byteLength} bytes > ${MAX_REQUEST_BODY_BYTES} bytes`,
              },
            ],
          },
        });
      }
    }

    const maxAttempts = 1 + MAX_TRANSIENT_RETRIES;
    // Capture mock preset synchronously at request start before any awaits
    const capturedMockPreset = this.useMock ? getMockPreset() : undefined;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      if (this.useMock) {
        const mockResult = await dispatchDevMockRequest(
          method,
          path,
          payload,
          options?.signal,
          capturedMockPreset
        );
        return this.unwrapEnvelope<T>(mockResult.status, mockResult.body);
      }

      if (!this.baseUrl) {
        throw new WinterVaultApiError({
          httpStatus: 0,
          requestId: "client-no-base-url",
          retryable: false,
          apiError: {
            code: "SERVICE_UNAVAILABLE",
            message:
              "VITE_API_BASE_URL is not configured. Connect the backend API or run 'npm run dev:mock' for development fixtures.",
            details: [],
          },
        });
      }

      const { signal, cleanup, didTimeout } = mergeSignals(
        options?.signal,
        this.timeoutMs
      );

      try {
        const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
          method,
          headers:
            method === "POST"
              ? {
                  "Content-Type": "application/json",
                  Accept: "application/json",
                }
              : {
                  Accept: "application/json",
                },
          body: serializedBody,
          signal,
        });

        let parsedBody: unknown = null;
        try {
          parsedBody = await response.json();
        } catch {
          parsedBody = null;
        }

        return this.unwrapEnvelope<T>(response.status, parsedBody);
      } catch (err) {
        // Re-throw external caller cancellation immediately without retrying
        if (options?.signal?.aborted) {
          throw err;
        }

        let apiErr: WinterVaultApiError;
        if (err instanceof WinterVaultApiError) {
          apiErr = err;
        } else if (didTimeout()) {
          apiErr = new WinterVaultApiError({
            httpStatus: 504,
            requestId: "client-timeout",
            retryable: true,
            apiError: {
              code: "GATEWAY_TIMEOUT",
              message: `Request to ${path} timed out after ${Math.round(this.timeoutMs / 1000)}s.`,
              details: [],
            },
          });
        } else {
          apiErr = new WinterVaultApiError({
            httpStatus: 0,
            requestId: "client-network-error",
            retryable: true,
            apiError: {
              code: "SERVICE_UNAVAILABLE",
              message: `Network request to ${path} failed. Verify API connectivity and CORS settings.`,
              details: [],
            },
          });
        }

        const canRetry =
          attempt < maxAttempts &&
          (apiErr.retryable || (method === "GET" && apiErr.httpStatus >= 500));

        if (!canRetry) {
          throw apiErr;
        }

        const backoff = this.retryBackoffMs[attempt - 1] ?? 1500;
        await sleep(backoff, options?.signal);
      } finally {
        cleanup();
      }
    }

    throw new WinterVaultApiError({
      httpStatus: 500,
      requestId: "client-unexpected",
      retryable: false,
      apiError: {
        code: "INTERNAL_ERROR",
        message: "Request loop terminated unexpectedly.",
        details: [],
      },
    });
  }

  private unwrapEnvelope<T>(status: number, body: unknown): ApiCallResult<T> {
    if (status >= 200 && status < 300 && isSuccessEnvelope<T>(body)) {
      return {
        data: body.data,
        requestId: body.request_id ?? "unknown-request-id",
      };
    }

    if (isErrorEnvelope(body)) {
      const code = body.error.code ?? defaultErrorCodeForStatus(status);
      throw new WinterVaultApiError({
        httpStatus: status,
        requestId: body.request_id ?? "unknown-request-id",
        retryable: isRetryableHttpFailure(status, code),
        apiError: {
          code,
          message: body.error.message || `API request failed with HTTP ${status}`,
          details: Array.isArray(body.error.details) ? body.error.details : [],
        },
      });
    }

    const fallbackCode = defaultErrorCodeForStatus(status);
    throw new WinterVaultApiError({
      httpStatus: status,
      requestId: "unwrapped-error",
      retryable: isRetryableHttpFailure(status, fallbackCode),
      apiError: {
        code: fallbackCode,
        message: `Unexpected API response (HTTP ${status}).`,
        details: [],
      },
    });
  }
}

export const defaultApiClient = new WinterVaultApiClient();
