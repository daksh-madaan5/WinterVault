import { useEffect, useMemo, useState } from "react";
import { ArrowRight, Play } from "lucide-react";
import { useWorkspace } from "@/app/state/WorkspaceContext";
import { formatKg, formatPct } from "@/app/state/workspaceUtils";
import { MAX_REQUEST_BODY_BYTES } from "@/services/config";
import { getPairedOptimizeRequestForPreset } from "@/services/mockFixtures";
import { validateOptimizationRequestClient } from "@/services/validation";
import { BrandMark } from "@/app/components/BrandMark";
import { StatusIndicator } from "@/app/components/StatusIndicator";
import { ZanskarTerrainMap } from "@/features/maps/ZanskarTerrainMap";
import { OptimizeAnalytics } from "@/features/results/OptimizeAnalytics";
import {
  AGGREGATE_SCENARIO_KEY,
  resolveValidScenarioSelection,
  type ScenarioSelectionKey,
} from "@/features/results/analytics";

export function OptimizeView() {
  const { state, actions } = useWorkspace();
  const {
    networkSeed,
    requestDraft,
    activeResult,
    activeResultConsistency,
    lastSolvedRequest,
    activeOptimizeSeq,
    pendingAction,
    isResultStale,
    lastRunRequestId,
  } = state;

  const [selectedScenarioId, setSelectedScenarioId] =
    useState<ScenarioSelectionKey>(AGGREGATE_SCENARIO_KEY);

  const effectiveScenarioId = useMemo(
    () =>
      lastSolvedRequest && activeResult?.plan
        ? resolveValidScenarioSelection(
            selectedScenarioId,
            lastSolvedRequest,
            activeResult.plan
          )
        : AGGREGATE_SCENARIO_KEY,
    [selectedScenarioId, lastSolvedRequest, activeResult]
  );

  useEffect(() => {
    if (effectiveScenarioId !== selectedScenarioId) {
      setSelectedScenarioId(effectiveScenarioId);
    }
  }, [effectiveScenarioId, selectedScenarioId]);

  const validation = useMemo(
    () => (requestDraft ? validateOptimizationRequestClient(requestDraft) : null),
    [requestDraft]
  );

  const isOptimizing = pendingAction === "optimizing";
  const isConsistent = activeResultConsistency?.compatible === true;
  const isVerifiedFixtureMatch =
    activeResultConsistency?.mode === "verified_fixture_match";
  const canLoadMatchedPreset =
    actions.isMockMode &&
    !import.meta.env.PROD &&
    getPairedOptimizeRequestForPreset(actions.mockPreset) !== null;

  // STATE 1: RUNNING (Indeterminate motion, zero fake progress %)
  if (isOptimizing) {
    return (
      <div
        data-route-view="optimize"
        className="flex flex-1 items-center justify-center py-gutter-lg"
      >
        <section
          aria-live="polite"
          aria-busy="true"
          className="forest-scope flex w-full max-w-2xl flex-col items-center gap-gutter-md rounded-canvas bg-deep-forest p-gutter-xl text-center text-white"
        >
          <div className="contour-pulse flex h-20 w-20 items-center justify-center rounded-full bg-white/10">
            <BrandMark className="h-12 w-12" />
          </div>
          <span className="rounded-full bg-white/10 px-gutter-sm py-1 font-label text-label-sm text-vibrant-lime">
            Solver Active · Request #{activeOptimizeSeq} · Duplicate Submit Locked
          </span>
          <h1
            id="main-content"
            tabIndex={-1}
            className="font-display text-headline-lg text-white"
          >
            Computing Optimal Pre-Positioning Plan
          </h1>
          <p className="max-w-md font-body text-body-md text-pale-lime">
            Evaluating feasible network flows across{" "}
            {requestDraft?.communities.length ?? 0} communities,{" "}
            {requestDraft?.roads.length ?? 0} modeled corridors, and{" "}
            {requestDraft?.scenarios.length ?? 0} weighted scenarios. Editing
            inputs mid-flight will automatically mark this result stale.
          </p>
        </section>
      </div>
    );
  }

  // STATE 2: PRE-RUN REVIEW (No result yet)
  if (!activeResult) {
    return (
      <div
        data-route-view="optimize"
        className="grid flex-1 grid-cols-1 items-stretch gap-gutter-md lg:grid-cols-12"
      >
        <section className="flex flex-col justify-between gap-gutter-md rounded-canvas bg-light-surface-container-lowest p-gutter-lg shadow-sm lg:col-span-8">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-label text-label-sm text-light-on-surface-variant">
                Pre-Flight Contract Validation (Schema 0.1)
              </span>
              {validation && (
                <StatusIndicator
                  tone={validation.valid ? "ok" : "danger"}
                  label={
                    validation.valid
                      ? "Draft Valid for Submission"
                      : `${validation.errors.length} Validation Error(s)`
                  }
                  compact
                />
              )}
            </div>
            <h1
              id="main-content"
              tabIndex={-1}
              className="font-display text-headline-lg text-dark-green-ink"
            >
              Review Planning Assumptions Before Solving
            </h1>
          </div>

          {requestDraft && validation && (
            <div className="grid grid-cols-1 gap-gutter-md sm:grid-cols-2">
              <div className="rounded-panel bg-light-surface-container-low p-gutter-md">
                <span className="font-label text-label-sm text-light-on-surface-variant">
                  Available Resources
                </span>
                <p className="mt-1 font-display text-headline-md text-dark-green-ink tabular-nums">
                  {formatKg(requestDraft.available_stock_kg, 0)} Stock ·{" "}
                  {formatKg(requestDraft.dispatch_capacity_kg, 0)} Cap
                </p>
                <p className="mt-1 font-body text-body-sm text-light-on-surface-variant">
                  {requestDraft.dispatch_window_days}-day dispatch window from{" "}
                  {networkSeed?.warehouse.name.split(" (")[0] ??
                    requestDraft.warehouse_id}
                  .
                </p>
              </div>

              <div className="rounded-panel bg-light-surface-container-low p-gutter-md">
                <span className="font-label text-label-sm text-light-on-surface-variant">
                  Physical &amp; Fairness Constraints
                </span>
                <p className="mt-1 font-display text-headline-md text-dark-green-ink tabular-nums">
                  {requestDraft.roads.length} Roads ·{" "}
                  {formatPct(requestDraft.minimum_coverage_target, 0)} Floor
                </p>
                <p className="mt-1 font-body text-body-sm text-light-on-surface-variant">
                  Payload {(validation.payloadBytes / 1024).toFixed(2)} /{" "}
                  {MAX_REQUEST_BODY_BYTES / 1024} KiB · Weights{" "}
                  {validation.weightSum.toFixed(4)}
                </p>
              </div>

              <div className="rounded-panel bg-pale-lime/35 p-gutter-md sm:col-span-2">
                <span className="font-label text-label-sm text-dark-green-ink">
                  Weighted Scenarios ({requestDraft.scenarios.length})
                </span>
                <p className="mt-1 font-body text-body-md text-dark-green-ink">
                  {requestDraft.scenarios
                    .map(
                      (s) =>
                        `${s.label.split(" (")[0]} (${Math.round(
                          s.weight * 100
                        )}%)`
                    )
                    .join(" · ")}
                </p>
              </div>

              {!validation.valid && (
                <div className="rounded-panel bg-light-error-container p-gutter-md font-body text-body-sm text-light-on-error-container sm:col-span-2">
                  <p className="font-semibold">
                    Resolve contract validation issues before submitting:
                  </p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-5">
                    {validation.errors.map((err, idx) => (
                      <li key={`${err.path}-${idx}`}>
                        <code className="font-mono">{err.path}</code>:{" "}
                        {err.reason}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-gutter-sm">
            <button
              type="button"
              disabled={!requestDraft}
              onClick={() => void actions.runOptimize()}
              className="wv-transition inline-flex min-h-[44px] items-center gap-2 rounded-full bg-vibrant-lime px-gutter-xl py-3 font-label text-label-lg text-dark-green-ink hover:bg-pale-lime disabled:opacity-60"
            >
              <Play aria-hidden="true" className="h-4 w-4" />
              <span>Run Optimization</span>
            </button>
            <button
              type="button"
              onClick={() => actions.setActiveTab("scenarios")}
              className="wv-transition inline-flex min-h-[44px] items-center rounded-full bg-light-surface-container-low px-gutter-md py-3 font-label text-label-lg text-dark-green-ink hover:bg-alpine-sage"
            >
              Adjust Scenario Draft
            </button>
          </div>
        </section>

        <aside className="forest-scope flex flex-col justify-between gap-gutter-md rounded-canvas bg-deep-forest p-gutter-lg text-white lg:col-span-4">
          <div className="space-y-2">
            <span className="font-label text-label-sm text-pale-lime">
              Deterministic HiGHS Objective
            </span>
            <h2 className="font-display text-headline-md text-white">
              Minimize Weighted Unmet Demand
            </h2>
            <p className="font-body text-body-sm text-pale-lime">
              Solves a 3-stage lexicographic linear program across all modeled
              corridors while enforcing the hard minimum coverage floor across
              scenarios and comparing against deterministic water-filling
              baselines.
            </p>
          </div>
          <span className="font-mono text-mono-sm text-vibrant-lime">
            Schema 0.1 · Monotonic Seq #{activeOptimizeSeq}
          </span>
        </aside>
      </div>
    );
  }

  // STATE 3: INFEASIBLE
  if (activeResult.status === "infeasible") {
    return (
      <div
        data-route-view="optimize"
        className="grid flex-1 grid-cols-1 items-stretch gap-gutter-md lg:grid-cols-12"
      >
        <section className="flex flex-col justify-between gap-gutter-md rounded-canvas bg-light-error-container p-gutter-lg text-light-on-error-container lg:col-span-7">
          <div className="space-y-2">
            <span className="font-label text-label-sm font-semibold">
              {isConsistent
                ? "Solver Status · Infeasible"
                : "Illustrative Fixture Preview · Infeasible (Mismatched)"}
            </span>
            <h1
              id="main-content"
              tabIndex={-1}
              className="font-display text-headline-lg"
            >
              No Feasible Allocation Satisfies All Constraints
            </h1>
            <p className="font-body text-body-md">
              {isConsistent
                ? "Under the submitted assumptions, the required fairness floor cannot be met within the physical network and dispatch limits. No supply plan was generated, and your fairness target was never silently relaxed."
                : "This static infeasibility fixture does not correspond to your submitted request. Load its paired fixture draft or connect the live solver to diagnose your active network."}
            </p>
          </div>

          {activeResult.maximum_feasible_minimum_coverage !== null && (
            <div className="rounded-panel bg-white/80 p-gutter-md text-dark-green-ink">
              <span className="font-label text-label-sm font-semibold text-light-error">
                Backend Diagnostic Bound
              </span>
              <p className="mt-1 font-body text-body-md">
                {isConsistent && lastSolvedRequest ? (
                  <>
                    Requested floor:{" "}
                    <strong className="tabular-nums">
                      {formatPct(lastSolvedRequest.minimum_coverage_target)}
                    </strong>
                    .{" "}
                  </>
                ) : null}
                Maximum physically achievable minimum coverage:{" "}
                <strong className="tabular-nums">
                  {formatPct(activeResult.maximum_feasible_minimum_coverage)}
                </strong>
                .
              </p>
            </div>
          )}

          {activeResult.warnings.length > 0 && (
            <ul className="list-disc space-y-1 pl-5 font-body text-body-sm">
              {activeResult.warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          )}
        </section>

        <aside className="flex flex-col justify-between gap-gutter-md rounded-canvas bg-light-surface-container-lowest p-gutter-lg shadow-sm lg:col-span-5">
          <div className="space-y-2">
            <h2 className="font-headline text-headline-md text-dark-green-ink">
              Recovery Options
            </h2>
            <p className="font-body text-body-sm text-light-on-surface-variant">
              Return to Scenario Builder to adjust the coverage floor, reopen
              corridors, or adjust available stock and dispatch capacity.
            </p>
            <p className="font-mono text-mono-sm text-light-on-surface-variant">
              Run ID: {activeResult.run_id} · {activeResult.runtime_ms.toFixed(1)}{" "}
              ms
            </p>
          </div>
          <div className="flex flex-col gap-2">
            <button
              type="button"
              onClick={() => actions.setActiveTab("scenarios")}
              className="wv-transition inline-flex min-h-[42px] items-center justify-center rounded-full bg-deep-forest px-gutter-md py-2.5 font-label text-label-lg text-vibrant-lime hover:opacity-95"
            >
              Adjust Assumptions in Scenario Builder →
            </button>
            <button
              type="button"
              onClick={() => void actions.runOptimize()}
              className="wv-transition inline-flex min-h-[40px] items-center justify-center rounded-full bg-light-surface-container-low px-gutter-md py-2 font-label text-label-md text-dark-green-ink hover:bg-alpine-sage"
            >
              Re-Run Optimization
            </button>
          </div>
        </aside>
      </div>
    );
  }

  // STATE 4: TIMEOUT OR ERROR
  if (activeResult.status === "timeout" || activeResult.status === "error") {
    return (
      <div
        data-route-view="optimize"
        className="flex flex-1 items-center justify-center py-gutter-md"
      >
        <section className="flex w-full max-w-2xl flex-col gap-gutter-md rounded-canvas bg-light-surface-container-lowest p-gutter-xl shadow-sm">
          <StatusIndicator
            tone={activeResult.status === "timeout" ? "warn" : "danger"}
            label={
              activeResult.status === "timeout"
                ? "Solver Timeout · Draft Preserved"
                : "Solver / Verification Error · Draft Preserved"
            }
          />
          <h1
            id="main-content"
            tabIndex={-1}
            className="font-display text-headline-lg text-dark-green-ink"
          >
            {activeResult.status === "timeout"
              ? "Optimization Timed Out Before Completion"
              : "Optimization Verification Failed"}
          </h1>
          <p className="font-body text-body-md text-light-on-surface-variant">
            {activeResult.status === "timeout"
              ? "Your planning draft is preserved intact. Automatic retries are disabled for deterministic solver timeouts. Review scenario size or retry manually."
              : "No partial or unverified plan was accepted. Review solver warnings and metadata below."}
          </p>
          {activeResult.warnings.length > 0 && (
            <ul className="list-disc space-y-1 rounded-secondary bg-light-surface-container-low p-gutter-md pl-8 font-body text-body-sm text-dark-green-ink">
              {activeResult.warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap gap-gutter-sm">
            <button
              type="button"
              onClick={() => void actions.runOptimize()}
              className="wv-transition inline-flex min-h-[42px] items-center rounded-full bg-vibrant-lime px-gutter-lg py-2.5 font-label text-label-lg text-dark-green-ink hover:bg-pale-lime"
            >
              Retry Optimization Manually
            </button>
            <button
              type="button"
              onClick={() => actions.setActiveTab("scenarios")}
              className="wv-transition inline-flex min-h-[42px] items-center rounded-full bg-light-surface-container-low px-gutter-lg py-2.5 font-label text-label-lg text-dark-green-ink hover:bg-alpine-sage"
            >
              Edit Scenario
            </button>
          </div>
          <p className="font-mono text-mono-sm text-light-on-surface-variant">
            Run ID: {activeResult.run_id} · Runtime:{" "}
            {activeResult.runtime_ms.toFixed(1)} ms · Req:{" "}
            {lastRunRequestId ?? "N/A"}
          </p>
        </section>
      </div>
    );
  }

  // STATE 5: MISMATCHED ILLUSTRATIVE MOCK FIXTURE (Optimal fixture, wrong request)
  if (!isConsistent) {
    return (
      <section
        role="status"
        data-route-view="optimize"
        className="flex flex-col gap-gutter-md rounded-canvas bg-warn-bg p-gutter-xl text-warn-ink"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <StatusIndicator tone="warn" label="Illustrative preview (mismatched)" />
          <span className="font-mono text-mono-sm">
            Fixture Run: {activeResult.run_id}
          </span>
        </div>
        <h1
          id="main-content"
          tabIndex={-1}
          className="font-display text-headline-lg text-warn-ink"
        >
          Static contract fixture does not correspond to your submitted request
        </h1>
        <p className="max-w-[70ch] font-body text-body-md">
          Compare, Supply Plan, and CSV export remain locked so unrelated
          fixture numbers are never presented as a verified plan for your active
          network. Load the fixture&apos;s exact paired draft or connect the
          live backend solver.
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
              onClick={() => actions.loadMatchedFixtureDraft()}
              className="wv-transition inline-flex min-h-[42px] items-center rounded-full bg-deep-forest px-gutter-lg py-2.5 font-label text-label-lg text-vibrant-lime hover:opacity-95"
            >
              Load matched paired fixture draft
            </button>
          )}
          <button
            type="button"
            onClick={() => void actions.runOptimize()}
            className="wv-transition inline-flex min-h-[42px] items-center rounded-full bg-white px-gutter-md py-2.5 font-label text-label-md text-warn-ink shadow-sm hover:bg-white/90"
          >
            Re-Run Optimization
          </button>
        </div>
      </section>
    );
  }

  // STATE 6: VERIFIED OPTIMAL RESULT (Live or Matched Fixture Pair)
  const plan = activeResult.plan!;
  const solvedReq = lastSolvedRequest!;
  const totalAllocatedKg = plan.allocations.reduce(
    (sum, a) => sum + a.quantity_kg,
    0
  );
  const effectiveDispatchCap = Math.min(
    solvedReq.available_stock_kg,
    solvedReq.dispatch_capacity_kg
  );
  const unusedDispatchCapKg = Math.max(
    0,
    effectiveDispatchCap - totalAllocatedKg
  );
  const remainingDepotStockKg = Math.max(
    0,
    solvedReq.available_stock_kg - totalAllocatedKg
  );

  // Per-community worst coverage across scenarios from returned outcomes
  const communityCoverageSummary = solvedReq.communities.map((comm) => {
    const ratios = plan.outcomes
      .map(
        (o) =>
          o.communities.find((c) => c.community_id === comm.id)?.coverage_ratio
      )
      .filter((r): r is number => typeof r === "number");
    const minRatio = ratios.length > 0 ? Math.min(...ratios) : null;
    const allocated =
      plan.allocations.find((a) => a.community_id === comm.id)?.quantity_kg ?? 0;
    return {
      id: comm.id,
      name: comm.name.split(" (")[0],
      minRatio,
      allocated,
    };
  });

  return (
    <div
      data-route-view="optimize"
      className="flex flex-1 flex-col gap-gutter-md"
    >
      <div className="grid grid-cols-1 items-stretch gap-gutter-md lg:grid-cols-12">
        {/* Left 7 Columns: Directed Network Flow Visualization */}
      <section className="flex flex-col gap-gutter-sm lg:col-span-7">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-panel bg-light-surface-container-lowest px-gutter-md py-2.5 shadow-sm">
          <span className="font-label text-label-md text-dark-green-ink">
            Recommended Directed Network Flows
          </span>
          <StatusIndicator
            tone={
              isResultStale ? "warn" : isVerifiedFixtureMatch ? "info" : "ok"
            }
            label={
              isResultStale
                ? "Optimal (Stale)"
                : isVerifiedFixtureMatch
                  ? "Verified fixture pair"
                  : "Optimal verified"
            }
            compact
          />
        </div>

        <div className="flex-1 overflow-hidden rounded-canvas bg-light-surface-container-low shadow-sm">
          {networkSeed && (
            <ZanskarTerrainMap
              mode="optimize"
              seed={networkSeed}
              draft={solvedReq}
              selectedNodeId={state.selectedNodeId}
              selectedRoadId={state.selectedRoadId}
              activeFlows={plan.flows}
              allocations={plan.allocations}
              contextScenarioId={
                effectiveScenarioId === AGGREGATE_SCENARIO_KEY
                  ? (solvedReq.scenarios[0]?.id ?? null)
                  : effectiveScenarioId
              }
              onSelectNode={actions.selectNode}
              onSelectRoad={actions.selectRoad}
            />
          )}
        </div>

        <div className="rounded-secondary bg-light-surface-container-lowest px-gutter-md py-gutter-sm font-body text-body-sm text-light-on-surface-variant shadow-sm">
          <strong className="text-dark-green-ink">Shortage Disclosure:</strong>{" "}
          Optimization minimizes scenario-weighted unmet demand within depot and
          corridor limits; shortages can remain in severe cutoff scenarios.
        </div>
      </section>

      {/* Right 5 Columns: Deep Forest Result Summary & Coverage List */}
      <aside className="flex flex-col gap-gutter-md lg:col-span-5">
        <article className="forest-scope flex flex-col gap-gutter-sm rounded-panel bg-deep-forest p-gutter-lg text-white">
          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="font-label text-label-sm text-pale-lime">
                Deterministic HiGHS Plan
              </span>
              <h1
                id="main-content"
                tabIndex={-1}
                className="font-display text-display-lg-mobile text-white tabular-nums xl:text-headline-lg"
              >
                {formatKg(totalAllocatedKg, 0)}{" "}
                <span className="block text-headline-sm font-semibold text-pale-lime">
                  Recommended Allocation
                </span>
              </h1>
            </div>
            <span className="shrink-0 rounded-full bg-vibrant-lime px-gutter-sm py-1 font-label text-label-md font-semibold text-dark-green-ink tabular-nums">
              {formatPct(plan.minimum_coverage_ratio)} Min Coverage
            </span>
          </div>

          <div className="grid grid-cols-2 gap-gutter-xs pt-1 font-label text-label-sm">
            <div className="rounded-secondary bg-white/10 p-2.5">
              <span className="block text-pale-lime">Unused Dispatch Cap</span>
              <span className="font-headline text-headline-sm text-white tabular-nums">
                {formatKg(unusedDispatchCapKg, 0)}
              </span>
            </div>
            <div className="rounded-secondary bg-white/10 p-2.5">
              <span className="block text-pale-lime">Remaining Depot Stock</span>
              <span className="font-headline text-headline-sm text-vibrant-lime tabular-nums">
                {formatKg(remainingDepotStockKg, 0)}
              </span>
            </div>
          </div>
        </article>

        <div className="grid grid-cols-2 gap-gutter-sm">
          <div className="rounded-panel bg-light-surface-container-lowest p-gutter-md shadow-sm">
            <span className="block font-label text-label-sm text-light-on-surface-variant">
              Weighted Unmet Demand
            </span>
            <span className="font-display text-headline-lg text-shortage-ink tabular-nums">
              {formatKg(plan.weighted_unmet_kg)}
            </span>
          </div>
          <div className="rounded-panel bg-light-surface-container-lowest p-gutter-md shadow-sm">
            <span className="block font-label text-label-sm text-light-on-surface-variant">
              Worst-Scenario Unmet
            </span>
            <span className="font-display text-headline-lg text-shortage-ink tabular-nums">
              {formatKg(plan.worst_unmet_kg)}
            </span>
          </div>
        </div>

        <article className="flex flex-1 flex-col justify-between gap-gutter-sm rounded-panel bg-light-surface-container-lowest p-gutter-md shadow-sm">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h2 className="font-headline text-headline-sm text-dark-green-ink">
                Minimum Community Coverage (
                {formatPct(solvedReq.minimum_coverage_target, 0)} Floor)
              </h2>
              <button
                type="button"
                onClick={() => void actions.runOptimize()}
                className="font-label text-label-sm font-semibold text-deep-forest underline-offset-2 hover:underline"
              >
                Re-run
              </button>
            </div>
            <div className="flex flex-col gap-1.5 font-label text-label-md tabular-nums">
              {communityCoverageSummary.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between rounded-control bg-light-surface-container-low px-3 py-2"
                >
                  <span className="text-dark-green-ink">
                    {item.name}{" "}
                    <span className="font-normal text-light-on-surface-variant">
                      ({formatKg(item.allocated, 0)})
                    </span>
                  </span>
                  <span className="font-semibold text-deep-forest">
                    {formatPct(item.minRatio)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-2 pt-2">
            <p className="font-mono text-mono-sm text-light-on-surface-variant">
              {activeResult.run_id} · {activeResult.runtime_ms.toFixed(1)} ms
            </p>
            <button
              type="button"
              onClick={() => actions.setActiveTab("plan")}
              className="wv-transition inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-full bg-deep-forest px-gutter-md py-2.5 font-label text-label-lg text-vibrant-lime hover:opacity-95"
            >
              <span>Open Supply Plan</span>
              <ArrowRight aria-hidden="true" className="h-4 w-4" />
            </button>
          </div>
        </article>
      </aside>
      </div>

      {/* Interactive Recharts Per-Scenario Shortages, Community Coverage & Resource Breakdown */}
      <OptimizeAnalytics
        result={activeResult}
        solvedRequest={solvedReq}
        selectedScenarioId={effectiveScenarioId}
        onSelectScenario={setSelectedScenarioId}
      />
    </div>
  );
}
