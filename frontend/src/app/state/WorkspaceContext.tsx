import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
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
import {
  defaultApiClient,
  WinterVaultApiClient,
  WinterVaultApiError,
} from "@/services/apiClient";
import {
  buildNetworkSeedFromFixtureRequest,
  getMockPreset,
  getPairedOptimizeRequestForPreset,
  getPairedSimulateFixture,
  resolvePairedRequestForMockResult,
  setMockPreset,
  type MockPreset,
} from "@/services/mockFixtures";
import {
  checkOptimizationResultConsistency,
  checkSimulatedPlanConsistency,
  type ResultConsistencyReport,
} from "@/services/resultConsistency";
import type {
  WorkspaceContextValue,
  WorkspaceState,
  WorkspaceTab,
} from "./workspaceTypes";
import {
  areRequestsEqual,
  buildRequestDraftFromSeed,
} from "./workspaceUtils";

const initialState: WorkspaceState = {
  networkSeed: null,
  requestDraft: null,
  weather: null,
  simulatedOperatorPlan: null,
  lastSimulatedRequest: null,
  activeOptimizeSeq: 0,
  inFlightOptimizeSnapshot: null,
  activeSimulateSeq: 0,
  inFlightSimulateSnapshot: null,
  activeResult: null,
  lastSolvedRequest: null,
  lastSolvedSha256: null,
  isResultStale: false,
  pendingAction: "idle",
  errorState: null,
  activeResultConsistency: null,
  simulatedOperatorConsistency: null,
  lastSimulatedAllocations: null,
  activeFixtureLabel: null,
  scenarioTemplates: [],
  health: null,
  errorRequestId: null,
  errorRetryable: false,
  lastRunRequestId: null,
  lastSimulateRequestId: null,
  activeTab: "overview",
  selectedNodeId: null,
  selectedRoadId: null,
  statusAnnouncement: "",
};

type Action =
  | { type: "SET_TAB"; tab: WorkspaceTab }
  | { type: "SELECT_NODE"; nodeId: string | null }
  | { type: "SELECT_ROAD"; roadId: string | null }
  | { type: "LOAD_SEED_START" }
  | {
      type: "LOAD_SEED_SUCCESS";
      seed: NetworkSeed;
      templates: Scenario[];
      weather: WeatherResource | null;
      health: HealthResponse | null;
    }
  | {
      type: "LOAD_FIXTURE_DRAFT";
      seed: NetworkSeed;
      request: OptimizationRequest;
      label: string;
    }
  | {
      type: "LOAD_SEED_ERROR";
      error: ApiError;
      requestId: string | null;
      retryable: boolean;
    }
  | { type: "WEATHER_UPDATED"; weather: WeatherResource }
  | {
      type: "UPDATE_DRAFT";
      updater: (prev: OptimizationRequest) => OptimizationRequest;
    }
  | { type: "RESET_DRAFT" }
  | {
      type: "OPTIMIZE_START";
      seq: number;
      snapshot: OptimizationRequest;
    }
  | {
      type: "OPTIMIZE_SUCCESS";
      seq: number;
      snapshot: OptimizationRequest;
      result: OptimizationResult;
      consistency: ResultConsistencyReport;
      requestId: string;
    }
  | {
      type: "OPTIMIZE_ERROR";
      seq: number;
      error: ApiError;
      requestId: string | null;
      retryable: boolean;
    }
  | {
      type: "SIMULATE_START";
      seq: number;
      snapshot: OptimizationRequest;
    }
  | {
      type: "SIMULATE_SUCCESS";
      seq: number;
      snapshot: OptimizationRequest;
      allocations: Allocation[];
      plan: Plan;
      consistency: ResultConsistencyReport;
      requestId: string;
    }
  | {
      type: "SIMULATE_ERROR";
      seq: number;
      error: ApiError;
      requestId: string | null;
      retryable: boolean;
    }
  | { type: "CLEAR_ERROR" }
  | { type: "ANNOUNCE"; message: string };

function computeStale(
  activeResult: OptimizationResult | null,
  requestDraft: OptimizationRequest | null,
  lastSolvedRequest: OptimizationRequest | null
): boolean {
  if (
    activeResult === null ||
    lastSolvedRequest === null ||
    requestDraft === null
  ) {
    return false;
  }
  return !areRequestsEqual(requestDraft, lastSolvedRequest);
}

function workspaceReducer(state: WorkspaceState, action: Action): WorkspaceState {
  switch (action.type) {
    case "SET_TAB":
      return { ...state, activeTab: action.tab };

    case "SELECT_NODE":
      return { ...state, selectedNodeId: action.nodeId, selectedRoadId: null };

    case "SELECT_ROAD":
      return { ...state, selectedRoadId: action.roadId, selectedNodeId: null };

    case "LOAD_SEED_START":
      return {
        ...state,
        pendingAction: "loading_seed",
        errorState: null,
        errorRequestId: null,
        errorRetryable: false,
        statusAnnouncement:
          "Loading Zanskar network seed and planning templates.",
      };

    case "LOAD_SEED_SUCCESS": {
      const nextDraft = buildRequestDraftFromSeed(
        action.seed,
        action.templates,
        action.weather
      );
      return {
        ...state,
        networkSeed: action.seed,
        scenarioTemplates: action.templates,
        weather: action.weather,
        health: action.health,
        requestDraft: nextDraft,
        activeFixtureLabel: null,
        selectedNodeId: action.seed.warehouse.id,
        selectedRoadId: null,
        pendingAction: "idle",
        errorState: null,
        errorRequestId: null,
        errorRetryable: false,
        isResultStale: computeStale(
          state.activeResult,
          nextDraft,
          state.lastSolvedRequest
        ),
        statusAnnouncement: `Loaded ${action.seed.warehouse.name} with ${action.seed.communities.length} communities and ${action.templates.length} scenarios.`,
      };
    }

    case "LOAD_FIXTURE_DRAFT": {
      return {
        ...state,
        networkSeed: action.seed,
        scenarioTemplates: structuredClone(action.request.scenarios),
        requestDraft: structuredClone(action.request),
        activeFixtureLabel: action.label,
        selectedNodeId: action.seed.warehouse.id,
        selectedRoadId: null,
        errorState: null,
        errorRequestId: null,
        errorRetryable: false,
        isResultStale: computeStale(
          state.activeResult,
          action.request,
          state.lastSolvedRequest
        ),
        statusAnnouncement: `Loaded paired WP03 fixture draft: ${action.label}.`,
      };
    }

    case "LOAD_SEED_ERROR":
      return {
        ...state,
        pendingAction: "idle",
        errorState: action.error,
        errorRequestId: action.requestId,
        errorRetryable: action.retryable,
        statusAnnouncement: `Failed to load workspace seed: ${action.error.message}`,
      };

    case "WEATHER_UPDATED": {
      // Preserve exact paired fixture request when a WP03 fixture pair is loaded
      // (avoid mutating weather_snapshot_id on a paired fixture draft automatically).
      const nextDraft =
        state.requestDraft && state.activeFixtureLabel === null
          ? {
              ...state.requestDraft,
              weather_snapshot_id: action.weather.id,
            }
          : state.requestDraft;
      return {
        ...state,
        weather: action.weather,
        requestDraft: nextDraft,
        isResultStale: computeStale(
          state.activeResult,
          nextDraft,
          state.lastSolvedRequest
        ),
        statusAnnouncement: `Weather context status: ${action.weather.status}.`,
      };
    }

    case "UPDATE_DRAFT": {
      if (!state.requestDraft) {
        return state;
      }
      const nextDraft = action.updater(state.requestDraft);
      const nextStale = computeStale(
        state.activeResult,
        nextDraft,
        state.lastSolvedRequest
      );
      return {
        ...state,
        requestDraft: nextDraft,
        isResultStale: nextStale,
        statusAnnouncement:
          nextStale && !state.isResultStale
            ? "Inputs changed since last solve. Active results are now marked stale."
            : state.statusAnnouncement,
      };
    }

    case "RESET_DRAFT": {
      if (!state.networkSeed) {
        return state;
      }
      const resetDraft = buildRequestDraftFromSeed(
        state.networkSeed,
        state.scenarioTemplates,
        state.weather
      );
      return {
        ...state,
        requestDraft: resetDraft,
        isResultStale: computeStale(
          state.activeResult,
          resetDraft,
          state.lastSolvedRequest
        ),
        errorState: null,
        errorRequestId: null,
        errorRetryable: false,
        statusAnnouncement: "Scenario draft reset to active seed defaults.",
      };
    }

    case "OPTIMIZE_START":
      return {
        ...state,
        activeOptimizeSeq: action.seq,
        inFlightOptimizeSnapshot: action.snapshot,
        pendingAction: "optimizing",
        errorState: null,
        errorRequestId: null,
        errorRetryable: false,
        statusAnnouncement: "Running deterministic optimization.",
      };

    case "OPTIMIZE_SUCCESS": {
      if (action.seq !== state.activeOptimizeSeq) {
        return state;
      }
      const staleNow = computeStale(
        action.result,
        state.requestDraft,
        action.snapshot
      );
      let announcement = `Optimization completed with status: ${action.result.status}.`;
      if (!action.consistency.compatible) {
        announcement =
          "Illustrative mock fixture preview received; it does not match the submitted request and cannot be exported.";
      } else if (staleNow) {
        announcement = `Optimization finished (${action.result.status}), but inputs changed during the solve; results are stale.`;
      }

      return {
        ...state,
        activeResult: action.result,
        activeResultConsistency: action.consistency,
        lastSolvedRequest: action.snapshot,
        lastSolvedSha256: action.result.input_sha256,
        inFlightOptimizeSnapshot: null,
        isResultStale: staleNow,
        pendingAction: "idle",
        lastRunRequestId: action.requestId,
        errorState: null,
        errorRequestId: null,
        errorRetryable: false,
        statusAnnouncement: announcement,
      };
    }

    case "OPTIMIZE_ERROR": {
      if (action.seq !== state.activeOptimizeSeq) {
        return state;
      }
      return {
        ...state,
        inFlightOptimizeSnapshot: null,
        pendingAction: "idle",
        errorState: action.error,
        errorRequestId: action.requestId,
        errorRetryable: action.retryable,
        statusAnnouncement: `Optimization failed (${action.error.code}): ${action.error.message}`,
      };
    }

    case "SIMULATE_START":
      return {
        ...state,
        activeSimulateSeq: action.seq,
        inFlightSimulateSnapshot: action.snapshot,
        pendingAction: "simulating",
        errorState: null,
        errorRequestId: null,
        errorRetryable: false,
        statusAnnouncement: "Simulating operator baseline allocations.",
      };

    case "SIMULATE_SUCCESS": {
      if (action.seq !== state.activeSimulateSeq) {
        return state;
      }
      return {
        ...state,
        simulatedOperatorPlan: action.plan,
        simulatedOperatorConsistency: action.consistency,
        lastSimulatedRequest: action.snapshot,
        lastSimulatedAllocations: action.allocations,
        inFlightSimulateSnapshot: null,
        pendingAction: "idle",
        lastSimulateRequestId: action.requestId,
        errorState: null,
        errorRequestId: null,
        errorRetryable: false,
        statusAnnouncement: action.consistency.compatible
          ? "Operator allocation preview completed."
          : "Illustrative operator simulation fixture received; input does not match the static fixture pair.",
      };
    }

    case "SIMULATE_ERROR": {
      if (action.seq !== state.activeSimulateSeq) {
        return state;
      }
      return {
        ...state,
        inFlightSimulateSnapshot: null,
        pendingAction: "idle",
        errorState: action.error,
        errorRequestId: action.requestId,
        errorRetryable: action.retryable,
        statusAnnouncement: `Operator simulation failed (${action.error.code}): ${action.error.message}`,
      };
    }

    case "CLEAR_ERROR":
      return {
        ...state,
        errorState: null,
        errorRequestId: null,
        errorRetryable: false,
      };

    case "ANNOUNCE":
      return { ...state, statusAnnouncement: action.message };

    default:
      return state;
  }
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

function extractApiError(err: unknown): {
  apiError: ApiError;
  requestId: string | null;
  retryable: boolean;
} {
  if (err instanceof WinterVaultApiError) {
    return {
      apiError: err.apiError,
      requestId: err.requestId,
      retryable: err.retryable,
    };
  }
  return {
    apiError: {
      code: "INTERNAL_ERROR",
      message: err instanceof Error ? err.message : "Unknown client error",
      details: [],
    },
    requestId: null,
    retryable: false,
  };
}

export interface WorkspaceProviderProps {
  children: React.ReactNode;
  apiClient?: WinterVaultApiClient;
  autoLoad?: boolean;
}

export function WorkspaceProvider({
  children,
  apiClient = defaultApiClient,
  autoLoad = true,
}: WorkspaceProviderProps) {
  const [state, dispatch] = useReducer(workspaceReducer, initialState);
  const [mockPreset, setMockPresetState] = useState<MockPreset>(() =>
    getMockPreset()
  );

  // Refs preserve monotonic sequence truth across async boundaries
  const optimizeSeqRef = useRef(0);
  const simulateSeqRef = useRef(0);
  const stateRef = useRef(state);
  stateRef.current = state;

  const isMockMode = apiClient.isUsingMock();

  const reloadSeedAndWeather = useCallback(async () => {
    dispatch({ type: "LOAD_SEED_START" });
    try {
      const [networkRes, templatesRes, weatherRes, healthRes] =
        await Promise.allSettled([
          apiClient.getNetwork(),
          apiClient.getScenarioTemplates(),
          apiClient.getWeather(),
          apiClient.getHealth(),
        ]);

      if (networkRes.status === "rejected") {
        throw networkRes.reason;
      }
      if (templatesRes.status === "rejected") {
        throw templatesRes.reason;
      }

      const weatherData: WeatherResource | null =
        weatherRes.status === "fulfilled"
          ? weatherRes.value.data
          : {
              id: null,
              provider: "open-meteo",
              retrieved_at: null,
              valid_from: null,
              valid_to: null,
              status: "unavailable",
              locations: [],
              source_reference: "Weather fetch failed",
              advisory_note:
                "Weather context unavailable. Forecasts never predict road closures or calculate isolation days.",
            };

      const healthData: HealthResponse | null =
        healthRes.status === "fulfilled" ? healthRes.value.data : null;

      dispatch({
        type: "LOAD_SEED_SUCCESS",
        seed: networkRes.value.data,
        templates: templatesRes.value.data,
        weather: weatherData,
        health: healthData,
      });
    } catch (err) {
      const { apiError, requestId, retryable } = extractApiError(err);
      dispatch({
        type: "LOAD_SEED_ERROR",
        error: apiError,
        requestId,
        retryable,
      });
    }
  }, [apiClient]);

  const refreshWeather = useCallback(async () => {
    try {
      const res = await apiClient.getWeather();
      dispatch({ type: "WEATHER_UPDATED", weather: res.data });
    } catch {
      dispatch({
        type: "WEATHER_UPDATED",
        weather: {
          id: null,
          provider: "open-meteo",
          retrieved_at: null,
          valid_from: null,
          valid_to: null,
          status: "unavailable",
          locations: [],
          source_reference: "Weather request unavailable",
          advisory_note:
            "Weather forecast unavailable. Forecasts are contextual only and never block optimization.",
        },
      });
    }
  }, [apiClient]);

  useEffect(() => {
    if (autoLoad) {
      void reloadSeedAndWeather();
    }
  }, [autoLoad, reloadSeedAndWeather]);

  const runOptimize = useCallback(async () => {
    const current = stateRef.current;
    if (!current.requestDraft) {
      return;
    }
    if (current.pendingAction === "optimizing") {
      return;
    }

    const submittedSnapshot = structuredClone(current.requestDraft);
    const nextSeq = optimizeSeqRef.current + 1;
    optimizeSeqRef.current = nextSeq;

    dispatch({
      type: "OPTIMIZE_START",
      seq: nextSeq,
      snapshot: submittedSnapshot,
    });

    try {
      const res = await apiClient.optimize(submittedSnapshot);
      if (nextSeq !== optimizeSeqRef.current) {
        return;
      }

      const pairedFixtureRequest = isMockMode
        ? resolvePairedRequestForMockResult(res.data)
        : null;
      const consistency = checkOptimizationResultConsistency({
        result: res.data,
        submittedRequest: submittedSnapshot,
        isMockMode,
        pairedFixtureRequest,
      });

      dispatch({
        type: "OPTIMIZE_SUCCESS",
        seq: nextSeq,
        snapshot: submittedSnapshot,
        result: res.data,
        consistency,
        requestId: res.requestId,
      });
    } catch (err) {
      if (nextSeq !== optimizeSeqRef.current) {
        return;
      }
      const { apiError, requestId, retryable } = extractApiError(err);
      dispatch({
        type: "OPTIMIZE_ERROR",
        seq: nextSeq,
        error: apiError,
        requestId,
        retryable,
      });
    }
  }, [apiClient, isMockMode]);

  const runSimulateOperator = useCallback(
    async (
      allocations: Allocation[],
      requestOverride?: OptimizationRequest
    ) => {
      const current = stateRef.current;
      const targetRequest = requestOverride ?? current.requestDraft;
      if (!targetRequest) {
        return;
      }
      if (current.pendingAction === "simulating") {
        return;
      }

      const submittedSnapshot = structuredClone(targetRequest);
      const allocationsCopy = structuredClone(allocations);
      const nextSeq = simulateSeqRef.current + 1;
      simulateSeqRef.current = nextSeq;

      dispatch({
        type: "SIMULATE_START",
        seq: nextSeq,
        snapshot: submittedSnapshot,
      });

      try {
        const res = await apiClient.simulate({
          request: submittedSnapshot,
          allocations: allocationsCopy,
        });
        if (nextSeq !== simulateSeqRef.current) {
          return;
        }

        const consistency = checkSimulatedPlanConsistency({
          plan: res.data,
          submittedRequest: submittedSnapshot,
          submittedAllocations: allocationsCopy,
          isMockMode,
          pairedSimulateFixture: isMockMode ? getPairedSimulateFixture() : null,
        });

        dispatch({
          type: "SIMULATE_SUCCESS",
          seq: nextSeq,
          snapshot: submittedSnapshot,
          allocations: allocationsCopy,
          plan: res.data,
          consistency,
          requestId: res.requestId,
        });
      } catch (err) {
        if (nextSeq !== simulateSeqRef.current) {
          return;
        }
        const { apiError, requestId, retryable } = extractApiError(err);
        dispatch({
          type: "SIMULATE_ERROR",
          seq: nextSeq,
          error: apiError,
          requestId,
          retryable,
        });
      }
    },
    [apiClient, isMockMode]
  );

  const changeMockPreset = useCallback(
    async (preset: MockPreset) => {
      if (!isMockMode || import.meta.env.PROD) {
        return;
      }
      setMockPreset(preset);
      setMockPresetState(preset);
      dispatch({
        type: "ANNOUNCE",
        message: `Development mock fixture preset changed to ${preset}.`,
      });
      await refreshWeather();
    },
    [isMockMode, refreshWeather]
  );

  const loadMatchedFixtureDraft = useCallback(
    (presetOverride?: MockPreset) => {
      if (!isMockMode || import.meta.env.PROD) {
        return;
      }
      const targetPreset = presetOverride ?? mockPreset;
      const pairedReq = getPairedOptimizeRequestForPreset(targetPreset);
      if (!pairedReq) {
        return;
      }
      if (presetOverride && presetOverride !== mockPreset) {
        setMockPreset(presetOverride);
        setMockPresetState(presetOverride);
      }
      const seed = buildNetworkSeedFromFixtureRequest(
        pairedReq,
        `WP03 Fixture: ${targetPreset}`
      );
      dispatch({
        type: "LOAD_FIXTURE_DRAFT",
        seed,
        request: pairedReq,
        label: `WP03 fixture pair (${targetPreset})`,
      });
    },
    [isMockMode, mockPreset]
  );

  const loadMatchedSimulateFixtureDraft = useCallback((): {
    request: OptimizationRequest;
    allocations: Allocation[];
  } | null => {
    if (!isMockMode || import.meta.env.PROD) {
      return null;
    }
    const pairedSim = getPairedSimulateFixture();
    const seed = buildNetworkSeedFromFixtureRequest(
      pairedSim.request,
      "WP03 Simulate Fixture"
    );
    dispatch({
      type: "LOAD_FIXTURE_DRAFT",
      seed,
      request: pairedSim.request,
      label: "WP03 simulate_request_valid.json pair",
    });
    return {
      request: structuredClone(pairedSim.request),
      allocations: structuredClone(pairedSim.allocations),
    };
  }, [isMockMode]);

  const value = useMemo<WorkspaceContextValue>(
    () => ({
      state,
      actions: {
        setActiveTab: (tab) => dispatch({ type: "SET_TAB", tab }),
        selectNode: (nodeId) => dispatch({ type: "SELECT_NODE", nodeId }),
        selectRoad: (roadId) => dispatch({ type: "SELECT_ROAD", roadId }),
        reloadSeedAndWeather,
        refreshWeather,
        updateRequestDraft: (updater) =>
          dispatch({ type: "UPDATE_DRAFT", updater }),
        resetDraftToSeed: () => dispatch({ type: "RESET_DRAFT" }),
        runOptimize,
        runSimulateOperator,
        clearError: () => dispatch({ type: "CLEAR_ERROR" }),
        isMockMode,
        mockPreset,
        changeMockPreset,
        loadMatchedFixtureDraft,
        loadMatchedSimulateFixtureDraft,
      },
    }),
    [
      state,
      reloadSeedAndWeather,
      refreshWeather,
      runOptimize,
      runSimulateOperator,
      isMockMode,
      mockPreset,
      changeMockPreset,
      loadMatchedFixtureDraft,
      loadMatchedSimulateFixtureDraft,
    ]
  );

  return (
    <WorkspaceContext.Provider value={value}>
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error("useWorkspace must be used inside WorkspaceProvider.");
  }
  return ctx;
}
