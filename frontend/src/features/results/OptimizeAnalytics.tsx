import { useEffect, useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type {
  OptimizationRequest,
  OptimizationResult,
} from "@contracts/ts/index";
import { formatKg, formatPct } from "@/app/state/workspaceUtils";
import { handleTablistKeyDown } from "@/app/components/tablistKeyboard";
import {
  AGGREGATE_SCENARIO_KEY,
  buildCommunityCoverageSeries,
  buildScenarioShortageSeries,
  computeResourceBudgetBreakdown,
  niceAxisMax,
  resolveValidScenarioSelection,
  type ScenarioSelectionKey,
} from "./analytics";
import { SoftAlpineTooltipCard } from "./ChartTooltip";

export interface OptimizeAnalyticsProps {
  result: OptimizationResult;
  solvedRequest: OptimizationRequest;
  selectedScenarioId?: ScenarioSelectionKey;
  onSelectScenario?: (next: ScenarioSelectionKey) => void;
}

export function OptimizeAnalytics({
  result,
  solvedRequest,
  selectedScenarioId: controlledScenarioId,
  onSelectScenario,
}: OptimizeAnalyticsProps) {
  const [internalScenarioId, setInternalScenarioId] =
    useState<ScenarioSelectionKey>(AGGREGATE_SCENARIO_KEY);

  const selectedScenarioId = controlledScenarioId ?? internalScenarioId;
  const setSelectedScenarioId = onSelectScenario ?? setInternalScenarioId;

  const plan = result.plan;

  const effectiveScenarioId = useMemo(
    () => resolveValidScenarioSelection(selectedScenarioId, solvedRequest, plan),
    [selectedScenarioId, solvedRequest, plan]
  );

  useEffect(() => {
    if (effectiveScenarioId !== selectedScenarioId) {
      setSelectedScenarioId(effectiveScenarioId);
    }
  }, [effectiveScenarioId, selectedScenarioId]);

  const scenarioSeries = useMemo(
    () => (plan ? buildScenarioShortageSeries(plan, solvedRequest) : []),
    [plan, solvedRequest]
  );

  const communitySeries = useMemo(
    () =>
      plan
        ? buildCommunityCoverageSeries(plan, solvedRequest, effectiveScenarioId)
        : [],
    [plan, solvedRequest, effectiveScenarioId]
  );

  const budget = useMemo(
    () => (plan ? computeResourceBudgetBreakdown(plan, solvedRequest) : null),
    [plan, solvedRequest]
  );

  if (!plan || !budget) return null;

  const floorPct = Number(
    (solvedRequest.minimum_coverage_target * 100).toFixed(1)
  );
  const maxScenarioUnmet = Math.max(
    ...scenarioSeries.map((s) => s.totalUnmetKg),
    10
  );
  const scenarioAxisMax = niceAxisMax(maxScenarioUnmet);
  const scenarioTabKeys: ScenarioSelectionKey[] = [
    AGGREGATE_SCENARIO_KEY,
    ...scenarioSeries.map((s) => s.scenarioId),
  ];

  const activeScenarioPoint =
    effectiveScenarioId === AGGREGATE_SCENARIO_KEY
      ? null
      : scenarioSeries.find((s) => s.scenarioId === effectiveScenarioId) ?? null;

  const zeroDemandCommunities = communitySeries.filter(
    (c) => c.floorStatus === "na"
  );

  return (
    <div className="flex flex-col gap-gutter-md">
      {/* Interactive Per-Scenario Shortage & Community Coverage Analytics */}
      <div className="grid grid-cols-1 items-stretch gap-gutter-md lg:grid-cols-12">
        {/* Left 6 Columns: Interactive Per-Scenario Shortage Bar Chart */}
        <section className="flex flex-col justify-between gap-gutter-sm rounded-canvas bg-light-surface-container-lowest p-gutter-lg shadow-sm lg:col-span-6">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="font-display text-headline-md text-dark-green-ink">
                Unmet Demand by Scenario (kg)
              </h2>
              <p className="font-body text-body-sm text-light-on-surface-variant">
                Select a scenario to inspect its community coverage and
                shortages · 0-based scale
              </p>
            </div>
            <span className="rounded-full bg-light-surface-container-low px-2.5 py-1 font-label text-label-sm text-dark-green-ink tabular-nums">
              Weighted: {formatKg(plan.weighted_unmet_kg)}
            </span>
          </div>

          <div
            className="flex flex-wrap items-center gap-1.5"
            role="tablist"
            aria-label="Inspect scenario coverage breakdown"
          >
            <button
              type="button"
              role="tab"
              tabIndex={effectiveScenarioId === AGGREGATE_SCENARIO_KEY ? 0 : -1}
              aria-selected={effectiveScenarioId === AGGREGATE_SCENARIO_KEY}
              onClick={() => setSelectedScenarioId(AGGREGATE_SCENARIO_KEY)}
              onKeyDown={(e) =>
                handleTablistKeyDown(
                  e,
                  scenarioTabKeys,
                  effectiveScenarioId,
                  setSelectedScenarioId
                )
              }
              className={`rounded-full px-3 py-1 font-label text-label-sm ${
                effectiveScenarioId === AGGREGATE_SCENARIO_KEY
                  ? "bg-deep-forest font-semibold text-vibrant-lime"
                  : "bg-light-surface-container-low text-light-on-surface-variant hover:text-dark-green-ink"
              }`}
            >
              Worst-Case Floor
            </button>
            {scenarioSeries.map((sc) => {
              const active = effectiveScenarioId === sc.scenarioId;
              return (
                <button
                  key={sc.scenarioId}
                  type="button"
                  role="tab"
                  tabIndex={active ? 0 : -1}
                  aria-selected={active}
                  onClick={() => setSelectedScenarioId(sc.scenarioId)}
                  onKeyDown={(e) =>
                    handleTablistKeyDown(
                      e,
                      scenarioTabKeys,
                      effectiveScenarioId,
                      setSelectedScenarioId
                    )
                  }
                  className={`rounded-full px-3 py-1 font-label text-label-sm ${
                    active
                      ? "bg-deep-forest font-semibold text-vibrant-lime"
                      : "bg-light-surface-container-low text-light-on-surface-variant hover:text-dark-green-ink"
                  }`}
                >
                  {sc.shortLabel} ({sc.weightPct}%)
                </button>
              );
            })}
          </div>

          <div className="h-[220px] w-full">
            <ResponsiveContainer width="100%" height="100%" minWidth={220}>
              <BarChart
                data={scenarioSeries}
                barCategoryGap="28%"
                margin={{ top: 14, right: 20, left: 4, bottom: 8 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke="#DCE8D9"
                />
                <XAxis
                  dataKey="shortLabel"
                  tick={{ fill: "#3D5245", fontSize: 12 }}
                  axisLine={{ stroke: "#C9D8C6" }}
                  tickLine={false}
                />
                <YAxis
                  domain={[0, scenarioAxisMax]}
                  tick={{ fill: "#3D5245", fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v: number) => `${v.toLocaleString("en-IN")}`}
                  width={54}
                />
                <Tooltip
                  cursor={{ fill: "rgba(220, 232, 217, 0.35)" }}
                  content={({ active, payload }) => {
                    const row = payload?.[0]?.payload as
                      | (typeof scenarioSeries)[number]
                      | undefined;
                    if (!row) return null;
                    return (
                      <SoftAlpineTooltipCard
                        active={active}
                        title={row.shortLabel}
                        subtitle={`Planning weight: ${row.weightPct}%`}
                        items={[
                          {
                            label: "Scenario Unmet",
                            value: formatKg(row.totalUnmetKg),
                            color: row.totalUnmetKg > 0 ? "#C2410C" : "#9FE870",
                          },
                          {
                            label: "Weighted Contribution",
                            value: formatKg(row.weightedContributionKg),
                          },
                          {
                            label: "Total Demand",
                            value: formatKg(row.totalRequirementKg, 0),
                          },
                          {
                            label: "Min Community Coverage",
                            value: formatPct(row.minCoverageRatio),
                          },
                        ]}
                      />
                    );
                  }}
                />
                <Bar
                  dataKey="totalUnmetKg"
                  radius={[10, 10, 0, 0]}
                  maxBarSize={56}
                  isAnimationActive={false}
                  onClick={(entry) => {
                    if (entry && typeof entry.scenarioId === "string") {
                      setSelectedScenarioId(entry.scenarioId);
                    }
                  }}
                  style={{ cursor: "pointer" }}
                >
                  {scenarioSeries.map((entry) => {
                    const isSelected = effectiveScenarioId === entry.scenarioId;
                    const fill =
                      entry.totalUnmetKg <= 1e-8
                        ? "#123524"
                        : isSelected
                          ? "#9A3412"
                          : "#C2410C";
                    return (
                      <Cell
                        key={entry.scenarioId}
                        fill={fill}
                        opacity={
                          effectiveScenarioId === AGGREGATE_SCENARIO_KEY ||
                          isSelected
                            ? 1
                            : 0.55
                        }
                      />
                    );
                  })}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>

          {/* Accessible tabular summary beneath chart */}
          <div className="flex flex-wrap gap-2 font-label text-label-sm tabular-nums">
            {scenarioSeries.map((sc) => (
              <span
                key={sc.scenarioId}
                className="rounded-secondary bg-light-surface-container-low px-2.5 py-1 text-dark-green-ink"
              >
                {sc.shortLabel}:{" "}
                <strong
                  className={
                    sc.totalUnmetKg > 0
                      ? "text-shortage-ink"
                      : "text-deep-forest"
                  }
                >
                  {formatKg(sc.totalUnmetKg)}
                </strong>{" "}
                <span className="text-light-on-surface-variant">
                  ({formatPct(sc.minCoverageRatio)} min)
                </span>
              </span>
            ))}
          </div>
        </section>

        {/* Right 6 Columns: Community Coverage vs Required Floor Bar Chart */}
        <section className="flex flex-col justify-between gap-gutter-sm rounded-canvas bg-light-surface-container-lowest p-gutter-lg shadow-sm lg:col-span-6">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="font-display text-headline-md text-dark-green-ink">
                Community Coverage vs {formatPct(solvedRequest.minimum_coverage_target, 0)} Floor
              </h2>
              <p className="font-body text-body-sm text-light-on-surface-variant">
                {activeScenarioPoint
                  ? `Showing ${activeScenarioPoint.shortLabel} (${activeScenarioPoint.weightPct}% weight) · 0–100% scale`
                  : "Showing worst-case (minimum) coverage across all scenarios · 0–100% scale"}
              </p>
            </div>
            <span className="rounded-full bg-pale-lime/65 px-2.5 py-1 font-label text-label-sm font-semibold text-dark-green-ink tabular-nums">
              Achieved: {formatPct(plan.minimum_coverage_ratio)}
            </span>
          </div>

          <div className="h-[220px] w-full">
            <ResponsiveContainer width="100%" height="100%" minWidth={220}>
              <BarChart
                data={communitySeries}
                layout="vertical"
                margin={{ top: 24, right: 22, left: 8, bottom: 8 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  horizontal={false}
                  stroke="#DCE8D9"
                />
                <XAxis
                  type="number"
                  domain={[0, 100]}
                  tick={{ fill: "#3D5245", fontSize: 11 }}
                  tickFormatter={(v: number) => `${v}%`}
                  axisLine={{ stroke: "#C9D8C6" }}
                  tickLine={false}
                />
                <YAxis
                  type="category"
                  dataKey="name"
                  width={92}
                  tick={{ fill: "#10251B", fontSize: 12, fontWeight: 600 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ fill: "rgba(220, 232, 217, 0.35)" }}
                  content={({ active, payload }) => {
                    const row = payload?.[0]?.payload as
                      | (typeof communitySeries)[number]
                      | undefined;
                    if (!row) return null;
                    return (
                      <SoftAlpineTooltipCard
                        active={active}
                        title={row.name}
                        subtitle={
                          activeScenarioPoint
                            ? activeScenarioPoint.shortLabel
                            : "Worst-case across scenarios"
                        }
                        items={[
                          {
                            label: "Coverage",
                            value:
                              row.floorStatus === "na"
                                ? "N/A (0 demand)"
                                : formatPct(row.coverageRatio),
                            color:
                              row.floorStatus === "below"
                                ? "#B45309"
                                : row.floorStatus === "pass"
                                  ? "#9FE870"
                                  : "#94A89B",
                          },
                          {
                            label: "Allocated Delivery",
                            value: formatKg(row.allocatedKg, 0),
                          },
                          {
                            label: "Unmet Demand",
                            value:
                              row.unmetKg !== null
                                ? formatKg(row.unmetKg)
                                : "N/A",
                          },
                          {
                            label: "Requirement",
                            value:
                              row.requirementKg !== null
                                ? formatKg(row.requirementKg, 0)
                                : "N/A",
                          },
                        ]}
                      />
                    );
                  }}
                />
                <ReferenceLine
                  x={floorPct}
                  stroke="#123524"
                  strokeWidth={2}
                  strokeDasharray="4 4"
                  label={{
                    value: `Floor ${floorPct}%`,
                    position: "top",
                    fill: "#123524",
                    fontSize: 11,
                    fontWeight: 700,
                  }}
                />
                <Bar
                  dataKey="coveragePct"
                  radius={[0, 8, 8, 0]}
                  barSize={20}
                  isAnimationActive={false}
                >
                  {communitySeries.map((entry) => (
                    <Cell
                      key={entry.communityId}
                      fill={
                        entry.floorStatus === "below"
                          ? "#B45309"
                          : entry.floorStatus === "na"
                            ? "#94A89B"
                            : "#123524"
                      }
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>

          <p className="font-body text-body-sm text-light-on-surface-variant">
            Every community with positive isolation demand satisfies at least{" "}
            <strong className="text-dark-green-ink">
              {formatPct(solvedRequest.minimum_coverage_target, 0)}
            </strong>{" "}
            coverage across every modeled scenario.
            {zeroDemandCommunities.length > 0 && (
              <>
                {" "}
                Zero-demand communities (
                {zeroDemandCommunities.map((c) => c.name).join(", ")}) report{" "}
                <strong>N/A</strong> coverage (not a floor violation).
              </>
            )}
          </p>
        </section>
      </div>

      {/* Resource Breakdown & Plain-English Advisory Explanation */}
      <section className="grid grid-cols-1 gap-gutter-md rounded-canvas bg-light-surface-container-lowest p-gutter-lg shadow-sm lg:grid-cols-12">
        <div className="flex flex-col gap-gutter-xs lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-headline text-headline-sm text-dark-green-ink">
              Warehouse Stock vs Dispatch Budget Separation
            </h2>
            <span className="font-label text-label-sm text-light-on-surface-variant tabular-nums">
              {formatKg(budget.availableStockKg, 0)} Depot Stock ·{" "}
              {formatKg(budget.effectiveDispatchBudgetKg, 0)} Effective Budget
            </span>
          </div>

          <div
            className="flex h-4 w-full overflow-hidden rounded-full bg-light-surface-container-low"
            role="img"
            aria-label={
              budget.availableStockKg > 0
                ? `Warehouse stock breakdown: ${formatKg(budget.totalAllocatedKg, 0)} recommended allocation, ${formatKg(budget.unusedDispatchCapKg, 0)} unused effective dispatch budget, and ${formatKg(budget.dispatchCappedReserveKg, 0)} stock above effective dispatch budget (total remaining depot stock: ${formatKg(budget.remainingDepotStockKg, 0)})`
                : "Warehouse stock breakdown: 0 kg available depot stock"
            }
          >
            {budget.availableStockKg > 0 && (
              <>
                <div
                  className="h-full bg-deep-forest"
                  style={{ width: `${budget.deliveredStockPct}%` }}
                  title={`Recommended Allocation: ${formatKg(budget.totalAllocatedKg, 0)}`}
                />
                <div
                  className="h-full bg-vibrant-lime"
                  style={{ width: `${budget.unusedBudgetStockPct}%` }}
                  title={`Unused Effective Budget: ${formatKg(budget.unusedDispatchCapKg, 0)}`}
                />
                <div
                  className="h-full bg-alpine-sage"
                  style={{ width: `${budget.aboveBudgetStockPct}%` }}
                  title={`Stock Above Dispatch Cap: ${formatKg(budget.dispatchCappedReserveKg, 0)}`}
                />
              </>
            )}
          </div>

          <div className="flex flex-wrap gap-x-4 gap-y-1 font-label text-label-sm text-dark-green-ink tabular-nums">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-deep-forest" />
              <span>
                Recommended Allocation: {formatKg(budget.totalAllocatedKg, 0)}
              </span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-vibrant-lime ring-1 ring-deep-forest/40" />
              <span>
                Unused Effective Budget:{" "}
                {formatKg(budget.unusedDispatchCapKg, 0)}
              </span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-alpine-sage ring-1 ring-deep-forest/30" />
              <span>
                Stock Above Dispatch Cap:{" "}
                {formatKg(budget.dispatchCappedReserveKg, 0)}
              </span>
            </span>
          </div>

          <p className="font-label text-label-sm text-light-on-surface-variant tabular-nums">
            Total Remaining Depot Stock:{" "}
            <strong className="text-dark-green-ink">
              {formatKg(budget.remainingDepotStockKg, 0)}
            </strong>{" "}
            (Unused Effective Budget + Stock Above Dispatch Cap)
          </p>
        </div>

        <div className="flex flex-col justify-center gap-1.5 rounded-panel bg-light-surface-container-low p-gutter-md font-body text-body-sm text-light-on-surface-variant lg:col-span-5">
          <p className="font-semibold text-dark-green-ink">
            How to read this optimization result
          </p>
          <p>
            HiGHS solves three lexicographic stages across all{" "}
            {solvedRequest.scenarios.length} weighted scenarios under physical
            and fairness constraints: (1) minimize scenario-weighted unmet
            demand, (2) minimize total allocated grain while preserving Stage 1
            within tolerance, and (3) minimize distance-weighted corridor flow
            while preserving Stages 1 and 2.
          </p>
          {result.warnings.length > 0 && (
            <p className="text-[12px] text-warn-ink">
              <strong>Solver note:</strong> {result.warnings.join(" · ")}
            </p>
          )}
        </div>
      </section>
    </div>
  );
}
