import { useEffect, useMemo, useState } from "react";
import { Check, Play, Trash2 } from "lucide-react";
import type {
  Allocation,
  OptimizationRequest,
  Plan,
} from "@contracts/ts/index";
import type { ResultConsistencyReport } from "@/services/resultConsistency";
import { formatKg, formatPct } from "@/app/state/workspaceUtils";
import { validateOperatorAllocationsClient } from "@/services/validation";
import { StatusIndicator } from "@/app/components/StatusIndicator";

export interface OperatorSandboxProps {
  draft: OptimizationRequest;
  isSimulating: boolean;
  simulatedPlan: Plan | null;
  simulatedConsistency: ResultConsistencyReport | null;
  isMockMode: boolean;
  onSimulate: (
    allocations: Allocation[],
    overrideRequest?: OptimizationRequest
  ) => Promise<void>;
  onAttachBaseline: (allocations: Allocation[] | null) => void;
  onLoadAndPreviewMatchedFixture: () => void;
}

export function OperatorSandbox({
  draft,
  isSimulating,
  simulatedPlan,
  simulatedConsistency,
  isMockMode,
  onSimulate,
  onAttachBaseline,
  onLoadAndPreviewMatchedFixture,
}: OperatorSandboxProps) {
  const communityKey = draft.communities.map((c) => c.id).join(",");

  const [amountsByCommunity, setAmountsByCommunity] = useState<
    Record<string, number>
  >(() => {
    const map: Record<string, number> = {};
    for (const c of draft.communities) {
      const existing = draft.baseline_allocations?.find(
        (a) => a.community_id === c.id
      );
      map[c.id] = existing?.quantity_kg ?? 0;
    }
    return map;
  });

  // Synchronize input map when community set or attached baseline changes externally
  useEffect(() => {
    setAmountsByCommunity((prev) => {
      const next: Record<string, number> = {};
      for (const c of draft.communities) {
        const fromBaseline = draft.baseline_allocations?.find(
          (a) => a.community_id === c.id
        );
        if (fromBaseline !== undefined) {
          next[c.id] = fromBaseline.quantity_kg;
        } else if (c.id in prev) {
          next[c.id] = prev[c.id];
        } else {
          next[c.id] = 0;
        }
      }
      return next;
    });
  }, [communityKey, draft.baseline_allocations]);

  const allocations: Allocation[] = useMemo(
    () =>
      draft.communities.map((c) => ({
        community_id: c.id,
        quantity_kg: amountsByCommunity[c.id] ?? 0,
      })),
    [draft.communities, amountsByCommunity]
  );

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

  function handleFillEqualSplit() {
    if (draft.communities.length === 0) return;
    const perComm = Math.floor(effectiveBudgetKg / draft.communities.length);
    const next: Record<string, number> = {};
    for (const c of draft.communities) {
      const headroom = Math.max(0, c.storage_capacity_kg - c.current_stock_kg);
      next[c.id] = Math.min(perComm, headroom);
    }
    setAmountsByCommunity(next);
  }

  function handleZeroAll() {
    const next: Record<string, number> = {};
    for (const c of draft.communities) {
      next[c.id] = 0;
    }
    setAmountsByCommunity(next);
  }

  function handleAmountChange(communityId: string, rawValue: string) {
    const parsed = Number(rawValue);
    if (!Number.isFinite(parsed)) return;
    setAmountsByCommunity((prev) => ({
      ...prev,
      [communityId]: parsed,
    }));
  }

  return (
    <article className="flex flex-1 flex-col justify-between gap-gutter-sm rounded-panel bg-light-surface-container-low p-gutter-lg">
      <div className="space-y-2">
        <div className="flex items-start justify-between gap-2">
          <div>
            <span className="font-label text-label-sm text-light-on-surface-variant">
              Optional Operator Baseline (POST /v1/simulate)
            </span>
            <h2 className="font-headline text-headline-sm text-dark-green-ink">
              Manual Operator Allocation
            </h2>
          </div>
          {hasBaselineAttached && (
            <StatusIndicator tone="ok" label="Attached" compact />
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
            const val = amountsByCommunity[c.id] ?? 0;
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
          Network flow feasibility is evaluated authoritatively by the backend
          solver via <code>POST /v1/simulate</code> — never guessed locally.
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
            <button
              type="button"
              onClick={() => onAttachBaseline(null)}
              className="wv-transition inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-light-surface-container-lowest px-3 py-1.5 font-label text-label-sm text-light-error shadow-sm hover:bg-light-error-container"
            >
              <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
              <span>Clear Baseline</span>
            </button>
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

        {/* Authoritative Simulation Outcome (Mismatch-Protected) */}
        {simulatedPlan && simulatedConsistency && (
          simulatedConsistency.compatible ? (
            <div className="space-y-2 pt-1">
              <StatusIndicator
                tone={
                  simulatedConsistency.mode === "verified_live" ? "ok" : "info"
                }
                label={
                  simulatedConsistency.mode === "verified_live"
                    ? "Verified live simulation"
                    : "Verified WP03 simulate fixture pair"
                }
                compact
              />
              <div className="space-y-1 rounded-secondary bg-light-surface-container-lowest p-3 font-label text-label-sm tabular-nums">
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
