import { useWorkspace } from "@/app/state/WorkspaceContext";
import { getPairedOptimizeRequestForPreset } from "@/services/mockFixtures";
import { CompareAnalytics } from "@/features/results/CompareAnalytics";

export function CompareView() {
  const { state, actions } = useWorkspace();
  const {
    activeResult,
    activeResultConsistency,
    lastSolvedRequest,
    isResultStale,
  } = state;

  const isConsistent = activeResultConsistency?.compatible === true;
  const canLoadMatchedPreset =
    actions.isMockMode &&
    !import.meta.env.PROD &&
    getPairedOptimizeRequestForPreset(actions.mockPreset) !== null;

  if (
    !activeResult ||
    activeResult.status !== "optimal" ||
    !activeResult.plan ||
    !lastSolvedRequest
  ) {
    return (
      <section
        data-route-view="compare"
        className="flex flex-col items-start gap-gutter-md rounded-canvas bg-light-surface-container-lowest p-gutter-xl shadow-sm"
      >
        <span className="rounded-full bg-light-surface-container-low px-3 py-1 font-label text-label-sm text-light-on-surface-variant">
          Prerequisite Required · Verified Optimization Run
        </span>
        <h1
          id="main-content"
          tabIndex={-1}
          className="font-display text-headline-lg text-dark-green-ink"
        >
          Strategy comparison
        </h1>
        <p className="max-w-[65ch] font-body text-body-md text-light-on-surface-variant">
          {activeResult && activeResult.status !== "optimal"
            ? `Comparison is disabled because the latest solver status is '${activeResult.status}'. Return to Optimize or adjust constraints in Scenario Builder.`
            : "Run optimization first to compare the deterministic HiGHS plan against conventional baseline strategies (Population, Equal Split, Demand-Gap, and optional Operator baseline) under identical physical constraints."}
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
        data-route-view="compare"
        className="flex flex-col gap-gutter-md rounded-canvas bg-warn-bg p-gutter-xl text-warn-ink"
      >
        <h1
          id="main-content"
          tabIndex={-1}
          className="font-display text-headline-lg text-warn-ink"
        >
          Verified strategy comparison locked for mismatched mock fixture
        </h1>
        <p className="max-w-[70ch] font-body text-body-md">
          Run <code>{activeResult.run_id}</code> is an illustrative static
          fixture that does not match your submitted request, so it is withheld
          from verified comparison.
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

  return (
    <div data-route-view="compare" className="flex flex-col gap-gutter-md">
      <CompareAnalytics
        result={activeResult}
        solvedRequest={lastSolvedRequest}
        isFixturePair={
          activeResultConsistency?.mode === "verified_fixture_match"
        }
        isResultStale={isResultStale}
      />
    </div>
  );
}
