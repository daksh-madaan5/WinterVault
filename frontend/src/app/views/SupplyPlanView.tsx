import { Download } from "lucide-react";
import { useWorkspace } from "@/app/state/WorkspaceContext";
import { formatKg, formatPct } from "@/app/state/workspaceUtils";
import { canExportPlanCsv, triggerCsvDownload } from "@/services/csvExport";
import { getPairedOptimizeRequestForPreset } from "@/services/mockFixtures";
import { SourceBadge } from "@/app/components/SourceBadge";
import { StatusIndicator } from "@/app/components/StatusIndicator";

export function SupplyPlanView() {
  const { state, actions } = useWorkspace();
  const {
    activeResult,
    activeResultConsistency,
    lastSolvedRequest,
    isResultStale,
  } = state;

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

  if (
    !activeResult ||
    activeResult.status !== "optimal" ||
    !activeResult.plan ||
    !lastSolvedRequest
  ) {
    return (
      <div className="space-y-4">
        <h1
          id="main-content"
          tabIndex={-1}
          className="text-display font-bold text-ink"
        >
          Verified advisory supply plan
        </h1>
        <div className="wv-panel space-y-3 rounded-lg border border-line bg-surface p-6">
          <p className="text-body text-ink-secondary">
            {activeResult && activeResult.status !== "optimal"
              ? `Supply plan and CSV export are unavailable because the latest run status is '${activeResult.status}'.`
              : "No optimal supply plan is available yet. Run Optimize to generate verified allocations and corridor flows."}
          </p>
          <button
            type="button"
            onClick={() => actions.setActiveTab("optimize")}
            className="wv-transition inline-flex min-h-[38px] items-center rounded-md bg-accent-lime px-4 py-2 text-compact font-semibold text-accent-ink hover:bg-accent-lime-hover"
          >
            Go to Optimize
          </button>
        </div>
      </div>
    );
  }

  if (!isConsistent) {
    return (
      <div className="space-y-5">
        <div className="flex flex-col gap-3 border-b border-line pb-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-[65ch] space-y-1.5">
            <h1
              id="main-content"
              tabIndex={-1}
              className="text-display font-bold text-ink"
            >
              Verified advisory supply plan
            </h1>
            <p className="text-body text-ink-secondary">
              Export and verified plan inspection are locked when a static mock
              fixture does not match the submitted request.
            </p>
          </div>

          <button
            type="button"
            disabled
            className="inline-flex min-h-[40px] cursor-not-allowed items-center gap-2 rounded-md bg-surface-subtle px-4 py-2 text-body font-semibold text-ink-muted"
          >
            <Download aria-hidden="true" className="h-4 w-4" />
            <span>CSV export locked (mismatched fixture)</span>
          </button>
        </div>

        <div
          role="status"
          className="wv-panel space-y-3 rounded-lg border border-[#FDBA74] bg-[#FFF7ED] p-6 text-compact text-[#7C2D12]"
        >
          <p className="text-body font-semibold">
            Mismatched illustrative fixture withheld from Supply Plan and CSV
            export.
          </p>
          <p>
            Run <code>{activeResult.run_id}</code> comes from a static contract
            fixture whose communities, roads, or parameters do not match the
            submitted request snapshot. WinterVault blocks export to guarantee
            metadata, allocations, and flows always originate from the exact
            same solved request.
          </p>
          {activeResultConsistency &&
            activeResultConsistency.reasons.length > 0 && (
              <ul className="list-disc space-y-1 pl-5">
                {activeResultConsistency.reasons.map((r, i) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
            )}
          <div className="flex flex-wrap gap-2 pt-1">
            {canLoadMatchedPreset && (
              <button
                type="button"
                onClick={() => {
                  actions.loadMatchedFixtureDraft();
                  actions.setActiveTab("optimize");
                }}
                className="wv-transition inline-flex min-h-[38px] items-center rounded-md bg-[#9A3412] px-4 py-2 text-compact font-semibold text-white hover:bg-[#7C2D12]"
              >
                Load matched paired fixture draft
              </button>
            )}
            <button
              type="button"
              onClick={() => actions.setActiveTab("optimize")}
              className="wv-transition inline-flex min-h-[38px] items-center rounded-md border border-[#9A3412] bg-white px-4 py-2 text-compact font-medium text-[#7C2D12] hover:bg-[#FFF7ED]"
            >
              Return to Optimize
            </button>
          </div>
        </div>
      </div>
    );
  }

  const plan = activeResult.plan;
  const communityMap = new Map(
    lastSolvedRequest.communities.map((c) => [c.id, c])
  );
  const isFixturePair =
    activeResultConsistency?.mode === "verified_fixture_match";

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 border-b border-line pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-[65ch] space-y-1.5">
          <h1
            id="main-content"
            tabIndex={-1}
            className="text-display font-bold text-ink"
          >
            Verified advisory supply plan
          </h1>
          <p className="text-body text-ink-secondary">
            Advisory prepositioning allocations and cycle-free route flows from
            submitted snapshot{" "}
            <span className="font-medium text-ink tabular-nums">
              {activeResult.run_id}
            </span>
            . This workspace performs planning only and never triggers physical
            dispatch.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={!exportAllowed}
            onClick={() => {
              if (exportAllowed) {
                triggerCsvDownload(activeResult, lastSolvedRequest);
              }
            }}
            className="wv-transition inline-flex min-h-[40px] items-center gap-2 rounded-md bg-accent-lime px-4 py-2 text-body font-semibold text-accent-ink hover:bg-accent-lime-hover disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:text-ink-muted"
          >
            <Download aria-hidden="true" className="h-4 w-4" />
            <span>
              {isResultStale
                ? "CSV export locked (stale)"
                : "Export verified CSV"}
            </span>
          </button>
        </div>
      </div>

      {/* Audit & Provenance Metadata Block */}
      <section className="wv-panel rounded-lg border border-line bg-surface p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
          <h2 className="text-heading font-semibold text-ink">
            Run audit and provenance
          </h2>
          <StatusIndicator
            tone={isResultStale ? "warn" : isFixturePair ? "info" : "ok"}
            label={
              isResultStale
                ? "Stale snapshot"
                : isFixturePair
                  ? "Verified fixture pair"
                  : "Verified live optimal"
            }
          />
        </div>

        <dl className="mt-3 grid grid-cols-1 gap-4 text-compact sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <dt className="text-ink-muted">Run ID</dt>
            <dd className="mt-0.5 font-semibold text-ink tabular-nums">
              {activeResult.run_id}
            </dd>
          </div>
          <div>
            <dt className="text-ink-muted">Solver version</dt>
            <dd className="mt-0.5 font-semibold text-ink">
              {activeResult.solver_version}
            </dd>
          </div>
          <div>
            <dt className="text-ink-muted">Coverage target</dt>
            <dd className="mt-0.5 font-semibold text-ink tabular-nums">
              {formatPct(lastSolvedRequest.minimum_coverage_target, 0)}
            </dd>
          </div>
          <div>
            <dt className="text-ink-muted">Warehouse provenance</dt>
            <dd className="mt-1">
              <SourceBadge
                source={lastSolvedRequest.warehouse_operational_source}
              />
            </dd>
          </div>
          <div className="sm:col-span-2 lg:col-span-4">
            <dt className="text-ink-muted">Input SHA-256 fingerprint</dt>
            <dd className="mt-0.5 break-all font-medium text-ink tabular-nums">
              {activeResult.input_sha256}
            </dd>
          </div>
        </dl>
      </section>

      {/* Recommended Allocations & Route Flows */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="space-y-3">
          <h2 className="text-heading font-semibold text-ink">
            Community allocations
          </h2>
          <div
            tabIndex={0}
            role="region"
            aria-labelledby="plan-allocations-caption"
            className="table-wrapper"
          >
            <table>
              <caption
                id="plan-allocations-caption"
                className="visually-hidden"
              >
                Recommended grain allocation quantities in kg per community
              </caption>
              <thead>
                <tr>
                  <th scope="col">Community</th>
                  <th scope="col" className="text-right">
                    Allocated quantity
                  </th>
                  <th scope="col">Source</th>
                </tr>
              </thead>
              <tbody>
                {plan.allocations.map((allocation) => {
                  const comm = communityMap.get(allocation.community_id);
                  return (
                    <tr key={allocation.community_id}>
                      <th scope="row">
                        <span className="block text-ink">
                          {comm?.name ?? allocation.community_id}
                        </span>
                        <span className="text-compact font-normal text-ink-muted">
                          {allocation.community_id}
                        </span>
                      </th>
                      <td className="text-right font-semibold text-ink tabular-nums">
                        {formatKg(allocation.quantity_kg)}
                      </td>
                      <td>
                        {comm ? (
                          <SourceBadge source={comm.operational_source} />
                        ) : (
                          <span className="text-compact text-ink-muted">
                            Fixture community
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <section className="space-y-3">
          <h2 className="text-heading font-semibold text-ink">
            Directed corridor flows
          </h2>
          <div
            tabIndex={0}
            role="region"
            aria-labelledby="plan-flows-caption"
            className="table-wrapper"
          >
            <table>
              <caption id="plan-flows-caption" className="visually-hidden">
                Positive net shipment flows oriented from origin to destination
                along open corridor roads
              </caption>
              <thead>
                <tr>
                  <th scope="col">Road ID</th>
                  <th scope="col">Direction</th>
                  <th scope="col" className="text-right">
                    Net flow
                  </th>
                </tr>
              </thead>
              <tbody>
                {plan.flows.length > 0 ? (
                  plan.flows.map((flow) => (
                    <tr key={`${flow.road_id}-${flow.from_id}-${flow.to_id}`}>
                      <th scope="row">{flow.road_id}</th>
                      <td>
                        {flow.from_id} → {flow.to_id}
                      </td>
                      <td className="text-right font-semibold text-ink tabular-nums">
                        {formatKg(flow.quantity_kg)}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={3} className="text-ink-muted">
                      No positive corridor flows emitted (&gt; 1e-7 kg).
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
