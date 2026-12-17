/**
 * Development-only mock fixture adapter (WP10).
 *
 * Uses authentic repository datasets (datasets/zanskar_network.json,
 * datasets/zanskar_scenarios.json) for initial Zanskar exploration, and
 * paired WP03 contract fixtures (contracts/fixtures/*.json) for verified
 * fixture demonstrations and controlled error/infeasibility/delay states.
 *
 * Strict honesty & race invariants:
 * - Captures the active mock preset synchronously at request start BEFORE any
 *   simulated delay so mid-flight preset switches never alter an in-flight call.
 * - Exposes exact paired fixture requests so WorkspaceContext can verify
 *   whether a returned mock result actually matches the submitted request.
 * - Never executes fake client-side optimization math.
 * - Production builds forbid mock mode completely.
 */

import zanskarNetwork from "@datasets/zanskar_network.json";
import zanskarScenarios from "@datasets/zanskar_scenarios.json";
import healthFixture from "@contracts/fixtures/health_response.json";
import weatherFreshFixture from "@contracts/fixtures/weather_resource_fresh.json";
import weatherUnavailableFixture from "@contracts/fixtures/weather_resource_unavailable.json";
import validMinimalReq from "@contracts/fixtures/valid_minimal_request.json";
import validRepWithOpReq from "@contracts/fixtures/valid_representative_with_operator_request.json";
import bottleneckReq from "@contracts/fixtures/known_answer_bottleneck_request.json";
import infeasibleReq from "@contracts/fixtures/infeasible_request.json";
import simulateReqValid from "@contracts/fixtures/simulate_request_valid.json";
import optimalWithoutOpFixture from "@contracts/fixtures/optimal_result_without_operator.json";
import optimalWithOpFixture from "@contracts/fixtures/optimal_result_with_operator.json";
import bottleneckResultFixture from "@contracts/fixtures/known_answer_bottleneck_result.json";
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
  NetworkJunction,
  NetworkSeed,
  OptimizationRequest,
  OptimizationResult,
  Plan,
  Scenario,
  SimulateRequest,
  WeatherResource,
} from "@contracts/ts/index";
import { areRequestsEqual } from "@/app/state/workspaceUtils";
import {
  validateOptimizationRequestClient,
  validateOperatorAllocationsClient,
} from "./validation";

export type MockPreset =
  | "rep_with_operator"
  | "minimal_optimal"
  | "bottleneck_optimal"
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
  hasPairedOptimizeRequest: boolean;
}

export const MOCK_PRESET_OPTIONS: MockPresetOption[] = [
  {
    id: "rep_with_operator",
    label: "Optimal (3-comm + operator)",
    description:
      "Paired fixture: valid_representative_with_operator_request.json <-> optimal_result_with_operator.json",
    hasPairedOptimizeRequest: true,
  },
  {
    id: "minimal_optimal",
    label: "Optimal (1-comm minimal)",
    description:
      "Paired fixture: valid_minimal_request.json <-> optimal_result_without_operator.json",
    hasPairedOptimizeRequest: true,
  },
  {
    id: "bottleneck_optimal",
    label: "Optimal (40 kg bottleneck)",
    description:
      "Paired fixture: known_answer_bottleneck_request.json <-> known_answer_bottleneck_result.json",
    hasPairedOptimizeRequest: true,
  },
  {
    id: "infeasible",
    label: "Infeasible (200)",
    description:
      "Paired fixture: infeasible_request.json <-> infeasible_result.json (max coverage 40%)",
    hasPairedOptimizeRequest: true,
  },
  {
    id: "timeout",
    label: "Solver timeout (200)",
    description:
      "Paired fixture: valid_minimal_request.json <-> optimize_timeout_result.json (never auto-retried)",
    hasPairedOptimizeRequest: true,
  },
  {
    id: "solver_error",
    label: "Solver error (200)",
    description:
      "Paired fixture: valid_minimal_request.json <-> optimize_error_result.json",
    hasPairedOptimizeRequest: true,
  },
  {
    id: "http_422",
    label: "HTTP 422 invalid",
    description:
      "Returns api_422_invalid_input_envelope.json with field details",
    hasPairedOptimizeRequest: false,
  },
  {
    id: "simulate_timeout",
    label: "Simulate 503 timeout",
    description:
      "Returns simulate_timeout_error_envelope.json (SOLVER_TIMEOUT, never auto-retried)",
    hasPairedOptimizeRequest: false,
  },
  {
    id: "weather_unavailable",
    label: "Weather unavailable",
    description:
      "Serves weather_resource_unavailable.json; optimize uses representative fixture pair",
    hasPairedOptimizeRequest: true,
  },
  {
    id: "slow_1500ms",
    label: "Slow solve (1.5s delay)",
    description:
      "Delays optimize by 1500 ms using representative fixture pair to test race guard and mid-flight stale edits",
    hasPairedOptimizeRequest: true,
  },
];

let activeMockPreset: MockPreset = "rep_with_operator";
let mockRequestCounter = 0;

export function getMockPreset(): MockPreset {
  return activeMockPreset;
}

export function setMockPreset(preset: MockPreset): void {
  activeMockPreset = preset;
}

/**
 * Returns the exact canonical OptimizationRequest paired with a given mock
 * preset's result fixture (or null for error-only presets).
 */
export function getPairedOptimizeRequestForPreset(
  preset: MockPreset
): OptimizationRequest | null {
  switch (preset) {
    case "rep_with_operator":
    case "weather_unavailable":
    case "slow_1500ms":
      return structuredClone(validRepWithOpReq) as OptimizationRequest;
    case "minimal_optimal":
    case "timeout":
    case "solver_error":
      return structuredClone(validMinimalReq) as OptimizationRequest;
    case "bottleneck_optimal":
      return structuredClone(bottleneckReq) as OptimizationRequest;
    case "infeasible":
      return structuredClone(infeasibleReq) as OptimizationRequest;
    case "http_422":
    case "simulate_timeout":
      return null;
  }
}

export function getPairedSimulateFixture(): SimulateRequest {
  return structuredClone(simulateReqValid) as SimulateRequest;
}

/**
 * Builds a matching NetworkSeed view model from any paired WP03 fixture request
 * so the Overview schematic, inspector, and Scenario Builder remain 100%
 * consistent when a user loads a verified fixture pair in dev mock mode.
 */
export function buildNetworkSeedFromFixtureRequest(
  req: OptimizationRequest,
  labelSuffix = "WP03 Contract Fixture"
): NetworkSeed {
  const knownJunctionCoords: Record<string, { name: string; lat: number; lon: number }> = {
    JNC_TUNGRI: {
      name: "Tungri Bridge Junction (WP03 Fixture)",
      lat: 33.501,
      lon: 76.891,
    },
    JNC_1: {
      name: "Shared Bottleneck Junction J1 (WP03 Fixture)",
      lat: 33.505,
      lon: 76.895,
    },
  };

  const junctions: NetworkJunction[] = req.junction_ids.map((id, idx) => {
    const known = knownJunctionCoords[id];
    return {
      id,
      name: known?.name ?? `${id} (${labelSuffix})`,
      latitude: known?.lat ?? 33.5 + idx * 0.015,
      longitude: known?.lon ?? 76.89 + idx * 0.015,
      geography_source: {
        kind: "synthetic",
        reference: `Synthetic junction coordinates for ${labelSuffix}`,
        as_of: null,
      },
    };
  });

  return {
    warehouse: {
      id: req.warehouse_id,
      name: `Padum Central Depot (${labelSuffix})`,
      latitude: 33.4691405,
      longitude: 76.8781759,
      geography_source: {
        kind: "historical",
        reference:
          "OpenStreetMap Nominatim node/245773925 (Padum, Zanskar); © OpenStreetMap contributors (ODbL 1.0)",
        as_of: "2026-12-17T00:00:00Z",
      },
    },
    junctions,
    communities: structuredClone(req.communities),
    roads: structuredClone(req.roads),
    defaults: {
      available_stock_kg: req.available_stock_kg,
      dispatch_capacity_kg: req.dispatch_capacity_kg,
      dispatch_window_days: req.dispatch_window_days,
      planning_horizon_days: req.planning_horizon_days,
      minimum_coverage_target: req.minimum_coverage_target,
      warehouse_operational_source: structuredClone(
        req.warehouse_operational_source
      ),
    },
  };
}

/**
 * Resolves the paired OptimizationRequest that corresponds to a returned mock
 * OptimizationResult (matched by run_id or preset), used by WorkspaceContext
 * to verify exact request/result consistency.
 */
export function resolvePairedRequestForMockResult(
  result: OptimizationResult
): OptimizationRequest | null {
  switch (result.run_id) {
    case optimalWithOpFixture.run_id:
      return structuredClone(validRepWithOpReq) as OptimizationRequest;
    case optimalWithoutOpFixture.run_id:
    case timeoutFixture.run_id:
    case errorFixture.run_id:
      return structuredClone(validMinimalReq) as OptimizationRequest;
    case bottleneckResultFixture.run_id:
      return structuredClone(bottleneckReq) as OptimizationRequest;
    case infeasibleFixture.run_id:
      return structuredClone(infeasibleReq) as OptimizationRequest;
    default:
      return null;
  }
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
  /** Preset captured at request start (exposed for tests and auditability). */
  capturedPreset: MockPreset;
}

export async function dispatchDevMockRequest(
  method: "GET" | "POST",
  path: string,
  body?: unknown,
  signal?: AbortSignal,
  presetOverride?: MockPreset
): Promise<MockHttpResult> {
  // Capture preset synchronously at request start BEFORE any async delay so
  // switching presets mid-flight cannot mutate this request's outcome.
  const capturedPreset = presetOverride ?? activeMockPreset;

  const baseDelay =
    capturedPreset === "slow_1500ms" && method === "POST" ? 1500 : 140;
  await wait(baseDelay, signal);

  if (method === "GET" && path === "/health") {
    return {
      status: 200,
      capturedPreset,
      body: {
        data: structuredClone(healthFixture) as HealthResponse,
        request_id: nextMockRequestId("health"),
      },
    };
  }

  if (method === "GET" && path === "/v1/network") {
    return {
      status: 200,
      capturedPreset,
      body: {
        data: structuredClone(zanskarNetwork) as NetworkSeed,
        request_id: nextMockRequestId("network"),
      },
    };
  }

  if (method === "GET" && path === "/v1/scenario/templates") {
    return {
      status: 200,
      capturedPreset,
      body: {
        data: structuredClone(zanskarScenarios) as Scenario[],
        request_id: nextMockRequestId("templates"),
      },
    };
  }

  if (method === "GET" && path === "/v1/weather") {
    const fixture =
      capturedPreset === "weather_unavailable"
        ? weatherUnavailableFixture
        : weatherFreshFixture;
    return {
      status: 200,
      capturedPreset,
      body: {
        data: structuredClone(fixture) as WeatherResource,
        request_id: nextMockRequestId("weather"),
      },
    };
  }

  if (method === "POST" && path === "/v1/optimize") {
    if (capturedPreset === "http_422") {
      return {
        status: 422,
        capturedPreset,
        body: structuredClone(api422Envelope) as ApiErrorEnvelope,
      };
    }

    const reqPayload = body as OptimizationRequest;
    const validation = validateOptimizationRequestClient(reqPayload);
    if (!validation.valid) {
      return {
        status: 422,
        capturedPreset,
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

    // Select fixture deterministically based on capturedPreset (and if an
    // explicit optimal preset is active, match exact paired fixture when
    // submitted request equals one of our known optimal pairs).
    let fixture: OptimizationResult;
    switch (capturedPreset) {
      case "infeasible":
        fixture = structuredClone(infeasibleFixture) as OptimizationResult;
        break;
      case "timeout":
        fixture = structuredClone(timeoutFixture) as OptimizationResult;
        break;
      case "solver_error":
        fixture = structuredClone(errorFixture) as OptimizationResult;
        break;
      case "minimal_optimal":
        fixture = structuredClone(optimalWithoutOpFixture) as OptimizationResult;
        break;
      case "bottleneck_optimal":
        fixture = structuredClone(bottleneckResultFixture) as OptimizationResult;
        break;
      case "rep_with_operator":
      case "weather_unavailable":
      case "slow_1500ms":
      case "simulate_timeout":
      default: {
        if (areRequestsEqual(reqPayload, validMinimalReq as OptimizationRequest)) {
          fixture = structuredClone(
            optimalWithoutOpFixture
          ) as OptimizationResult;
        } else if (
          areRequestsEqual(reqPayload, bottleneckReq as OptimizationRequest)
        ) {
          fixture = structuredClone(
            bottleneckResultFixture
          ) as OptimizationResult;
        } else {
          fixture = structuredClone(optimalWithOpFixture) as OptimizationResult;
        }
        break;
      }
    }

    return {
      status: 200,
      capturedPreset,
      body: {
        data: fixture,
        request_id: nextMockRequestId("optimize"),
      },
    };
  }

  if (method === "POST" && path === "/v1/simulate") {
    if (capturedPreset === "simulate_timeout") {
      return {
        status: 503,
        capturedPreset,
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
        capturedPreset,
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
      capturedPreset,
      body: structuredClone(simulateResultEnvelope) as ApiSuccessEnvelope<Plan>,
    };
  }

  return {
    status: 404,
    capturedPreset,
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
