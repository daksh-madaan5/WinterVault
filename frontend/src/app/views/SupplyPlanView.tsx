import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, Download, FileSpreadsheet } from "lucide-react";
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

  useEffect(() => {
    if (showCsvDrawer && csvDrawerHeadingRef.current) {
      csvDrawerHeadingRef.current.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
      csvDrawerHeadingRef.current.focus();
    }
  }, [showCsvDrawer]);

  const isConsistent = activeResultConsistency?.compatible === true;
  const exportAllowed = canExportPlanCsv({
    activeResult,
    lastSolvedRequest,
    isResultStale,
    isResultConsistent: isConsistent,
  });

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

  if (
    !activeResult ||
    activeResult.status !== "optimal" ||
    !activeResult.plan ||
    !lastSolvedRequest
  ) {
    return (
      <section
        data-route-view="plan"
        className="flex flex-col items-start gap-gutter-md rounded-canvas bg-light-surface-container-lowest p-gutter-xl shadow-sm"
      >
        <span className="rounded-full bg-light-surface-container-low px-3 py-1 font-label text-label-sm text-light-on-surface-variant">
          Prerequisite Required · Verified Optimal Plan
        </span>
        <h1
          id="main-content"
          tabIndex={-1}
          className="font-display text-headline-lg text-dark-green-ink"
        >
          Verified advisory supply plan
        </h1>
        <p className="max-w-[65ch] font-body text-body-md text-light-on-surface-variant">
          {activeResult && activeResult.status !== "optimal"
            ? `Supply plan and CSV export are unavailable because the latest run status is '${activeResult.status}'.`
            : "No optimal supply plan is available yet. Run Optimize to generate verified per-community deliveries, aggregate corridor flows, technical audit metadata, and RFC 4180 CSV export."}
        </p>
        <div className="flex flex-wrap items-center gap-gutter-sm">
          <button
            type="button"
            onClick={() => actions.setActiveTab("optimize")}
            className="wv-transition inline-flex min-h-[40px] items-center rounded-full bg-vibrant-lime px-gutter-lg py-2 font-label text-label-lg text-dark-green-ink hover:bg-pale-lime"
          >
            Go to Optimize →
          </button>
          <button
            type="button"
            onClick={() => actions.setActiveTab("scenarios")}
            className="wv-transition inline-flex min-h-[40px] items-center rounded-full bg-light-surface-container-low px-gutter-md py-2 font-label text-label-md text-dark-green-ink hover:bg-alpine-sage"
          >
            Edit Assumptions
          </button>
        </div>
      </section>
    );
  }

  if (!isConsistent) {
    return (
      <section
        role="status"
        data-route-view="plan"
        className="flex flex-col gap-gutter-md rounded-canvas bg-warn-bg p-gutter-xl text-warn-ink"
      >
        <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
          <h1
            id="main-content"
            tabIndex={-1}
            className="font-display text-headline-lg text-warn-ink"
          >
            Supply plan &amp; CSV export locked (mismatched fixture)
          </h1>
          <button
            type="button"
            disabled
            className="inline-flex min-h-[40px] cursor-not-allowed items-center gap-2 rounded-full bg-white/60 px-gutter-md py-2 font-label text-label-md text-warn-ink/70"
          >
            <Download aria-hidden="true" className="h-4 w-4" />
            <span>CSV export locked (mismatched fixture)</span>
          </button>
        </div>

        <p className="max-w-[70ch] font-body text-body-md">
          Run <code>{activeResult.run_id}</code> comes from a static contract
          fixture that does not match the submitted request snapshot. Export and
          verified plan display are withheld to prevent mismatched allocations
          and metadata.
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

  async function handleCopyCsv() {
    if (!csvPayload || !navigator.clipboard?.writeText) return;
    try {
      await navigator.clipboard.writeText(csvPayload);
      setCopiedCsv(true);
      setTimeout(() => setCopiedCsv(false), 1800);
    } catch {
      // Clipboard blocked in headless context
    }
  }

  return (
    <div data-route-view="plan" className="flex flex-col gap-gutter-md">
      {/* 1. Deep Forest Advisory Recommendation Header */}
      <section className="forest-scope flex flex-col gap-gutter-md rounded-canvas bg-deep-forest p-gutter-lg text-white">
        <div className="grid grid-cols-1 items-center gap-gutter-md lg:grid-cols-12">
          <div className="flex flex-col gap-gutter-xs lg:col-span-6">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-label text-label-sm text-pale-lime">
                Advisory Planning Recommendation · Pre-Closure{" "}
                {lastSolvedRequest.dispatch_window_days}-Day Window
              </span>
              {isResultStale && (
                <StatusIndicator tone="warn" label="Stale snapshot" compact />
              )}
            </div>
            <h1
              id="main-content"
              tabIndex={-1}
              className="font-display text-display-lg-mobile text-white tabular-nums"
            >
              {formatKg(budget.totalAllocatedKg, 0)} Recommended Allocation
            </h1>
            <p className="font-body text-body-sm text-pale-lime">
              Advisory simulation output only — this platform never triggers
              physical dispatch or generates vehicle schedules. Allocations
              minimize scenario-weighted unmet demand within depot and corridor
              limits.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-gutter-xs tabular-nums sm:grid-cols-4 lg:col-span-6">
            <div className="rounded-secondary bg-white/10 p-3">
              <span className="block font-label text-label-sm text-pale-lime">
                Remaining Stock
              </span>
              <span className="font-headline text-headline-sm text-white">
                {formatKg(budget.remainingDepotStockKg, 0)}
              </span>
            </div>
            <div className="rounded-secondary bg-white/10 p-3">
              <span className="block font-label text-label-sm text-pale-lime">
                Unused Cap
              </span>
              <span className="font-headline text-headline-sm text-white">
                {formatKg(budget.unusedDispatchCapKg, 0)}
              </span>
            </div>
            <div className="rounded-secondary bg-white/10 p-3">
              <span className="block font-label text-label-sm text-pale-lime">
                Min Coverage
              </span>
              <span className="font-headline text-headline-sm text-vibrant-lime">
                {formatPct(plan.minimum_coverage_ratio)}
              </span>
            </div>
            <div className="rounded-secondary bg-white/10 p-3">
              <span className="block font-label text-label-sm text-pale-lime">
                Weighted Unmet
              </span>
              <span className="font-headline text-headline-sm text-white">
                {formatKg(plan.weighted_unmet_kg)}
              </span>
            </div>
          </div>
        </div>

        {/* Depot Stock vs Dispatch Capacity Utilization Bar */}
        <div className="flex flex-col gap-1.5 border-t border-white/10 pt-gutter-sm">
          <div
            className="flex h-2.5 w-full overflow-hidden rounded-full bg-white/15"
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
                  className="h-full bg-vibrant-lime"
                  style={{ width: `${budget.deliveredStockPct}%` }}
                  title={`Recommended Allocation: ${formatKg(budget.totalAllocatedKg, 0)}`}
                />
                <div
                  className="h-full bg-pale-lime/55"
                  style={{ width: `${budget.unusedBudgetStockPct}%` }}
                  title={`Unused Effective Budget: ${formatKg(budget.unusedDispatchCapKg, 0)}`}
                />
                <div
                  className="h-full bg-white/30"
                  style={{ width: `${budget.aboveBudgetStockPct}%` }}
                  title={`Stock Above Dispatch Cap: ${formatKg(budget.dispatchCappedReserveKg, 0)}`}
                />
              </>
            )}
          </div>
          <div className="flex flex-wrap justify-between gap-2 font-label text-[11px] text-pale-lime tabular-nums">
            <span>
              Allocated: {formatKg(budget.totalAllocatedKg, 0)} · Unused Budget:{" "}
              {formatKg(budget.unusedDispatchCapKg, 0)} · Above Cap:{" "}
              {formatKg(budget.dispatchCappedReserveKg, 0)} (Total Remaining:{" "}
              {formatKg(budget.remainingDepotStockKg, 0)})
            </span>
            <span>
              Worst-Scenario Unmet: {formatKg(plan.worst_unmet_kg)} · Hard
              Floor: {formatPct(lastSolvedRequest.minimum_coverage_target, 0)}
            </span>
          </div>
        </div>
      </section>

      {/* 2. Community Allocations & 3. Directed Aggregate Corridor Flows */}
      <div className="grid grid-cols-1 items-start gap-gutter-md lg:grid-cols-12">
        {/* Left 6 Columns: Recommended Community Deliveries */}
        <section className="flex flex-col gap-gutter-md rounded-canvas bg-light-surface-container-lowest p-gutter-lg shadow-sm lg:col-span-6">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-headline-md text-dark-green-ink">
                Recommended Community Deliveries
              </h2>
              <span className="font-body text-body-sm text-light-on-surface-variant">
                Pre-closure delivery quantity, storage utilization, minimum
                coverage, and remaining shortages
              </span>
            </div>
            <span className="font-label text-label-sm text-light-on-surface-variant">
              {communityRows.length} Communities
            </span>
          </div>

          <div className="flex flex-col gap-gutter-sm tabular-nums">
            {communityRows.map((row) => {
              const comm = communityMap.get(row.communityId);
              const postDeliveryStock = row.currentStockKg + row.allocatedKg;
              return (
                <div
                  key={row.communityId}
                  className="flex flex-col gap-2 rounded-secondary bg-light-surface-container-low p-gutter-sm"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-headline text-headline-sm text-dark-green-ink">
                          {row.name}
                        </span>
                        {comm && (
                          <SourceBadge source={comm.operational_source} />
                        )}
                      </div>
                      <span className="mt-0.5 block font-body text-body-sm text-light-on-surface-variant">
                        Min Coverage:{" "}
                        <strong className="text-dark-green-ink">
                          {formatPct(row.coverageRatio)}
                        </strong>{" "}
                        · Weighted Unmet:{" "}
                        <strong
                          className={
                            row.weightedUnmetKg !== null &&
                            row.weightedUnmetKg > 0
                              ? "text-shortage-ink"
                              : "text-deep-forest"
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
                    </div>
                    <span className="font-display text-headline-sm text-deep-forest">
                      {formatKg(row.allocatedKg)}
                    </span>
                  </div>

                  {/* Storage Utilization Bar */}
                  <div className="flex flex-col gap-1">
                    <div className="flex justify-between font-label text-[11px] text-light-on-surface-variant">
                      <span>
                        Post-delivery stock: {formatKg(postDeliveryStock, 0)} /{" "}
                        {formatKg(row.storageCapacityKg, 0)} storage cap
                      </span>
                      <span>{row.storageUsedPct.toFixed(0)}% used</span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-alpine-sage">
                      <div
                        className="h-full rounded-full bg-deep-forest"
                        style={{ width: `${row.storageUsedPct}%` }}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Explicit CSV Export & Preview Actions */}
          <div className="mt-auto flex flex-wrap items-center gap-gutter-sm pt-2">
            <button
              type="button"
              disabled={!exportAllowed}
              onClick={() => {
                if (exportAllowed) {
                  triggerCsvDownload(activeResult, lastSolvedRequest);
                }
              }}
              className="wv-transition inline-flex min-h-[40px] items-center gap-2 rounded-full bg-vibrant-lime px-gutter-md py-2 font-label text-label-md text-dark-green-ink hover:bg-pale-lime disabled:cursor-not-allowed disabled:bg-light-surface-container disabled:text-light-on-surface-variant"
            >
              <Download aria-hidden="true" className="h-4 w-4" />
              <span>
                {isResultStale
                  ? "CSV export locked (stale)"
                  : "Download verified CSV"}
              </span>
            </button>
            <button
              type="button"
              disabled={!exportAllowed}
              onClick={() => setShowCsvDrawer((prev) => !prev)}
              className="wv-transition inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-light-surface-container-low px-gutter-md py-2 font-label text-label-md text-dark-green-ink hover:bg-alpine-sage disabled:cursor-not-allowed disabled:opacity-50"
            >
              <FileSpreadsheet aria-hidden="true" className="h-4 w-4" />
              <span>
                {showCsvDrawer ? "Hide CSV preview" : "Preview CSV payload"}
              </span>
            </button>
          </div>
        </section>

        {/* Right 6 Columns: Aggregate Directed Corridor Flows + Utilization + Audit */}
        <section className="flex flex-col justify-between gap-gutter-md rounded-canvas bg-light-surface-container-lowest p-gutter-lg shadow-sm lg:col-span-6">
          <div className="flex flex-col gap-gutter-sm">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-headline-md text-dark-green-ink">
                  Directed Corridor Flows (Aggregate)
                </h2>
                <span className="font-body text-body-sm text-light-on-surface-variant">
                  Aggregate modeled edge flows only — not unique vehicle routes
                  or dispatch schedules
                </span>
              </div>
              <span className="font-label text-label-sm text-light-on-surface-variant">
                {corridorRows.length} Active Edge(s)
              </span>
            </div>

            {/* Compact MapLibre GL Terrain Flow Preview */}
            {networkSeed && (
              <div className="rounded-panel">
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
              </div>
            )}

            {/* Corridor Flows with Capacity Utilization Bars */}
            <div className="flex flex-col gap-2 font-body text-body-sm tabular-nums">
              {corridorRows.length > 0 ? (
                corridorRows.map((row) => (
                  <div
                    key={`${row.roadId}-${row.fromId}-${row.toId}`}
                    className="flex flex-col gap-1.5 rounded-secondary bg-light-surface-container-low px-3 py-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5 text-dark-green-ink">
                        <span className="font-semibold">
                          {row.fromName} → {row.toName}
                        </span>
                        <span className="font-mono text-[11px] text-light-on-surface-variant">
                          ({row.roadId})
                        </span>
                        {row.isParallel && (
                          <span className="rounded-full bg-pale-lime px-2 py-0.5 font-label text-[10px] font-semibold text-dark-green-ink">
                            Parallel
                          </span>
                        )}
                        {row.isAtCapacity && (
                          <span className="rounded-full bg-shortage-bg px-2 py-0.5 font-label text-[10px] font-semibold text-shortage-ink">
                            At Cap
                          </span>
                        )}
                        {!row.isAtCapacity && row.isNearCapacity && (
                          <span className="rounded-full bg-warn-bg px-2 py-0.5 font-label text-[10px] font-semibold text-warn-ink">
                            Near Cap
                          </span>
                        )}
                      </div>
                      <span className="font-label font-semibold text-deep-forest">
                        {formatKg(row.quantityKg)}
                        {row.capacityKg !== null
                          ? ` / ${formatKg(row.capacityKg, 0)}`
                          : ""}
                        {row.utilizationPct !== null
                          ? ` (${row.utilizationPct.toFixed(0)}%)`
                          : ""}
                      </span>
                    </div>

                    {row.utilizationPct !== null && (
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-alpine-sage">
                        <div
                          className={`h-full rounded-full ${
                            row.isAtCapacity
                              ? "bg-shortage-terra"
                              : row.isNearCapacity
                                ? "bg-warn-amber"
                                : "bg-deep-forest"
                          }`}
                          style={{ width: `${row.utilizationPct}%` }}
                        />
                      </div>
                    )}
                  </div>
                ))
              ) : (
                <p className="rounded-control bg-light-surface-container-low p-3 text-light-on-surface-variant">
                  No positive corridor flows emitted (&gt; 1e-7 kg).
                </p>
              )}
            </div>
          </div>
        </section>
      </div>

      {/* 4. Full-Width Progressive Disclosure: Technical Audit & Provenance Metadata */}
      <details className="rounded-canvas bg-light-surface-container-lowest p-gutter-lg shadow-sm">
        <summary className="cursor-pointer font-headline text-headline-sm text-dark-green-ink">
          Technical Audit &amp; Provenance Metadata
        </summary>
        <div className="mt-gutter-sm space-y-2 font-mono text-mono-sm text-light-on-surface-variant">
          <div className="grid grid-cols-1 gap-gutter-xs sm:grid-cols-2 lg:grid-cols-4">
            <div>Run ID: {activeResult.run_id}</div>
            <div>Schema: v{activeResult.schema_version}</div>
            <div>Solver: {activeResult.solver_version}</div>
            <div>Runtime: {activeResult.runtime_ms.toFixed(1)} ms</div>
          </div>
          <div className="break-all">
            Input SHA-256: {activeResult.input_sha256}
          </div>
          <div className="font-body text-body-sm">
            <strong className="text-dark-green-ink">
              Submitted Scenarios:
            </strong>{" "}
            {lastSolvedRequest.scenarios
              .map(
                (s) =>
                  `${s.label.split(" (")[0]} (${Math.round(s.weight * 100)}%, ${s.source.kind})`
              )
              .join(" · ")}
          </div>
          <div className="font-body text-body-sm">
            <strong className="text-dark-green-ink">
              Warehouse Source (
              {lastSolvedRequest.warehouse_operational_source.kind}):
            </strong>{" "}
            {lastSolvedRequest.warehouse_operational_source.reference}
          </div>
          <div className="font-body text-body-sm">
            <strong className="text-dark-green-ink">
              Data Attribution:
            </strong>{" "}
            Population © Census of India 2011 (ORGI) · Geography ©
            OpenStreetMap contributors (ODbL 1.0) · Elevation Mapzen / AWS Open
            Data Terrain Tiles · Weather Open-Meteo (CC-BY 4.0)
          </div>
          {activeResult.warnings.length > 0 && (
            <div className="rounded-control bg-warn-bg p-2 font-body text-body-sm text-warn-ink">
              <strong>Warnings:</strong> {activeResult.warnings.join(" · ")}
            </div>
          )}
        </div>
      </details>

      {/* In-Screen Verified CSV Preview Drawer (Real RFC 4180 + formula-escaped CSV) */}
      {showCsvDrawer && exportAllowed && csvPayload && (
        <section className="forest-scope flex flex-col gap-gutter-md rounded-canvas bg-deep-forest p-gutter-lg text-white">
          <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
            <div>
              <span className="font-label text-label-sm text-pale-lime">
                Verified Export Preview · Deterministic RFC 4180 CSV · Formula
                Injection Protected
              </span>
              <h2
                ref={csvDrawerHeadingRef}
                tabIndex={-1}
                className="font-display text-headline-md text-white"
              >
                wintervault-plan-{activeResult.run_id}.csv
              </h2>
            </div>
            <div className="flex items-center gap-gutter-sm">
              <button
                type="button"
                onClick={() => void handleCopyCsv()}
                className="wv-transition inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-vibrant-lime px-gutter-md py-1.5 font-label text-label-md text-dark-green-ink hover:bg-pale-lime"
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
                className="wv-transition min-h-[36px] rounded-full bg-white/15 px-gutter-md py-1.5 font-label text-label-md text-white hover:bg-white/25"
              >
                Close
              </button>
            </div>
          </div>
          <pre className="overflow-x-auto rounded-panel bg-dark-surface-container-lowest p-gutter-md font-mono text-mono-sm text-pale-lime">
            {csvPayload}
          </pre>
        </section>
      )}
    </div>
  );
}
