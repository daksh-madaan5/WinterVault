import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import zanskarNetwork from "@datasets/zanskar_network.json";
import zanskarScenarios from "@datasets/zanskar_scenarios.json";
import weatherFresh from "@contracts/fixtures/weather_resource_fresh.json";
import healthFixture from "@contracts/fixtures/health_response.json";
import optimalResult from "@contracts/fixtures/optimal_result_without_operator.json";
import type {
  HealthResponse,
  NetworkSeed,
  OptimizationResult,
  Scenario,
  WeatherResource,
} from "@contracts/ts/index";
import {
  WorkspaceProvider,
  useWorkspace,
} from "@/app/state/WorkspaceContext";
import { computeUpdatedWarehouseSource } from "@/app/state/workspaceUtils";
import { WinterVaultApiClient } from "@/services/apiClient";

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("WorkspaceState race safety and staleness invariants (FRONTEND_SPEC.md)", () => {
  it("marks arriving result stale immediately if requestDraft changes mid-flight, preserving immutable lastSolvedRequest", async () => {
    const deferredOptimize = createDeferred<{
      data: OptimizationResult;
      requestId: string;
    }>();

    const fakeClient = {
      isUsingMock: () => false,
      getBaseUrl: () => "https://api.example.test",
      getHealth: vi.fn().mockResolvedValue({
        data: healthFixture as HealthResponse,
        requestId: "req-h",
      }),
      getNetwork: vi.fn().mockResolvedValue({
        data: structuredClone(zanskarNetwork) as NetworkSeed,
        requestId: "req-n",
      }),
      getScenarioTemplates: vi.fn().mockResolvedValue({
        data: structuredClone(zanskarScenarios) as Scenario[],
        requestId: "req-t",
      }),
      getWeather: vi.fn().mockResolvedValue({
        data: structuredClone(weatherFresh) as WeatherResource,
        requestId: "req-w",
      }),
      optimize: vi.fn().mockReturnValue(deferredOptimize.promise),
      simulate: vi.fn(),
    } as unknown as WinterVaultApiClient;

    const { result } = renderHook(() => useWorkspace(), {
      wrapper: ({ children }) => (
        <WorkspaceProvider apiClient={fakeClient}>{children}</WorkspaceProvider>
      ),
    });

    await waitFor(() => {
      expect(result.current.state.requestDraft).not.toBeNull();
    });

    const originalStock = result.current.state.requestDraft!.available_stock_kg;

    // 1. Start optimize (captures immutable snapshot with originalStock)
    act(() => {
      void result.current.actions.runOptimize();
    });

    expect(result.current.state.pendingAction).toBe("optimizing");
    expect(result.current.state.activeOptimizeSeq).toBe(1);
    expect(
      result.current.state.inFlightOptimizeSnapshot?.available_stock_kg
    ).toBe(originalStock);

    // 2. Duplicate submit while pending must be ignored
    act(() => {
      void result.current.actions.runOptimize();
    });
    expect(fakeClient.optimize).toHaveBeenCalledTimes(1);

    // 3. User edits requestDraft mid-flight
    act(() => {
      result.current.actions.updateRequestDraft((prev) => ({
        ...prev,
        available_stock_kg: originalStock - 5000,
      }));
    });

    // 4. Optimize resolves with result for seq #1
    await act(async () => {
      deferredOptimize.resolve({
        data: structuredClone(optimalResult) as OptimizationResult,
        requestId: "req-opt-1",
      });
      await deferredOptimize.promise;
    });

    // Arriving result MUST be bound to original snapshot and immediately marked stale!
    expect(result.current.state.pendingAction).toBe("idle");
    expect(result.current.state.activeResult?.run_id).toBe(optimalResult.run_id);
    expect(result.current.state.lastSolvedRequest?.available_stock_kg).toBe(
      originalStock
    );
    expect(result.current.state.requestDraft?.available_stock_kg).toBe(
      originalStock - 5000
    );
    expect(result.current.state.isResultStale).toBe(true);
  });

  it("preserves mixed operational provenance on partial warehouse edits (ADR 011)", () => {
    const seed = structuredClone(zanskarNetwork) as NetworkSeed;
    const partialEditedDraft = {
      available_stock_kg: 50_000,
      dispatch_capacity_kg: seed.defaults.dispatch_capacity_kg,
      warehouse_operational_source: seed.defaults.warehouse_operational_source,
    } as unknown as Parameters<typeof computeUpdatedWarehouseSource>[0];

    const updated = computeUpdatedWarehouseSource(partialEditedDraft, seed);
    expect(updated.kind).toBe("operator");
    expect(updated.reference).toContain("available_stock_kg");
    expect(updated.reference).toContain("dispatch_capacity_kg");
    expect(updated.reference).toContain("synthetic");
  });
});
