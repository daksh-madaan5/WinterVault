import { useEffect, useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type {
  OptimizationRequest,
  OptimizationResult,
  Plan,
} from "@contracts/ts/index";
import { formatKg, formatPct } from "@/app/state/workspaceUtils";
import { StatusIndicator } from "@/app/components/StatusIndicator";
import { handleTablistKeyDown } from "@/app/components/tablistKeyboard";
import {
  AGGREGATE_SCENARIO_KEY,
  buildCommunityStrategyMatrix,
  buildHonestComparisonNarrative,
  buildStrategyComparisonRows,
  niceAxisMax,
  resolveValidScenarioSelection,
  STRATEGY_META,
  type ScenarioSelectionKey,
} from "./analytics";
import { SoftAlpineTooltipCard } from "./ChartTooltip";

export interface CompareAnalyticsProps {
  result: OptimizationResult;
  solvedRequest: OptimizationRequest;
  isFixturePair: boolean;
  isResultStale: boolean;
}

type ShortageMetricMode = "weighted" | "worst" | "both";
type DrilldownMetricMode = "coverage" | "unmet";

export function CompareAnalytics({
  result,
  solvedRequest,
  isFixturePair,
  isResultStale,
}: CompareAnalyticsProps) {
  const [shortageMetric, setShortageMetric] =
    useState<ShortageMetricMode>("weighted");
  const [selectedScenarioId, setSelectedScenarioId] =
    useState<ScenarioSelectionKey>(AGGREGATE_SCENARIO_KEY);
  const [drilldownMetric, setDrilldownMetric] =
    useState<DrilldownMetricMode>("coverage");

  const effectiveScenarioId = useMemo(
    () =>
      resolveValidScenarioSelection(
        selectedScenarioId,
        solvedRequest,
        result.plan
      ),
    [selectedScenarioId, solvedRequest, result.plan]
  );

  useEffect(() => {
    if (effectiveScenarioId !== selectedScenarioId) {
      setSelectedScenarioId(effectiveScenarioId);
    }
  }, [effectiveScenarioId, selectedScenarioId]);

  const rows = useMemo(
    () => buildStrategyComparisonRows(result, solvedRequest),
    [result, solvedRequest]
  );

  const allPlans: Plan[] = useMemo(
    () => (result.plan ? [result.plan, ...result.baselines] : []),
    [result]
  );

  const narrative = useMemo(
    () =>
      buildHonestComparisonNarrative(
        rows,
        solvedRequest.minimum_coverage_target
      ),
    [rows, solvedRequest.minimum_coverage_target]
  );

  const matrixRows = useMemo(
    () =>
      buildCommunityStrategyMatrix(
        allPlans,
        solvedRequest,
        effectiveScenarioId,
        drilldownMetric
      ),
    [allPlans, solvedRequest, effectiveScenarioId, drilldownMetric]
  );

  const chartMatrixData = useMemo(
    () =>
      matrixRows.map((r) => {
        const entry: Record<string, string | number | null> = {
          communityId: r.communityId,
          name: r.name,
        };
        for (const plan of allPlans) {
          entry[plan.strategy] = r.values[plan.strategy] ?? null;
        }
        return entry;
      }),
    [matrixRows, allPlans]
  );

  if (!result.plan || rows.length === 0) {
    return null;
  }

  const dispatchBudget = Math.min(
    solvedRequest.available_stock_kg,
    solvedRequest.dispatch_capacity_kg
  );
  const targetAlpha = solvedRequest.minimum_coverage_target;
  const floorPct = Number((targetAlpha * 100).toFixed(1));
  const hasOperatorBaseline = rows.some((r) => r.strategy === "operator");

  const maxUnmetScale = Math.max(
    ...rows.map((r) =>
      shortageMetric === "weighted"
        ? r.weightedUnmetKg
        : shortageMetric === "worst"
          ? r.worstUnmetKg
          : Math.max(r.weightedUnmetKg, r.worstUnmetKg)
    ),
    10
  );
  const unmetAxisMax = niceAxisMax(maxUnmetScale);

  const maxDrilldownUnmet = Math.max(
    ...matrixRows.flatMap((row) =>
      allPlans.map((p) => {
        const v = row.values[p.strategy];
        return typeof v === "number" ? v : 0;
      })
    ),
    10
  );
  const drilldownUnmetAxisMax = niceAxisMax(maxDrilldownUnmet);

  const SHORTAGE_TABS: readonly ShortageMetricMode[] = [
    "weighted",
    "worst",
    "both",
  ];
  const DRILLDOWN_TABS: readonly DrilldownMetricMode[] = ["coverage", "unmet"];
  const scenarioFilterKeys: ScenarioSelectionKey[] = [
    AGGREGATE_SCENARIO_KEY,
    ...solvedRequest.scenarios.map((s) => s.id),
  ];

  const activeScenarioObj =
    effectiveScenarioId === AGGREGATE_SCENARIO_KEY
      ? null
      : solvedRequest.scenarios.find((s) => s.id === effectiveScenarioId) ?? null;

  return (
    <div className="flex flex-col gap-gutter-md">
      {/* 1. Adaptive Deep-Forest Honest Analytical Summary Banner */}
      <section className="forest-scope flex flex-wrap items-center justify-between gap-gutter-md rounded-panel bg-deep-forest px-gutter-lg py-gutter-md text-white">
        <div className="max-w-[78ch] space-y-1">
          <span className="font-label text-label-sm text-pale-lime">
            Strategy Comparison · {formatKg(dispatchBudget, 0)} Effective
            Dispatch Budget · {rows.length} Strategies ·{" "}
            {isFixturePair ? "Verified WP03 Fixture Pair" : "Live Solve"}
          </span>
          <h1
            id="main-content"
            tabIndex={-1}
            className="font-display text-headline-md text-white sm:text-headline-lg"
          >
            {narrative.headline}
          </h1>
          <p className="font-body text-body-sm text-pale-lime">
            {narrative.detail}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-gutter-xs">
          <span className="rounded-full bg-vibrant-lime px-gutter-md py-1.5 font-label text-label-md font-semibold text-dark-green-ink tabular-nums">
            {formatPct(result.plan.minimum_coverage_ratio)} Min Coverage
          </span>
          {!hasOperatorBaseline && (
            <span className="rounded-full bg-white/15 px-3 py-1.5 font-label text-label-sm text-pale-lime">
              No Operator Baseline Supplied
            </span>
          )}
          {isResultStale && (
            <StatusIndicator tone="warn" label="Stale snapshot" compact />
          )}
        </div>
      </section>

      {/* 2. Dual Interactive Recharts Panels: Unmet Demand + Min Coverage vs Floor */}
      <div className="grid grid-cols-1 items-stretch gap-gutter-md lg:grid-cols-12">
        {/* Left 7 Columns: Weighted / Worst-Scenario Unmet Demand by Strategy */}
        <section className="flex flex-col justify-between gap-gutter-sm rounded-canvas bg-light-surface-container-lowest p-gutter-lg shadow-sm lg:col-span-7">
          <div className="flex flex-wrap items-start justify-between gap-gutter-sm">
            <div>
              <h2 className="font-display text-headline-md text-dark-green-ink">
                {shortageMetric === "weighted"
                  ? "Weighted Unmet Demand by Strategy (kg)"
                  : shortageMetric === "worst"
                    ? "Worst-Scenario Unmet Demand (kg)"
                    : "Weighted vs Worst-Scenario Unmet Demand (kg)"}
              </h2>
              <p className="font-body text-body-sm text-light-on-surface-variant">
                Lower is better · 0-based common linear scale · Neutral baseline
                palette
              </p>
            </div>

            <div
              className="flex items-center gap-1 rounded-full bg-light-surface-container-low p-1"
              role="tablist"
              aria-label="Unmet demand comparison metric"
            >
              {(
                [
                  { id: "weighted", label: "Weighted" },
                  { id: "worst", label: "Worst" },
                  { id: "both", label: "Both" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  role="tab"
                  tabIndex={shortageMetric === opt.id ? 0 : -1}
                  aria-selected={shortageMetric === opt.id}
                  onClick={() => setShortageMetric(opt.id)}
                  onKeyDown={(e) =>
                    handleTablistKeyDown(
                      e,
                      SHORTAGE_TABS,
                      shortageMetric,
                      setShortageMetric
                    )
                  }
                  className={`wv-transition rounded-full px-3 py-1 font-label text-label-sm ${
                    shortageMetric === opt.id
                      ? "bg-deep-forest text-vibrant-lime"
                      : "text-light-on-surface-variant hover:text-dark-green-ink"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="h-[260px] w-full">
            <ResponsiveContainer width="100%" height="100%" minWidth={240}>
              <BarChart
                data={rows}
                layout="vertical"
                margin={{ top: 8, right: 24, left: 10, bottom: 8 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  horizontal={false}
                  stroke="#DCE8D9"
                />
                <XAxis
                  type="number"
                  domain={[0, unmetAxisMax]}
                  tick={{ fill: "#3D5245", fontSize: 11 }}
                  tickFormatter={(v: number) => `${v.toLocaleString("en-IN")}`}
                  axisLine={{ stroke: "#C9D8C6" }}
                  tickLine={false}
                />
                <YAxis
                  type="category"
                  dataKey="shortLabel"
                  width={94}
                  tick={{ fill: "#10251B", fontSize: 12, fontWeight: 600 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ fill: "rgba(220, 232, 217, 0.35)" }}
                  content={({ active, payload }) => {
                    const row = payload?.[0]?.payload as
                      | (typeof rows)[number]
                      | undefined;
                    if (!row) return null;
                    return (
                      <SoftAlpineTooltipCard
                        active={active}
                        title={row.label}
                        subtitle={
                          row.strategy === "optimized"
                            ? "Deterministic HiGHS Reference"
                            : row.comparisonOutcome === "tied"
                              ? "Tied with Optimized on weighted unmet"
                              : row.comparisonOutcome === "baseline_better"
                                ? "Lower weighted unmet than Optimized"
                                : "Evaluated under identical physical caps"
                        }
                        items={[
                          {
                            label: "Weighted Unmet",
                            value: formatKg(row.weightedUnmetKg),
                            color: row.color,
                          },
                          {
                            label: "Worst-Scenario Unmet",
                            value: formatKg(row.worstUnmetKg),
                          },
                          {
                            label: "Min Coverage",
                            value:
                              row.floorStatus === "na"
                                ? "N/A (0 demand)"
                                : `${formatPct(row.minCoverageRatio)} (${row.floorStatus === "pass" ? "Pass" : "Below Floor"})`,
                          },
                          {
                            label: "Unused Dispatch Cap",
                            value: formatKg(row.unusedDispatchCapKg, 0),
                          },
                        ]}
                      />
                    );
                  }}
                />
                {shortageMetric === "both" && (
                  <Legend
                    wrapperStyle={{ fontSize: 12, paddingTop: 4 }}
                  />
                )}
                {(shortageMetric === "weighted" || shortageMetric === "both") && (
                  <Bar
                    name="Weighted Unmet (kg)"
                    dataKey="weightedUnmetKg"
                    radius={[0, 8, 8, 0]}
                    barSize={shortageMetric === "both" ? 13 : 22}
                    isAnimationActive={false}
                  >
                    {rows.map((row) => (
                      <Cell key={row.strategy} fill={row.color} />
                    ))}
                  </Bar>
                )}
                {(shortageMetric === "worst" || shortageMetric === "both") && (
                  <Bar
                    name="Worst-Scenario Unmet (kg)"
                    dataKey="worstUnmetKg"
                    fill="#94A89B"
                    radius={[0, 8, 8, 0]}
                    barSize={shortageMetric === "both" ? 13 : 22}
                    isAnimationActive={false}
                  >
                    {shortageMetric === "worst" &&
                      rows.map((row) => (
                        <Cell key={row.strategy} fill={row.color} />
                      ))}
                  </Bar>
                )}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Right 5 Columns: Minimum Community Coverage vs Hard Fairness Floor */}
        <section className="flex flex-col justify-between gap-gutter-sm rounded-canvas bg-light-surface-container-lowest p-gutter-lg shadow-sm lg:col-span-5">
          <div>
            <h2 className="font-display text-headline-md text-dark-green-ink">
              Minimum Community Coverage (%)
            </h2>
            <p className="font-body text-body-sm text-light-on-surface-variant">
              Hard {formatPct(targetAlpha, 0)} floor reference line · Baselines
              obey physical limits without enforcing the floor
            </p>
          </div>

          <div className="h-[220px] w-full">
            <ResponsiveContainer width="100%" height="100%" minWidth={200}>
              <BarChart
                data={rows}
                layout="vertical"
                margin={{ top: 24, right: 22, left: 6, bottom: 4 }}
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
                  dataKey="shortLabel"
                  width={88}
                  tick={{ fill: "#10251B", fontSize: 12, fontWeight: 600 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ fill: "rgba(220, 232, 217, 0.35)" }}
                  content={({ active, payload }) => {
                    const row = payload?.[0]?.payload as
                      | (typeof rows)[number]
                      | undefined;
                    if (!row) return null;
                    return (
                      <SoftAlpineTooltipCard
                        active={active}
                        title={row.label}
                        subtitle={`Required floor: ${formatPct(targetAlpha)}`}
                        items={[
                          {
                            label: "Minimum Coverage",
                            value:
                              row.floorStatus === "na"
                                ? "N/A (0 demand)"
                                : formatPct(row.minCoverageRatio),
                            color:
                              row.floorStatus === "below"
                                ? "#B45309"
                                : row.floorStatus === "pass"
                                  ? "#9FE870"
                                  : "#94A89B",
                          },
                          {
                            label: "Floor Compliance",
                            value:
                              row.floorStatus === "na"
                                ? "N/A (No Positive Demand)"
                                : row.floorStatus === "pass"
                                  ? "Meets Floor"
                                  : "Below Floor",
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
                    value: `${floorPct}% Floor`,
                    position: "top",
                    fill: "#123524",
                    fontSize: 11,
                    fontWeight: 700,
                  }}
                />
                <Bar
                  dataKey="minCoveragePct"
                  radius={[0, 8, 8, 0]}
                  barSize={18}
                  isAnimationActive={false}
                >
                  {rows.map((row) => (
                    <Cell
                      key={row.strategy}
                      fill={
                        row.floorStatus === "below"
                          ? "#B45309"
                          : row.floorStatus === "na"
                            ? "#94A89B"
                            : row.color
                      }
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="flex flex-wrap gap-1.5 font-label text-label-sm tabular-nums">
            {rows.map((row) => (
              <span
                key={row.strategy}
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 ${
                  row.floorStatus === "below"
                    ? "bg-warn-bg text-warn-ink"
                    : "bg-light-surface-container-low text-dark-green-ink"
                }`}
              >
                <span>{row.shortLabel}:</span>
                <strong>{formatPct(row.minCoverageRatio)}</strong>
                <span>
                  {row.floorStatus === "na"
                    ? "N/A"
                    : row.floorStatus === "pass"
                      ? "Pass"
                      : "Below"}
                </span>
              </span>
            ))}
          </div>
        </section>
      </div>

      {/* 3. Community × Strategy Drill-Down (Grouped Recharts Chart + Accessible Table) */}
      <section className="flex flex-col gap-gutter-md rounded-canvas bg-light-surface-container-lowest p-gutter-lg shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-gutter-sm">
          <div>
            <h2 className="font-display text-headline-md text-dark-green-ink">
              Community-by-Strategy Outcomes &amp; Scenario Drill-Down
            </h2>
            <p className="font-body text-body-sm text-light-on-surface-variant">
              {activeScenarioObj
                ? `${activeScenarioObj.label.split(" (")[0]} (${Math.round(activeScenarioObj.weight * 100)}% weight)`
                : drilldownMetric === "coverage"
                  ? "Minimum (worst-case) community coverage across all weighted scenarios"
                  : "Scenario-weighted unmet demand (kg) per community"}{" "}
              {drilldownMetric === "coverage"
                ? `· Dashed line = ${floorPct}% required floor `
                : ""}
              · Snapshot <code>{result.run_id}</code>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Metric Toggle */}
            <div
              className="flex items-center gap-1 rounded-full bg-light-surface-container-low p-1"
              role="tablist"
              aria-label="Community chart metric"
            >
              <button
                type="button"
                role="tab"
                tabIndex={drilldownMetric === "coverage" ? 0 : -1}
                aria-selected={drilldownMetric === "coverage"}
                onClick={() => setDrilldownMetric("coverage")}
                onKeyDown={(e) =>
                  handleTablistKeyDown(
                    e,
                    DRILLDOWN_TABS,
                    drilldownMetric,
                    setDrilldownMetric
                  )
                }
                className={`wv-transition rounded-full px-3 py-1 font-label text-label-sm ${
                  drilldownMetric === "coverage"
                    ? "bg-deep-forest text-vibrant-lime"
                    : "text-light-on-surface-variant hover:text-dark-green-ink"
                }`}
              >
                Coverage (%)
              </button>
              <button
                type="button"
                role="tab"
                tabIndex={drilldownMetric === "unmet" ? 0 : -1}
                aria-selected={drilldownMetric === "unmet"}
                onClick={() => setDrilldownMetric("unmet")}
                onKeyDown={(e) =>
                  handleTablistKeyDown(
                    e,
                    DRILLDOWN_TABS,
                    drilldownMetric,
                    setDrilldownMetric
                  )
                }
                className={`wv-transition rounded-full px-3 py-1 font-label text-label-sm ${
                  drilldownMetric === "unmet"
                    ? "bg-deep-forest text-vibrant-lime"
                    : "text-light-on-surface-variant hover:text-dark-green-ink"
                }`}
              >
                Unmet (kg)
              </button>
            </div>
          </div>
        </div>

        {/* Scenario Filter Pills */}
        <div
          className="flex flex-wrap items-center gap-1.5"
          role="tablist"
          aria-label="Scenario outcome filter"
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
                scenarioFilterKeys,
                effectiveScenarioId,
                setSelectedScenarioId
              )
            }
            className={`wv-transition rounded-full px-3 py-1 font-label text-label-sm ${
              effectiveScenarioId === AGGREGATE_SCENARIO_KEY
                ? "bg-deep-forest text-vibrant-lime"
                : "bg-light-surface-container-low text-light-on-surface-variant hover:text-dark-green-ink"
            }`}
          >
            {drilldownMetric === "coverage"
              ? "Min Across Scenarios"
              : "Weighted Across Scenarios"}
          </button>
          {solvedRequest.scenarios.map((scen) => {
            const active = effectiveScenarioId === scen.id;
            return (
              <button
                key={scen.id}
                type="button"
                role="tab"
                tabIndex={active ? 0 : -1}
                aria-selected={active}
                onClick={() => setSelectedScenarioId(scen.id)}
                onKeyDown={(e) =>
                  handleTablistKeyDown(
                    e,
                    scenarioFilterKeys,
                    effectiveScenarioId,
                    setSelectedScenarioId
                  )
                }
                className={`wv-transition rounded-full px-3 py-1 font-label text-label-sm ${
                  active
                    ? "bg-deep-forest text-vibrant-lime"
                    : "bg-light-surface-container-low text-light-on-surface-variant hover:text-dark-green-ink"
                }`}
              >
                {scen.label.split(" (")[0]} ({Math.round(scen.weight * 100)}%)
              </button>
            );
          })}
        </div>

        {/* Grouped Recharts BarChart */}
        <div className="h-[250px] w-full">
          <ResponsiveContainer width="100%" height="100%" minWidth={260}>
            <BarChart
              data={chartMatrixData}
              margin={{ top: 24, right: 18, left: 4, bottom: 8 }}
            >
              <CartesianGrid
                strokeDasharray="3 3"
                vertical={false}
                stroke="#DCE8D9"
              />
              <XAxis
                dataKey="name"
                tick={{ fill: "#10251B", fontSize: 12, fontWeight: 600 }}
                axisLine={{ stroke: "#C9D8C6" }}
                tickLine={false}
              />
              <YAxis
                domain={
                  drilldownMetric === "coverage"
                    ? [0, 100]
                    : [0, drilldownUnmetAxisMax]
                }
                tick={{ fill: "#3D5245", fontSize: 11 }}
                tickFormatter={(v: number) =>
                  drilldownMetric === "coverage"
                    ? `${v}%`
                    : `${v.toLocaleString("en-IN")}`
                }
                axisLine={false}
                tickLine={false}
                width={54}
              />
              <Tooltip
                cursor={{ fill: "rgba(220, 232, 217, 0.35)" }}
                content={({ active, payload, label }) => {
                  if (!active || !payload || payload.length === 0) return null;
                  return (
                    <SoftAlpineTooltipCard
                      active={active}
                      title={String(label ?? "")}
                      subtitle={
                        drilldownMetric === "coverage"
                          ? `Coverage (%) · Floor ${floorPct}%`
                          : "Remaining Unmet Demand (kg)"
                      }
                      items={payload.map((entry) => {
                        const key = String(entry.dataKey) as Plan["strategy"];
                        const meta = STRATEGY_META[key];
                        const rawVal = entry.value;
                        return {
                          label: meta?.shortLabel ?? key,
                          value:
                            rawVal === null || rawVal === undefined
                              ? "N/A"
                              : drilldownMetric === "coverage"
                                ? `${Number(rawVal).toFixed(1)}%`
                                : formatKg(Number(rawVal)),
                          color: meta?.color,
                        };
                      })}
                    />
                  );
                }}
              />
              <Legend wrapperStyle={{ fontSize: 12, paddingTop: 6 }} />
              {drilldownMetric === "coverage" && (
                <ReferenceLine
                  y={floorPct}
                  stroke="#123524"
                  strokeWidth={2}
                  strokeDasharray="4 4"
                />
              )}
              {allPlans.map((plan) => (
                <Bar
                  key={plan.strategy}
                  dataKey={plan.strategy}
                  name={STRATEGY_META[plan.strategy].shortLabel}
                  fill={STRATEGY_META[plan.strategy].color}
                  radius={[6, 6, 0, 0]}
                  maxBarSize={32}
                  isAnimationActive={false}
                />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>

        {/* Accessible Tabular Alternative (Strategy Ledger + Community Matrix) */}
        <p className="font-label text-[11px] text-light-on-surface-variant sm:hidden">
          Scroll horizontally to compare all strategies →
        </p>
        <div
          tabIndex={0}
          role="region"
          aria-labelledby="compare-matrix-caption"
          className="alpine-table-scroll"
        >
          <table className="w-full border-collapse text-left tabular-nums">
            <caption id="compare-matrix-caption" className="visually-hidden">
              Community {drilldownMetric === "coverage" ? "coverage percentage" : "unmet demand in kg"} across strategies for selected scenario view
            </caption>
            <thead>
              <tr className="border-b border-light-outline-variant font-label text-label-sm text-light-on-surface-variant">
                <th scope="col" className="py-2 pr-4">
                  Community
                </th>
                {allPlans.map((plan) => (
                  <th key={plan.strategy} scope="col" className="px-4 py-2">
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        aria-hidden="true"
                        className="h-2 w-2 rounded-full"
                        style={{
                          backgroundColor: STRATEGY_META[plan.strategy].color,
                        }}
                      />
                      <span>{STRATEGY_META[plan.strategy].label}</span>
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-light-outline-variant/50 font-body text-body-md">
              {matrixRows.map((row) => (
                <tr key={row.communityId}>
                  <th
                    scope="row"
                    className="py-2.5 pr-4 font-headline text-headline-sm text-dark-green-ink"
                  >
                    {row.name}
                  </th>
                  {allPlans.map((plan) => {
                    const cell = row.cells[plan.strategy];
                    const val = cell?.value ?? null;
                    const belowFloor =
                      drilldownMetric === "coverage" &&
                      cell?.floorStatus === "below";
                    return (
                      <td
                        key={plan.strategy}
                        className={`px-4 ${
                          val === null
                            ? "text-light-on-surface-variant"
                            : plan.strategy === "optimized"
                              ? "font-bold text-deep-forest"
                              : belowFloor
                                ? "font-semibold text-warn-ink"
                                : "text-dark-green-ink"
                        }`}
                      >
                        {val === null
                          ? "N/A"
                          : drilldownMetric === "coverage"
                            ? (
                                <span className="inline-flex items-center gap-1.5">
                                  <span>{val.toFixed(1)}%</span>
                                  {belowFloor && (
                                    <span className="rounded-full bg-warn-bg px-1.5 py-0.5 font-label text-[10px] font-semibold text-warn-ink">
                                      Below
                                    </span>
                                  )}
                                </span>
                              )
                            : formatKg(val)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* 4. Honest Strategy Summary Ledger (Exact Deltas, Zero-Denominator Safe) */}
      <section className="flex flex-col gap-gutter-sm rounded-canvas bg-light-surface-container-lowest p-gutter-lg shadow-sm">
        <div>
          <h2 className="font-display text-headline-md text-dark-green-ink">
            Strategy Metric Ledger
          </h2>
          <p className="font-body text-body-sm text-light-on-surface-variant">
            Verified strategy totals, unused dispatch budget, and weighted
            shortage differences compared against the optimized plan
          </p>
        </div>

        <p className="font-label text-[11px] text-light-on-surface-variant sm:hidden">
          Scroll horizontally to view all metrics →
        </p>
        <div
          tabIndex={0}
          role="region"
          aria-labelledby="strategy-ledger-caption"
          className="alpine-table-scroll"
        >
          <table className="w-full border-collapse text-left tabular-nums">
            <caption id="strategy-ledger-caption" className="visually-hidden">
              Strategy summary metrics comparing weighted unmet, worst unmet, minimum coverage, unused dispatch capacity, and difference versus optimized plan
            </caption>
            <thead>
              <tr className="border-b border-light-outline-variant font-label text-label-sm text-light-on-surface-variant">
                <th scope="col" className="py-2 pr-4">
                  Strategy
                </th>
                <th scope="col" className="px-3 py-2">
                  Weighted Unmet
                </th>
                <th scope="col" className="px-3 py-2">
                  Worst Unmet
                </th>
                <th scope="col" className="px-3 py-2">
                  Min Coverage
                </th>
                <th scope="col" className="px-3 py-2">
                  Unused Budget
                </th>
                <th scope="col" className="py-2 pl-3">
                  vs Optimized (Weighted)
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-light-outline-variant/50 font-body text-body-sm">
              {rows.map((row) => {
                let deltaText = "Reference";
                if (row.strategy !== "optimized") {
                  if (row.comparisonOutcome === "tied") {
                    deltaText = "Tied (0 kg diff)";
                  } else if (row.relativeWeightedReductionPct === null) {
                    deltaText = `${row.deltaWeightedUnmetKg > 0 ? "+" : ""}${formatKg(row.deltaWeightedUnmetKg)} (N/A % — 0 kg baseline)`;
                  } else if (row.comparisonOutcome === "optimized_better") {
                    deltaText = `+${formatKg(row.deltaWeightedUnmetKg)} (${row.relativeWeightedReductionPct.toFixed(1)}% lower with Optimized)`;
                  } else {
                    deltaText = `${formatKg(row.deltaWeightedUnmetKg)} (Lower than Opt)`;
                  }
                }

                return (
                  <tr key={row.strategy}>
                    <th
                      scope="row"
                      className="py-2.5 pr-4 font-headline text-label-lg text-dark-green-ink"
                    >
                      <span className="inline-flex items-center gap-2">
                        <span
                          aria-hidden="true"
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: row.color }}
                        />
                        <span>{row.label}</span>
                      </span>
                    </th>
                    <td className="px-3 font-medium">
                      {formatKg(row.weightedUnmetKg)}
                    </td>
                    <td className="px-3">{formatKg(row.worstUnmetKg)}</td>
                    <td className="px-3">
                      <span
                        className={`rounded-full px-2 py-0.5 font-mono text-[11px] ${
                          row.floorStatus === "below"
                            ? "bg-warn-bg text-warn-ink"
                            : row.floorStatus === "na"
                              ? "bg-light-surface-container-low text-light-on-surface-variant"
                              : "bg-pale-lime/60 text-dark-green-ink"
                        }`}
                      >
                        {formatPct(row.minCoverageRatio)}{" "}
                        {row.floorStatus === "na"
                          ? "N/A"
                          : row.floorStatus === "pass"
                            ? "Pass"
                            : "Below"}
                      </span>
                    </td>
                    <td className="px-3">
                      {formatKg(row.unusedDispatchCapKg, 0)}
                    </td>
                    <td className="pl-3 text-light-on-surface-variant">
                      {deltaText}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
