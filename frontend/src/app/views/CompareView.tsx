import { useEffect, useState } from "react";
import { ArrowRight, ChevronDown, ChevronUp, Lock, RotateCcw } from "lucide-react";
import { useWorkspace } from "@/app/state/WorkspaceContext";
import { getPairedOptimizeRequestForPreset } from "@/services/mockFixtures";
import { StatusIndicator } from "@/app/components/StatusIndicator";
import { CompareAnalytics } from "@/features/results/CompareAnalytics";

export function CompareView() {
  const { state, actions } = useWorkspace();
  const {
    activeResult,
    activeResultConsistency,
    lastSolvedRequest,
    isResultStale,
    pendingAction,
  } = state;

  const [showHistoricalSnapshot, setShowHistoricalSnapshot] = useState(false);

  // Approved C5: always collapse outdated historical snapshot when solved run, request snapshot, or staleness changes
  useEffect(() => {
    setShowHistoricalSnapshot(false);
  }, [activeResult?.run_id, lastSolvedRequest, isResultStale]);

  const isConsistent = activeResultConsistency?.compatible === true;
  const canLoadMatchedPreset =
    actions.isMockMode &&
    !import.meta.env.PROD &&
    getPairedOptimizeRequestForPreset(actions.mockPreset) !== null;

  // STATE 1: NO OPTIMAL RESULT YET OR NON-OPTIMAL STATUS
  if (
    !activeResult ||
    activeResult.status !== "optimal" ||
    !activeResult.plan ||
    !lastSolvedRequest
  ) {
    return (
      <div data-route-view="compare" className="flex flex-1 flex-col gap-lg">
        <div className="flex flex-wrap items-end justify-between gap-md border-b border-border pb-md">
          <div className="max-w-[72ch]">
            <h1
              id="main-content"
              tabIndex={-1}
              className="font-display text-page-title-mobile text-ink sm:text-page-title-tablet desktop:text-page-title"
            >
              STRATEGY COMPARISON
            </h1>
            <p className="mt-1 font-body text-body-md text-body">
              Evaluate WinterVault Optimized side by side against physical
              water-filling baselines under identical stock, road, and storage
              constraints.
            </p>
          </div>

          <button
            type="button"
            onClick={() => actions.setActiveTab("optimize")}
            className="wv-transition inline-flex min-h-[44px] items-center gap-xs rounded-md border border-ink/20 bg-action px-md py-2.5 font-ui text-ui font-semibold text-on-action hover:bg-action-hover"
          >
            <span>Go to Optimize</span>
            <ArrowRight aria-hidden="true" className="h-4 w-4" />
          </button>
        </div>

        <section className="flex flex-col items-start gap-md rounded-md border border-border bg-surface p-xl">
          <StatusIndicator
            tone="info"
            label="Prerequisite Required · Verified Optimization Run"
            compact
          />
          <p className="max-w-[66ch] font-editorial text-editorial text-body">
            {activeResult && activeResult.status !== "optimal"
              ? `Comparison is disabled because the latest solver status is '${activeResult.status}'. Return to Optimize or adjust assumptions in Scenario Builder.`
              : "Run optimization first to compare WinterVault Optimized against deterministic water-filling baselines (Population Proportional, Equal Share, Demand-Gap Heuristic, and optional Operator Manual strategy) under identical physical constraints."}
          </p>

          <div className="grid w-full grid-cols-1 gap-sm border-t border-border pt-md sm:grid-cols-3">
            <div className="rounded-sm border border-border bg-canvas p-md">
              <h2 className="font-ui text-ui font-semibold text-ink">
                Population &amp; Equal Split
              </h2>
              <p className="mt-1 font-body text-caption text-muted">
                Iterative water-filling projected onto the physical road
                network without enforcing the hard fairness floor.
              </p>
            </div>
            <div className="rounded-sm border border-border bg-canvas p-md">
              <h2 className="font-ui text-ui font-semibold text-ink">
                Demand-Gap Heuristic
              </h2>
              <p className="mt-1 font-body text-caption text-muted">
                Allocates budget toward positive weighted demand gaps within
                storage and corridor caps.
              </p>
            </div>
            <div className="rounded-sm border border-border bg-canvas p-md">
              <h2 className="font-ui text-ui font-semibold text-ink">
                Optional Operator Plan
              </h2>
              <p className="mt-1 font-body text-caption text-muted">
                Included only when attached in Scenario Builder and verified by
                the backend physical evaluator.
              </p>
            </div>
          </div>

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

  // STATE 2: MISMATCHED MOCK FIXTURE LOCK
  if (!isConsistent) {
    return (
      <div data-route-view="compare" className="flex flex-1 flex-col gap-lg">
        <div className="flex flex-wrap items-end justify-between gap-md border-b border-border pb-md">
          <div>
            <h1
              id="main-content"
              tabIndex={-1}
              className="font-display text-page-title-mobile text-ink sm:text-page-title-tablet desktop:text-page-title"
            >
              STRATEGY COMPARISON
            </h1>
            <p className="mt-1 font-body text-body-md text-body">
              Verified strategy comparison is locked for mismatched static
              fixtures.
            </p>
          </div>
          {canLoadMatchedPreset ? (
            <button
              type="button"
              onClick={() => {
                actions.loadMatchedFixtureDraft();
                actions.setActiveTab("optimize");
              }}
              className="wv-transition inline-flex min-h-[44px] items-center rounded-md border border-ink/20 bg-action px-md py-2.5 font-ui text-ui font-semibold text-on-action hover:bg-action-hover"
            >
              Load matched paired fixture draft
            </button>
          ) : (
            <button
              type="button"
              onClick={() => actions.setActiveTab("optimize")}
              className="wv-transition inline-flex min-h-[44px] items-center rounded-md border border-ink/20 bg-action px-md py-2.5 font-ui text-ui font-semibold text-on-action hover:bg-action-hover"
            >
              Return to Optimize
            </button>
          )}
        </div>

        <section
          role="status"
          className="flex flex-col gap-md rounded-md border border-warning/40 border-l-[3px] border-l-warning bg-warning-soft p-lg text-ink"
        >
          <h2 className="font-ui text-section text-warning">
            Verified strategy comparison locked for mismatched mock fixture
          </h2>
          <p className="max-w-[70ch] font-body text-body-md text-ink">
            Run <code className="font-mono">{activeResult.run_id}</code> is an
            illustrative static fixture that does not match your submitted
            request, so it is withheld from verified comparison.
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

  // STATE 3: STALE RESULT LOCK (Approved Decision C5 — Active comparison locked; optional collapsed historical disclosure)
  if (isResultStale) {
    return (
      <div data-route-view="compare" className="flex flex-1 flex-col gap-lg">
        <div className="flex flex-wrap items-end justify-between gap-md border-b border-border pb-md">
          <div className="max-w-[72ch]">
            <h1
              id="main-content"
              tabIndex={-1}
              className="font-display text-page-title-mobile text-ink sm:text-page-title-tablet desktop:text-page-title"
            >
              STRATEGY COMPARISON
            </h1>
            <p className="mt-1 font-body text-body-md text-body">
              Active strategy comparison is locked because planning inputs have
              changed since the last solve.
            </p>
          </div>

          <button
            type="button"
            disabled={pendingAction === "optimizing"}
            onClick={() => {
              actions.setActiveTab("optimize");
              void actions.runOptimize();
            }}
            className="wv-transition inline-flex min-h-[44px] items-center gap-xs rounded-md border border-ink/20 bg-action px-md py-2.5 font-ui text-ui font-semibold text-on-action hover:bg-action-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-on-disabled"
          >
            <RotateCcw aria-hidden="true" className="h-4 w-4" />
            <span>Re-Run Optimization</span>
          </button>
        </div>

        <section
          role="status"
          className="flex flex-col gap-md rounded-md border border-warning/40 border-l-[3px] border-l-warning bg-warning-soft p-lg text-ink"
        >
          <div className="flex flex-wrap items-center gap-xs">
            <Lock aria-hidden="true" className="h-4 w-4 text-warning" />
            <h2 className="font-ui text-title text-warning">
              Comparison locked — planning inputs changed since{" "}
              <code className="font-mono">{activeResult.run_id}</code>
            </h2>
          </div>
          <p className="max-w-[68ch] font-body text-body-md text-ink">
            Active comparison against your edited draft is withheld so outdated
            baseline rankings are never confused with current assumptions.
            Re-run optimization to refresh all strategies under your updated
            constraints.
          </p>
          <div className="flex flex-wrap items-center gap-sm">
            <button
              type="button"
              onClick={() => actions.setActiveTab("scenarios")}
              className="wv-transition inline-flex min-h-[42px] items-center rounded-md border border-border-strong bg-surface px-md py-2 font-ui text-ui font-medium text-ink hover:bg-surface-soft"
            >
              Edit Assumptions
            </button>
            <button
              type="button"
              aria-expanded={showHistoricalSnapshot}
              aria-controls="stale-historical-comparison"
              onClick={() => setShowHistoricalSnapshot((prev) => !prev)}
              className="wv-transition inline-flex min-h-[42px] items-center gap-xs rounded-md border border-warning/50 bg-surface px-md py-2 font-ui text-ui font-medium text-warning hover:bg-canvas"
            >
              {showHistoricalSnapshot ? (
                <ChevronUp aria-hidden="true" className="h-4 w-4" />
              ) : (
                <ChevronDown aria-hidden="true" className="h-4 w-4" />
              )}
              <span>
                {showHistoricalSnapshot
                  ? "Hide outdated historical snapshot"
                  : `Inspect outdated prior snapshot (${activeResult.run_id})`}
              </span>
            </button>
          </div>
        </section>

        {showHistoricalSnapshot && (
          <section
            id="stale-historical-comparison"
            aria-label="Outdated historical comparison snapshot"
            className="flex flex-col gap-md rounded-md border-2 border-dashed border-warning/60 bg-canvas p-md"
          >
            <div className="flex flex-wrap items-center justify-between gap-xs border-b border-warning/30 pb-sm font-mono text-technical text-warning">
              <strong>
                OUTDATED HISTORICAL SNAPSHOT (READ-ONLY) · BOUND TO PRIOR RUN{" "}
                {activeResult.run_id}
              </strong>
              <span>Does not reflect current draft edits</span>
            </div>
            <CompareAnalytics
              result={activeResult}
              solvedRequest={lastSolvedRequest}
              isFixturePair={
                activeResultConsistency?.mode === "verified_fixture_match"
              }
              isResultStale
            />
          </section>
        )}
      </div>
    );
  }

  // STATE 4: VERIFIED FRESH OPTIMAL COMPARISON
  return (
    <div data-route-view="compare" className="flex flex-1 flex-col gap-lg">
      <div className="flex flex-wrap items-end justify-between gap-md border-b border-border pb-md">
        <div className="max-w-[72ch]">
          <h1
            id="main-content"
            tabIndex={-1}
            className="font-display text-page-title-mobile text-ink sm:text-page-title-tablet desktop:text-page-title"
          >
            STRATEGY COMPARISON
          </h1>
          <p className="mt-1 font-body text-body-md text-body">
            Side-by-side verification of WinterVault Optimized against
            deterministic water-filling baselines ({activeResult.baselines.length + 1}{" "}
            Strategies) under identical physical constraints.
          </p>
        </div>

        <button
          type="button"
          onClick={() => actions.setActiveTab("plan")}
          className="wv-transition inline-flex min-h-[44px] items-center gap-xs rounded-md border border-ink/20 bg-action px-md py-2.5 font-ui text-ui font-semibold text-on-action hover:bg-action-hover"
        >
          <span>Inspect Supply Plan</span>
          <ArrowRight aria-hidden="true" className="h-4 w-4" />
        </button>
      </div>

      <CompareAnalytics
        result={activeResult}
        solvedRequest={lastSolvedRequest}
        isFixturePair={
          activeResultConsistency?.mode === "verified_fixture_match"
        }
        isResultStale={false}
      />
    </div>
  );
}
