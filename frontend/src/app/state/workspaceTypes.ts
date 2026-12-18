import type {
  Allocation,
  ApiError,
  HealthResponse,
  NetworkSeed,
  OptimizationRequest,
  OptimizationResult,
  Plan,
  Scenario,
  WeatherResource,
} from "@contracts/ts/index";
import type { MockPreset } from "@/services/mockFixtures";
import type { ResultConsistencyReport } from "@/services/resultConsistency";

export type WorkspaceTab =
  | "overview"
  | "scenarios"
  | "optimize"
  | "compare"
  | "plan";

export type PendingAction =
  | "idle"
  | "loading_seed"
  | "simulating"
  | "optimizing";

/**
 * Canonical shared state interface owned by WP10 (architecture/FRONTEND_SPEC.md).
 * Consumed by WP08 (scenarios/maps) and WP09 (results/compare/plan) without
 * duplicating API clients or solver logic.
 */
export interface WorkspaceState {
  networkSeed: NetworkSeed | null;
  requestDraft: OptimizationRequest | null;
  weather: WeatherResource | null;
  simulatedOperatorPlan: Plan | null;
  lastSimulatedRequest: OptimizationRequest | null;
  activeOptimizeSeq: number;
  inFlightOptimizeSnapshot: OptimizationRequest | null;
  activeSimulateSeq: number;
  inFlightSimulateSnapshot: OptimizationRequest | null;
  activeResult: OptimizationResult | null;
  lastSolvedRequest: OptimizationRequest | null;
  lastSolvedSha256: string | null;
  isResultStale: boolean;
  pendingAction: PendingAction;
  errorState: ApiError | null;

  // Consistency & provenance verification (prevents mismatched fixtures from being treated as verified)
  activeResultConsistency: ResultConsistencyReport | null;
  simulatedOperatorConsistency: ResultConsistencyReport | null;
  lastSimulatedAllocations: Allocation[] | null;
  inFlightSimulateAllocations: Allocation[] | null;
  operatorAllocationDraft: Allocation[];
  isSimulationStale: boolean;
  lastSimulateError: ApiError | null;
  lastSimulateErrorRequestId: string | null;
  activeFixtureLabel: string | null;

  // Extended operational UI metadata owned by WP10 shell
  scenarioTemplates: Scenario[];
  health: HealthResponse | null;
  errorRequestId: string | null;
  errorRetryable: boolean;
  lastRunRequestId: string | null;
  lastSimulateRequestId: string | null;
  activeTab: WorkspaceTab;
  selectedNodeId: string | null;
  selectedRoadId: string | null;
  statusAnnouncement: string;
}

export interface WorkspaceActions {
  setActiveTab: (tab: WorkspaceTab) => void;
  selectNode: (nodeId: string | null) => void;
  selectRoad: (roadId: string | null) => void;
  reloadSeedAndWeather: () => Promise<void>;
  refreshWeather: () => Promise<void>;
  updateRequestDraft: (
    updater: (prev: OptimizationRequest) => OptimizationRequest
  ) => void;
  setOperatorAllocationDraft: (allocations: Allocation[]) => void;
  resetDraftToSeed: () => void;
  runOptimize: () => Promise<void>;
  runSimulateOperator: (
    allocations: Allocation[],
    requestOverride?: OptimizationRequest
  ) => Promise<void>;
  clearError: () => void;
  // Dev-only fixture controls (no-op in production builds)
  isMockMode: boolean;
  mockPreset: MockPreset;
  changeMockPreset: (preset: MockPreset) => Promise<void>;
  loadMatchedFixtureDraft: (preset?: MockPreset) => void;
  loadMatchedSimulateFixtureDraft: () => {
    request: OptimizationRequest;
    allocations: Allocation[];
  } | null;
}

export interface WorkspaceContextValue {
  state: WorkspaceState;
  actions: WorkspaceActions;
}
