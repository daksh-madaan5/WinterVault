import { useMemo, useState } from "react";
import { ArrowRight, RotateCcw } from "lucide-react";
import { useWorkspace } from "@/app/state/WorkspaceContext";
import { formatKg, formatPct } from "@/app/state/workspaceUtils";
import {
  validateOptimizationRequestClient,
  WEIGHT_SUM_TOLERANCE,
} from "@/services/validation";
import { StatusIndicator } from "@/app/components/StatusIndicator";
import { ZanskarSchematicPreview } from "@/app/components/ZanskarSchematicPreview";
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
    selectedNodeId,
    selectedRoadId,
  } = state;

  const [focusedScenarioId, setFocusedScenarioId] = useState<string | null>(
    null
  );

  const validation = useMemo(
    () => (requestDraft ? validateOptimizationRequestClient(requestDraft) : null),
    [requestDraft]
  );

  if (!requestDraft || !networkSeed) {
    return (
      <section
        data-route-view="scenarios"
        className="flex flex-col items-start gap-md rounded-md border border-border bg-surface p-xl"
      >
        <h1
          id="main-content"
          tabIndex={-1}
          className="font-display text-page-title-mobile text-ink sm:text-page-title-tablet desktop:text-page-title"
        >
          SCENARIO BUILDER
        </h1>
        <p className="font-body text-body-md text-body">
          Waiting for network seed before editing planning assumptions.
        </p>
      </section>
    );
  }

  const weightSum = validation?.weightSum ?? 0;
  const weightSumValid = Math.abs(weightSum - 1.0) <= WEIGHT_SUM_TOLERANCE;
  const effectiveBudgetKg = Math.min(
    requestDraft.available_stock_kg,
    requestDraft.dispatch_capacity_kg
  );
  const activeScenarioId =
    requestDraft.scenarios.find((s) => s.id === focusedScenarioId)?.id ??
    requestDraft.scenarios[0]?.id ??
    null;

  return (
    <div data-route-view="scenarios" className="flex flex-col gap-lg">
      {/* 1. Page Header Row — Single Authoritative Primary CTA */}
      <div className="flex flex-wrap items-end justify-between gap-md border-b border-border pb-md">
        <div className="max-w-[72ch]">
          <h1
            id="main-content"
            tabIndex={-1}
            className="font-display text-page-title-mobile text-ink sm:text-page-title-tablet desktop:text-page-title"
          >
            SCENARIO BUILDER
          </h1>
          <p className="mt-1 font-body text-body-md text-body">
            Configure depot stock, pre-dispatch road availability, community
            demand, operator-weighted winter isolation scenarios, and an
            optional manual operator baseline.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-xs">
          <button
            type="button"
            onClick={actions.resetDraftToSeed}
            className="wv-transition inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-border-strong bg-surface px-md py-2 font-ui text-ui font-medium text-ink hover:bg-surface-soft"
          >
            <RotateCcw aria-hidden="true" className="h-4 w-4" />
            <span>Reset to seed</span>
          </button>

          <button
            type="button"
            onClick={() => actions.setActiveTab("optimize")}
            className="wv-transition inline-flex min-h-[44px] items-center gap-xs rounded-md border border-ink/20 bg-action px-md py-2 font-ui text-ui font-semibold text-on-action hover:bg-action-hover"
          >
            <span>Review &amp; Optimize</span>
            <ArrowRight aria-hidden="true" className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* 2. Compact Live Constraint & Readiness Summary Strip */}
      <section
        aria-label="Draft constraint summary"
        className="flex flex-wrap items-center justify-between gap-sm rounded-md border border-border bg-surface px-md py-sm font-mono text-[12px] leading-snug tabular-nums"
      >
        <div className="flex flex-wrap items-center gap-x-md gap-y-xs text-body">
          <span>
            Scenarios:{" "}
            <strong className={weightSumValid ? "text-ink" : "text-error"}>
              {requestDraft.scenarios.length} ({(weightSum * 100).toFixed(1)}%)
            </strong>
          </span>
          <span>
            Dispatch Budget:{" "}
            <strong className="text-ink">
              {formatKg(effectiveBudgetKg, 0)}
            </strong>
          </span>
          <span>
            Fairness Floor:{" "}
            <strong className="text-ink">
              {formatPct(requestDraft.minimum_coverage_target, 0)}
            </strong>
          </span>
          <span>
            Horizon:{" "}
            <strong className="text-ink">
              {requestDraft.planning_horizon_days}d
            </strong>
          </span>
          <span>
            Payload:{" "}
            <strong className="text-ink">
              {((validation?.payloadBytes ?? 0) / 1024).toFixed(2)} / 128 KiB
            </strong>
          </span>
        </div>

        <span
          className={`font-mono text-technical font-medium ${
            validation?.valid ? "text-success" : "text-error"
          }`}
        >
          {validation?.valid
            ? "Schema 0.1 · 0 errors"
            : `Schema 0.1 · ${validation?.errors.length ?? 0} error(s)`}
        </span>
      </section>

      {/* 3. Weighted Isolation Scenarios Matrix & Editor */}
      <ScenarioStudio
        draft={requestDraft}
        weightSum={weightSum}
        selectedScenarioId={activeScenarioId}
        onSelectScenario={setFocusedScenarioId}
        onUpdateDraft={actions.updateRequestDraft}
      />

      {/* 4. Main 8/4 Physical Parameters, Validation, Synchronized Corridor Preview & Operator Sandbox */}
      <div className="grid grid-cols-1 items-start gap-lg desktop:grid-cols-12">
        <ParameterTabs
          seed={networkSeed}
          draft={requestDraft}
          onUpdateDraft={actions.updateRequestDraft}
        />

        <aside className="flex flex-col gap-md desktop:col-span-4">
          {/* Canonical Draft Validation Panel */}
          <article className="flex flex-col gap-sm rounded-md border border-border bg-surface p-lg">
            <div className="flex items-center justify-between gap-xs">
              <h2 className="font-ui text-title text-ink">
                Draft Validation (Schema 0.1)
              </h2>
              <StatusIndicator
                tone={validation?.valid ? "ok" : "danger"}
                label={validation?.valid ? "Ready to Solve" : "Needs Fix"}
                compact
              />
            </div>

            {validation?.valid ? (
              <ul className="space-y-1.5 font-body text-caption text-body">
                <li>
                  • Weights sum to{" "}
                  <span className="font-mono text-ink">1.0000</span> across{" "}
                  {requestDraft.scenarios.length}{" "}
                  {requestDraft.scenarios.length === 1
                    ? "scenario"
                    : "scenarios"}
                </li>
                <li>
                  • All isolation durations ≤{" "}
                  <span className="font-mono text-ink">
                    {requestDraft.planning_horizon_days}
                  </span>
                  -day horizon
                </li>
                <li>
                  • Draft validity only — physical network feasibility is
                  confirmed by the HiGHS solver
                </li>
              </ul>
            ) : (
              <ul
                role="alert"
                className="space-y-1 rounded-sm border border-error/35 border-l-[3px] border-l-error bg-error-soft p-sm font-body text-caption text-error"
              >
                {validation?.errors.slice(0, 6).map((e, i) => (
                  <li key={`${e.path}-${i}`}>
                    <code className="font-mono font-medium">{e.path}</code>:{" "}
                    {e.reason}
                  </li>
                ))}
              </ul>
            )}
          </article>

          {/* Synchronized Lightweight Schematic Corridor Preview (Zero Duplicate WebGL Context) */}
          <details className="rounded-md border border-border bg-surface p-md">
            <summary className="cursor-pointer font-ui text-ui font-semibold text-ink">
              Synchronized Corridor &amp; Reachability Preview
            </summary>
            <p className="mt-1 font-body text-caption text-muted">
              Reflects live pre-dispatch road availability and the selected
              scenario&apos;s contextual post-dispatch closures.
            </p>
            <div className="mt-sm overflow-hidden rounded-sm border border-border">
              <ZanskarSchematicPreview
                compact
                seed={networkSeed}
                draft={requestDraft}
                selectedNodeId={selectedNodeId}
                selectedRoadId={selectedRoadId}
                activeFlows={[]}
                contextScenarioId={activeScenarioId}
                onSelectNode={actions.selectNode}
                onSelectRoad={actions.selectRoad}
              />
            </div>
          </details>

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
