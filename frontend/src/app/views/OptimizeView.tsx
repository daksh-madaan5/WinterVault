import { useMemo } from "react";
import { ArrowRight, Play } from "lucide-react";
import { useWorkspace } from "@/app/state/WorkspaceContext";
import { formatKg, formatPct } from "@/app/state/workspaceUtils";
import { MAX_REQUEST_BODY_BYTES } from "@/services/config";
import { getPairedOptimizeRequestForPreset } from "@/services/mockFixtures";
import { validateOptimizationRequestClient } from "@/services/validation";
import { StatusIndicator } from "@/app/components/StatusIndicator";

export function OptimizeView() {
  const { state, actions } = useWorkspace();
  const {
    requestDraft,
    activeResult,
    activeResultConsistency,
    lastSolvedRequest,
    activeOptimizeSeq,
    pendingAction,
    isResultStale,
    lastRunRequestId,
  } = state;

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

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 border-b border-line pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-[65ch] space-y-1.5">
          <h1
            id="main-content"
            tabIndex={-1}
            className="text-display font-bold text-ink"
          >
            Deterministic optimization run
          </h1>
          <p className="text-body text-ink-secondary">
            Submits an immutable snapshot of your validated planning draft to
            POST /v1/optimize. Duplicate submits are locked while in flight, and
            superseded responses are discarded automatically.
          </p>
        </div>

        <button
          type="button"
          disabled={!requestDraft || isOptimizing}
          onClick={() => void actions.runOptimize()}
          aria-busy={isOptimizing}
          className="wv-transition inline-flex min-h-[42px] items-center gap-2 rounded-md bg-accent-lime px-5 py-2.5 text-body font-semibold text-accent-ink hover:bg-accent-lime-hover disabled:cursor-not-allowed disabled:opacity-60"
        >
          <Play aria-hidden="true" className="h-4 w-4" />
          <span>{isOptimizing ? "Solving network LP..." : "Run optimization"}</span>
        </button>
      </div>

      {/* Pre-flight Contract Verification Ledger */}
      {requestDraft && validation && (
        <section className="wv-panel rounded-lg border border-line bg-surface">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface-subtle px-4 py-3">
            <h2 className="text-heading font-semibold text-ink">
              Pre-flight contract check (Schema 0.1)
            </h2>
            <StatusIndicator
              tone={validation.valid ? "ok" : "danger"}
              label={
                validation.valid
                  ? "Draft valid for submission"
                  : `${validation.errors.length} validation error(s)`
              }
            />
          </div>

          <div className="grid grid-cols-2 gap-4 p-4 text-compact sm:grid-cols-4">
            <div>
              <p className="text-ink-muted">Payload size</p>
              <p className="mt-0.5 font-semibold text-ink tabular-nums">
                {(validation.payloadBytes / 1024).toFixed(2)} /{" "}
                {MAX_REQUEST_BODY_BYTES / 1024} KiB
              </p>
            </div>
            <div>
              <p className="text-ink-muted">Scenario weight sum</p>
              <p className="mt-0.5 font-semibold text-ink tabular-nums">
                {validation.weightSum.toFixed(6)}
              </p>
            </div>
            <div>
              <p className="text-ink-muted">Coverage target</p>
              <p className="mt-0.5 font-semibold text-ink tabular-nums">
                {formatPct(requestDraft.minimum_coverage_target, 0)}
              </p>
            </div>
            <div>
              <p className="text-ink-muted">Monotonic request seq</p>
              <p className="mt-0.5 font-semibold text-ink tabular-nums">
                #{activeOptimizeSeq}
              </p>
            </div>
          </div>

          {!validation.valid && (
            <div className="border-t border-[#FCA5A5] bg-[#FEF2F2] px-4 py-3 text-compact text-[#991B1B]">
              <p className="font-semibold">
                Client-side contract checks detected invalid inputs:
              </p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4">
                {validation.errors.map((err, idx) => (
                  <li key={`${err.path}-${idx}`}>
                    <code>{err.path}</code>: {err.reason}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {/* Loading Skeleton */}
      {isOptimizing && (
        <section
          aria-live="polite"
          aria-busy="true"
          className="wv-panel space-y-4 rounded-lg border border-line bg-surface p-6"
        >
          <div className="flex items-center justify-between">
            <p className="text-heading font-semibold text-ink">
              Solving lexicographic HiGHS optimization...
            </p>
            <StatusIndicator tone="info" label={`Request #${activeOptimizeSeq}`} />
          </div>
          <p className="text-compact text-ink-secondary">
            Editing assumptions now is safe: the submitted snapshot is locked,
            and the arriving result will automatically be marked stale if the
            draft changes.
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="h-20 animate-pulse rounded bg-surface-subtle" />
            <div className="h-20 animate-pulse rounded bg-surface-subtle" />
            <div className="h-20 animate-pulse rounded bg-surface-subtle" />
          </div>
        </section>
      )}

      {/* Solver Outcome Display */}
      {!isOptimizing && activeResult && (
        <section className="wv-panel rounded-lg border border-line bg-surface">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface-subtle px-4 py-3">
            <div>
              <h2 className="text-heading font-semibold text-ink">
                {!isConsistent
                  ? "Illustrative contract fixture preview (mismatched)"
                  : isVerifiedFixtureMatch
                    ? "Verified WP03 contract fixture result"
                    : "Latest optimization result"}
              </h2>
              <p className="text-compact text-ink-muted tabular-nums">
                Run ID: {activeResult.run_id} · Solver:{" "}
                {activeResult.solver_version} · Runtime:{" "}
                {activeResult.runtime_ms.toFixed(1)} ms
              </p>
            </div>
            <StatusIndicator
              tone={
                !isConsistent
                  ? "warn"
                  : activeResult.status === "optimal"
                    ? isResultStale
                      ? "warn"
                      : isVerifiedFixtureMatch
                        ? "info"
                        : "ok"
                    : activeResult.status === "timeout"
                      ? "warn"
                      : "danger"
              }
              label={
                !isConsistent
                  ? "Illustrative preview (mismatched)"
                  : activeResult.status === "optimal"
                    ? isResultStale
                      ? "Optimal (stale)"
                      : isVerifiedFixtureMatch
                        ? "Verified fixture pair"
                        : "Optimal verified"
                    : activeResult.status === "infeasible"
                      ? "Infeasible target"
                      : activeResult.status === "timeout"
                        ? "Solver timeout"
                        : "Solver error"
              }
            />
          </div>

          <div className="space-y-4 p-5">
            {!isConsistent && activeResultConsistency && (
              <div
                role="status"
                className="space-y-3 rounded-md border border-[#FDBA74] bg-[#FFF7ED] p-4 text-compact text-[#7C2D12]"
              >
                <p className="text-body font-semibold">
                  This static contract fixture does not correspond to your
                  submitted request.
                </p>
                <p>
                  To prevent misleading allocations or exports, Compare, Supply
                  Plan, and CSV export are locked until you either load the
                  fixture&apos;s exact paired draft or connect the live backend
                  solver.
                </p>
                <ul className="list-disc space-y-1 pl-5">
                  {activeResultConsistency.reasons.map((reason, idx) => (
                    <li key={idx}>{reason}</li>
                  ))}
                </ul>
                {canLoadMatchedPreset && (
                  <button
                    type="button"
                    onClick={() => actions.loadMatchedFixtureDraft()}
                    className="wv-transition inline-flex min-h-[36px] items-center rounded border border-[#9A3412] bg-[#9A3412] px-3.5 py-1.5 font-semibold text-white hover:bg-[#7C2D12]"
                  >
                    Load matched paired fixture draft
                  </button>
                )}
              </div>
            )}

            {isConsistent &&
              activeResult.status === "optimal" &&
              activeResult.plan && (
                <>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <div className="rounded-md border border-line bg-surface-subtle/40 p-3.5">
                      <p className="text-compact text-ink-muted">
                        Weighted unmet demand
                      </p>
                      <p className="mt-1 font-display text-heading font-bold text-ink tabular-nums">
                        {formatKg(activeResult.plan.weighted_unmet_kg)}
                      </p>
                    </div>
                    <div className="rounded-md border border-line bg-surface-subtle/40 p-3.5">
                      <p className="text-compact text-ink-muted">
                        Worst-scenario unmet
                      </p>
                      <p className="mt-1 font-display text-heading font-bold text-ink tabular-nums">
                        {formatKg(activeResult.plan.worst_unmet_kg)}
                      </p>
                    </div>
                    <div className="rounded-md border border-line bg-surface-subtle/40 p-3.5">
                      <p className="text-compact text-ink-muted">
                        Achieved minimum coverage
                      </p>
                      <p className="mt-1 font-display text-heading font-bold text-ink tabular-nums">
                        {formatPct(activeResult.plan.minimum_coverage_ratio)}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() => actions.setActiveTab("compare")}
                      className="wv-transition inline-flex min-h-[38px] items-center gap-1.5 rounded-md bg-accent-lime px-4 py-2 text-compact font-semibold text-accent-ink hover:bg-accent-lime-hover"
                    >
                      <span>
                        Compare strategies ({activeResult.baselines.length + 1})
                      </span>
                      <ArrowRight aria-hidden="true" className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => actions.setActiveTab("plan")}
                      className="wv-transition inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-line-strong bg-surface px-4 py-2 text-compact font-medium text-ink hover:bg-surface-subtle"
                    >
                      <span>Inspect supply plan</span>
                    </button>
                  </div>
                </>
              )}

            {activeResult.status === "infeasible" && (
              <div className="space-y-3 rounded-md border border-[#FCA5A5] bg-[#FEF2F2] p-4 text-compact text-[#991B1B]">
                <p className="text-body font-semibold">
                  {isConsistent
                    ? "Hard minimum coverage target cannot be met under current physical limits."
                    : "Illustrative infeasibility fixture (does not reflect the active 5-community Zanskar draft)."}
                </p>
                <p>
                  {isConsistent ? (
                    <>
                      Requested minimum coverage target:{" "}
                      <strong className="tabular-nums">
                        {formatPct(
                          lastSolvedRequest?.minimum_coverage_target ?? null
                        )}
                      </strong>
                      .{" "}
                    </>
                  ) : null}
                  Fixture maximum physically achievable minimum coverage:{" "}
                  <strong className="tabular-nums">
                    {formatPct(activeResult.maximum_feasible_minimum_coverage)}
                  </strong>
                  .
                </p>
                <p>
                  WinterVault never silently relaxes your fairness target. Lower
                  the coverage target, increase stock or corridor capacity, or
                  re-open closed routes in Scenario Builder to obtain a feasible
                  plan.
                </p>
              </div>
            )}

            {activeResult.status === "timeout" && (
              <div className="space-y-2 rounded-md border border-[#FDBA74] bg-[#FFF7ED] p-4 text-compact text-[#7C2D12]">
                <p className="text-body font-semibold">
                  Deterministic solver exceeded the shared 10-second budget.
                </p>
                <p>
                  No partial plan is returned on timeout, and the client never
                  auto-retries deterministic solver timeouts. Reduce scenario
                  count or review warnings below before retrying manually.
                </p>
              </div>
            )}

            {activeResult.status === "error" && (
              <div className="space-y-2 rounded-md border border-[#FCA5A5] bg-[#FEF2F2] p-4 text-compact text-[#991B1B]">
                <p className="text-body font-semibold">
                  Solver or post-serialization verification reported an error.
                </p>
                <p>
                  No plan was accepted because final verification invariants
                  were not met. Inspect warnings and request metadata below.
                </p>
              </div>
            )}

            {activeResult.warnings.length > 0 && (
              <div className="space-y-1.5 border-t border-line pt-3 text-compact">
                <p className="font-semibold text-ink">Solver warnings</p>
                <ul className="list-disc space-y-1 pl-5 text-ink-secondary">
                  {activeResult.warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              </div>
            )}

            <dl className="grid grid-cols-1 gap-2 border-t border-line pt-3 text-compact text-ink-muted sm:grid-cols-2">
              <div>
                <dt className="inline font-medium text-ink">Input SHA-256: </dt>
                <dd className="inline break-all tabular-nums">
                  {activeResult.input_sha256}
                </dd>
              </div>
              <div>
                <dt className="inline font-medium text-ink">HTTP Request ID: </dt>
                <dd className="inline tabular-nums">
                  {lastRunRequestId ?? "N/A"}
                </dd>
              </div>
            </dl>
          </div>
        </section>
      )}

      {!isOptimizing && !activeResult && (
        <div className="wv-panel rounded-lg border border-line bg-surface p-6 text-body text-ink-secondary">
          No optimization run has completed in this session yet. Click{" "}
          <strong className="text-ink">Run optimization</strong> above to solve
          the active planning draft.
        </div>
      )}
    </div>
  );
}
