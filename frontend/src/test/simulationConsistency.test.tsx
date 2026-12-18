import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "@/app/App";
import {
  WorkspaceProvider,
  useWorkspace,
} from "@/app/state/WorkspaceContext";
import { WinterVaultApiClient } from "@/services/apiClient";
import { setMockPreset } from "@/services/mockFixtures";

afterEach(() => {
  setMockPreset("rep_with_operator");
  vi.useRealTimers();
});

describe("WP08 operator simulation staleness, race safety, and baseline honesty", () => {
  it("marks a verified simulation stale when planning draft, manual allocations, reset, or fixture switch occur", async () => {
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

    // Load exact matched WP03 simulate fixture pair and run simulation -> verified & fresh
    let paired: ReturnType<
      typeof result.current.actions.loadMatchedSimulateFixtureDraft
    > = null;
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
    expect(result.current.state.isSimulationStale).toBe(false);

    // 1. Editing manual allocation quantities marks simulation stale immediately
    act(() => {
      result.current.actions.setOperatorAllocationDraft(
        paired!.allocations.map((a, idx) =>
          idx === 0 ? { ...a, quantity_kg: a.quantity_kg + 100 } : a
        )
      );
    });
    expect(result.current.state.isSimulationStale).toBe(true);

    // Restoring exact simulated allocations clears staleness
    act(() => {
      result.current.actions.setOperatorAllocationDraft(paired!.allocations);
    });
    expect(result.current.state.isSimulationStale).toBe(false);

    // 2. Editing planning draft marks simulation stale immediately
    act(() => {
      result.current.actions.updateRequestDraft((prev) => ({
        ...prev,
        available_stock_kg: prev.available_stock_kg + 500,
      }));
    });
    expect(result.current.state.isSimulationStale).toBe(true);

    // 3. Reset-to-seed keeps simulation stale because seed != simulated snapshot
    act(() => {
      result.current.actions.resetDraftToSeed();
    });
    expect(result.current.state.isSimulationStale).toBe(true);

    // Re-verify fresh, then switch fixture -> marks stale
    act(() => {
      paired = result.current.actions.loadMatchedSimulateFixtureDraft();
    });
    await act(async () => {
      await result.current.actions.runSimulateOperator(
        paired!.allocations,
        paired!.request
      );
    });
    expect(result.current.state.isSimulationStale).toBe(false);

    act(() => {
      result.current.actions.loadMatchedFixtureDraft("minimal_optimal");
    });
    expect(result.current.state.isSimulationStale).toBe(true);
  });

  it("marks an arriving simulation stale if inputs or allocations change mid-flight", async () => {
    setMockPreset("slow_1500ms");
    const mockClient = new WinterVaultApiClient({ useMock: true });

    const { result } = renderHook(() => useWorkspace(), {
      wrapper: ({ children }) => (
        <WorkspaceProvider apiClient={mockClient}>{children}</WorkspaceProvider>
      ),
    });

    await waitFor(() => {
      expect(result.current.state.requestDraft).not.toBeNull();
    });

    let paired: ReturnType<
      typeof result.current.actions.loadMatchedSimulateFixtureDraft
    > = null;
    act(() => {
      paired = result.current.actions.loadMatchedSimulateFixtureDraft();
    });

    // Launch slow simulation without awaiting completion yet
    let simPromise: Promise<void>;
    act(() => {
      simPromise = result.current.actions.runSimulateOperator(
        paired!.allocations,
        paired!.request
      );
    });

    expect(result.current.state.pendingAction).toBe("simulating");

    // Edit manual allocations mid-flight
    act(() => {
      result.current.actions.setOperatorAllocationDraft(
        paired!.allocations.map((a, idx) =>
          idx === 0 ? { ...a, quantity_kg: a.quantity_kg + 250 } : a
        )
      );
    });

    await act(async () => {
      await simPromise!;
    });

    // Arriving response is legitimately stored, but MUST be marked stale immediately
    expect(result.current.state.simulatedOperatorPlan).not.toBeNull();
    expect(result.current.state.isSimulationStale).toBe(true);
  });

  it("surfaces inline error and preserves stale previous simulation when a subsequent simulation fails", async () => {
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

    let paired: ReturnType<
      typeof result.current.actions.loadMatchedSimulateFixtureDraft
    > = null;
    act(() => {
      paired = result.current.actions.loadMatchedSimulateFixtureDraft();
    });

    await act(async () => {
      await result.current.actions.runSimulateOperator(
        paired!.allocations,
        paired!.request
      );
    });
    expect(result.current.state.isSimulationStale).toBe(false);

    // Edit allocations and trigger a subsequent failing simulation (503 SOLVER_TIMEOUT)
    const editedAllocations = paired!.allocations.map((a, idx) =>
      idx === 0 ? { ...a, quantity_kg: a.quantity_kg + 100 } : a
    );
    setMockPreset("simulate_timeout");

    await act(async () => {
      await result.current.actions.runSimulateOperator(editedAllocations);
    });

    expect(result.current.state.lastSimulateError?.code).toBe("SOLVER_TIMEOUT");
    // Prior plan preserved, unmistakably marked stale against edited allocations
    expect(result.current.state.simulatedOperatorPlan).not.toBeNull();
    expect(result.current.state.isSimulationStale).toBe(true);
  });

  it("persists manual operator allocations across tab navigation and shows unmistakable stale & unverified baseline UI labels", async () => {
    setMockPreset("rep_with_operator");
    const mockClient = new WinterVaultApiClient({ useMock: true });
    render(<App apiClient={mockClient} />);

    await screen.findByText(/42,000 kg/i);

    // Navigate to Scenario Builder
    fireEvent.click(
      screen.getAllByRole("button", { name: /^Scenario Builder$/i })[0]
    );

    // Load & preview matched simulate fixture -> shows verified pair badge
    fireEvent.click(
      await screen.findByRole("button", {
        name: /Load & preview matched simulate fixture/i,
      })
    );
    expect(
      await screen.findByText(/Verified WP03 simulate fixture pair/i)
    ).toBeInTheDocument();

    // Edit an allocation input -> immediately flips to unmistakable Stale simulation preview
    const firstInput = screen.getByLabelText(/Operator allocation kg for Karsha/i);
    fireEvent.change(firstInput, { target: { value: "3500" } });
    expect(
      await screen.findByText(/Stale simulation preview \(inputs changed\)/i)
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/Verified WP03 simulate fixture pair/i)
    ).not.toBeInTheDocument();

    // Navigate away to Overview and back -> manual allocation value 3500 AND stale banner persist
    fireEvent.click(screen.getAllByRole("button", { name: /^Overview$/i })[0]);
    fireEvent.click(
      screen.getAllByRole("button", { name: /^Scenario Builder$/i })[0]
    );
    expect(
      await screen.findByLabelText(/Operator allocation kg for Karsha/i)
    ).toHaveValue(3500);
    expect(
      screen.getByText(/Stale simulation preview \(inputs changed\)/i)
    ).toBeInTheDocument();

    // Attaching manual baseline shows unverified label, never implying verified feasibility
    fireEvent.click(screen.getByRole("button", { name: /Attach as Baseline/i }));
    expect(
      await screen.findByText(/^Attached \(Unverified\)$/i)
    ).toBeInTheDocument();
  });
});
