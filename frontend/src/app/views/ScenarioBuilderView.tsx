import { useMemo } from "react";
import { useWorkspace } from "@/app/state/WorkspaceContext";
import { validateOptimizationRequestClient } from "@/services/validation";
import { StatusIndicator } from "@/app/components/StatusIndicator";
import { ScenarioStudio } from "@/features/scenarios/ScenarioStudio";
import { ParameterTabs } from "@/features/scenarios/ParameterTabs";
import { OperatorSandbox } from "@/features/scenarios/OperatorSandbox";

export function ScenarioBuilderView() {
  const { state, actions } = useWorkspace();
  const {
    networkSeed,
    requestDraft,
    operatorAllocationDraft,
    simulatedOperatorPlan,
    simulatedOperatorConsistency,
    isSimulationStale,
    lastSimulatedAllocations,
    lastSimulateError,
    lastSimulateErrorRequestId,
    pendingAction,
  } = state;

  const validation = useMemo(
    () => (requestDraft ? validateOptimizationRequestClient(requestDraft) : null),
    [requestDraft]
  );

  if (!requestDraft || !networkSeed) {
    return (
      <section
        data-route-view="scenarios"
        className="rounded-canvas bg-light-surface-container-lowest p-gutter-xl shadow-sm"
      >
        <h1
          id="main-content"
          tabIndex={-1}
          className="font-display text-headline-lg text-dark-green-ink"
        >
          Scenario and assumption editor
        </h1>
        <p className="mt-2 font-body text-body-md text-light-on-surface-variant">
          Waiting for network seed before editing planning assumptions.
        </p>
      </section>
    );
  }

  return (
    <div data-route-view="scenarios" className="flex flex-col gap-gutter-md">
      {/* 1. Deep-Forest Weighted Scenario Studio (Add, Remove, Rename, Weights, Per-Community Days, Post-Dispatch Context) */}
      <ScenarioStudio
        draft={requestDraft}
        weightSum={validation?.weightSum ?? 0}
        onUpdateDraft={actions.updateRequestDraft}
        onResetToSeed={actions.resetDraftToSeed}
      />

      {/* 2. Main 8/4 Parameter & Validation Studio */}
      <div className="grid grid-cols-1 items-stretch gap-gutter-md lg:grid-cols-12">
        <ParameterTabs
          seed={networkSeed}
          draft={requestDraft}
          onUpdateDraft={actions.updateRequestDraft}
        />

        <aside className="flex flex-col gap-gutter-md lg:col-span-4">
          {/* Canonical Draft Validation Panel (Distinguishes Draft Validity vs Solver Feasibility) */}
          <article className="flex flex-col gap-gutter-sm rounded-panel bg-light-surface-container-lowest p-gutter-lg shadow-sm">
            <div className="flex items-center justify-between">
              <span className="font-label text-label-sm text-light-on-surface-variant">
                Draft Validation (Schema 0.1)
              </span>
              <StatusIndicator
                tone={validation?.valid ? "ok" : "danger"}
                label={validation?.valid ? "Ready to Solve" : "Needs Fix"}
                compact
              />
            </div>

            <h2 className="font-display text-headline-md text-dark-green-ink">
              {validation?.valid
                ? "Schema & Rules Consistent"
                : `${validation?.errors.length ?? 0} Validation Issue(s)`}
            </h2>

            {validation?.valid ? (
              <ul className="space-y-1 font-body text-body-sm text-light-on-surface-variant">
                <li>
                  • Weights sum to 1.0000 across {requestDraft.scenarios.length}{" "}
                  {requestDraft.scenarios.length === 1
                    ? "scenario"
                    : "scenarios"}
                </li>
                <li>
                  • All isolation durations ≤{" "}
                  {requestDraft.planning_horizon_days}-day horizon
                </li>
                <li>
                  • Payload{" "}
                  {((validation?.payloadBytes ?? 0) / 1024).toFixed(2)} / 128
                  KiB
                </li>
                <li>
                  • Draft validity only — mathematical network feasibility is
                  confirmed by the HiGHS solver
                </li>
              </ul>
            ) : (
              <ul
                role="alert"
                className="space-y-1 rounded-secondary bg-light-error-container p-gutter-sm font-body text-body-sm text-light-on-error-container"
              >
                {validation?.errors.slice(0, 6).map((e, i) => (
                  <li key={`${e.path}-${i}`}>
                    <code className="font-mono">{e.path}</code>: {e.reason}
                  </li>
                ))}
              </ul>
            )}
          </article>

          {/* Manual Operator Allocation & POST /v1/simulate Sandbox */}
          <OperatorSandbox
            draft={requestDraft}
            allocationsDraft={operatorAllocationDraft}
            isSimulating={pendingAction === "simulating"}
            simulatedPlan={simulatedOperatorPlan}
            simulatedConsistency={simulatedOperatorConsistency}
            isSimulationStale={isSimulationStale}
            lastSimulatedAllocations={lastSimulatedAllocations}
            lastSimulateError={lastSimulateError}
            lastSimulateErrorRequestId={lastSimulateErrorRequestId}
            isMockMode={actions.isMockMode}
            onChangeAllocations={actions.setOperatorAllocationDraft}
            onSimulate={actions.runSimulateOperator}
            onAttachBaseline={(allocations) =>
              actions.updateRequestDraft((prev) => ({
                ...prev,
                baseline_allocations: allocations,
              }))
            }
            onLoadAndPreviewMatchedFixture={() => {
              const paired = actions.loadMatchedSimulateFixtureDraft();
              if (paired) {
                void actions.runSimulateOperator(
                  paired.allocations,
                  paired.request
                );
              }
            }}
          />
        </aside>
      </div>
    </div>
  );
}
