import { useMemo } from "react";
import { AlertTriangle, Check, Play, Trash2 } from "lucide-react";
import type {
  Allocation,
  ApiError,
  OptimizationRequest,
  Plan,
} from "@contracts/ts/index";
import type { ResultConsistencyReport } from "@/services/resultConsistency";
import {
  areAllocationsEqual,
  formatKg,
  formatPct,
} from "@/app/state/workspaceUtils";
import { validateOperatorAllocationsClient } from "@/services/validation";
import { StatusIndicator } from "@/app/components/StatusIndicator";

export interface OperatorSandboxProps {
  draft: OptimizationRequest;
  allocationsDraft: Allocation[];
  isSimulating: boolean;
  simulatedPlan: Plan | null;
  simulatedConsistency: ResultConsistencyReport | null;
  isSimulationStale: boolean;
  lastSimulatedAllocations: Allocation[] | null;
  lastSimulateError: ApiError | null;
  lastSimulateErrorRequestId: string | null;
  isMockMode: boolean;
  onChangeAllocations: (allocations: Allocation[]) => void;
  onSimulate: (
    allocations: Allocation[],
    overrideRequest?: OptimizationRequest
  ) => Promise<void>;
  onAttachBaseline: (allocations: Allocation[] | null) => void;
  onLoadAndPreviewMatchedFixture: () => void;
}

export function OperatorSandbox({
  draft,
  allocationsDraft,
  isSimulating,
  simulatedPlan,
  simulatedConsistency,
  isSimulationStale,
  lastSimulatedAllocations,
  lastSimulateError,
  lastSimulateErrorRequestId,
  isMockMode,
  onChangeAllocations,
  onSimulate,
  onAttachBaseline,
  onLoadAndPreviewMatchedFixture,
}: OperatorSandboxProps) {
  const allocations: Allocation[] = useMemo(() => {
    const map = new Map(
      allocationsDraft.map((a) => [a.community_id, a.quantity_kg])
    );
    return draft.communities.map((c) => ({
      community_id: c.id,
      quantity_kg: map.get(c.id) ?? 0,
    }));
  }, [draft.communities, allocationsDraft]);

  const structuralErrors = useMemo(
    () =>
      validateOperatorAllocationsClient(
        draft.communities.map((c) => c.id),
        allocations
      ),
    [draft.communities, allocations]
  );

  const isStructurallyValid = structuralErrors.length === 0;
  const effectiveBudgetKg = Math.min(
    draft.available_stock_kg,
    draft.dispatch_capacity_kg
  );
  const totalProposedKg = allocations.reduce((s, a) => s + a.quantity_kg, 0);
  const exceedsBudget = totalProposedKg > effectiveBudgetKg;
  const hasBaselineAttached = draft.baseline_allocations !== null;
  const baselineMatchesInputs =
    hasBaselineAttached &&
    areAllocationsEqual(draft.baseline_allocations, allocations);

  const lastSimulatedTotalKg = useMemo(
    () =>
      lastSimulatedAllocations
        ? lastSimulatedAllocations.reduce((s, a) => s + a.quantity_kg, 0)
        : null,
    [lastSimulatedAllocations]
  );

  function handleFillEqualSplit() {
    if (draft.communities.length === 0) return;
    const perComm = Math.floor(effectiveBudgetKg / draft.communities.length);
    const next: Allocation[] = draft.communities.map((c) => {
      const headroom = Math.max(0, c.storage_capacity_kg - c.current_stock_kg);
      return {
        community_id: c.id,
        quantity_kg: Math.min(perComm, headroom),
      };
    });
    onChangeAllocations(next);
  }

  function handleZeroAll() {
    onChangeAllocations(
      draft.communities.map((c) => ({
        community_id: c.id,
        quantity_kg: 0,
      }))
    );
  }

  function handleAmountChange(communityId: string, rawValue: string) {
    const parsed = Number(rawValue);
    if (!Number.isFinite(parsed)) return;
    onChangeAllocations(
      allocations.map((a) =>
        a.community_id === communityId ? { ...a, quantity_kg: parsed } : a
      )
    );
  }

  return (
    <article className="flex flex-1 flex-col justify-between gap-md rounded-md border border-border bg-surface-soft p-lg">
      <div className="space-y-sm">
        <div className="flex flex-wrap items-start justify-between gap-xs">
          <div>
            <h2 className="font-ui text-title text-ink">
              Manual Allocation Sandbox
            </h2>
            <p className="font-body text-caption text-muted">
              Optional operator strategy previewed via physical evaluator
            </p>
          </div>
          {hasBaselineAttached && (
            <StatusIndicator
              tone={baselineMatchesInputs ? "info" : "warn"}
              label={
                baselineMatchesInputs
                  ? "Attached (Unverified)"
                  : "Attached (Modified)"
              }
              compact
            />
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-xs border-y border-border py-xs font-mono text-technical tabular-nums">
          <span className={exceedsBudget ? "font-semibold text-error" : "text-body"}>
            Total: <strong className="text-ink">{formatKg(totalProposedKg, 0)}</strong> /{" "}
            {formatKg(effectiveBudgetKg, 0)}
          </span>
          <div className="flex items-center gap-xs">
            <button
              type="button"
              onClick={handleFillEqualSplit}
              className="wv-transition min-h-[32px] rounded-sm border border-border-strong bg-surface px-sm py-1 font-ui text-caption font-medium text-ink hover:bg-action-soft"
            >
              Equal split
            </button>
            <button
              type="button"
              onClick={handleZeroAll}
              className="wv-transition min-h-[32px] rounded-sm border border-border-strong bg-surface px-sm py-1 font-ui text-caption font-medium text-muted hover:text-ink"
            >
              Zero
            </button>
          </div>
        </div>

        {/* Per-Community Manual Allocation Inputs */}
        <div className="flex flex-col gap-1.5">
          {draft.communities.map((c) => {
            const val =
              allocations.find((a) => a.community_id === c.id)?.quantity_kg ?? 0;
            const headroom = Math.max(
              0,
              c.storage_capacity_kg - c.current_stock_kg
            );
            const exceedsHeadroom = val > headroom;
            return (
              <label
                key={c.id}
                className={`flex min-h-[44px] items-center justify-between gap-xs rounded-sm border px-sm py-1 font-ui text-caption ${
                  exceedsHeadroom || val < 0
                    ? "border-error bg-error-soft text-error"
                    : "border-border bg-surface text-ink"
                }`}
              >
                <span className="truncate">
                  {c.name.split(" (")[0]}{" "}
                  <span className="font-mono text-technical text-muted">
                    (max {formatKg(headroom, 0)})
                  </span>
                </span>
                <input
                  aria-label={`Operator allocation kg for ${c.name}`}
                  type="number"
                  min={0}
                  step={100}
                  value={val}
                  aria-invalid={exceedsHeadroom || val < 0 || undefined}
                  onChange={(e) => handleAmountChange(c.id, e.target.value)}
                  className="min-h-[36px] w-24 rounded-xs border border-border-strong bg-canvas px-xs py-1 text-right font-mono text-ui text-ink tabular-nums"
                />
              </label>
            );
          })}
        </div>

        {!isStructurallyValid && (
          <ul
            role="alert"
            className="list-disc space-y-0.5 rounded-sm border border-error/35 bg-error-soft p-sm pl-6 font-body text-caption text-error"
          >
            {structuralErrors.map((e, i) => (
              <li key={`${e.path}-${i}`}>{e.reason}</li>
            ))}
          </ul>
        )}

        <p className="font-body text-caption text-muted">
          Attaching includes these quantities in the next optimization run as an
          unverified operator strategy. Physical routability and shortage
          metrics are confirmed only by the backend evaluator.
        </p>
      </div>

      {/* Actions */}
      <div className="flex flex-col gap-xs">
        <div className="flex flex-wrap gap-xs">
          <button
            type="button"
            disabled={isSimulating || !isStructurallyValid}
            onClick={() => void onSimulate(allocations)}
            className="wv-transition inline-flex min-h-[42px] items-center gap-1.5 rounded-md border border-deep-teal bg-deep-teal px-md py-2 font-ui text-ui font-medium text-on-rail hover:opacity-95 disabled:cursor-not-allowed disabled:bg-disabled disabled:text-on-disabled"
          >
            <Play aria-hidden="true" className="h-3.5 w-3.5" />
            <span>
              {isSimulating ? "Simulating…" : "Simulate Operator Plan"}
            </span>
          </button>

          {hasBaselineAttached ? (
            <>
              {!baselineMatchesInputs && (
                <button
                  type="button"
                  disabled={!isStructurallyValid}
                  onClick={() => onAttachBaseline(allocations)}
                  className="wv-transition inline-flex min-h-[42px] items-center gap-1.5 rounded-md border border-ink/20 bg-action px-sm py-2 font-ui text-ui font-semibold text-on-action hover:bg-action-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-on-disabled"
                >
                  <Check aria-hidden="true" className="h-3.5 w-3.5" />
                  <span>Update Baseline</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onAttachBaseline(null)}
                className="wv-transition inline-flex min-h-[42px] items-center gap-1.5 rounded-md border border-error/40 bg-error-soft px-sm py-2 font-ui text-ui font-medium text-error hover:bg-error hover:text-on-rail"
              >
                <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                <span>Clear Baseline</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={!isStructurallyValid}
              onClick={() => onAttachBaseline(allocations)}
              className="wv-transition inline-flex min-h-[42px] items-center gap-1.5 rounded-md border border-border-strong bg-surface px-sm py-2 font-ui text-ui font-medium text-ink hover:bg-action-soft disabled:cursor-not-allowed disabled:bg-disabled disabled:text-on-disabled"
            >
              <Check aria-hidden="true" className="h-3.5 w-3.5" />
              <span>Attach as Baseline</span>
            </button>
          )}
        </div>

        {isMockMode && !import.meta.env.PROD && (
          <button
            type="button"
            disabled={isSimulating}
            onClick={onLoadAndPreviewMatchedFixture}
            className="wv-transition inline-flex min-h-[40px] items-center justify-center rounded-md border border-dashed border-border-strong bg-surface px-sm py-1.5 font-ui text-caption font-medium text-ink hover:bg-action-soft"
          >
            Load &amp; preview matched simulate fixture
          </button>
        )}

        {/* Latest Simulation Failure Notice */}
        {lastSimulateError && (
          <div
            role="alert"
            className="space-y-1 rounded-sm border border-error/35 border-l-[3px] border-l-error bg-error-soft p-sm font-body text-caption text-error"
          >
            <p className="font-semibold">
              Latest simulation failed ({lastSimulateError.code})
            </p>
            <p className="text-ink">{lastSimulateError.message}</p>
            {lastSimulateErrorRequestId && (
              <p className="font-mono text-technical text-muted">
                Request ID: {lastSimulateErrorRequestId}
              </p>
            )}
          </div>
        )}

        {/* Authoritative Simulation Outcome */}
        {simulatedPlan &&
          simulatedConsistency &&
          (simulatedConsistency.compatible ? (
            <div className="space-y-xs pt-1">
              {isSimulationStale ? (
                <div
                  role="status"
                  className="flex items-start gap-xs rounded-sm border border-warning/35 border-l-[3px] border-l-warning bg-warning-soft p-sm font-body text-caption text-warning"
                >
                  <AlertTriangle
                    aria-hidden="true"
                    className="mt-0.5 h-4 w-4 shrink-0"
                  />
                  <div>
                    <p className="font-semibold">
                      Stale simulation preview (inputs changed)
                    </p>
                    <p className="text-body">
                      Earlier preview (
                      {lastSimulatedTotalKg !== null
                        ? formatKg(lastSimulatedTotalKg, 0)
                        : "prior draft"}
                      ) no longer matches your current draft or manual
                      allocations. Re-run Simulate Operator Plan to verify.
                    </p>
                  </div>
                </div>
              ) : (
                <StatusIndicator
                  tone={
                    simulatedConsistency.mode === "verified_live"
                      ? "ok"
                      : "info"
                  }
                  label={
                    simulatedConsistency.mode === "verified_live"
                      ? "Verified live simulation"
                      : "Verified WP03 simulate fixture pair"
                  }
                  compact
                />
              )}

              <div
                className={`space-y-1 rounded-sm border border-border bg-surface p-sm font-mono text-technical tabular-nums ${
                  isSimulationStale ? "opacity-75" : ""
                }`}
              >
                {isSimulationStale && (
                  <p className="font-ui text-caption font-semibold text-warning">
                    Previous snapshot metrics (stale)
                  </p>
                )}
                <div className="flex justify-between">
                  <span className="font-ui text-muted">Weighted unmet</span>
                  <strong className="text-ink">
                    {formatKg(simulatedPlan.weighted_unmet_kg)}
                  </strong>
                </div>
                <div className="flex justify-between">
                  <span className="font-ui text-muted">
                    Worst-scenario unmet
                  </span>
                  <strong className="text-ink">
                    {formatKg(simulatedPlan.worst_unmet_kg)}
                  </strong>
                </div>
                <div className="flex justify-between">
                  <span className="font-ui text-muted">Min coverage</span>
                  <strong className="text-deep-teal">
                    {formatPct(simulatedPlan.minimum_coverage_ratio)}
                  </strong>
                </div>
              </div>
            </div>
          ) : (
            <div
              role="status"
              className="space-y-1 rounded-sm border border-warning/35 border-l-[3px] border-l-warning bg-warning-soft p-sm font-body text-caption text-warning"
            >
              <p className="font-semibold">
                Illustrative simulation fixture only (does not match this draft)
              </p>
              <p className="text-body">
                Static simulate fixture metrics are withheld because the
                submitted request does not match{" "}
                <code className="font-mono">simulate_request_valid.json</code>.
              </p>
            </div>
          ))}
      </div>
    </article>
  );
}
