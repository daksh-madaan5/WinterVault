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
      : solvedRequest.scenarios.find((s) => s.id === effectiveScenarioId) ??
        null;

  return (
    <div className="flex flex-col gap-lg">
      {/* 1. Single Deep-Teal Adaptive Honest Narrative Panel */}
      <section className="dark-surface flex flex-wrap items-center justify-between gap-md rounded-lg bg-deep-teal px-lg py-md text-on-rail">
        <div className="max-w-[74ch] space-y-xs">
          <span className="font-mono text-technical text-action-soft">
            {formatKg(dispatchBudget, 0)} Effective Dispatch Budget ·{" "}
            {rows.length} Strategies ·{" "}
            {isFixturePair ? "Verified WP03 Fixture Pair" : "Live Solve"}
          </span>
          <h2 className="font-ui text-section text-on-rail">
            {narrative.headline}
          </h2>
          <p className="font-editorial text-editorial text-on-rail/90">
            {narrative.detail}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-xs">
          <span className="rounded-xs border border-action/45 bg-action px-sm py-1.5 font-mono text-technical font-medium text-on-action tabular-nums">
            {formatPct(result.plan.minimum_coverage_ratio)} Min Coverage
          </span>
          {!hasOperatorBaseline && (
            <span className="rounded-xs border border-white/25 bg-white/10 px-sm py-1.5 font-mono text-technical text-on-rail">
              No Operator Baseline Supplied
            </span>
          )}
          {isResultStale && (
            <StatusIndicator tone="warn" label="Stale snapshot" compact />
          )}
        </div>
      </section>

      {/* 2. Dual Interactive Recharts Panels: Unmet Demand + Min Coverage vs Floor */}
      <div className="grid grid-cols-1 items-stretch gap-lg desktop:grid-cols-12">
        {/* Left 7 Columns: Weighted / Worst-Scenario Unmet Demand by Strategy */}
        <section className="flex flex-col justify-between gap-sm rounded-md border border-border bg-surface p-lg desktop:col-span-7">
          <div className="flex flex-wrap items-start justify-between gap-sm">
            <div>
              <h2 className="font-ui text-section text-ink">
                {shortageMetric === "weighted"
                  ? "Weighted Unmet Demand by Strategy (kg)"
                  : shortageMetric === "worst"
                    ? "Worst-Scenario Unmet Demand (kg)"
                    : "Weighted vs Worst-Scenario Unmet Demand (kg)"}
              </h2>
              <p className="font-body text-caption text-muted">
                Lower is better · 0-based common linear scale · Neutral baseline
                palette
              </p>
            </div>

            <div
              className="flex items-center gap-1 rounded-sm border border-border bg-surface-soft p-1"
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
                  id={`compare-shortage-tab-${opt.id}`}
                  type="button"
                  role="tab"
                  tabIndex={shortageMetric === opt.id ? 0 : -1}
                  aria-selected={shortageMetric === opt.id}
                  aria-controls="compare-shortage-tabpanel"
                  onClick={() => setShortageMetric(opt.id)}
                  onKeyDown={(e) =>
                    handleTablistKeyDown(
                      e,
                      SHORTAGE_TABS,
                      shortageMetric,
                      setShortageMetric
                    )
                  }
                  className={`wv-tab wv-transition min-h-[34px] rounded-xs px-sm py-1 font-ui text-caption ${
                    shortageMetric === opt.id
                      ? "bg-ink font-semibold text-on-rail"
                      : "text-body hover:text-ink"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div
            id="compare-shortage-tabpanel"
            role="tabpanel"
            aria-labelledby={`compare-shortage-tab-${shortageMetric}`}
          >
            <div
              role="img"
              aria-label={`Horizontal bar chart comparing ${shortageMetric} unmet demand across ${rows.length} strategies: ${rows.map((r) => `${r.label} ${formatKg(shortageMetric === "worst" ? r.worstUnmetKg : r.weightedUnmetKg)}`).join(", ")}`}
              className="h-[260px] w-full"
            >
              <ResponsiveContainer width="100%" height="100%" minWidth={240}>
                <BarChart
                  data={rows}
                  layout="vertical"
                  margin={{ top: 8, right: 24, left: 10, bottom: 8 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    horizontal={false}
                    stroke="#D5D0C5"
                  />
                  <XAxis
                    type="number"
                    domain={[0, unmetAxisMax]}
                    tick={{ fill: "#62625D", fontSize: 11 }}
                    tickFormatter={(v: number) => `${v.toLocaleString("en-IN")}`}
                    axisLine={{ stroke: "#77776F" }}
                    tickLine={false}
                  />
                  <YAxis
                    type="category"
                    dataKey="shortLabel"
                    width={96}
                    tick={{ fill: "#111111", fontSize: 12, fontWeight: 500 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: "rgba(240, 236, 226, 0.7)" }}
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
                    <Legend wrapperStyle={{ fontSize: 12, paddingTop: 4 }} />
                  )}
                  {(shortageMetric === "weighted" ||
                    shortageMetric === "both") && (
                    <Bar
                      name="Weighted Unmet (kg)"
                      dataKey="weightedUnmetKg"
                      radius={[0, 4, 4, 0]}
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
                      fill="#77776F"
                      radius={[0, 4, 4, 0]}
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
          </div>
        </section>

        {/* Right 5 Columns: Minimum Community Coverage vs Hard Fairness Floor */}
        <section className="flex flex-col justify-between gap-sm rounded-md border border-border bg-surface p-lg desktop:col-span-5">
          <div>
            <h2 className="font-ui text-section text-ink">
              Minimum Community Coverage (%)
            </h2>
            <p className="font-body text-caption text-muted">
              Hard {formatPct(targetAlpha, 0)} floor reference line · Baselines
              obey physical limits without enforcing the floor
            </p>
          </div>

          <div
            role="img"
            aria-label={`Horizontal bar chart of minimum community coverage across ${rows.length} strategies against ${floorPct}% floor: ${rows.map((r) => `${r.label} ${formatPct(r.minCoverageRatio)} (${r.floorStatus})`).join(", ")}`}
            className="h-[220px] w-full"
          >
            <ResponsiveContainer width="100%" height="100%" minWidth={200}>
              <BarChart
                data={rows}
                layout="vertical"
                margin={{ top: 24, right: 22, left: 6, bottom: 4 }}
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
                  dataKey="shortLabel"
                  width={90}
                  tick={{ fill: "#111111", fontSize: 12, fontWeight: 500 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ fill: "rgba(240, 236, 226, 0.7)" }}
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
                                ? "#805000"
                                : row.floorStatus === "pass"
                                  ? "#63C8C1"
                                  : "#77776F",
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
                  stroke="#111111"
                  strokeWidth={2}
                  strokeDasharray="4 4"
                  label={{
                    value: `${floorPct}% Floor`,
                    position: "top",
                    fill: "#111111",
                    fontSize: 11,
                    fontWeight: 600,
                  }}
                />
                <Bar
                  dataKey="minCoveragePct"
                  radius={[0, 4, 4, 0]}
                  barSize={18}
                  isAnimationActive={false}
                >
                  {rows.map((row) => (
                    <Cell
                      key={row.strategy}
                      fill={
                        row.floorStatus === "below"
                          ? "#805000"
                          : row.floorStatus === "na"
                            ? "#77776F"
                            : row.color
                      }
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="flex flex-wrap gap-1.5 font-mono text-technical tabular-nums">
            {rows.map((row) => (
              <span
                key={row.strategy}
                className={`inline-flex items-center gap-1 rounded-xs border px-xs py-0.5 ${
                  row.floorStatus === "below"
                    ? "border-warning/40 bg-warning-soft text-warning"
                    : "border-border bg-surface-soft text-ink"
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
      <section className="flex flex-col gap-md rounded-md border border-border bg-surface p-lg">
        <div className="flex flex-wrap items-start justify-between gap-sm">
          <div>
            <h2 className="font-ui text-section text-ink">
              Community-by-Strategy Outcomes &amp; Scenario Drill-Down
            </h2>
            <p className="font-body text-caption text-muted">
              {activeScenarioObj
                ? `${activeScenarioObj.label.split(" (")[0]} (${Math.round(activeScenarioObj.weight * 100)}% weight)`
                : drilldownMetric === "coverage"
                  ? "Minimum (worst-case) community coverage across all weighted scenarios"
                  : "Scenario-weighted unmet demand (kg) per community"}{" "}
              {drilldownMetric === "coverage"
                ? `· Dashed line = ${floorPct}% required floor `
                : ""}
              · Snapshot <code className="font-mono">{result.run_id}</code>
            </p>
          </div>

          <div
            className="flex items-center gap-1 rounded-sm border border-border bg-surface-soft p-1"
            role="tablist"
            aria-label="Community chart metric"
          >
            <button
              id="compare-drilldown-coverage"
              type="button"
              role="tab"
              tabIndex={drilldownMetric === "coverage" ? 0 : -1}
              aria-selected={drilldownMetric === "coverage"}
              aria-controls="compare-drilldown-tabpanel"
              onClick={() => setDrilldownMetric("coverage")}
              onKeyDown={(e) =>
                handleTablistKeyDown(
                  e,
                  DRILLDOWN_TABS,
                  drilldownMetric,
                  setDrilldownMetric
                )
              }
              className={`wv-tab wv-transition min-h-[34px] rounded-xs px-sm py-1 font-ui text-caption ${
                drilldownMetric === "coverage"
                  ? "bg-ink font-semibold text-on-rail"
                  : "text-body hover:text-ink"
              }`}
            >
              Coverage (%)
            </button>
            <button
              id="compare-drilldown-unmet"
              type="button"
              role="tab"
              tabIndex={drilldownMetric === "unmet" ? 0 : -1}
              aria-selected={drilldownMetric === "unmet"}
              aria-controls="compare-drilldown-tabpanel"
              onClick={() => setDrilldownMetric("unmet")}
              onKeyDown={(e) =>
                handleTablistKeyDown(
                  e,
                  DRILLDOWN_TABS,
                  drilldownMetric,
                  setDrilldownMetric
                )
              }
              className={`wv-tab wv-transition min-h-[34px] rounded-xs px-sm py-1 font-ui text-caption ${
                drilldownMetric === "unmet"
                  ? "bg-ink font-semibold text-on-rail"
                  : "text-body hover:text-ink"
              }`}
            >
              Unmet (kg)
            </button>
          </div>
        </div>

        {/* Scenario Filter Tabs */}
        <div
          className="flex flex-wrap items-center gap-1.5 border-b border-border pb-xs"
          role="tablist"
          aria-label="Scenario outcome filter"
        >
          <button
            id="compare-scenario-aggregate"
            type="button"
            role="tab"
            tabIndex={effectiveScenarioId === AGGREGATE_SCENARIO_KEY ? 0 : -1}
            aria-selected={effectiveScenarioId === AGGREGATE_SCENARIO_KEY}
            aria-controls="compare-drilldown-tabpanel"
            onClick={() => setSelectedScenarioId(AGGREGATE_SCENARIO_KEY)}
            onKeyDown={(e) =>
              handleTablistKeyDown(
                e,
                scenarioFilterKeys,
                effectiveScenarioId,
                setSelectedScenarioId
              )
            }
            className={`wv-tab wv-transition min-h-[34px] rounded-xs px-sm py-1 font-ui text-caption ${
              effectiveScenarioId === AGGREGATE_SCENARIO_KEY
                ? "bg-ink font-semibold text-on-rail"
                : "bg-surface-soft text-body hover:text-ink"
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
                id={`compare-scenario-${scen.id}`}
                type="button"
                role="tab"
                tabIndex={active ? 0 : -1}
                aria-selected={active}
                aria-controls="compare-drilldown-tabpanel"
                onClick={() => setSelectedScenarioId(scen.id)}
                onKeyDown={(e) =>
                  handleTablistKeyDown(
                    e,
                    scenarioFilterKeys,
                    effectiveScenarioId,
                    setSelectedScenarioId
                  )
                }
                className={`wv-tab wv-transition min-h-[34px] rounded-xs px-sm py-1 font-ui text-caption ${
                  active
                    ? "bg-ink font-semibold text-on-rail"
                    : "bg-surface-soft text-body hover:text-ink"
                }`}
              >
                {scen.label.split(" (")[0]} ({Math.round(scen.weight * 100)}%)
              </button>
            );
          })}
        </div>

        <div
          id="compare-drilldown-tabpanel"
          role="tabpanel"
          aria-labelledby={`compare-drilldown-${drilldownMetric}`}
          className="flex flex-col gap-md"
        >
          {/* Grouped Recharts BarChart */}
          <div
            role="img"
            aria-label={`Grouped bar chart of per-community ${drilldownMetric === "coverage" ? "coverage percentage" : "unmet demand in kg"} across ${allPlans.length} strategies`}
            className="h-[250px] w-full"
          >
            <ResponsiveContainer width="100%" height="100%" minWidth={260}>
              <BarChart
                data={chartMatrixData}
                margin={{ top: 24, right: 18, left: 4, bottom: 8 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke="#D5D0C5"
                />
                <XAxis
                  dataKey="name"
                  tick={{ fill: "#111111", fontSize: 12, fontWeight: 500 }}
                  axisLine={{ stroke: "#77776F" }}
                  tickLine={false}
                />
                <YAxis
                  domain={
                    drilldownMetric === "coverage"
                      ? [0, 100]
                      : [0, drilldownUnmetAxisMax]
                  }
                  tick={{ fill: "#62625D", fontSize: 11 }}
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
                  cursor={{ fill: "rgba(240, 236, 226, 0.7)" }}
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
                    stroke="#111111"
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
                    radius={[3, 3, 0, 0]}
                    maxBarSize={30}
                    isAnimationActive={false}
                  />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>

          {/* Accessible Community × Strategy Table */}
          <p className="font-mono text-technical text-muted sm:hidden">
            Scroll horizontally to compare all strategies →
          </p>
          <div
            tabIndex={0}
            role="region"
            aria-labelledby="compare-matrix-caption"
            className="wv-table-scroll border border-border"
          >
            <table className="w-full border-collapse text-left tabular-nums">
              <caption id="compare-matrix-caption" className="visually-hidden">
                Community{" "}
                {drilldownMetric === "coverage"
                  ? "coverage percentage"
                  : "unmet demand in kg"}{" "}
                across strategies for selected scenario view
              </caption>
              <thead>
                <tr className="border-b border-border bg-surface-soft font-ui text-caption text-muted">
                  <th scope="col" className="px-sm py-sm font-semibold text-ink">
                    Community
                  </th>
                  {allPlans.map((plan) => (
                    <th
                      key={plan.strategy}
                      scope="col"
                      className="px-sm py-sm text-right font-semibold text-ink"
                    >
                      <span className="inline-flex items-center justify-end gap-1.5">
                        <span
                          aria-hidden="true"
                          className="h-2.5 w-2.5 rounded-xs"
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
              <tbody className="divide-y divide-border font-mono text-technical">
                {matrixRows.map((row) => (
                  <tr key={row.communityId} className="hover:bg-canvas/70">
                    <th
                      scope="row"
                      className="px-sm py-sm font-ui text-ui font-medium text-ink"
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
                          className={`px-sm py-sm text-right ${
                            val === null
                              ? "text-muted"
                              : plan.strategy === "optimized"
                                ? "font-semibold text-deep-teal"
                                : belowFloor
                                  ? "font-semibold text-warning"
                                  : "text-ink"
                          }`}
                        >
                          {val === null ? (
                            "N/A"
                          ) : drilldownMetric === "coverage" ? (
                            <span className="inline-flex items-center justify-end gap-1.5">
                              <span>{val.toFixed(1)}%</span>
                              {belowFloor && (
                                <span className="rounded-xs border border-warning/35 bg-warning-soft px-1.5 py-0.5 font-ui text-caption font-semibold text-warning">
                                  Below
                                </span>
                              )}
                            </span>
                          ) : (
                            formatKg(val)
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* 4. Honest Strategy Summary Ledger (Final table for consistent E2E targeting) */}
      <section className="flex flex-col gap-sm rounded-md border border-border bg-surface p-lg">
        <div>
          <h2 className="font-ui text-section text-ink">
            Strategy Metric Ledger
          </h2>
          <p className="font-body text-caption text-muted">
            Verified strategy totals, unused dispatch budget, and weighted
            shortage differences compared against WinterVault Optimized
          </p>
        </div>

        <p className="font-mono text-technical text-muted sm:hidden">
          Scroll horizontally to view all metrics →
        </p>
        <div
          tabIndex={0}
          role="region"
          aria-labelledby="strategy-ledger-caption"
          className="wv-table-scroll border border-border"
        >
          <table className="w-full border-collapse text-left tabular-nums">
            <caption id="strategy-ledger-caption" className="visually-hidden">
              Strategy summary metrics comparing weighted unmet, worst unmet,
              minimum coverage, unused dispatch capacity, and difference versus
              optimized plan
            </caption>
            <thead>
              <tr className="border-b border-border bg-surface-soft font-ui text-caption text-muted">
                <th scope="col" className="px-sm py-sm font-semibold text-ink">
                  Strategy
                </th>
                <th
                  scope="col"
                  className="px-sm py-sm text-right font-semibold text-ink"
                >
                  Weighted Unmet
                </th>
                <th
                  scope="col"
                  className="px-sm py-sm text-right font-semibold text-ink"
                >
                  Worst Unmet
                </th>
                <th
                  scope="col"
                  className="px-sm py-sm text-right font-semibold text-ink"
                >
                  Min Coverage
                </th>
                <th
                  scope="col"
                  className="px-sm py-sm text-right font-semibold text-ink"
                >
                  Unused Budget
                </th>
                <th scope="col" className="px-sm py-sm font-semibold text-ink">
                  vs Optimized (Weighted)
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border font-mono text-technical">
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
                  <tr
                    key={row.strategy}
                    className={
                      row.strategy === "optimized"
                        ? "bg-action-soft/40"
                        : "hover:bg-canvas/70"
                    }
                  >
                    <th
                      scope="row"
                      className={`px-sm py-sm font-ui text-ui font-medium text-ink ${
                        row.strategy === "optimized"
                          ? "border-l-[3px] border-l-action"
                          : ""
                      }`}
                    >
                      <span className="inline-flex items-center gap-xs">
                        <span
                          aria-hidden="true"
                          className="h-2.5 w-2.5 rounded-xs"
                          style={{ backgroundColor: row.color }}
                        />
                        <span>{row.label}</span>
                      </span>
                    </th>
                    <td className="px-sm py-sm text-right font-medium text-ink">
                      {formatKg(row.weightedUnmetKg)}
                    </td>
                    <td className="px-sm py-sm text-right text-body">
                      {formatKg(row.worstUnmetKg)}
                    </td>
                    <td className="px-sm py-sm text-right">
                      <span
                        className={`inline-flex rounded-xs border px-xs py-0.5 font-mono text-technical ${
                          row.floorStatus === "below"
                            ? "border-warning/35 bg-warning-soft text-warning"
                            : row.floorStatus === "na"
                              ? "border-border bg-surface-soft text-muted"
                              : "border-success/35 bg-success-soft text-success"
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
                    <td className="px-sm py-sm text-right text-body">
                      {formatKg(row.unusedDispatchCapKg, 0)}
                    </td>
                    <td className="px-sm py-sm font-ui text-caption text-body">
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
