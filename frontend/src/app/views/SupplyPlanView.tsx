import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Check, Copy, Download, FileSpreadsheet } from "lucide-react";
import { useWorkspace } from "@/app/state/WorkspaceContext";
import { formatKg, formatPct } from "@/app/state/workspaceUtils";
import {
  buildSupplyPlanCsv,
  canExportPlanCsv,
  triggerCsvDownload,
} from "@/services/csvExport";
import { getPairedOptimizeRequestForPreset } from "@/services/mockFixtures";
import { SourceBadge } from "@/app/components/SourceBadge";
import { StatusIndicator } from "@/app/components/StatusIndicator";
import { ZanskarTerrainMap } from "@/features/maps/ZanskarTerrainMap";
import {
  AGGREGATE_SCENARIO_KEY,
  buildCommunityCoverageSeries,
  buildCorridorUtilizationRows,
  buildScenarioShortageSeries,
  computeResourceBudgetBreakdown,
} from "@/features/results/analytics";

export function SupplyPlanView() {
  const { state, actions } = useWorkspace();
  const {
    networkSeed,
    activeResult,
    activeResultConsistency,
    lastSolvedRequest,
    isResultStale,
  } = state;

  const [showCsvDrawer, setShowCsvDrawer] = useState(false);
  const [copiedCsv, setCopiedCsv] = useState(false);
  const csvDrawerHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (showCsvDrawer && csvDrawerHeadingRef.current) {
      csvDrawerHeadingRef.current.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
      csvDrawerHeadingRef.current.focus();
    }
  }, [showCsvDrawer]);

  // Clean up copy feedback timeout on unmount (Defect #7 fix)
  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const isConsistent = activeResultConsistency?.compatible === true;
  const exportAllowed = canExportPlanCsv({
    activeResult,
    lastSolvedRequest,
    isResultStale,
    isResultConsistent: isConsistent,
  });

  useEffect(() => {
    setShowCsvDrawer(false);
  }, [exportAllowed, activeResult?.run_id]);

  const canLoadMatchedPreset =
    actions.isMockMode &&
    !import.meta.env.PROD &&
    getPairedOptimizeRequestForPreset(actions.mockPreset) !== null;

  const csvPayload = useMemo(() => {
    if (!exportAllowed || !activeResult || !lastSolvedRequest) {
      return null;
    }
    return buildSupplyPlanCsv(activeResult, lastSolvedRequest);
  }, [exportAllowed, activeResult, lastSolvedRequest]);

  const nodeNameById = useMemo(() => {
    const map = new Map<string, string>();
    if (networkSeed) {
      map.set(
        networkSeed.warehouse.id,
        networkSeed.warehouse.name.split(" (")[0]
      );
      for (const j of networkSeed.junctions) {
        map.set(j.id, j.name.split(" (")[0]);
      }
    }
    if (lastSolvedRequest) {
      for (const c of lastSolvedRequest.communities) {
        map.set(c.id, c.name.split(" (")[0]);
      }
    }
    return map;
  }, [networkSeed, lastSolvedRequest]);

  // STATE 1: BEFORE OPTIMAL RESULT / NON-OPTIMAL STATUS
  if (
    !activeResult ||
    activeResult.status !== "optimal" ||
    !activeResult.plan ||
    !lastSolvedRequest
  ) {
    return (
      <div data-route-view="plan" className="flex flex-1 flex-col gap-lg">
        <div className="flex flex-wrap items-end justify-between gap-md border-b border-border pb-md">
          <div className="max-w-[72ch]">
            <h1
              id="main-content"
              tabIndex={-1}
              className="font-display text-page-title-mobile text-ink sm:text-page-title-tablet desktop:text-page-title"
            >
              ADVISORY SUPPLY PLAN
            </h1>
            <p className="mt-1 font-body text-body-md text-body">
              Verified community deliveries, aggregate corridor flows, technical
              audit metadata, and deterministic RFC 4180 CSV export.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-xs">
            <button
              type="button"
              disabled
              className="inline-flex min-h-[44px] cursor-not-allowed items-center gap-xs rounded-md bg-disabled px-md py-2 font-ui text-ui font-medium text-on-disabled"
            >
              <Download aria-hidden="true" className="h-4 w-4" />
              <span>Export CSV</span>
            </button>
            <button
              type="button"
              onClick={() => actions.setActiveTab("optimize")}
              className="wv-transition inline-flex min-h-[44px] items-center gap-xs rounded-md border border-ink/20 bg-action px-md py-2.5 font-ui text-ui font-semibold text-on-action hover:bg-action-hover"
            >
              <span>Go to Optimize</span>
              <ArrowRight aria-hidden="true" className="h-4 w-4" />
            </button>
          </div>
        </div>

        <section className="flex flex-col items-start gap-md rounded-md border border-border bg-surface p-xl">
          <StatusIndicator
            tone="info"
            label="Prerequisite Required · Verified Optimal Plan"
            compact
          />
          <p className="max-w-[66ch] font-editorial text-editorial text-body">
            {activeResult && activeResult.status !== "optimal"
              ? `Supply plan and CSV export are unavailable because the latest run status is '${activeResult.status}'.`
              : "No optimal supply plan is available yet. Run Optimize to generate verified per-community deliveries, aggregate corridor flows, technical audit metadata, and RFC 4180 CSV export."}
          </p>
          <button
            type="button"
            onClick={() => actions.setActiveTab("scenarios")}
            className="wv-transition inline-flex min-h-[42px] items-center rounded-md border border-border-strong bg-surface px-md py-2 font-ui text-ui font-medium text-ink hover:bg-surface-soft"
          >
            Edit Assumptions
          </button>
        </section>
      </div>
    );
  }

  // STATE 2: MISMATCHED FIXTURE LOCK
  if (!isConsistent) {
    return (
      <div data-route-view="plan" className="flex flex-1 flex-col gap-lg">
        <div className="flex flex-wrap items-end justify-between gap-md border-b border-border pb-md">
          <div>
            <h1
              id="main-content"
              tabIndex={-1}
              className="font-display text-page-title-mobile text-ink sm:text-page-title-tablet desktop:text-page-title"
            >
              ADVISORY SUPPLY PLAN
            </h1>
            <p className="mt-1 font-body text-body-md text-body">
              Supply plan and CSV export are locked for mismatched static
              fixtures.
            </p>
          </div>
          <button
            type="button"
            disabled
            className="inline-flex min-h-[44px] cursor-not-allowed items-center gap-xs rounded-md bg-disabled px-md py-2 font-ui text-ui font-medium text-on-disabled"
          >
            <Download aria-hidden="true" className="h-4 w-4" />
            <span>CSV export locked (mismatched fixture)</span>
          </button>
        </div>

        <section
          role="status"
          className="flex flex-col gap-md rounded-md border border-warning/40 border-l-[3px] border-l-warning bg-warning-soft p-lg text-ink"
        >
          <h2 className="font-ui text-section text-warning">
            Supply plan &amp; CSV export locked (mismatched fixture)
          </h2>
          <p className="max-w-[70ch] font-body text-body-md text-ink">
            Run <code className="font-mono">{activeResult.run_id}</code> comes
            from a static contract fixture that does not match the submitted
            request snapshot. Export and verified plan display are withheld to
            prevent mismatched allocations and metadata.
          </p>

          {activeResultConsistency &&
            activeResultConsistency.reasons.length > 0 && (
              <ul className="list-disc space-y-1 rounded-sm border border-warning/30 bg-surface p-md pl-8 font-body text-caption text-ink">
                {activeResultConsistency.reasons.map((r, i) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
            )}

          <div className="flex flex-wrap gap-xs">
            {canLoadMatchedPreset && (
              <button
                type="button"
                onClick={() => {
                  actions.loadMatchedFixtureDraft();
                  actions.setActiveTab("optimize");
                }}
                className="wv-transition inline-flex min-h-[42px] items-center rounded-md border border-ink/20 bg-action px-md py-2 font-ui text-ui font-semibold text-on-action hover:bg-action-hover"
              >
                Load matched paired fixture draft
              </button>
            )}
            <button
              type="button"
              onClick={() => actions.setActiveTab("optimize")}
              className="wv-transition inline-flex min-h-[42px] items-center rounded-md border border-border-strong bg-surface px-md py-2 font-ui text-ui font-medium text-ink hover:bg-surface-soft"
            >
              Return to Optimize
            </button>
          </div>
        </section>
      </div>
    );
  }

  // STATE 3: VERIFIED OPTIMAL PLAN (FRESH OR STALE — CSV STRICTLY LOCKED WHEN STALE)
  const plan = activeResult.plan;
  const communityMap = new Map(
    lastSolvedRequest.communities.map((c) => [c.id, c])
  );
  const budget = computeResourceBudgetBreakdown(plan, lastSolvedRequest);
  const communityRows = buildCommunityCoverageSeries(
    plan,
    lastSolvedRequest,
    AGGREGATE_SCENARIO_KEY
  );
  const corridorRows = buildCorridorUtilizationRows(
    plan,
    lastSolvedRequest,
    nodeNameById
  );
  const scenarioRows = buildScenarioShortageSeries(plan, lastSolvedRequest);

  async function handleCopyCsv() {
    if (!csvPayload || !navigator.clipboard?.writeText) return;
    try {
      await navigator.clipboard.writeText(csvPayload);
      setCopiedCsv(true);
      if (copyTimerRef.current !== null) {
        clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = setTimeout(() => {
        setCopiedCsv(false);
        copyTimerRef.current = null;
      }, 1800);
    } catch {
      // Clipboard blocked in headless context
    }
  }

  return (
    <div data-route-view="plan" className="flex flex-1 flex-col gap-lg">
      {/* 1. Page Header Row — Single Authoritative Primary CSV Export CTA */}
      <div className="flex flex-wrap items-end justify-between gap-md border-b border-border pb-md">
        <div className="max-w-[54ch]">
          <h1
            id="main-content"
            tabIndex={-1}
            className="font-display text-page-title-mobile text-ink sm:text-page-title-tablet desktop:text-page-title"
          >
            ADVISORY SUPPLY PLAN
          </h1>
          <p className="mt-1 font-body text-body-md text-body">
            <strong className="font-mono text-ink tabular-nums">
              {formatKg(budget.totalAllocatedKg, 0)} Recommended Allocation
            </strong>{" "}
            · Advisory simulation output only — never triggers physical dispatch
            or vehicle schedules.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-xs">
          <button
            type="button"
            disabled={!exportAllowed}
            onClick={() => setShowCsvDrawer((prev) => !prev)}
            className="wv-transition inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-border-strong bg-surface px-md py-2 font-ui text-ui font-medium text-ink hover:bg-surface-soft disabled:cursor-not-allowed disabled:bg-disabled disabled:text-on-disabled"
          >
            <FileSpreadsheet aria-hidden="true" className="h-4 w-4" />
            <span>
              {showCsvDrawer ? "Hide CSV preview" : "Preview CSV payload"}
            </span>
          </button>

          <button
            type="button"
            disabled={!exportAllowed}
            onClick={() => {
              if (exportAllowed) {
                triggerCsvDownload(activeResult, lastSolvedRequest);
              }
            }}
            className="wv-transition inline-flex min-h-[44px] items-center gap-xs rounded-md border border-ink/20 bg-action px-md py-2.5 font-ui text-ui font-semibold text-on-action hover:bg-action-hover disabled:cursor-not-allowed disabled:border-border disabled:bg-disabled disabled:text-on-disabled"
          >
            <Download aria-hidden="true" className="h-4 w-4" />
            <span>
              {isResultStale
                ? "CSV export locked (stale)"
                : "Download verified CSV"}
            </span>
          </button>
        </div>
      </div>

      {/* 2. Single Deep-Teal Report Summary Header */}
      <section className="dark-surface flex flex-col gap-md rounded-lg bg-deep-teal p-lg text-on-rail">
        <div className="grid grid-cols-1 items-center gap-md desktop:grid-cols-12">
          <div className="flex flex-col gap-xs desktop:col-span-5">
            <div className="flex flex-wrap items-center gap-xs">
              <span className="font-mono text-technical text-action-soft">
                Pre-Closure {lastSolvedRequest.dispatch_window_days}-Day Window
                · {activeResult.run_id}
              </span>
              {isResultStale && (
                <StatusIndicator tone="warn" label="Stale snapshot" compact />
              )}
            </div>
            <p className="font-mono text-metric text-on-rail tabular-nums">
              {formatKg(budget.totalAllocatedKg, 0)}
            </p>
            <span className="font-ui text-caption text-on-rail/80">
              Total Recommended Grain Allocation (Deterministic HiGHS LP)
            </span>
          </div>

          <div className="grid grid-cols-2 gap-sm tabular-nums sm:grid-cols-4 desktop:col-span-7">
            <div className="rounded-sm border border-white/15 bg-white/5 p-sm">
              <span className="block font-ui text-caption text-on-rail/75">
                Remaining Stock
              </span>
              <span className="font-mono text-ui font-medium text-on-rail">
                {formatKg(budget.remainingDepotStockKg, 0)}
              </span>
            </div>
            <div className="rounded-sm border border-white/15 bg-white/5 p-sm">
              <span className="block font-ui text-caption text-on-rail/75">
                Unused Cap
              </span>
              <span className="font-mono text-ui font-medium text-on-rail">
                {formatKg(budget.unusedDispatchCapKg, 0)}
              </span>
            </div>
            <div className="rounded-sm border border-white/15 bg-white/5 p-sm">
              <span className="block font-ui text-caption text-on-rail/75">
                Min Coverage
              </span>
              <span className="font-mono text-ui font-medium text-action">
                {formatPct(plan.minimum_coverage_ratio)}
              </span>
            </div>
            <div className="rounded-sm border border-white/15 bg-white/5 p-sm">
              <span className="block font-ui text-caption text-on-rail/75">
                Weighted Unmet
              </span>
              <span className="font-mono text-ui font-medium text-peach">
                {formatKg(plan.weighted_unmet_kg)}
              </span>
            </div>
          </div>
        </div>

        {/* Mutually Exclusive Depot Stock Allocation Bar */}
        <div className="flex flex-col gap-xs border-t border-white/15 pt-sm">
          <div
            className="flex h-2.5 w-full overflow-hidden rounded-xs bg-white/15"
            role="img"
            aria-label={
              budget.availableStockKg > 0
                ? `Warehouse stock allocation bar: ${formatKg(budget.totalAllocatedKg, 0)} recommended allocation, ${formatKg(budget.unusedDispatchCapKg, 0)} unused effective dispatch budget, ${formatKg(budget.dispatchCappedReserveKg, 0)} stock above dispatch cap (total remaining depot stock: ${formatKg(budget.remainingDepotStockKg, 0)})`
                : "Warehouse stock allocation bar: 0 kg available depot stock"
            }
          >
            {budget.availableStockKg > 0 && (
              <>
                <div
                  className="h-full bg-action"
                  style={{ width: `${budget.deliveredStockPct}%` }}
                />
                <div
                  className="h-full bg-action-soft/65"
                  style={{ width: `${budget.unusedBudgetStockPct}%` }}
                />
                <div
                  className="h-full bg-white/30"
                  style={{ width: `${budget.aboveBudgetStockPct}%` }}
                />
              </>
            )}
          </div>
          <div className="flex flex-wrap justify-between gap-xs font-mono text-technical text-on-rail/80 tabular-nums">
            <span>
              Allocated: {formatKg(budget.totalAllocatedKg, 0)} · Unused Budget:{" "}
              {formatKg(budget.unusedDispatchCapKg, 0)} · Above Cap:{" "}
              {formatKg(budget.dispatchCappedReserveKg, 0)} (Total Remaining:{" "}
              {formatKg(budget.remainingDepotStockKg, 0)})
            </span>
            <span>
              Worst Unmet: {formatKg(plan.worst_unmet_kg)} · Floor:{" "}
              {formatPct(lastSolvedRequest.minimum_coverage_target, 0)}
            </span>
          </div>
        </div>
      </section>

      {/* 3. Community Deliveries Table & Directed Aggregate Corridor Flows */}
      <div className="grid grid-cols-1 items-start gap-lg desktop:grid-cols-12">
        {/* Left 6 Columns: Recommended Community Deliveries */}
        <section className="flex flex-col gap-md rounded-md border border-border bg-surface p-lg desktop:col-span-6">
          <div className="flex items-start justify-between gap-xs">
            <div>
              <h2 className="font-ui text-section text-ink">
                Recommended Community Deliveries
              </h2>
              <p className="font-body text-caption text-muted">
                Pre-closure delivery quantity, post-delivery storage
                utilization, minimum coverage, and remaining unmet demand
              </p>
            </div>
            <span className="font-mono text-technical text-muted">
              {communityRows.length} Communities
            </span>
          </div>

          <div
            tabIndex={0}
            role="region"
            aria-labelledby="deliveries-table-caption"
            className="wv-table-scroll border border-border"
          >
            <table className="w-full border-collapse text-left tabular-nums">
              <caption id="deliveries-table-caption" className="visually-hidden">
                Recommended pre-closure grain deliveries per community with
                source provenance, storage utilization, minimum coverage, and
                unmet demand
              </caption>
              <thead>
                <tr className="border-b border-border bg-surface-soft font-ui text-caption text-muted">
                  <th scope="col" className="px-sm py-sm font-semibold text-ink">
                    Community
                  </th>
                  <th
                    scope="col"
                    className="px-sm py-sm text-right font-semibold text-ink"
                  >
                    Delivery (kg)
                  </th>
                  <th
                    scope="col"
                    className="px-sm py-sm text-right font-semibold text-ink"
                  >
                    Storage
                  </th>
                  <th
                    scope="col"
                    className="px-sm py-sm text-right font-semibold text-ink"
                  >
                    Min Cov.
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border font-mono text-technical">
                {communityRows.map((row) => {
                  const comm = communityMap.get(row.communityId);
                  const postDeliveryStock =
                    row.currentStockKg + row.allocatedKg;
                  return (
                    <tr key={row.communityId} className="hover:bg-canvas/70">
                      <th scope="row" className="px-sm py-sm text-left">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-ui text-ui font-medium text-ink">
                            {row.name}
                          </span>
                          {comm && (
                            <SourceBadge source={comm.operational_source} />
                          )}
                        </div>
                        <span className="mt-0.5 block font-mono text-technical text-muted">
                          Weighted unmet:{" "}
                          <strong
                            className={
                              row.weightedUnmetKg !== null &&
                              row.weightedUnmetKg > 0
                                ? "text-error"
                                : "text-deep-teal"
                            }
                          >
                            {row.weightedUnmetKg !== null
                              ? formatKg(row.weightedUnmetKg)
                              : "N/A"}
                          </strong>{" "}
                          · Worst:{" "}
                          {row.worstUnmetKg !== null
                            ? formatKg(row.worstUnmetKg)
                            : "N/A"}
                        </span>
                      </th>
                      <td className="px-sm py-sm text-right font-semibold text-deep-teal">
                        {formatKg(row.allocatedKg)}
                      </td>
                      <td className="px-sm py-sm text-right text-body">
                        <div>{row.storageUsedPct.toFixed(0)}%</div>
                        <div className="text-[12px] text-muted">
                          {formatKg(postDeliveryStock, 0)} /{" "}
                          {formatKg(row.storageCapacityKg, 0)}
                        </div>
                      </td>
                      <td className="px-sm py-sm text-right font-medium text-ink">
                        {formatPct(row.coverageRatio)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* Right 6 Columns: Aggregate Directed Corridor Flows + Compact Map */}
        <section className="flex flex-col gap-md rounded-md border border-border bg-surface p-lg desktop:col-span-6">
          <div className="flex items-start justify-between gap-xs">
            <div>
              <h2 className="font-ui text-section text-ink">
                Directed Corridor Flows (Aggregate)
              </h2>
              <p className="font-body text-caption text-muted">
                Aggregate modeled edge flows only — not unique vehicle routes or
                dispatch schedules
              </p>
            </div>
            <span className="font-mono text-technical text-muted">
              {corridorRows.length} Active Edge(s)
            </span>
          </div>

          {networkSeed && (
            <ZanskarTerrainMap
              mode="plan"
              seed={networkSeed}
              draft={lastSolvedRequest}
              selectedNodeId={state.selectedNodeId}
              selectedRoadId={state.selectedRoadId}
              activeFlows={plan.flows}
              allocations={plan.allocations}
              contextScenarioId={lastSolvedRequest.scenarios[0]?.id ?? null}
              onSelectNode={actions.selectNode}
              onSelectRoad={actions.selectRoad}
            />
          )}

          {corridorRows.length > 0 ? (
            <div
              tabIndex={0}
              role="region"
              aria-labelledby="corridor-flows-caption"
              className="wv-table-scroll border border-border"
            >
              <table className="w-full border-collapse text-left tabular-nums">
                <caption
                  id="corridor-flows-caption"
                  className="visually-hidden"
                >
                  Aggregate directed grain flows along modeled corridors with
                  capacity utilization
                </caption>
                <thead>
                  <tr className="border-b border-border bg-surface-soft font-ui text-caption text-muted">
                    <th
                      scope="col"
                      className="px-sm py-sm font-semibold text-ink"
                    >
                      Corridor
                    </th>
                    <th
                      scope="col"
                      className="px-sm py-sm text-right font-semibold text-ink"
                    >
                      Flow / Cap (kg)
                    </th>
                    <th
                      scope="col"
                      className="px-sm py-sm text-right font-semibold text-ink"
                    >
                      Util.
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border font-mono text-technical">
                  {corridorRows.map((row) => (
                    <tr
                      key={`${row.roadId}-${row.fromId}-${row.toId}`}
                      className="hover:bg-canvas/70"
                    >
                      <th scope="row" className="px-sm py-sm text-left">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-ui text-ui font-medium text-ink">
                            {row.fromName} → {row.toName}
                          </span>
                          {row.isParallel && (
                            <span className="rounded-xs border border-action-strong/35 bg-action-soft px-1.5 py-0.5 font-mono text-technical text-deep-teal">
                              Parallel
                            </span>
                          )}
                          {row.isAtCapacity && (
                            <span className="rounded-xs border border-error/35 bg-error-soft px-1.5 py-0.5 font-ui text-caption font-semibold text-error">
                              At Cap
                            </span>
                          )}
                          {!row.isAtCapacity && row.isNearCapacity && (
                            <span className="rounded-xs border border-warning/35 bg-warning-soft px-1.5 py-0.5 font-ui text-caption font-semibold text-warning">
                              Near Cap
                            </span>
                          )}
                        </div>
                        <span className="block text-[12px] text-muted">
                          {row.roadId}
                        </span>
                      </th>
                      <td className="px-sm py-sm text-right font-medium text-deep-teal">
                        {formatKg(row.quantityKg)}
                        {row.capacityKg !== null
                          ? ` / ${formatKg(row.capacityKg, 0)}`
                          : ""}
                      </td>
                      <td className="px-sm py-sm text-right text-ink">
                        {row.utilizationPct !== null
                          ? `${row.utilizationPct.toFixed(0)}%`
                          : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="rounded-sm border border-border bg-surface-soft p-sm font-body text-caption text-muted">
              No positive corridor flows emitted (&gt; 1e-7 kg).
            </p>
          )}
        </section>
      </div>

      {/* 4. Scenario Outcomes & Editorial Interpretation / Limitations */}
      <div className="grid grid-cols-1 gap-lg desktop:grid-cols-12">
        <section className="flex flex-col gap-sm rounded-md border border-border bg-surface p-lg desktop:col-span-7">
          <h2 className="font-ui text-title text-ink">
            Scenario Outcomes &amp; Unmet Demand
          </h2>
          <div
            tabIndex={0}
            role="region"
            aria-labelledby="plan-scenarios-caption"
            className="wv-table-scroll border border-border"
          >
            <table className="w-full border-collapse text-left tabular-nums">
              <caption id="plan-scenarios-caption" className="visually-hidden">
                Per-scenario total requirement, unmet demand, and minimum
                community coverage
              </caption>
              <thead>
                <tr className="border-b border-border bg-surface-soft font-ui text-caption text-muted">
                  <th scope="col" className="px-sm py-sm font-semibold text-ink">
                    Scenario
                  </th>
                  <th
                    scope="col"
                    className="px-sm py-sm text-right font-semibold text-ink"
                  >
                    Weight
                  </th>
                  <th
                    scope="col"
                    className="px-sm py-sm text-right font-semibold text-ink"
                  >
                    Requirement
                  </th>
                  <th
                    scope="col"
                    className="px-sm py-sm text-right font-semibold text-ink"
                  >
                    Unmet (kg)
                  </th>
                  <th
                    scope="col"
                    className="px-sm py-sm text-right font-semibold text-ink"
                  >
                    Min Cov.
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border font-mono text-technical">
                {scenarioRows.map((sc) => (
                  <tr key={sc.scenarioId}>
                    <th
                      scope="row"
                      className="px-sm py-sm font-ui text-ui font-medium text-ink"
                    >
                      {sc.shortLabel}
                    </th>
                    <td className="px-sm py-sm text-right text-body">
                      {sc.weightPct}%
                    </td>
                    <td className="px-sm py-sm text-right text-body">
                      {formatKg(sc.totalRequirementKg, 0)}
                    </td>
                    <td
                      className={`px-sm py-sm text-right font-medium ${
                        sc.totalUnmetKg > 0 ? "text-error" : "text-deep-teal"
                      }`}
                    >
                      {formatKg(sc.totalUnmetKg)}
                    </td>
                    <td className="px-sm py-sm text-right text-ink">
                      {formatPct(sc.minCoverageRatio)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <aside className="flex flex-col justify-center gap-xs rounded-md border border-border bg-surface-soft p-lg desktop:col-span-5">
          <h2 className="font-ui text-title text-ink">
            Interpretation &amp; Advisory Limitations
          </h2>
          <p className="max-w-[65ch] font-editorial text-editorial text-body">
            This plan is an advisory prepositioning simulation built on
            historical Census 2011 population, OpenStreetMap geography, and
            synthetic operational defaults unless modified by the operator.
            Fairness guarantees apply strictly to the submitted planning
            scenarios and do not represent live inventory or physical dispatch
            orders.
          </p>
        </aside>
      </div>

      {/* 5. Collapsible Technical Audit & Provenance Metadata */}
      <details className="rounded-md border border-border bg-surface p-lg">
        <summary className="cursor-pointer font-ui text-title text-ink">
          Technical Audit &amp; Provenance Metadata
        </summary>
        <div className="mt-md space-y-sm border-t border-border pt-md font-mono text-technical text-body">
          <div className="flex flex-wrap gap-x-lg gap-y-xs">
            <div>Run ID: {activeResult.run_id}</div>
            <div>Schema: v{activeResult.schema_version}</div>
            <div>Solver: {activeResult.solver_version}</div>
            <div>Runtime: {activeResult.runtime_ms.toFixed(1)} ms</div>
          </div>
          <div className="break-all">
            Input SHA-256: {activeResult.input_sha256}
          </div>
          <div className="font-body text-caption">
            <strong className="text-ink">Submitted Scenarios:</strong>{" "}
            {lastSolvedRequest.scenarios
              .map(
                (s) =>
                  `${s.label.split(" (")[0]} (${Math.round(s.weight * 100)}%, ${s.source.kind})`
              )
              .join(" · ")}
          </div>
          <div className="font-body text-caption">
            <strong className="text-ink">
              Warehouse Source (
              {lastSolvedRequest.warehouse_operational_source.kind}):
            </strong>{" "}
            {lastSolvedRequest.warehouse_operational_source.reference}
          </div>
          <div className="font-body text-caption">
            <strong className="text-ink">Data Attribution:</strong> Population ©
            Census of India 2011 (ORGI) · Geography © OpenStreetMap contributors
            (ODbL 1.0) · Elevation Mapzen / AWS Open Data Terrain Tiles ·
            Weather Open-Meteo (CC-BY 4.0)
          </div>
          {activeResult.warnings.length > 0 && (
            <div className="rounded-sm border border-warning/35 bg-warning-soft p-sm font-body text-caption text-warning">
              <strong>Warnings:</strong> {activeResult.warnings.join(" · ")}
            </div>
          )}
        </div>
      </details>

      {/* 6. In-Screen Verified CSV Preview Drawer */}
      {showCsvDrawer && exportAllowed && csvPayload && (
        <section className="dark-surface flex flex-col gap-md rounded-lg bg-deep-teal p-lg text-on-rail">
          <div className="flex flex-wrap items-center justify-between gap-sm">
            <div>
              <span className="font-mono text-technical text-action">
                Verified Export Preview · Deterministic RFC 4180 CSV · Formula
                Injection Protected
              </span>
              <h2
                ref={csvDrawerHeadingRef}
                tabIndex={-1}
                className="font-mono text-title text-on-rail"
              >
                wintervault-plan-{activeResult.run_id}.csv
              </h2>
            </div>
            <div className="flex items-center gap-xs">
              <button
                type="button"
                onClick={() => void handleCopyCsv()}
                className="wv-transition inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-ink/20 bg-action px-md py-1.5 font-ui text-ui font-semibold text-on-action hover:bg-action-hover"
              >
                {copiedCsv ? (
                  <Check aria-hidden="true" className="h-4 w-4" />
                ) : (
                  <Copy aria-hidden="true" className="h-4 w-4" />
                )}
                <span>{copiedCsv ? "Copied" : "Copy CSV Payload"}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowCsvDrawer(false)}
                className="wv-transition min-h-[40px] rounded-md border border-white/25 bg-white/10 px-md py-1.5 font-ui text-ui text-on-rail hover:bg-white/20"
              >
                Close
              </button>
            </div>
          </div>
          <pre className="overflow-x-auto rounded-sm border border-white/15 bg-ink p-md font-mono text-technical text-action-soft">
            {csvPayload}
          </pre>
        </section>
      )}
    </div>
  );
}
