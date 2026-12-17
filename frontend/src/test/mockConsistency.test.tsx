import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import validRepWithOpReq from "@contracts/fixtures/valid_representative_with_operator_request.json";
import optimalWithOpFixture from "@contracts/fixtures/optimal_result_with_operator.json";
import optimalWithoutOpFixture from "@contracts/fixtures/optimal_result_without_operator.json";
import validMinimalReq from "@contracts/fixtures/valid_minimal_request.json";
import type {
  OptimizationRequest,
  OptimizationResult,
} from "@contracts/ts/index";
import {
  WorkspaceProvider,
  useWorkspace,
} from "@/app/state/WorkspaceContext";
import { WinterVaultApiClient } from "@/services/apiClient";
import { canExportPlanCsv } from "@/services/csvExport";
import {
  dispatchDevMockRequest,
  setMockPreset,
} from "@/services/mockFixtures";
import { checkOptimizationResultConsistency } from "@/services/resultConsistency";

afterEach(() => {
  setMockPreset("rep_with_operator");
  vi.useRealTimers();
});

describe("Mock result & request consistency enforcement (WP10)", () => {
  it("flags mock optimization of the 5-community Zanskar seed as illustrative mismatch and locks CSV export", async () => {
    setMockPreset("rep_with_operator");
    const mockClient = new WinterVaultApiClient({ useMock: true });

    const { result } = renderHook(() => useWorkspace(), {
      wrapper: ({ children }) => (
        <WorkspaceProvider apiClient={mockClient}>{children}</WorkspaceProvider>
      ),
    });

    await waitFor(() => {
      expect(result.current.state.requestDraft?.communities).toHaveLength(5);
    });

    await act(async () => {
      await result.current.actions.runOptimize();
    });

    expect(result.current.state.activeResult?.status).toBe("optimal");
    expect(result.current.state.activeResultConsistency?.compatible).toBe(false);
    expect(result.current.state.activeResultConsistency?.mode).toBe(
      "illustrative_fixture_mismatch"
    );
    expect(
      canExportPlanCsv({
        activeResult: result.current.state.activeResult,
        lastSolvedRequest: result.current.state.lastSolvedRequest,
        isResultStale: result.current.state.isResultStale,
        isResultConsistent:
          result.current.state.activeResultConsistency?.compatible === true,
      })
    ).toBe(false);
  });

  it("verifies matched paired WP03 fixture request/result and unlocks CSV export, then locks again on edits", async () => {
    setMockPreset("rep_with_operator");
    const mockClient = new WinterVaultApiClient({ useMock: true });

    const { result } = renderHook(() => useWorkspace(), {
      wrapper: ({ children }) => (
        <WorkspaceProvider apiClient={mockClient}>{children}</WorkspaceProvider>
      ),
    });

    await waitFor(() => {
      expect(result.current.state.requestDraft).not.toBeNull();
    });

    // Load exact paired WP03 representative fixture draft
    act(() => {
      result.current.actions.loadMatchedFixtureDraft("rep_with_operator");
    });

    expect(result.current.state.requestDraft?.communities).toHaveLength(3);

    await act(async () => {
      await result.current.actions.runOptimize();
    });

    expect(result.current.state.activeResult?.run_id).toBe(
      optimalWithOpFixture.run_id
    );
    expect(result.current.state.activeResultConsistency?.compatible).toBe(true);
    expect(result.current.state.activeResultConsistency?.mode).toBe(
      "verified_fixture_match"
    );
    expect(result.current.state.isResultStale).toBe(false);
    expect(
      canExportPlanCsv({
        activeResult: result.current.state.activeResult,
        lastSolvedRequest: result.current.state.lastSolvedRequest,
        isResultStale: result.current.state.isResultStale,
        isResultConsistent:
          result.current.state.activeResultConsistency?.compatible === true,
      })
    ).toBe(true);

    // Editing the paired fixture draft marks prior result stale
    act(() => {
      result.current.actions.updateRequestDraft((prev) => ({
        ...prev,
        available_stock_kg: prev.available_stock_kg - 500,
      }));
    });
    expect(result.current.state.isResultStale).toBe(true);

    // Re-running mock optimize on the edited draft must NOT treat static fixture as verified
    await act(async () => {
      await result.current.actions.runOptimize();
    });
    expect(result.current.state.activeResultConsistency?.compatible).toBe(false);
    expect(result.current.state.activeResultConsistency?.mode).toBe(
      "illustrative_fixture_mismatch"
    );
    expect(
      canExportPlanCsv({
        activeResult: result.current.state.activeResult,
        lastSolvedRequest: result.current.state.lastSolvedRequest,
        isResultStale: result.current.state.isResultStale,
        isResultConsistent:
          result.current.state.activeResultConsistency?.compatible === true,
      })
    ).toBe(false);
  });

  it("applies the same consistency protection to POST /v1/simulate previews", async () => {
    setMockPreset("rep_with_operator");
    const mockClient = new WinterVaultApiClient({ useMock: true });

    const { result } = renderHook(() => useWorkspace(), {
      wrapper: ({ children }) => (
        <WorkspaceProvider apiClient={mockClient}>{children}</WorkspaceProvider>
      ),
    });

    await waitFor(() => {
      expect(result.current.state.requestDraft?.communities).toHaveLength(5);
    });

    // Simulate on 5-community Zanskar seed -> illustrative mismatch
    const fiveCommAllocs = result.current.state.requestDraft!.communities.map(
      (c) => ({ community_id: c.id, quantity_kg: 1000 })
    );
    await act(async () => {
      await result.current.actions.runSimulateOperator(fiveCommAllocs);
    });

    expect(result.current.state.simulatedOperatorPlan).not.toBeNull();
    expect(result.current.state.simulatedOperatorConsistency?.compatible).toBe(
      false
    );
    expect(result.current.state.simulatedOperatorConsistency?.mode).toBe(
      "illustrative_fixture_mismatch"
    );

    // Load exact matched simulate_request_valid.json pair -> verified fixture match
    let paired:
      | { request: OptimizationRequest; allocations: { community_id: string; quantity_kg: number }[] }
      | null = null;
    act(() => {
      paired = result.current.actions.loadMatchedSimulateFixtureDraft();
    });
    expect(paired).not.toBeNull();

    await act(async () => {
      await result.current.actions.runSimulateOperator(
        paired!.allocations,
        paired!.request
      );
    });

    expect(result.current.state.simulatedOperatorConsistency?.compatible).toBe(
      true
    );
    expect(result.current.state.simulatedOperatorConsistency?.mode).toBe(
      "verified_fixture_match"
    );
  });

  it("captures the selected mock preset at request start so mid-flight preset switches cannot alter the response", async () => {
    vi.useFakeTimers();
    setMockPreset("slow_1500ms");

    const client = new WinterVaultApiClient({ useMock: true });

    // Start delayed request via WinterVaultApiClient while preset is slow_1500ms
    const inFlightPromise = client.optimize(
      structuredClone(validRepWithOpReq) as OptimizationRequest
    );

    // Switch global preset mid-flight to http_422 and then infeasible BEFORE 1500ms elapses
    setMockPreset("http_422");
    setMockPreset("infeasible");

    // Also verify direct dispatchDevMockRequest captures preset at start
    setMockPreset("slow_1500ms");
    const directPromise = dispatchDevMockRequest(
      "POST",
      "/v1/optimize",
      structuredClone(validRepWithOpReq)
    );
    setMockPreset("http_422");

    await vi.advanceTimersByTimeAsync(1600);

    const clientResponse = await inFlightPromise;
    expect(clientResponse.data.status).toBe("optimal");
    expect(clientResponse.data.run_id).toBe(optimalWithOpFixture.run_id);

    const directResponse = await directPromise;
    expect(directResponse.status).toBe(200);
    expect(directResponse.capturedPreset).toBe("slow_1500ms");
  });

  it("preserves live production API consistency checks and catches structural mismatches", () => {
    const liveOk = checkOptimizationResultConsistency({
      result: optimalWithoutOpFixture as OptimizationResult,
      submittedRequest: validMinimalReq as OptimizationRequest,
      isMockMode: false,
    });
    expect(liveOk.compatible).toBe(true);
    expect(liveOk.mode).toBe("verified_live");

    const liveMismatch = checkOptimizationResultConsistency({
      result: optimalWithoutOpFixture as OptimizationResult,
      submittedRequest: validRepWithOpReq as OptimizationRequest,
      isMockMode: false,
    });
    expect(liveMismatch.compatible).toBe(false);
    expect(liveMismatch.mode).toBe("structural_mismatch");
    expect(liveMismatch.reasons.length).toBeGreaterThan(0);
  });
});
