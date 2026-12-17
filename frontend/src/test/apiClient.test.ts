import { describe, expect, it, vi } from "vitest";
import validMinimalReq from "@contracts/fixtures/valid_minimal_request.json";
import optimalResult from "@contracts/fixtures/optimal_result_without_operator.json";
import timeoutResult from "@contracts/fixtures/optimize_timeout_result.json";
import simulateTimeoutEnvelope from "@contracts/fixtures/simulate_timeout_error_envelope.json";
import api422Envelope from "@contracts/fixtures/api_422_invalid_input_envelope.json";
import type { OptimizationRequest } from "@contracts/ts/index";
import {
  WinterVaultApiClient,
  WinterVaultApiError,
} from "@/services/apiClient";

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("WinterVaultApiClient (WP10)", () => {
  it("unwraps { data, request_id } envelope cleanly on POST /v1/optimize", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      jsonResponse(200, {
        data: optimalResult,
        request_id: "req-test-200",
      })
    );
    const client = new WinterVaultApiClient({
      baseUrl: "https://api.example.test",
      useMock: false,
      fetchImpl: fetchMock as unknown as typeof fetch,
      retryBackoffMs: [1, 1],
    });

    const res = await client.optimize(validMinimalReq as OptimizationRequest);
    expect(res.requestId).toBe("req-test-200");
    expect(res.data.status).toBe("optimal");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("never auto-retries 422 INVALID_INPUT", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse(422, api422Envelope));
    const client = new WinterVaultApiClient({
      baseUrl: "https://api.example.test",
      useMock: false,
      fetchImpl: fetchMock as unknown as typeof fetch,
      retryBackoffMs: [1, 1],
    });

    await expect(
      client.optimize(validMinimalReq as OptimizationRequest)
    ).rejects.toMatchObject({
      httpStatus: 422,
      retryable: false,
      apiError: { code: "INVALID_INPUT" },
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("never auto-retries 503 SOLVER_TIMEOUT on POST /v1/simulate", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse(503, simulateTimeoutEnvelope));
    const client = new WinterVaultApiClient({
      baseUrl: "https://api.example.test",
      useMock: false,
      fetchImpl: fetchMock as unknown as typeof fetch,
      retryBackoffMs: [1, 1],
    });

    await expect(
      client.simulate({
        request: validMinimalReq as OptimizationRequest,
        allocations: [{ community_id: "COM_KARSHA", quantity_kg: 10 }],
      })
    ).rejects.toMatchObject({
      httpStatus: 503,
      retryable: false,
      apiError: { code: "SOLVER_TIMEOUT" },
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("never auto-retries HTTP 200 status='timeout' on POST /v1/optimize", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      jsonResponse(200, {
        data: timeoutResult,
        request_id: "req-timeout-200",
      })
    );
    const client = new WinterVaultApiClient({
      baseUrl: "https://api.example.test",
      useMock: false,
      fetchImpl: fetchMock as unknown as typeof fetch,
      retryBackoffMs: [1, 1],
    });

    const res = await client.optimize(validMinimalReq as OptimizationRequest);
    expect(res.data.status).toBe("timeout");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("retries transient 503 SERVICE_UNAVAILABLE at most 2 times (3 total attempts)", async () => {
    const fetchMock = vi.fn().mockImplementation(() =>
      Promise.resolve(
        jsonResponse(503, {
          error: {
            code: "SERVICE_UNAVAILABLE",
            message: "Transient upstream failure",
            details: [],
          },
          request_id: "req-503-transient",
        })
      )
    );
    const client = new WinterVaultApiClient({
      baseUrl: "https://api.example.test",
      useMock: false,
      fetchImpl: fetchMock as unknown as typeof fetch,
      retryBackoffMs: [1, 1],
    });

    await expect(client.getNetwork()).rejects.toBeInstanceOf(
      WinterVaultApiError
    );
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("rejects payloads larger than 128 KiB client-side with 413 PAYLOAD_TOO_LARGE", async () => {
    const fetchMock = vi.fn();
    const client = new WinterVaultApiClient({
      baseUrl: "https://api.example.test",
      useMock: false,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const oversized = structuredClone(validMinimalReq) as OptimizationRequest;
    oversized.warehouse_operational_source.reference = "x".repeat(140_000);

    await expect(client.optimize(oversized)).rejects.toMatchObject({
      httpStatus: 413,
      retryable: false,
      apiError: { code: "PAYLOAD_TOO_LARGE" },
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
