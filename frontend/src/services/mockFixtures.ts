/**
 * Development-only mock fixture adapter (WP10).
 *
 * Uses authentic repository datasets (datasets/zanskar_network.json,
 * datasets/zanskar_scenarios.json) for seed & templates, and verified WP03
 * contract fixtures (contracts/fixtures/*.json) for solver/weather/error states.
 *
 * Strict honesty rules:
 * - Never executes fake client-side optimization math.
 * - Never claims a static fixture was freshly solved for arbitrary edited inputs.
 * - Production builds forbid mock mode completely.
 */

import zanskarNetwork from "@datasets/zanskar_network.json";
import zanskarScenarios from "@datasets/zanskar_scenarios.json";
import healthFixture from "@contracts/fixtures/health_response.json";
import weatherFreshFixture from "@contracts/fixtures/weather_resource_fresh.json";
import weatherUnavailableFixture from "@contracts/fixtures/weather_resource_unavailable.json";
import optimalWithoutOpFixture from "@contracts/fixtures/optimal_result_without_operator.json";
import optimalWithOpFixture from "@contracts/fixtures/optimal_result_with_operator.json";
import infeasibleFixture from "@contracts/fixtures/infeasible_result.json";
import timeoutFixture from "@contracts/fixtures/optimize_timeout_result.json";
import errorFixture from "@contracts/fixtures/optimize_error_result.json";
import simulateResultEnvelope from "@contracts/fixtures/simulate_result_envelope.json";
import simulateTimeoutEnvelope from "@contracts/fixtures/simulate_timeout_error_envelope.json";
import api422Envelope from "@contracts/fixtures/api_422_invalid_input_envelope.json";
import type {
  ApiErrorEnvelope,
  ApiSuccessEnvelope,
  HealthResponse,
  NetworkSeed,
  OptimizationRequest,
  OptimizationResult,
  Plan,
  Scenario,
  SimulateRequest,
  WeatherResource,
} from "@contracts/ts/index";
import { validateOptimizationRequestClient, validateOperatorAllocationsClient } from "./validation";

export type MockPreset =
  | "optimal"
  | "optimal_with_operator"
  | "infeasible"
  | "timeout"
  | "solver_error"
  | "http_422"
  | "simulate_timeout"
  | "weather_unavailable"
  | "slow_1500ms";

export interface MockPresetOption {
  id: MockPreset;
  label: string;
  description: string;
}

export const MOCK_PRESET_OPTIONS: MockPresetOption[] = [
  {
    id: "optimal",
    label: "Optimal (3 baselines)",
    description: "Returns contracts/fixtures/optimal_result_without_operator.json",
  },
  {
    id: "optimal_with_operator",
    label: "Optimal + operator",
    description: "Returns contracts/fixtures/optimal_result_with_operator.json",
  },
  {
    id: "infeasible",
    label: "Infeasible (200)",
    description: "Returns infeasible_result.json with max feasible coverage 0.4",
  },
  {
    id: "timeout",
    label: "Solver timeout (200)",
    description: "Returns optimize_timeout_result.json (never auto-retried)",
  },
  {
    id: "solver_error",
    label: "Solver error (200)",
    description: "Returns optimize_error_result.json",
  },
  {
    id: "http_422",
    label: "HTTP 422 invalid",
    description: "Returns api_422_invalid_input_envelope.json with field details",
  },
  {
    id: "simulate_timeout",
    label: "Simulate 503 timeout",
    description: "Returns simulate_timeout_error_envelope.json (SOLVER_TIMEOUT)",
  },
  {
    id: "weather_unavailable",
    label: "Weather unavailable",
    description: "Serves weather_resource_unavailable.json; optimize still works",
  },
  {
    id: "slow_1500ms",
    label: "Slow solve (1.5s delay)",
    description: "Delays optimize by 1500 ms to verify race guard and mid-flight stale edits",
  },
];

let activeMockPreset: MockPreset = "optimal";
let mockRequestCounter = 0;

export function getMockPreset(): MockPreset {
  return activeMockPreset;
}

export function setMockPreset(preset: MockPreset): void {
  activeMockPreset = preset;
}

function nextMockRequestId(prefix: string): string {
  mockRequestCounter += 1;
  return `req-dev-mock-${prefix}-${String(mockRequestCounter).padStart(3, "0")}`;
}

function wait(ms: number, signal?: AbortSignal): Promise<void> {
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

export interface MockHttpResult {
  status: number;
  body: ApiSuccessEnvelope<unknown> | ApiErrorEnvelope;
}

export async function dispatchDevMockRequest(
  method: "GET" | "POST",
  path: string,
  body?: unknown,
  signal?: AbortSignal
): Promise<MockHttpResult> {
  const baseDelay = activeMockPreset === "slow_1500ms" && method === "POST" ? 1500 : 180;
  await wait(baseDelay, signal);

  if (method === "GET" && path === "/health") {
    return {
      status: 200,
      body: {
        data: structuredClone(healthFixture) as HealthResponse,
        request_id: nextMockRequestId("health"),
      },
    };
  }

  if (method === "GET" && path === "/v1/network") {
    return {
      status: 200,
      body: {
        data: structuredClone(zanskarNetwork) as NetworkSeed,
        request_id: nextMockRequestId("network"),
      },
    };
  }

  if (method === "GET" && path === "/v1/scenario/templates") {
    return {
      status: 200,
      body: {
        data: structuredClone(zanskarScenarios) as Scenario[],
        request_id: nextMockRequestId("templates"),
      },
    };
  }

  if (method === "GET" && path === "/v1/weather") {
    const fixture =
      activeMockPreset === "weather_unavailable"
        ? weatherUnavailableFixture
        : weatherFreshFixture;
    return {
      status: 200,
      body: {
        data: structuredClone(fixture) as WeatherResource,
        request_id: nextMockRequestId("weather"),
      },
    };
  }

  if (method === "POST" && path === "/v1/optimize") {
    if (activeMockPreset === "http_422") {
      return {
        status: 422,
        body: structuredClone(api422Envelope) as ApiErrorEnvelope,
      };
    }

    const reqPayload = body as OptimizationRequest;
    const validation = validateOptimizationRequestClient(reqPayload);
    if (!validation.valid) {
      return {
        status: 422,
        body: {
          error: {
            code: "INVALID_INPUT",
            message:
              "Optimization request failed contract validation (dev mock validator).",
            details: validation.errors,
          },
          request_id: nextMockRequestId("opt-422"),
        },
      };
    }

    let fixture: OptimizationResult;
    switch (activeMockPreset) {
      case "optimal_with_operator":
        fixture = structuredClone(optimalWithOpFixture) as OptimizationResult;
        break;
      case "infeasible":
        fixture = structuredClone(infeasibleFixture) as OptimizationResult;
        break;
      case "timeout":
        fixture = structuredClone(timeoutFixture) as OptimizationResult;
        break;
      case "solver_error":
        fixture = structuredClone(errorFixture) as OptimizationResult;
        break;
      case "optimal":
      case "weather_unavailable":
      case "slow_1500ms":
      case "simulate_timeout":
      default:
        fixture = structuredClone(
          reqPayload.baseline_allocations !== null
            ? optimalWithOpFixture
            : optimalWithoutOpFixture
        ) as OptimizationResult;
        break;
    }

    return {
      status: 200,
      body: {
        data: fixture,
        request_id: nextMockRequestId("optimize"),
      },
    };
  }

  if (method === "POST" && path === "/v1/simulate") {
    if (activeMockPreset === "simulate_timeout") {
      return {
        status: 503,
        body: structuredClone(simulateTimeoutEnvelope) as ApiErrorEnvelope,
      };
    }

    const simPayload = body as SimulateRequest;
    const reqCheck = validateOptimizationRequestClient(simPayload.request);
    const allocErrors = validateOperatorAllocationsClient(
      simPayload.request.communities.map((c) => c.id),
      simPayload.allocations,
      "/allocations"
    );
    const allErrors = [...reqCheck.errors, ...allocErrors];

    if (allErrors.length > 0) {
      return {
        status: 422,
        body: {
          error: {
            code: "INVALID_INPUT",
            message: "Operator simulation request failed contract validation.",
            details: allErrors,
          },
          request_id: nextMockRequestId("sim-422"),
        },
      };
    }

    return {
      status: 200,
      body: structuredClone(simulateResultEnvelope) as ApiSuccessEnvelope<Plan>,
    };
  }

  return {
    status: 404,
    body: {
      error: {
        code: "NOT_FOUND",
        message: `Endpoint '${method} ${path}' is not available in WinterVault P0.`,
        details: [],
      },
      request_id: nextMockRequestId("404"),
    },
  };
}
