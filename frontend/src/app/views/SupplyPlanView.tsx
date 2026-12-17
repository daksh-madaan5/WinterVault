import { useMemo, useState } from "react";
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
import { ZanskarTerrainMap } from "@/features/maps/ZanskarTerrainMap";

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
          Verified advisory supply plan
        </h1>
        <p className="max-w-[65ch] font-body text-body-md text-light-on-surface-variant">
          {activeResult && activeResult.status !== "optimal"
            ? `Supply plan and CSV export are unavailable because the latest run status is '${activeResult.status}'.`
            : "No optimal supply plan is available yet. Run Optimize to generate verified community allocations and corridor flows."}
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
  const roadMap = new Map(lastSolvedRequest.roads.map((r) => [r.id, r]));
  const weightByScenario = new Map(
    lastSolvedRequest.scenarios.map((s) => [s.id, s.weight])
  );

  const totalAllocatedKg = plan.allocations.reduce(
    (sum, a) => sum + a.quantity_kg,
    0
  );
  const effectiveDispatchCap = Math.min(
    lastSolvedRequest.available_stock_kg,
    lastSolvedRequest.dispatch_capacity_kg
  );
  const remainingDepotStockKg = Math.max(
    0,
    lastSolvedRequest.available_stock_kg - totalAllocatedKg
  );
  const unusedDispatchCapKg = Math.max(
    0,
    effectiveDispatchCap - totalAllocatedKg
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
    <div className="flex flex-col gap-gutter-md">
      {/* 1. Deep Forest Advisory Recommendation Header */}
      <section className="forest-scope grid grid-cols-1 items-center gap-gutter-md rounded-canvas bg-deep-forest p-gutter-lg text-white lg:grid-cols-12">
        <div className="flex flex-col gap-gutter-xs lg:col-span-6">
          <span className="font-label text-label-sm text-pale-lime">
            Advisory Planning Recommendation · Pre-Closure{" "}
            {lastSolvedRequest.dispatch_window_days}-Day Window
          </span>
          <h1
            id="main-content"
            tabIndex={-1}
            className="font-display text-display-lg-mobile text-white tabular-nums"
          >
            {formatKg(totalAllocatedKg, 0)} Recommended Allocation
          </h1>
          <p className="font-body text-body-sm text-pale-lime">
            Advisory simulation output only — this platform never triggers
            physical dispatch. Allocations minimize scenario-weighted unmet
            demand within depot and corridor limits.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-gutter-xs tabular-nums sm:grid-cols-4 lg:col-span-6">
          <div className="rounded-secondary bg-white/10 p-3">
            <span className="block font-label text-label-sm text-pale-lime">
              Remaining Stock
            </span>
            <span className="font-headline text-headline-sm text-white">
              {formatKg(remainingDepotStockKg, 0)}
            </span>
          </div>
          <div className="rounded-secondary bg-white/10 p-3">
            <span className="block font-label text-label-sm text-pale-lime">
              Unused Cap
            </span>
            <span className="font-headline text-headline-sm text-white">
              {formatKg(unusedDispatchCapKg, 0)}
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
      </section>

      {/* 2. Community Allocations & 3. Directed Corridor Flows (Unmerged) */}
      <div className="grid grid-cols-1 items-stretch gap-gutter-md lg:grid-cols-12">
        {/* Left 6 Columns: Recommended Community Allocations */}
        <section className="flex flex-col gap-gutter-md rounded-canvas bg-light-surface-container-lowest p-gutter-lg shadow-sm lg:col-span-6">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-headline-md text-dark-green-ink">
                Recommended Community Allocations
              </h2>
              <span className="font-body text-body-sm text-light-on-surface-variant">
                Delivered grain quantities, minimum coverage, and weighted unmet
                demand
              </span>
            </div>
            <span className="font-label text-label-sm text-light-on-surface-variant">
              {plan.allocations.length} Communities
            </span>
          </div>

          <div className="flex flex-col gap-gutter-xs tabular-nums">
            {plan.allocations.map((allocation) => {
              const comm = communityMap.get(allocation.community_id);
              let weightedUnmet = 0;
              let minCov: number | null = null;
              for (const outcome of plan.outcomes) {
                const cOut = outcome.communities.find(
                  (c) => c.community_id === allocation.community_id
                );
                if (!cOut) continue;
                const w = weightByScenario.get(outcome.scenario_id) ?? 0;
                weightedUnmet += w * cOut.unmet_kg;
                if (cOut.coverage_ratio !== null) {
                  minCov =
                    minCov === null
                      ? cOut.coverage_ratio
                      : Math.min(minCov, cOut.coverage_ratio);
                }
              }

              return (
                <div
                  key={allocation.community_id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-secondary bg-light-surface-container-low p-gutter-sm"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-headline text-headline-sm text-dark-green-ink">
                        {comm?.name.split(" (")[0] ?? allocation.community_id}
                      </span>
                      {comm && <SourceBadge source={comm.operational_source} />}
                    </div>
                    <span className="block font-body text-body-sm text-light-on-surface-variant">
                      Min Coverage: {formatPct(minCov)} · Weighted Unmet:{" "}
                      {formatKg(weightedUnmet)}
                    </span>
                  </div>
                  <span className="font-display text-headline-sm text-deep-forest">
                    {formatKg(allocation.quantity_kg)}
                  </span>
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

        {/* Right 6 Columns: Aggregate Directed Corridor Flows + Audit Metadata */}
        <section className="flex flex-col justify-between gap-gutter-md rounded-canvas bg-light-surface-container-lowest p-gutter-lg shadow-sm lg:col-span-6">
          <div className="flex flex-col gap-gutter-sm">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-headline-md text-dark-green-ink">
                  Directed Corridor Flows (Aggregate)
                </h2>
                <span className="font-body text-body-sm text-light-on-surface-variant">
                  Modeled edge flows only; no unique delivery routes inferred
                </span>
              </div>
              <span className="font-label text-label-sm text-light-on-surface-variant">
                {plan.flows.length} Active Edge(s)
              </span>
            </div>

            {/* Compact MapLibre GL Terrain Flow Preview */}
            {networkSeed && (
              <div className="h-48 overflow-hidden rounded-panel bg-light-surface-container-low">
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

            <div className="flex flex-col gap-1.5 font-body text-body-sm tabular-nums">
              {plan.flows.length > 0 ? (
                plan.flows.map((flow) => {
                  const road = roadMap.get(flow.road_id);
                  return (
                    <div
                      key={`${flow.road_id}-${flow.from_id}-${flow.to_id}`}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-control bg-light-surface-container-low px-3 py-2"
                    >
                      <span className="text-dark-green-ink">
                        <span className="font-mono text-mono-sm text-light-on-surface-variant">
                          {flow.road_id}
                        </span>{" "}
                        · {flow.from_id} → {flow.to_id}
                      </span>
                      <span className="font-label font-semibold text-deep-forest">
                        {formatKg(flow.quantity_kg)}
                        {road ? ` / ${formatKg(road.dispatch_capacity_kg, 0)}` : ""}
                      </span>
                    </div>
                  );
                })
              ) : (
                <p className="rounded-control bg-light-surface-container-low p-3 text-light-on-surface-variant">
                  No positive corridor flows emitted (&gt; 1e-7 kg).
                </p>
              )}
            </div>
          </div>

          {/* Progressive Disclosure: Audit & Provenance Metadata */}
          <details className="rounded-panel bg-light-surface-container-low p-gutter-md">
            <summary className="cursor-pointer font-headline text-headline-sm text-dark-green-ink">
              Technical Audit &amp; Provenance Metadata
            </summary>
            <div className="mt-gutter-sm grid grid-cols-1 gap-gutter-xs font-mono text-mono-sm text-light-on-surface-variant sm:grid-cols-2">
              <div>Run ID: {activeResult.run_id}</div>
              <div>Solver: {activeResult.solver_version}</div>
              <div className="sm:col-span-2 break-all">
                SHA-256: {activeResult.input_sha256}
              </div>
              <div className="sm:col-span-2">
                Depot source ({lastSolvedRequest.warehouse_operational_source.kind}
                ): {lastSolvedRequest.warehouse_operational_source.reference}
              </div>
            </div>
          </details>
        </section>
      </div>

      {/* In-Screen Verified CSV Preview Drawer (Real RFC 4180 + formula-escaped CSV) */}
      {showCsvDrawer && exportAllowed && csvPayload && (
        <section className="forest-scope flex flex-col gap-gutter-md rounded-canvas bg-deep-forest p-gutter-lg text-white">
          <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
            <div>
              <span className="font-label text-label-sm text-pale-lime">
                Verified Export Preview · Deterministic RFC 4180 CSV
              </span>
              <h2 className="font-display text-headline-md text-white">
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
