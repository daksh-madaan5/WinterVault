import { useEffect, useMemo, useState } from "react";
import { ArrowRight, Play, RotateCcw } from "lucide-react";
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

  // STATE 1: RUNNING (Indeterminate solver pulse — zero fake percentage/countdown)
  if (isOptimizing) {
    return (
      <div
        data-route-view="optimize"
        className="flex flex-1 flex-col gap-lg"
      >
        <div className="flex flex-wrap items-end justify-between gap-md border-b border-border pb-md">
          <div>
            <h1
              id="main-content"
              tabIndex={-1}
              className="font-display text-page-title-mobile text-ink sm:text-page-title-tablet desktop:text-page-title"
            >
              OPTIMIZE
            </h1>
            <p className="mt-1 font-body text-body-md text-body">
              Deterministic HiGHS linear programming solver in progress.
            </p>
          </div>
          <button
            type="button"
            disabled
            className="inline-flex min-h-[44px] cursor-not-allowed items-center gap-xs rounded-md bg-disabled px-md py-2 font-ui text-ui font-semibold text-on-disabled"
          >
            <span>Solving…</span>
          </button>
        </div>

        <section
          aria-live="polite"
          aria-busy="true"
          className="dark-surface mx-auto flex w-full max-w-2xl flex-col items-center gap-md rounded-lg bg-deep-teal p-xl text-center text-on-rail"
        >
          <div className="contour-pulse flex h-16 w-16 items-center justify-center rounded-md border border-action/40 bg-white/10">
            <BrandMark className="h-10 w-10" />
          </div>
          <span className="rounded-xs border border-action/40 bg-white/10 px-sm py-1 font-mono text-technical text-action">
            Solver Active · Request #{activeOptimizeSeq} · Duplicate Submit
            Locked
          </span>
          <h2 className="font-ui text-section text-on-rail">
            Computing Optimal Pre-Positioning Plan
          </h2>
          <p className="max-w-[54ch] font-body text-ui text-on-rail/85">
            Evaluating feasible network flows across{" "}
            {requestDraft?.communities.length ?? 0} communities,{" "}
            {requestDraft?.roads.length ?? 0} modeled corridors, and{" "}
            {requestDraft?.scenarios.length ?? 0} weighted scenarios within the
            bounded 10-second deterministic solver budget. Editing inputs
            mid-flight will mark the arriving result stale automatically.
          </p>
        </section>
      </div>
    );
  }

  // STATE 2: PRE-RUN REVIEW (No result yet — zero fabricated result cards)
  if (!activeResult) {
    const canSubmit = Boolean(requestDraft);
    return (
      <div data-route-view="optimize" className="flex flex-1 flex-col gap-lg">
        <div className="flex flex-wrap items-end justify-between gap-md border-b border-border pb-md">
          <div className="max-w-[72ch]">
            <h1
              id="main-content"
              tabIndex={-1}
              className="font-display text-page-title-mobile text-ink sm:text-page-title-tablet desktop:text-page-title"
            >
              OPTIMIZE
            </h1>
            <p className="mt-1 font-body text-body-md text-body">
              Review planning assumptions before solving the deterministic
              3-stage HiGHS linear program.
            </p>
          </div>

          <button
            type="button"
            disabled={!canSubmit}
            onClick={() => void actions.runOptimize()}
            className="wv-transition inline-flex min-h-[44px] items-center gap-xs rounded-md border border-ink/20 bg-action px-md py-2.5 font-ui text-ui font-semibold text-on-action hover:bg-action-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-on-disabled"
          >
            <Play aria-hidden="true" className="h-4 w-4" />
            <span>Run Optimization</span>
          </button>
        </div>

        <div className="grid flex-1 grid-cols-1 items-start gap-lg desktop:grid-cols-12">
          <section className="flex flex-col gap-md rounded-md border border-border bg-surface p-lg desktop:col-span-8">
            <div className="flex flex-wrap items-center justify-between gap-xs border-b border-border pb-sm">
              <h2 className="font-ui text-section text-ink">
                Review Planning Assumptions Before Solving
              </h2>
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

            {requestDraft && validation && (
              <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
                <div className="rounded-sm border border-border bg-canvas p-md">
                  <span className="block font-ui text-caption text-muted">
                    Available Depot Resources
                  </span>
                  <p className="mt-1 font-mono text-metric-sm text-ink tabular-nums">
                    {formatKg(requestDraft.available_stock_kg, 0)} Stock
                  </p>
                  <p className="mt-0.5 font-mono text-technical text-body tabular-nums">
                    Dispatch Cap:{" "}
                    {formatKg(requestDraft.dispatch_capacity_kg, 0)} ·{" "}
                    {requestDraft.dispatch_window_days}-day window
                  </p>
                </div>

                <div className="rounded-sm border border-border bg-canvas p-md">
                  <span className="block font-ui text-caption text-muted">
                    Physical &amp; Fairness Constraints
                  </span>
                  <p className="mt-1 font-mono text-metric-sm text-deep-teal tabular-nums">
                    {formatPct(requestDraft.minimum_coverage_target, 0)} Floor
                  </p>
                  <p className="mt-0.5 font-mono text-technical text-body tabular-nums">
                    {requestDraft.roads.length} Roads · Payload{" "}
                    {(validation.payloadBytes / 1024).toFixed(2)} /{" "}
                    {MAX_REQUEST_BODY_BYTES / 1024} KiB · Weights{" "}
                    {validation.weightSum.toFixed(4)}
                  </p>
                </div>

                <div className="rounded-sm border border-border bg-canvas p-md sm:col-span-2">
                  <div className="flex flex-wrap items-center justify-between gap-xs">
                    <span className="font-ui text-caption font-semibold text-ink">
                      Weighted Scenarios ({requestDraft.scenarios.length})
                    </span>
                    <span className="font-mono text-technical text-muted">
                      Operator baseline:{" "}
                      {requestDraft.baseline_allocations
                        ? "Attached"
                        : "Not supplied"}
                    </span>
                  </div>
                  <p className="mt-1 font-body text-ui text-body">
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
                  <div
                    role="alert"
                    className="rounded-sm border border-error/35 border-l-[3px] border-l-error bg-error-soft p-md font-body text-caption text-error sm:col-span-2"
                  >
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

            <div className="flex flex-wrap items-center justify-between gap-sm border-t border-border pt-md">
              <button
                type="button"
                onClick={() => actions.setActiveTab("scenarios")}
                className="wv-transition inline-flex min-h-[42px] items-center rounded-md border border-border-strong bg-surface px-md py-2 font-ui text-ui font-medium text-ink hover:bg-surface-soft"
              >
                Adjust Scenario Draft
              </button>
              <span className="font-mono text-technical text-muted">
                Schema 0.1 · Monotonic Seq #{activeOptimizeSeq}
              </span>
            </div>
          </section>

          <aside className="flex flex-col gap-sm rounded-md border border-border bg-surface-soft p-lg desktop:col-span-4">
            <h2 className="font-ui text-title text-ink">
              Deterministic HiGHS Objective
            </h2>
            <p className="font-editorial text-editorial text-body">
              WinterVault solves a three-stage lexicographic linear program
              rather than a route scheduler or heuristic:
            </p>
            <ol className="list-decimal space-y-xs pl-5 font-body text-ui text-body">
              <li>
                <strong className="text-ink">
                  Minimize scenario-weighted unmet demand
                </strong>{" "}
                subject to stock, corridor capacity, storage, and hard minimum
                coverage across all modeled scenarios with positive demand.
              </li>
              <li>
                <strong className="text-ink">
                  Minimize total allocated grain
                </strong>{" "}
                among equivalent Stage 1 solutions to avoid unnecessary surplus.
              </li>
              <li>
                <strong className="text-ink">
                  Minimize distance-weighted corridor flow
                </strong>{" "}
                (kg·km) while preserving earlier stages within solver tolerance.
              </li>
            </ol>
          </aside>
        </div>
      </div>
    );
  }

  // STATE 3: INFEASIBLE (Never silently relaxes fairness floor)
  if (activeResult.status === "infeasible") {
    return (
      <div data-route-view="optimize" className="flex flex-1 flex-col gap-lg">
        <div className="flex flex-wrap items-end justify-between gap-md border-b border-border pb-md">
          <div className="max-w-[72ch]">
            <h1
              id="main-content"
              tabIndex={-1}
              className="font-display text-page-title-mobile text-ink sm:text-page-title-tablet desktop:text-page-title"
            >
              OPTIMIZE
            </h1>
            <p className="mt-1 font-body text-body-md text-error">
              The submitted fairness floor cannot be satisfied within active
              stock, storage, and pre-dispatch corridor limits.
            </p>
          </div>
          <button
            type="button"
            onClick={() => actions.setActiveTab("scenarios")}
            className="wv-transition inline-flex min-h-[44px] items-center gap-xs rounded-md border border-ink/20 bg-action px-md py-2.5 font-ui text-ui font-semibold text-on-action hover:bg-action-hover"
          >
            <span>Adjust Assumptions in Scenario Builder</span>
            <ArrowRight aria-hidden="true" className="h-4 w-4" />
          </button>
        </div>

        <div className="grid flex-1 grid-cols-1 items-start gap-lg desktop:grid-cols-12">
          <section className="flex flex-col gap-md rounded-md border border-error/40 border-l-[3px] border-l-error bg-error-soft p-lg text-ink desktop:col-span-7">
            <StatusIndicator
              tone="danger"
              label={
                isConsistent
                  ? "Solver Status · Infeasible"
                  : "Illustrative Fixture Preview · Infeasible (Mismatched)"
              }
              compact
            />
            <h2 className="font-ui text-section text-error">
              No Feasible Allocation Satisfies All Constraints
            </h2>
            <p className="max-w-[64ch] font-body text-body-md text-ink">
              {isConsistent
                ? "Under the submitted assumptions, the required fairness floor cannot be met within the physical network and dispatch limits. No supply plan was generated, and your fairness target was never silently relaxed."
                : "This static infeasibility fixture does not correspond to your submitted request. Load its paired fixture draft or connect the live solver to diagnose your active network."}
            </p>

            {activeResult.maximum_feasible_minimum_coverage !== null && (
              <div className="rounded-sm border border-error/30 bg-surface p-md">
                <span className="block font-mono text-technical font-medium text-error">
                  Backend Diagnostic Bound
                </span>
                <p className="mt-1 font-body text-body-md text-ink">
                  {isConsistent && lastSolvedRequest ? (
                    <>
                      Requested floor:{" "}
                      <strong className="font-mono tabular-nums">
                        {formatPct(lastSolvedRequest.minimum_coverage_target)}
                      </strong>
                      .{" "}
                    </>
                  ) : null}
                  Maximum physically achievable minimum coverage:{" "}
                  <strong className="font-mono text-deep-teal tabular-nums">
                    {formatPct(activeResult.maximum_feasible_minimum_coverage)}
                  </strong>
                  .
                </p>
              </div>
            )}

            {activeResult.warnings.length > 0 && (
              <ul className="list-disc space-y-1 pl-5 font-body text-ui text-ink">
                {activeResult.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            )}
          </section>

          <aside className="flex flex-col gap-md rounded-md border border-border bg-surface p-lg desktop:col-span-5">
            <h2 className="font-ui text-title text-ink">Recovery Options</h2>
            <p className="font-body text-ui text-body">
              Return to Scenario Builder to lower the minimum coverage floor,
              reopen pre-dispatch corridors, or increase available stock and
              dispatch capacity.
            </p>
            <p className="font-mono text-technical text-muted">
              Run ID: {activeResult.run_id} ·{" "}
              {activeResult.runtime_ms.toFixed(1)} ms
            </p>
            <button
              type="button"
              onClick={() => void actions.runOptimize()}
              className="wv-transition inline-flex min-h-[42px] items-center justify-center gap-xs rounded-md border border-border-strong bg-surface px-md py-2 font-ui text-ui font-medium text-ink hover:bg-surface-soft"
            >
              <RotateCcw aria-hidden="true" className="h-4 w-4" />
              <span>Re-Run Optimization</span>
            </button>
          </aside>
        </div>
      </div>
    );
  }

  // STATE 4: TIMEOUT OR SOLVER ERROR (Draft preserved, manual retry only)
  if (activeResult.status === "timeout" || activeResult.status === "error") {
    const isTimeout = activeResult.status === "timeout";
    return (
      <div data-route-view="optimize" className="flex flex-1 flex-col gap-lg">
        <div className="flex flex-wrap items-end justify-between gap-md border-b border-border pb-md">
          <div>
            <h1
              id="main-content"
              tabIndex={-1}
              className="font-display text-page-title-mobile text-ink sm:text-page-title-tablet desktop:text-page-title"
            >
              OPTIMIZE
            </h1>
            <p className="mt-1 font-body text-body-md text-body">
              {isTimeout
                ? "The bounded 10-second deterministic solver deadline elapsed; your planning draft remains intact."
                : "The solver could not certify a verified plan; no partial allocation was accepted."}
            </p>
          </div>

          <button
            type="button"
            onClick={() => void actions.runOptimize()}
            className="wv-transition inline-flex min-h-[44px] items-center gap-xs rounded-md border border-ink/20 bg-action px-md py-2.5 font-ui text-ui font-semibold text-on-action hover:bg-action-hover"
          >
            <RotateCcw aria-hidden="true" className="h-4 w-4" />
            <span>Retry Optimization Manually</span>
          </button>
        </div>

        <section
          className={`flex max-w-3xl flex-col gap-md rounded-md border border-l-[3px] p-lg ${
            isTimeout
              ? "border-warning/40 border-l-warning bg-warning-soft"
              : "border-error/40 border-l-error bg-error-soft"
          }`}
        >
          <StatusIndicator
            tone={isTimeout ? "warn" : "danger"}
            label={
              isTimeout
                ? "Solver Timeout · Draft Preserved"
                : "Solver / Verification Error · Draft Preserved"
            }
            compact
          />
          <h2 className="font-ui text-section text-ink">
            {isTimeout
              ? "Optimization Timed Out Before Completion"
              : "Optimization Verification Failed"}
          </h2>
          <p className="font-body text-body-md text-ink">
            {isTimeout
              ? "Your planning draft is preserved intact. Automatic retries are disabled for deterministic solver timeouts. Review scenario count or retry manually."
              : "No partial or unverified plan was accepted. Review solver warnings and run metadata below."}
          </p>
          {activeResult.warnings.length > 0 && (
            <ul className="list-disc space-y-1 rounded-sm border border-border bg-surface p-md pl-8 font-body text-ui text-ink">
              {activeResult.warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap items-center justify-between gap-sm pt-xs">
            <button
              type="button"
              onClick={() => actions.setActiveTab("scenarios")}
              className="wv-transition inline-flex min-h-[42px] items-center rounded-md border border-border-strong bg-surface px-md py-2 font-ui text-ui font-medium text-ink hover:bg-surface-soft"
            >
              Edit Scenario
            </button>
            <span className="font-mono text-technical text-body">
              Run ID: {activeResult.run_id} · Runtime:{" "}
              {activeResult.runtime_ms.toFixed(1)} ms · Req:{" "}
              {lastRunRequestId ?? "N/A"}
            </span>
          </div>
        </section>
      </div>
    );
  }

  // STATE 5: MISMATCHED ILLUSTRATIVE MOCK FIXTURE
  if (!isConsistent) {
    return (
      <div data-route-view="optimize" className="flex flex-1 flex-col gap-lg">
        <div className="flex flex-wrap items-end justify-between gap-md border-b border-border pb-md">
          <div>
            <h1
              id="main-content"
              tabIndex={-1}
              className="font-display text-page-title-mobile text-ink sm:text-page-title-tablet desktop:text-page-title"
            >
              OPTIMIZE
            </h1>
            <p className="mt-1 font-body text-body-md text-body">
              Static contract fixture mismatch — verified results and export
              remain locked.
            </p>
          </div>
          {canLoadMatchedPreset ? (
            <button
              type="button"
              onClick={() => actions.loadMatchedFixtureDraft()}
              className="wv-transition inline-flex min-h-[44px] items-center rounded-md border border-ink/20 bg-action px-md py-2.5 font-ui text-ui font-semibold text-on-action hover:bg-action-hover"
            >
              Load matched paired fixture draft
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void actions.runOptimize()}
              className="wv-transition inline-flex min-h-[44px] items-center rounded-md border border-ink/20 bg-action px-md py-2.5 font-ui text-ui font-semibold text-on-action hover:bg-action-hover"
            >
              Re-Run Optimization
            </button>
          )}
        </div>

        <section
          role="status"
          className="flex flex-col gap-md rounded-md border border-warning/40 border-l-[3px] border-l-warning bg-warning-soft p-lg text-ink"
        >
          <div className="flex flex-wrap items-center justify-between gap-xs">
            <StatusIndicator
              tone="warn"
              label="Illustrative preview (mismatched)"
              compact
            />
            <span className="font-mono text-technical text-warning">
              Fixture Run: {activeResult.run_id}
            </span>
          </div>
          <h2 className="font-ui text-section text-warning">
            Static contract fixture does not correspond to your submitted
            request
          </h2>
          <p className="max-w-[70ch] font-body text-body-md text-ink">
            Compare, Supply Plan, and CSV export remain locked so unrelated
            fixture numbers are never presented as a verified plan for your
            active network. Load the fixture&apos;s exact paired draft or
            connect the live backend solver.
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
            <button
              type="button"
              onClick={() => void actions.runOptimize()}
              className="wv-transition inline-flex min-h-[42px] items-center rounded-md border border-border-strong bg-surface px-md py-2 font-ui text-ui font-medium text-ink hover:bg-surface-soft"
            >
              Re-Run Optimization
            </button>
          </div>
        </section>
      </div>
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

  const communityCoverageSummary = solvedReq.communities.map((comm) => {
    const ratios = plan.outcomes
      .map(
        (o) =>
          o.communities.find((c) => c.community_id === comm.id)?.coverage_ratio
      )
      .filter((r): r is number => typeof r === "number");
    const minRatio = ratios.length > 0 ? Math.min(...ratios) : null;
    const allocated =
      plan.allocations.find((a) => a.community_id === comm.id)?.quantity_kg ??
      0;
    return {
      id: comm.id,
      name: comm.name.split(" (")[0],
      minRatio,
      allocated,
    };
  });

  return (
    <div data-route-view="optimize" className="flex flex-1 flex-col gap-lg">
      {/* Page Header Row — Single Authoritative Primary CTA */}
      <div className="flex flex-wrap items-end justify-between gap-md border-b border-border pb-md">
        <div className="max-w-[72ch]">
          <h1
            id="main-content"
            tabIndex={-1}
            className="font-display text-page-title-mobile text-ink sm:text-page-title-tablet desktop:text-page-title"
          >
            OPTIMIZE
          </h1>
          <p className="mt-1 font-body text-body-md text-body">
            Verified deterministic HiGHS allocation —{" "}
            <strong className="font-mono text-ink tabular-nums">
              {formatKg(totalAllocatedKg, 0)} Recommended Allocation
            </strong>{" "}
            across {solvedReq.communities.length} communities.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-xs">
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
          {isResultStale ? (
            <button
              type="button"
              onClick={() => void actions.runOptimize()}
              className="wv-transition inline-flex min-h-[44px] items-center gap-xs rounded-md border border-ink/20 bg-action px-md py-2.5 font-ui text-ui font-semibold text-on-action hover:bg-action-hover"
            >
              <RotateCcw aria-hidden="true" className="h-4 w-4" />
              <span>Re-Run Optimization</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => actions.setActiveTab("compare")}
              className="wv-transition inline-flex min-h-[44px] items-center gap-xs rounded-md border border-ink/20 bg-action px-md py-2.5 font-ui text-ui font-semibold text-on-action hover:bg-action-hover"
            >
              <span>Compare Strategies</span>
              <ArrowRight aria-hidden="true" className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Primary 7/5 Spatial Flow Map + Single Deep-Teal Result Panel */}
      <div className="grid grid-cols-1 items-stretch gap-lg desktop:grid-cols-12">
        {/* Left 7 Columns: Directed Network Flows Map */}
        <section className="flex flex-col gap-sm desktop:col-span-7">
          <div className="flex-1">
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

          <div className="rounded-md border border-border bg-surface px-md py-sm font-body text-caption text-body">
            <strong className="text-ink">Shortage Disclosure:</strong>{" "}
            Optimization minimizes scenario-weighted unmet demand within depot
            and corridor limits; shortages can remain in severe cutoff
            scenarios.
          </div>
        </section>

        {/* Right 5 Columns: Single Deep-Teal Focal Result Panel + Community Coverage List */}
        <aside className="flex flex-col gap-md desktop:col-span-5">
          {/* THE Single Deep-Teal Result Panel (DESIGN.md §9) */}
          <article className="dark-surface flex flex-col gap-md rounded-lg bg-deep-teal p-lg text-on-rail">
            <div className="flex flex-wrap items-start justify-between gap-sm">
              <div>
                <span className="block font-mono text-technical text-action-soft">
                  Weighted Unmet Demand (Stage 1 Objective)
                </span>
                <p className="mt-1 font-mono text-metric text-action tabular-nums">
                  {formatKg(plan.weighted_unmet_kg)}
                </p>
              </div>
              <span className="shrink-0 rounded-xs border border-action/45 bg-action px-sm py-1 font-mono text-technical font-medium text-on-action tabular-nums">
                {formatPct(plan.minimum_coverage_ratio)} Min Coverage
              </span>
            </div>

            <div className="grid grid-cols-2 gap-sm border-t border-white/15 pt-md font-mono tabular-nums">
              <div>
                <span className="block font-ui text-caption text-on-rail/75">
                  Recommended Allocation
                </span>
                <span className="text-metric-sm text-on-rail">
                  {formatKg(totalAllocatedKg, 0)}
                </span>
              </div>
              <div>
                <span className="block font-ui text-caption text-on-rail/75">
                  Worst-Scenario Unmet
                </span>
                <span className="text-metric-sm text-peach">
                  {formatKg(plan.worst_unmet_kg)}
                </span>
              </div>
              <div>
                <span className="block font-ui text-caption text-on-rail/75">
                  Unused Dispatch Cap
                </span>
                <span className="text-ui text-on-rail">
                  {formatKg(unusedDispatchCapKg, 0)}
                </span>
              </div>
              <div>
                <span className="block font-ui text-caption text-on-rail/75">
                  Remaining Depot Stock
                </span>
                <span className="text-ui text-action-soft">
                  {formatKg(remainingDepotStockKg, 0)}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-xs border-t border-white/15 pt-sm font-mono text-technical text-on-rail/75">
              <span>
                Target Floor: {formatPct(solvedReq.minimum_coverage_target, 0)}
              </span>
              <span>
                {activeResult.run_id} · {activeResult.runtime_ms.toFixed(1)} ms
              </span>
            </div>
          </article>

          {/* Community Minimum Coverage Ledger */}
          <article className="flex flex-1 flex-col justify-between gap-md rounded-md border border-border bg-surface p-md">
            <div className="space-y-sm">
              <div className="flex items-center justify-between gap-xs border-b border-border pb-xs">
                <h2 className="font-ui text-ui font-semibold text-ink">
                  Minimum Community Coverage (
                  {formatPct(solvedReq.minimum_coverage_target, 0)} Floor)
                </h2>
                {!isResultStale && (
                  <button
                    type="button"
                    onClick={() => void actions.runOptimize()}
                    className="font-ui text-caption font-medium text-action-strong underline underline-offset-2 hover:text-deep-teal"
                  >
                    Re-run
                  </button>
                )}
              </div>
              <div className="divide-y divide-border font-mono text-technical tabular-nums">
                {communityCoverageSummary.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => actions.selectNode(item.id)}
                    className="wv-transition flex min-h-[40px] w-full items-center justify-between gap-sm px-xs py-1.5 text-left hover:bg-surface-soft"
                  >
                    <span className="font-ui text-ui text-ink">
                      {item.name}{" "}
                      <span className="font-mono text-technical text-muted">
                        ({formatKg(item.allocated, 0)})
                      </span>
                    </span>
                    <span className="font-semibold text-deep-teal">
                      {formatPct(item.minRatio)}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="border-t border-border pt-sm">
              <button
                type="button"
                onClick={() => actions.setActiveTab("plan")}
                className="wv-transition inline-flex min-h-[42px] w-full items-center justify-center gap-xs rounded-md border border-border-strong bg-surface px-md py-2 font-ui text-ui font-medium text-ink hover:bg-surface-soft"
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
