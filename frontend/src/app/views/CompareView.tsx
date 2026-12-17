import type { Plan } from "@contracts/ts/index";
import { useWorkspace } from "@/app/state/WorkspaceContext";
import { formatKg, formatPct } from "@/app/state/workspaceUtils";
import { StatusIndicator } from "@/app/components/StatusIndicator";

const STRATEGY_LABELS: Record<Plan["strategy"], string> = {
  optimized: "Optimized (HiGHS LP)",
  operator: "Operator baseline",
  population: "Population proportional",
  equal: "Equal split",
  gap: "Forecast gap water-fill",
};

export function CompareView() {
  const { state, actions } = useWorkspace();
  const { activeResult, lastSolvedRequest, isResultStale } = state;

  if (
    !activeResult ||
    activeResult.status !== "optimal" ||
    !activeResult.plan ||
    !lastSolvedRequest
  ) {
    return (
      <div className="space-y-4">
        <h1
          id="main-content"
          tabIndex={-1}
          className="text-display font-bold text-ink"
        >
          Strategy comparison
        </h1>
        <div className="wv-panel rounded-lg border border-line bg-surface p-6 space-y-3">
          <p className="text-body text-ink-secondary">
            {activeResult && activeResult.status !== "optimal"
              ? `Comparison is disabled because the latest run status is '${activeResult.status}'.`
              : "Run optimization first to compare the deterministic HiGHS plan against conventional baseline strategies under identical resources."}
          </p>
          <button
            type="button"
            onClick={() => actions.setActiveTab("optimize")}
            className="wv-transition inline-flex min-h-[38px] items-center rounded-md bg-accent-lime px-4 py-2 text-compact font-semibold text-accent-ink hover:bg-accent-lime-hover"
          >
            Go to Optimize
          </button>
        </div>
      </div>
    );
  }

  const optimizedPlan = activeResult.plan;
  const allPlans: Plan[] = [optimizedPlan, ...activeResult.baselines];
  const dispatchBudget = Math.min(
    lastSolvedRequest.available_stock_kg,
    lastSolvedRequest.dispatch_capacity_kg
  );
  const targetAlpha = lastSolvedRequest.minimum_coverage_target;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 border-b border-line pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="max-w-[65ch] space-y-1.5">
          <h1
            id="main-content"
            tabIndex={-1}
            className="text-display font-bold text-ink"
          >
            Strategy comparison
          </h1>
          <p className="text-body text-ink-secondary">
            Comparing backend-verified metrics from run{" "}
            <span className="font-medium text-ink tabular-nums">
              {activeResult.run_id}
            </span>{" "}
            against identical physical constraints and scenarios (target floor{" "}
            <span className="tabular-nums">{formatPct(targetAlpha, 0)}</span>).
          </p>
        </div>
        <StatusIndicator
          tone={isResultStale ? "warn" : "ok"}
          label={isResultStale ? "Stale comparison" : "Verified metrics"}
        />
      </div>

      {actions.isMockMode && (
        <p className="rounded-md border border-[#7DD3FC] bg-[#F0F9FF] px-4 py-2.5 text-compact text-[#0C4A6E]">
          Development mock mode: metrics below are loaded directly from{" "}
          <code>contracts/fixtures/</code> without client-side recalculation.
          Interactive Recharts comparison charts mount in WP09.
        </p>
      )}

      <div
        tabIndex={0}
        role="region"
        aria-labelledby="compare-strategies-caption"
        className="table-wrapper"
      >
        <table>
          <caption id="compare-strategies-caption" className="visually-hidden">
            Comparison of optimized allocation plan against baseline allocation
            strategies on weighted unmet demand, worst-scenario unmet demand,
            minimum coverage ratio, and unused dispatch budget
          </caption>
          <thead>
            <tr>
              <th scope="col">Strategy</th>
              <th scope="col" className="text-right">
                Weighted unmet
              </th>
              <th scope="col" className="text-right">
                Worst unmet
              </th>
              <th scope="col" className="text-right">
                Min coverage
              </th>
              <th scope="col">Fairness floor</th>
              <th scope="col" className="text-right">
                Allocated
              </th>
              <th scope="col" className="text-right">
                Unused budget
              </th>
              <th scope="col" className="text-right">
                vs baseline
              </th>
            </tr>
          </thead>
          <tbody>
            {allPlans.map((plan) => {
              const totalAllocated = plan.allocations.reduce(
                (sum, a) => sum + a.quantity_kg,
                0
              );
              const unusedBudget = Math.max(0, dispatchBudget - totalAllocated);
              const meetsTarget =
                plan.minimum_coverage_ratio !== null &&
                plan.minimum_coverage_ratio + 1e-8 >= targetAlpha;

              // Never divide by zero when baseline weighted_unmet_kg == 0
              let reductionLabel = "Reference";
              if (plan.strategy !== "optimized") {
                if (plan.weighted_unmet_kg <= 0) {
                  reductionLabel = "Omitted (0 kg baseline)";
                } else {
                  const pct =
                    ((plan.weighted_unmet_kg -
                      optimizedPlan.weighted_unmet_kg) /
                      plan.weighted_unmet_kg) *
                    100;
                  reductionLabel = `${pct >= 0 ? "-" : "+"}${Math.abs(pct).toFixed(1)}%`;
                }
              }

              return (
                <tr
                  key={plan.strategy}
                  className={
                    plan.strategy === "optimized" ? "bg-[#F1F9ED]" : ""
                  }
                >
                  <th scope="row">{STRATEGY_LABELS[plan.strategy]}</th>
                  <td className="text-right font-semibold text-ink tabular-nums">
                    {formatKg(plan.weighted_unmet_kg)}
                  </td>
                  <td className="text-right tabular-nums">
                    {formatKg(plan.worst_unmet_kg)}
                  </td>
                  <td className="text-right tabular-nums">
                    {formatPct(plan.minimum_coverage_ratio)}
                  </td>
                  <td>
                    <StatusIndicator
                      tone={meetsTarget ? "ok" : "warn"}
                      label={meetsTarget ? "Meets floor" : "Below floor"}
                      compact
                    />
                  </td>
                  <td className="text-right tabular-nums">
                    {formatKg(totalAllocated)}
                  </td>
                  <td className="text-right tabular-nums">
                    {formatKg(unusedBudget)}
                  </td>
                  <td className="text-right tabular-nums">{reductionLabel}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <p className="text-compact text-ink-muted">
        Note: Baseline strategies respect identical physical limits and undergo
        L1 projection when needed, but do not enforce the optimizer&apos;s hard
        minimum coverage floor. Percentage reduction is omitted whenever
        baseline weighted unmet demand is 0 kg.
      </p>
    </div>
  );
}
