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
    <article className="flex flex-1 flex-col justify-between gap-gutter-sm rounded-panel bg-light-surface-container-low p-gutter-lg">
      <div className="space-y-2">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <span className="font-label text-label-sm text-light-on-surface-variant">
              Optional Operator Baseline (POST /v1/simulate)
            </span>
            <h2 className="font-headline text-headline-sm text-dark-green-ink">
              Manual Operator Allocation
            </h2>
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

        <div className="flex flex-wrap items-center justify-between gap-2 font-label text-label-sm tabular-nums">
          <span
            className={
              exceedsBudget
                ? "font-semibold text-light-error"
                : "text-light-on-surface-variant"
            }
          >
            Total: <strong>{formatKg(totalProposedKg, 0)}</strong> /{" "}
            {formatKg(effectiveBudgetKg, 0)} budget
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleFillEqualSplit}
              className="wv-transition rounded-full bg-light-surface-container-lowest px-2.5 py-0.5 text-dark-green-ink shadow-sm hover:bg-pale-lime/60"
            >
              Equal split
            </button>
            <button
              type="button"
              onClick={handleZeroAll}
              className="wv-transition rounded-full bg-light-surface-container-lowest px-2.5 py-0.5 text-light-on-surface-variant shadow-sm hover:text-dark-green-ink"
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
                className={`flex items-center justify-between gap-2 rounded-control px-2.5 py-1.5 font-label text-label-sm ${
                  exceedsHeadroom || val < 0
                    ? "bg-light-error-container text-light-on-error-container"
                    : "bg-light-surface-container-lowest text-dark-green-ink"
                }`}
              >
                <span className="truncate">
                  {c.name.split(" (")[0]}{" "}
                  <span className="font-normal text-light-on-surface-variant">
                    (max {formatKg(headroom, 0)})
                  </span>
                </span>
                <input
                  aria-label={`Operator allocation kg for ${c.name}`}
                  type="number"
                  min={0}
                  step={100}
                  value={val}
                  onChange={(e) => handleAmountChange(c.id, e.target.value)}
                  className="w-24 rounded-control border border-light-outline-variant bg-white px-2 py-0.5 text-right font-mono text-mono-sm text-dark-green-ink tabular-nums"
                />
              </label>
            );
          })}
        </div>

        {!isStructurallyValid && (
          <ul
            role="alert"
            className="list-disc space-y-0.5 rounded-secondary bg-light-error-container p-2.5 pl-6 font-body text-body-sm text-light-on-error-container"
          >
            {structuralErrors.map((e, i) => (
              <li key={`${e.path}-${i}`}>{e.reason}</li>
            ))}
          </ul>
        )}

        <p className="font-body text-[11px] text-light-on-surface-variant">
          Attaching a baseline includes these quantities in{" "}
          <code>baseline_allocations</code> as an unverified draft. Physical
          network feasibility is confirmed only by the backend via{" "}
          <code>POST /v1/simulate</code> or <code>POST /v1/optimize</code>.
        </p>
      </div>

      {/* Actions */}
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={isSimulating || !isStructurallyValid}
            onClick={() => void onSimulate(allocations)}
            className="wv-transition inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-deep-forest px-gutter-md py-1.5 font-label text-label-sm text-vibrant-lime hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Play aria-hidden="true" className="h-3.5 w-3.5" />
            <span>
              {isSimulating ? "Simulating..." : "Simulate Operator Plan"}
            </span>
          </button>

          {hasBaselineAttached ? (
            <>
              {!baselineMatchesInputs && (
                <button
                  type="button"
                  disabled={!isStructurallyValid}
                  onClick={() => onAttachBaseline(allocations)}
                  className="wv-transition inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-vibrant-lime px-3 py-1.5 font-label text-label-sm text-dark-green-ink hover:bg-pale-lime disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Check aria-hidden="true" className="h-3.5 w-3.5" />
                  <span>Update Baseline</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onAttachBaseline(null)}
                className="wv-transition inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-light-surface-container-lowest px-3 py-1.5 font-label text-label-sm text-light-error shadow-sm hover:bg-light-error-container"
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
              className="wv-transition inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-light-surface-container-lowest px-3 py-1.5 font-label text-label-sm text-dark-green-ink shadow-sm hover:bg-pale-lime/60 disabled:cursor-not-allowed disabled:opacity-50"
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
            className="wv-transition inline-flex min-h-[36px] items-center justify-center rounded-full bg-light-surface-container-lowest px-3.5 py-1.5 font-label text-label-sm text-dark-green-ink shadow-sm hover:bg-pale-lime/60"
          >
            Load &amp; preview matched simulate fixture
          </button>
        )}

        {/* Latest Simulation Failure Notice (never hidden behind an earlier success) */}
        {lastSimulateError && (
          <div
            role="alert"
            className="space-y-1 rounded-secondary bg-light-error-container p-3 font-body text-body-sm text-light-on-error-container"
          >
            <p className="font-semibold">
              Latest simulation failed ({lastSimulateError.code})
            </p>
            <p>{lastSimulateError.message}</p>
            {lastSimulateErrorRequestId && (
              <p className="font-mono text-[11px] opacity-80">
                Request ID: {lastSimulateErrorRequestId}
              </p>
            )}
          </div>
        )}

        {/* Authoritative Simulation Outcome (Mismatch- & Staleness-Protected) */}
        {simulatedPlan && simulatedConsistency && (
          simulatedConsistency.compatible ? (
            <div className="space-y-2 pt-1">
              {isSimulationStale ? (
                <div
                  role="status"
                  className="flex items-start gap-2 rounded-secondary bg-warn-bg p-2.5 font-body text-body-sm text-warn-ink"
                >
                  <AlertTriangle
                    aria-hidden="true"
                    className="mt-0.5 h-4 w-4 shrink-0"
                  />
                  <div>
                    <p className="font-semibold">
                      Stale simulation preview (inputs changed)
                    </p>
                    <p className="text-[11px]">
                      This earlier preview (
                      {lastSimulatedTotalKg !== null
                        ? formatKg(lastSimulatedTotalKg, 0)
                        : "prior draft"}
                      ) no longer matches your current planning draft or manual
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
                className={`space-y-1 rounded-secondary p-3 font-label text-label-sm tabular-nums ${
                  isSimulationStale
                    ? "bg-light-surface-container-lowest/70 opacity-80"
                    : "bg-light-surface-container-lowest"
                }`}
              >
                {isSimulationStale && (
                  <p className="font-label text-[11px] font-semibold uppercase tracking-wide text-warn-ink">
                    Previous snapshot metrics (stale)
                  </p>
                )}
                <div className="flex justify-between">
                  <span className="text-light-on-surface-variant">
                    Weighted unmet
                  </span>
                  <strong>{formatKg(simulatedPlan.weighted_unmet_kg)}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-light-on-surface-variant">
                    Worst-scenario unmet
                  </span>
                  <strong>{formatKg(simulatedPlan.worst_unmet_kg)}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-light-on-surface-variant">
                    Min coverage
                  </span>
                  <strong>
                    {formatPct(simulatedPlan.minimum_coverage_ratio)}
                  </strong>
                </div>
              </div>
            </div>
          ) : (
            <div
              role="status"
              className="space-y-1.5 rounded-secondary bg-warn-bg p-3 font-body text-body-sm text-warn-ink"
            >
              <p className="font-semibold">
                Illustrative simulation fixture only (does not match this draft)
              </p>
              <p>
                Static simulate fixture metrics are withheld because the
                submitted request does not match{" "}
                <code>simulate_request_valid.json</code>.
              </p>
            </div>
          )
        )}
      </div>
    </article>
  );
}
