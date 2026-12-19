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

const SCENARIO_BAR_COLORS = ["#B8A4ED", "#FFB084", "#E8B94A"];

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

  const activeTabButtonId =
    effectiveScenarioId === AGGREGATE_SCENARIO_KEY
      ? "opt-scenario-tab-aggregate"
      : `opt-scenario-tab-${effectiveScenarioId}`;

  return (
    <div className="flex flex-col gap-lg">
      {/* 1. Resource Balance Breakdown & Plain-English Objective Explanation */}
      <section className="grid grid-cols-1 gap-lg rounded-md border border-border bg-surface p-lg desktop:grid-cols-12">
        <div className="flex flex-col gap-sm desktop:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-xs">
            <h2 className="font-ui text-title text-ink">
              Warehouse Stock vs Dispatch Budget Separation
            </h2>
            <span className="font-mono text-technical text-muted tabular-nums">
              {formatKg(budget.availableStockKg, 0)} Depot Stock ·{" "}
              {formatKg(budget.effectiveDispatchBudgetKg, 0)} Effective Budget
            </span>
          </div>

          <div
            className="flex h-3.5 w-full overflow-hidden rounded-xs border border-border bg-surface-soft"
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
                  className="h-full bg-deep-teal"
                  style={{ width: `${budget.deliveredStockPct}%` }}
                  title={`Recommended Allocation: ${formatKg(budget.totalAllocatedKg, 0)}`}
                />
                <div
                  className="h-full bg-action"
                  style={{ width: `${budget.unusedBudgetStockPct}%` }}
                  title={`Unused Effective Budget: ${formatKg(budget.unusedDispatchCapKg, 0)}`}
                />
                <div
                  className="h-full bg-border"
                  style={{ width: `${budget.aboveBudgetStockPct}%` }}
                  title={`Stock Above Dispatch Cap: ${formatKg(budget.dispatchCappedReserveKg, 0)}`}
                />
              </>
            )}
          </div>

          <div className="flex flex-wrap gap-x-lg gap-y-1 font-mono text-technical text-ink tabular-nums">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-[2px] bg-deep-teal" />
              <span>
                Recommended Allocation: {formatKg(budget.totalAllocatedKg, 0)}
              </span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-[2px] border border-ink/25 bg-action" />
              <span>
                Unused Effective Budget:{" "}
                {formatKg(budget.unusedDispatchCapKg, 0)}
              </span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-[2px] border border-border-strong/50 bg-border" />
              <span>
                Stock Above Dispatch Cap:{" "}
                {formatKg(budget.dispatchCappedReserveKg, 0)}
              </span>
            </span>
          </div>

          <p className="font-mono text-technical text-muted tabular-nums">
            Total Remaining Depot Stock:{" "}
            <strong className="text-ink">
              {formatKg(budget.remainingDepotStockKg, 0)}
            </strong>{" "}
            (Unused Effective Budget + Stock Above Dispatch Cap)
          </p>
        </div>

        <div className="flex flex-col justify-center gap-xs rounded-sm border border-border bg-surface-soft p-md desktop:col-span-5">
          <h3 className="font-ui text-ui font-semibold text-ink">
            How to read this optimization result
          </h3>
          <p className="max-w-[64ch] font-editorial text-editorial text-body">
            HiGHS solves three lexicographic stages across all{" "}
            {solvedRequest.scenarios.length} weighted scenarios under physical
            and fairness constraints: (1) minimize scenario-weighted unmet
            demand, (2) minimize total allocated grain while preserving Stage 1
            within tolerance, and (3) minimize distance-weighted corridor flow
            while preserving Stages 1 and 2.
          </p>
          {result.warnings.length > 0 && (
            <p className="rounded-xs border border-warning/35 bg-warning-soft px-sm py-xs font-body text-caption text-warning">
              <strong>Solver note:</strong> {result.warnings.join(" · ")}
            </p>
          )}
        </div>
      </section>

      {/* 2. Interactive Per-Scenario Shortage & Community Coverage Analytics */}
      <div className="grid grid-cols-1 items-stretch gap-lg desktop:grid-cols-12">
        {/* Left 6 Columns: Per-Scenario Unmet Demand Bar Chart */}
        <section className="flex flex-col justify-between gap-md rounded-md border border-border bg-surface p-lg desktop:col-span-6">
          <div className="flex flex-wrap items-start justify-between gap-xs">
            <div>
              <h2 className="font-ui text-section text-ink">
                Unmet Demand by Scenario (kg)
              </h2>
              <p className="font-body text-caption text-muted">
                Select a scenario to inspect its community coverage and map
                context · 0-based linear scale
              </p>
            </div>
            <span className="rounded-xs border border-border bg-surface-soft px-sm py-1 font-mono text-technical text-ink tabular-nums">
              Weighted: {formatKg(plan.weighted_unmet_kg)}
            </span>
          </div>

          <div
            className="flex flex-wrap items-center gap-1.5 border-b border-border pb-xs"
            role="tablist"
            aria-label="Inspect scenario coverage breakdown"
          >
            <button
              id="opt-scenario-tab-aggregate"
              type="button"
              role="tab"
              tabIndex={effectiveScenarioId === AGGREGATE_SCENARIO_KEY ? 0 : -1}
              aria-selected={effectiveScenarioId === AGGREGATE_SCENARIO_KEY}
              aria-controls="opt-coverage-tabpanel"
              onClick={() => setSelectedScenarioId(AGGREGATE_SCENARIO_KEY)}
              onKeyDown={(e) =>
                handleTablistKeyDown(
                  e,
                  scenarioTabKeys,
                  effectiveScenarioId,
                  setSelectedScenarioId
                )
              }
              className={`wv-tab wv-transition min-h-[36px] rounded-xs px-sm py-1 font-ui text-caption ${
                effectiveScenarioId === AGGREGATE_SCENARIO_KEY
                  ? "bg-ink font-semibold text-on-rail"
                  : "bg-surface-soft text-body hover:text-ink"
              }`}
            >
              Worst-Case Floor
            </button>
            {scenarioSeries.map((sc) => {
              const active = effectiveScenarioId === sc.scenarioId;
              return (
                <button
                  key={sc.scenarioId}
                  id={`opt-scenario-tab-${sc.scenarioId}`}
                  type="button"
                  role="tab"
                  tabIndex={active ? 0 : -1}
                  aria-selected={active}
                  aria-controls="opt-coverage-tabpanel"
                  onClick={() => setSelectedScenarioId(sc.scenarioId)}
                  onKeyDown={(e) =>
                    handleTablistKeyDown(
                      e,
                      scenarioTabKeys,
                      effectiveScenarioId,
                      setSelectedScenarioId
                    )
                  }
                  className={`wv-tab wv-transition min-h-[36px] rounded-xs px-sm py-1 font-ui text-caption ${
                    active
                      ? "bg-ink font-semibold text-on-rail"
                      : "bg-surface-soft text-body hover:text-ink"
                  }`}
                >
                  {sc.shortLabel} ({sc.weightPct}%)
                </button>
              );
            })}
          </div>

          <div
            role="img"
            aria-label={`Bar chart of unmet demand in kilograms across ${scenarioSeries.length} modeled scenarios: ${scenarioSeries.map((s) => `${s.shortLabel} ${formatKg(s.totalUnmetKg)}`).join(", ")}`}
            className="h-[220px] w-full"
          >
            <ResponsiveContainer width="100%" height="100%" minWidth={220}>
              <BarChart
                data={scenarioSeries}
                barCategoryGap="28%"
                margin={{ top: 14, right: 20, left: 4, bottom: 8 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke="#D5D0C5"
                />
                <XAxis
                  dataKey="shortLabel"
                  tick={{ fill: "#3D3D3D", fontSize: 12 }}
                  axisLine={{ stroke: "#77776F" }}
                  tickLine={false}
                />
                <YAxis
                  domain={[0, scenarioAxisMax]}
                  tick={{ fill: "#62625D", fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v: number) => `${v.toLocaleString("en-IN")}`}
                  width={54}
                />
                <Tooltip
                  cursor={{ fill: "rgba(240, 236, 226, 0.7)" }}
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
                            color: row.totalUnmetKg > 0 ? "#A12626" : "#63C8C1",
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
                  radius={[4, 4, 0, 0]}
                  maxBarSize={54}
                  isAnimationActive={false}
                  onClick={(entry) => {
                    if (entry && typeof entry.scenarioId === "string") {
                      setSelectedScenarioId(entry.scenarioId);
                    }
                  }}
                  style={{ cursor: "pointer" }}
                >
                  {scenarioSeries.map((entry, idx) => {
                    const isSelected = effectiveScenarioId === entry.scenarioId;
                    const fill =
                      entry.totalUnmetKg <= 1e-8
                        ? "#1A3A3A"
                        : SCENARIO_BAR_COLORS[idx] ?? "#62625D";
                    return (
                      <Cell
                        key={entry.scenarioId}
                        fill={fill}
                        stroke="#111111"
                        strokeWidth={isSelected ? 1.5 : 0.75}
                        opacity={
                          effectiveScenarioId === AGGREGATE_SCENARIO_KEY ||
                          isSelected
                            ? 1
                            : 0.45
                        }
                      />
                    );
                  })}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="flex flex-wrap gap-xs font-mono text-technical tabular-nums">
            {scenarioSeries.map((sc) => (
              <span
                key={sc.scenarioId}
                className="rounded-xs border border-border bg-surface-soft px-sm py-1 text-ink"
              >
                {sc.shortLabel}:{" "}
                <strong
                  className={
                    sc.totalUnmetKg > 0 ? "text-error" : "text-deep-teal"
                  }
                >
                  {formatKg(sc.totalUnmetKg)}
                </strong>{" "}
                <span className="text-muted">
                  ({formatPct(sc.minCoverageRatio)} min)
                </span>
              </span>
            ))}
          </div>
        </section>

        {/* Right 6 Columns: Community Coverage vs Required Floor (linked role="tabpanel") */}
        <section
          id="opt-coverage-tabpanel"
          role="tabpanel"
          aria-labelledby={activeTabButtonId}
          className="flex flex-col justify-between gap-md rounded-md border border-border bg-surface p-lg desktop:col-span-6"
        >
          <div className="flex flex-wrap items-start justify-between gap-xs">
            <div>
              <h2 className="font-ui text-section text-ink">
                Community Coverage vs{" "}
                {formatPct(solvedRequest.minimum_coverage_target, 0)} Floor
              </h2>
              <p className="font-body text-caption text-muted">
                {activeScenarioPoint
                  ? `Showing ${activeScenarioPoint.shortLabel} (${activeScenarioPoint.weightPct}% weight) · 0–100% scale`
                  : "Showing worst-case (minimum) coverage across all scenarios · 0–100% scale"}
              </p>
            </div>
            <span className="rounded-xs border border-success/35 bg-success-soft px-sm py-1 font-mono text-technical font-medium text-success tabular-nums">
              Achieved: {formatPct(plan.minimum_coverage_ratio)}
            </span>
          </div>

          <div
            role="img"
            aria-label={`Horizontal bar chart of community coverage percentage against ${floorPct}% floor: ${communitySeries.map((c) => `${c.name} ${c.floorStatus === "na" ? "N/A" : formatPct(c.coverageRatio)}`).join(", ")}`}
            className="h-[220px] w-full"
          >
            <ResponsiveContainer width="100%" height="100%" minWidth={220}>
              <BarChart
                data={communitySeries}
                layout="vertical"
                margin={{ top: 24, right: 22, left: 8, bottom: 8 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  horizontal={false}
                  stroke="#D5D0C5"
                />
                <XAxis
                  type="number"
                  domain={[0, 100]}
                  tick={{ fill: "#62625D", fontSize: 11 }}
                  tickFormatter={(v: number) => `${v}%`}
                  axisLine={{ stroke: "#77776F" }}
                  tickLine={false}
                />
                <YAxis
                  type="category"
                  dataKey="name"
                  width={92}
                  tick={{ fill: "#111111", fontSize: 12, fontWeight: 500 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ fill: "rgba(240, 236, 226, 0.7)" }}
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
                                ? "#805000"
                                : row.floorStatus === "pass"
                                  ? "#63C8C1"
                                  : "#77776F",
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
                  stroke="#111111"
                  strokeWidth={2}
                  strokeDasharray="4 4"
                  label={{
                    value: `Floor ${floorPct}%`,
                    position: "top",
                    fill: "#111111",
                    fontSize: 11,
                    fontWeight: 600,
                  }}
                />
                <Bar
                  dataKey="coveragePct"
                  radius={[0, 4, 4, 0]}
                  barSize={18}
                  isAnimationActive={false}
                >
                  {communitySeries.map((entry) => (
                    <Cell
                      key={entry.communityId}
                      fill={
                        entry.floorStatus === "below"
                          ? "#805000"
                          : entry.floorStatus === "na"
                            ? "#77776F"
                            : "#1A3A3A"
                      }
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>

          <p className="font-body text-caption text-body">
            Every community with positive isolation demand satisfies at least{" "}
            <strong className="font-mono text-ink">
              {formatPct(solvedRequest.minimum_coverage_target, 0)}
            </strong>{" "}
            coverage across every modeled scenario.
            {zeroDemandCommunities.length > 0 && (
              <>
                {" "}
                Zero-demand communities (
                {zeroDemandCommunities.map((c) => c.name).join(", ")}) report{" "}
                <strong className="font-mono text-ink">N/A</strong> coverage
                (not a floor violation).
              </>
            )}
          </p>
        </section>
      </div>
    </div>
  );
}
