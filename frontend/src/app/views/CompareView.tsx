import { useState } from "react";
import type { Plan } from "@contracts/ts/index";
import { useWorkspace } from "@/app/state/WorkspaceContext";
import { formatKg, formatPct } from "@/app/state/workspaceUtils";
import { getPairedOptimizeRequestForPreset } from "@/services/mockFixtures";
import { StatusIndicator } from "@/app/components/StatusIndicator";

const STRATEGY_LABELS: Record<Plan["strategy"], string> = {
  optimized: "WinterVault Optimized",
  operator: "Operator Baseline",
  population: "Population Proportional",
  equal: "Equal Share",
  gap: "Demand-Gap Heuristic",
};

const STRATEGY_BAR_COLORS: Record<Plan["strategy"], string> = {
  optimized: "bg-deep-forest",
  operator: "bg-vibrant-lime",
  gap: "bg-warn-amber",
  population: "bg-shortage-terra",
  equal: "bg-light-error",
};

export function CompareView() {
  const { state, actions } = useWorkspace();
  const {
    activeResult,
    activeResultConsistency,
    lastSolvedRequest,
    isResultStale,
  } = state;

  const [selectedScenarioFilter, setSelectedScenarioFilter] =
    useState<string>("min");

  const isConsistent = activeResultConsistency?.compatible === true;
  const canLoadMatchedPreset =
    actions.isMockMode &&
    !import.meta.env.PROD &&
    getPairedOptimizeRequestForPreset(actions.mockPreset) !== null;

  if (
    !activeResult ||
    activeResult.status !== "optimal" ||
    !activeResult.plan ||
    !lastSolvedRequest
  ) {
    return (
      <section className="flex flex-col items-start gap-gutter-md rounded-canvas bg-light-surface-container-lowest p-gutter-xl shadow-sm">
        <h1
          id="main-content"
          tabIndex={-1}
          className="font-display text-headline-lg text-dark-green-ink"
        >
          Strategy comparison
        </h1>
        <p className="max-w-[65ch] font-body text-body-md text-light-on-surface-variant">
          {activeResult && activeResult.status !== "optimal"
            ? `Comparison is disabled because the latest solver status is '${activeResult.status}'.`
            : "Run optimization first to compare the deterministic HiGHS plan against conventional baseline strategies under identical resources."}
        </p>
        <button
          type="button"
          onClick={() => actions.setActiveTab("optimize")}
          className="wv-transition inline-flex min-h-[40px] items-center rounded-full bg-vibrant-lime px-gutter-lg py-2 font-label text-label-lg text-dark-green-ink hover:bg-pale-lime"
        >
          Go to Optimize →
        </button>
      </section>
    );
  }

  if (!isConsistent) {
    return (
      <section
        role="status"
        className="flex flex-col gap-gutter-md rounded-canvas bg-warn-bg p-gutter-xl text-warn-ink"
      >
        <h1
          id="main-content"
          tabIndex={-1}
          className="font-display text-headline-lg text-warn-ink"
        >
          Verified strategy comparison locked for mismatched mock fixture
        </h1>
        <p className="max-w-[70ch] font-body text-body-md">
          Run <code>{activeResult.run_id}</code> is an illustrative static
          fixture that does not match your submitted request, so it is withheld
          from verified comparison.
        </p>
        {activeResultConsistency && activeResultConsistency.reasons.length > 0 && (
          <ul className="list-disc space-y-1 rounded-panel bg-white/75 p-gutter-md pl-8 font-body text-body-sm text-dark-green-ink">
            {activeResultConsistency.reasons.map((r, i) => (
              <li key={i}>{r}</li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap gap-gutter-sm">
          {canLoadMatchedPreset && (
            <button
              type="button"
              onClick={() => {
                actions.loadMatchedFixtureDraft();
                actions.setActiveTab("optimize");
              }}
              className="wv-transition inline-flex min-h-[40px] items-center rounded-full bg-deep-forest px-gutter-lg py-2 font-label text-label-md text-vibrant-lime hover:opacity-95"
            >
              Load matched paired fixture draft
            </button>
          )}
          <button
            type="button"
            onClick={() => actions.setActiveTab("optimize")}
            className="wv-transition inline-flex min-h-[40px] items-center rounded-full bg-white px-gutter-md py-2 font-label text-label-md text-warn-ink shadow-sm"
          >
            Return to Optimize
          </button>
        </div>
      </section>
    );
  }

  const optimizedPlan = activeResult.plan;
  const allPlans: Plan[] = [optimizedPlan, ...activeResult.baselines];
  const dispatchBudget = Math.min(
    lastSolvedRequest.available_stock_kg,
    lastSolvedRequest.dispatch_capacity_kg
  );
  const targetAlpha = lastSolvedRequest.minimum_coverage_target;
  const isFixturePair =
    activeResultConsistency?.mode === "verified_fixture_match";

  const maxWeightedUnmet = Math.max(
    ...allPlans.map((p) => p.weighted_unmet_kg),
    1
  );

  // Honest dynamic summary without assuming every baseline is worse on every metric
  const worstBaselineUnmet = Math.max(
    ...activeResult.baselines.map((b) => b.weighted_unmet_kg),
    optimizedPlan.weighted_unmet_kg
  );
  const summaryHeadline =
    optimizedPlan.weighted_unmet_kg === 0
      ? `Optimized plan achieves 0 kg weighted unmet demand while meeting the ${formatPct(targetAlpha, 0)} fairness floor.`
      : worstBaselineUnmet > optimizedPlan.weighted_unmet_kg
        ? `Optimized plan holds weighted unmet demand to ${formatKg(optimizedPlan.weighted_unmet_kg)} while enforcing the ${formatPct(targetAlpha, 0)} fairness floor.`
        : `Optimized plan achieves ${formatKg(optimizedPlan.weighted_unmet_kg)} weighted unmet demand while enforcing the ${formatPct(targetAlpha, 0)} fairness floor.`;

  function getCellCoverage(plan: Plan, communityId: string): number | null {
    if (selectedScenarioFilter === "min") {
      const ratios = plan.outcomes
        .map(
          (o) =>
            o.communities.find((c) => c.community_id === communityId)
              ?.coverage_ratio
        )
        .filter((r): r is number => typeof r === "number");
      return ratios.length > 0 ? Math.min(...ratios) : null;
    }
    const outcome = plan.outcomes.find(
      (o) => o.scenario_id === selectedScenarioFilter
    );
    return (
      outcome?.communities.find((c) => c.community_id === communityId)
        ?.coverage_ratio ?? null
    );
  }

  return (
    <div className="flex flex-col gap-gutter-md">
      {/* Adaptive Deep-Forest Analytical Summary Banner */}
      <section className="forest-scope flex flex-wrap items-center justify-between gap-gutter-md rounded-panel bg-deep-forest px-gutter-lg py-gutter-md text-white">
        <div className="max-w-[75ch]">
          <span className="font-label text-label-sm text-pale-lime">
            Analytical Summary · {formatKg(dispatchBudget, 0)} Dispatch Budget
            Fixed · {isFixturePair ? "Verified WP03 Fixture Pair" : "Live Solve"}
          </span>
          <h1
            id="main-content"
            tabIndex={-1}
            className="mt-0.5 font-display text-headline-md text-white sm:text-headline-lg"
          >
            {summaryHeadline}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-gutter-sm">
          <span className="rounded-full bg-vibrant-lime px-gutter-md py-1.5 font-label text-label-md font-semibold text-dark-green-ink tabular-nums">
            {formatPct(optimizedPlan.minimum_coverage_ratio)} Min Coverage
          </span>
          {isResultStale && (
            <StatusIndicator tone="warn" label="Stale snapshot" compact />
          )}
        </div>
      </section>

      {/* Dual Analytical Charts: 0-Based Weighted Unmet + Min Coverage Floor */}
      <div className="grid grid-cols-1 items-stretch gap-gutter-md lg:grid-cols-12">
        {/* Left 7 Columns: 0-Based Horizontal Shortage Comparison */}
        <section className="flex flex-col justify-between gap-gutter-md rounded-canvas bg-light-surface-container-lowest p-gutter-lg shadow-sm lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
            <div>
              <h2 className="font-display text-headline-md text-dark-green-ink">
                Weighted Unmet Demand by Strategy (kg)
              </h2>
              <span className="font-body text-body-sm text-light-on-surface-variant">
                Lower is better · 0-based linear scale (0 to{" "}
                {formatKg(maxWeightedUnmet, 0)})
              </span>
            </div>
            <span className="font-label text-label-sm text-light-on-surface-variant">
              {lastSolvedRequest.scenarios.length} weighted scenarios
            </span>
          </div>

          <div className="flex flex-col gap-gutter-sm tabular-nums">
            {allPlans.map((plan) => {
              const widthPct =
                maxWeightedUnmet > 0
                  ? Math.min(100, (plan.weighted_unmet_kg / maxWeightedUnmet) * 100)
                  : 0;
              const totalAllocated = plan.allocations.reduce(
                (sum, a) => sum + a.quantity_kg,
                0
              );
              const unusedBudget = Math.max(0, dispatchBudget - totalAllocated);

              return (
                <div key={plan.strategy} className="flex flex-col gap-1">
                  <div className="flex flex-wrap justify-between gap-2 font-label text-label-md">
                    <span
                      className={
                        plan.strategy === "optimized"
                          ? "font-bold text-deep-forest"
                          : "text-dark-green-ink"
                      }
                    >
                      {STRATEGY_LABELS[plan.strategy]}
                      {unusedBudget > 1 ? (
                        <span className="ml-1.5 font-normal text-light-on-surface-variant">
                          ({formatKg(unusedBudget, 0)} unused)
                        </span>
                      ) : null}
                    </span>
                    <span className="font-semibold text-dark-green-ink">
                      {formatKg(plan.weighted_unmet_kg)} (Worst:{" "}
                      {formatKg(plan.worst_unmet_kg)})
                    </span>
                  </div>
                  <div className="h-5 w-full overflow-hidden rounded-full bg-light-surface-container-low">
                    <div
                      className={`h-full rounded-full ${STRATEGY_BAR_COLORS[plan.strategy]}`}
                      style={{ width: `${widthPct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Right 5 Columns: Minimum Coverage Floor Compliance */}
        <section className="flex flex-col justify-between gap-gutter-md rounded-canvas bg-light-surface-container-lowest p-gutter-lg shadow-sm lg:col-span-5">
          <div>
            <h2 className="font-display text-headline-md text-dark-green-ink">
              Minimum Community Coverage (%)
            </h2>
            <span className="font-body text-body-sm text-light-on-surface-variant">
              Baselines obey identical physical limits without enforcing the
              hard fairness floor
            </span>
          </div>

          <div className="flex flex-col gap-gutter-sm pt-1 tabular-nums">
            <div className="flex items-center justify-between rounded-secondary bg-pale-lime/55 px-gutter-sm py-2 font-label text-label-sm text-dark-green-ink">
              <span>Hard Fairness Floor Target</span>
              <span className="font-bold">
                {formatPct(targetAlpha)} Required
              </span>
            </div>

            {allPlans.map((plan) => {
              const meetsFloor =
                plan.minimum_coverage_ratio !== null &&
                plan.minimum_coverage_ratio + 1e-8 >= targetAlpha;
              return (
                <div
                  key={plan.strategy}
                  className="flex items-center justify-between rounded-secondary bg-light-surface-container-low p-2.5"
                >
                  <span className="font-label text-label-md text-dark-green-ink">
                    {STRATEGY_LABELS[plan.strategy]}
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 font-mono text-mono-sm ${
                      meetsFloor
                        ? "bg-deep-forest text-vibrant-lime"
                        : "bg-warn-bg text-warn-ink"
                    }`}
                  >
                    {formatPct(plan.minimum_coverage_ratio)} ·{" "}
                    {meetsFloor ? "Pass" : "Below"}
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Community × Strategy Matrix with Scenario Drill-Down */}
      <section className="flex flex-col gap-gutter-md rounded-canvas bg-light-surface-container-lowest p-gutter-lg shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
          <div>
            <h2 className="font-display text-headline-md text-dark-green-ink">
              Community Coverage Matrix &amp; Scenario Drill-Down
            </h2>
            <span className="font-body text-body-sm text-light-on-surface-variant">
              Minimum coverage across all scenarios or individual scenario
              outcomes (from submitted snapshot {activeResult.run_id})
            </span>
          </div>

          <div
            className="flex flex-wrap items-center gap-1 rounded-full bg-light-surface-container-low p-1"
            role="tablist"
            aria-label="Scenario outcome filter"
          >
            <button
              type="button"
              role="tab"
              aria-selected={selectedScenarioFilter === "min"}
              onClick={() => setSelectedScenarioFilter("min")}
              className={`wv-transition rounded-full px-3 py-1 font-label text-label-sm ${
                selectedScenarioFilter === "min"
                  ? "bg-deep-forest text-vibrant-lime"
                  : "text-light-on-surface-variant hover:text-dark-green-ink"
              }`}
            >
              Min Across Scenarios
            </button>
            {lastSolvedRequest.scenarios.map((scen) => {
              const active = selectedScenarioFilter === scen.id;
              return (
                <button
                  key={scen.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSelectedScenarioFilter(scen.id)}
                  className={`wv-transition rounded-full px-3 py-1 font-label text-label-sm ${
                    active
                      ? "bg-deep-forest text-vibrant-lime"
                      : "text-light-on-surface-variant hover:text-dark-green-ink"
                  }`}
                >
                  {scen.label.split(" (")[0]} ({Math.round(scen.weight * 100)}%)
                </button>
              );
            })}
          </div>
        </div>

        <div
          tabIndex={0}
          role="region"
          aria-labelledby="compare-matrix-caption"
          className="alpine-table-scroll"
        >
          <table className="w-full border-collapse text-left tabular-nums">
            <caption id="compare-matrix-caption" className="visually-hidden">
              Community coverage ratio across strategies for selected scenario
              view
            </caption>
            <thead>
              <tr className="border-b border-light-outline-variant font-label text-label-sm text-light-on-surface-variant">
                <th scope="col" className="py-2 pr-4">
                  Community
                </th>
                {allPlans.map((plan) => (
                  <th key={plan.strategy} scope="col" className="px-4 py-2">
                    {STRATEGY_LABELS[plan.strategy]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-light-outline-variant/50 font-body text-body-md">
              {lastSolvedRequest.communities.map((comm) => (
                <tr key={comm.id}>
                  <th
                    scope="row"
                    className="py-2.5 pr-4 font-headline text-headline-sm text-dark-green-ink"
                  >
                    {comm.name.split(" (")[0]}
                  </th>
                  {allPlans.map((plan) => {
                    const cov = getCellCoverage(plan, comm.id);
                    const belowFloor =
                      cov !== null && cov + 1e-8 < targetAlpha;
                    return (
                      <td
                        key={plan.strategy}
                        className={`px-4 ${
                          plan.strategy === "optimized"
                            ? "font-bold text-deep-forest"
                            : belowFloor
                              ? "font-semibold text-warn-ink"
                              : "text-dark-green-ink"
                        }`}
                      >
                        {formatPct(cov)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
