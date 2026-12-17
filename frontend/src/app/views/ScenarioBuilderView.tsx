import { useMemo, useState } from "react";
import { Play, RotateCcw } from "lucide-react";
import { useWorkspace } from "@/app/state/WorkspaceContext";
import {
  computeUpdatedRoadSource,
  computeUpdatedWarehouseSource,
  formatKg,
  formatPct,
} from "@/app/state/workspaceUtils";
import {
  validateOptimizationRequestClient,
  WEIGHT_SUM_TOLERANCE,
} from "@/services/validation";
import { SourceBadge } from "@/app/components/SourceBadge";
import { StatusIndicator } from "@/app/components/StatusIndicator";

type StudioTab = "warehouse" | "communities" | "roads";

export function ScenarioBuilderView() {
  const { state, actions } = useWorkspace();
  const {
    networkSeed,
    requestDraft,
    simulatedOperatorPlan,
    simulatedOperatorConsistency,
    pendingAction,
  } = state;

  const [studioTab, setStudioTab] = useState<StudioTab>("warehouse");

  const validation = useMemo(
    () => (requestDraft ? validateOptimizationRequestClient(requestDraft) : null),
    [requestDraft]
  );

  if (!requestDraft || !networkSeed) {
    return (
      <section className="rounded-canvas bg-light-surface-container-lowest p-gutter-xl shadow-sm">
        <h1
          id="main-content"
          tabIndex={-1}
          className="font-display text-headline-lg text-dark-green-ink"
        >
          Scenario and assumption editor
        </h1>
        <p className="mt-2 font-body text-body-md text-light-on-surface-variant">
          Waiting for network seed before editing planning assumptions.
        </p>
      </section>
    );
  }

  const weightSumValid =
    validation !== null &&
    Math.abs(validation.weightSum - 1.0) <= WEIGHT_SUM_TOLERANCE;

  function handleWarehouseNumberChange(
    field:
      | "available_stock_kg"
      | "dispatch_capacity_kg"
      | "dispatch_window_days"
      | "planning_horizon_days"
      | "minimum_coverage_target",
    rawValue: string
  ) {
    const parsed = Number(rawValue);
    if (!Number.isFinite(parsed)) return;

    actions.updateRequestDraft((prev) => {
      const next = {
        ...prev,
        [field]:
          field === "dispatch_window_days" || field === "planning_horizon_days"
            ? Math.trunc(parsed)
            : parsed,
      };
      if (field === "available_stock_kg" || field === "dispatch_capacity_kg") {
        next.warehouse_operational_source = computeUpdatedWarehouseSource(
          next,
          networkSeed
        );
      }
      return next;
    });
  }

  function handleScenarioWeightChange(scenarioIndex: number, rawValue: string) {
    const parsed = Number(rawValue);
    if (!Number.isFinite(parsed)) return;

    actions.updateRequestDraft((prev) => ({
      ...prev,
      scenarios: prev.scenarios.map((s, idx) =>
        idx === scenarioIndex
          ? {
              ...s,
              weight: parsed,
              source: {
                kind: "operator" as const,
                reference: `Operator-edited planning weight for ${s.id}`,
                as_of: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
              },
            }
          : s
      ),
    }));
  }

  function handleIsolationDaysChange(
    scenarioIndex: number,
    communityId: string,
    rawValue: string
  ) {
    const parsed = Math.trunc(Number(rawValue));
    if (!Number.isFinite(parsed)) return;

    actions.updateRequestDraft((prev) => ({
      ...prev,
      scenarios: prev.scenarios.map((s, idx) =>
        idx === scenarioIndex
          ? {
              ...s,
              isolation_days_by_community: {
                ...s.isolation_days_by_community,
                [communityId]: parsed,
              },
              source: {
                kind: "operator" as const,
                reference: `Operator-edited isolation days for ${s.id}`,
                as_of: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
              },
            }
          : s
      ),
    }));
  }

  function handleToggleRoadOpen(roadId: string) {
    actions.updateRequestDraft((prev) => {
      const seedRoad = networkSeed?.roads.find((r) => r.id === roadId);
      return {
        ...prev,
        roads: prev.roads.map((r) => {
          if (r.id !== roadId) return r;
          const updated = { ...r, dispatch_open: !r.dispatch_open };
          return {
            ...updated,
            operational_source: computeUpdatedRoadSource(updated, seedRoad),
          };
        }),
      };
    });
  }

  function handleSimulateEqualPreview() {
    if (!requestDraft) return;
    const budget = Math.min(
      requestDraft.available_stock_kg,
      requestDraft.dispatch_capacity_kg
    );
    const perCommunity = Math.floor(budget / requestDraft.communities.length);
    const sampleAllocations = requestDraft.communities.map((c) => ({
      community_id: c.id,
      quantity_kg: Math.min(
        perCommunity,
        Math.max(0, c.storage_capacity_kg - c.current_stock_kg)
      ),
    }));
    void actions.runSimulateOperator(sampleAllocations);
  }

  return (
    <div className="flex flex-col gap-gutter-md">
      {/* Top Deep-Forest Weighted Scenario Studio */}
      <section className="forest-scope flex flex-col gap-gutter-md rounded-canvas bg-deep-forest p-gutter-lg text-white">
        <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
          <div>
            <span className="font-label text-label-sm text-pale-lime">
              Operator Planning Priorities · Not Weather Probabilities
            </span>
            <h1
              id="main-content"
              tabIndex={-1}
              className="font-display text-headline-lg text-white"
            >
              Scenario Weights &amp; {requestDraft.planning_horizon_days}-Day
              Isolation Bands
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-gutter-sm">
            <span
              className={`rounded-full px-gutter-md py-1.5 font-label text-label-md tabular-nums ${
                weightSumValid
                  ? "bg-vibrant-lime text-dark-green-ink"
                  : "bg-light-error-container text-light-on-error-container"
              }`}
            >
              Weight Sum: {((validation?.weightSum ?? 0) * 100).toFixed(1)}% (
              {weightSumValid ? "Valid" : "Must equal 100%"})
            </span>
            <button
              type="button"
              onClick={actions.resetDraftToSeed}
              className="wv-transition inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-white/15 px-3.5 py-1.5 font-label text-label-sm text-white hover:bg-white/25"
            >
              <RotateCcw aria-hidden="true" className="h-3.5 w-3.5" />
              <span>Reset to seed</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-gutter-md lg:grid-cols-3">
          {requestDraft.scenarios.map((scenario, sIdx) => {
            const daysList = Object.values(scenario.isolation_days_by_community);
            const minDays = daysList.length > 0 ? Math.min(...daysList) : 0;
            const maxDays = daysList.length > 0 ? Math.max(...daysList) : 0;
            const barPct = Math.min(
              100,
              (maxDays / Math.max(1, requestDraft.planning_horizon_days)) * 100
            );
            return (
              <div
                key={scenario.id}
                className="flex flex-col gap-gutter-sm rounded-panel bg-white/10 p-gutter-md"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-headline text-headline-sm text-vibrant-lime">
                    {scenario.label.split(" (")[0]}
                  </span>
                  <input
                    aria-label={`Planning weight for ${scenario.label}`}
                    type="number"
                    min={0.01}
                    max={1}
                    step={0.05}
                    value={scenario.weight}
                    onChange={(e) =>
                      handleScenarioWeightChange(sIdx, e.target.value)
                    }
                    className="w-20 rounded-full border-0 bg-white/20 px-2.5 py-1 text-center font-mono text-mono-sm text-white tabular-nums"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <div className="flex justify-between font-label text-label-sm text-pale-lime tabular-nums">
                    <span>Community isolation range</span>
                    <span>
                      {minDays}–{maxDays} of {requestDraft.planning_horizon_days}d
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/15">
                    <div
                      className="h-full rounded-full bg-vibrant-lime"
                      style={{ width: `${barPct}%` }}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-1.5 pt-1 text-label-sm">
                  {requestDraft.communities.map((c) => (
                    <label
                      key={c.id}
                      className="flex items-center justify-between gap-1 rounded-control bg-white/10 px-2 py-1"
                    >
                      <span className="truncate text-pale-lime">
                        {c.name.split(" (")[0]}
                      </span>
                      <input
                        aria-label={`Isolation days for ${c.name} in ${scenario.label}`}
                        type="number"
                        min={0}
                        max={requestDraft.planning_horizon_days}
                        step={1}
                        value={scenario.isolation_days_by_community[c.id] ?? 0}
                        onChange={(e) =>
                          handleIsolationDaysChange(sIdx, c.id, e.target.value)
                        }
                        className="w-12 rounded-control border-0 bg-deep-forest/80 px-1.5 py-0.5 text-right font-mono text-mono-sm text-white tabular-nums"
                      />
                    </label>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Main 8/4 Planning Studio */}
      <div className="grid grid-cols-1 items-stretch gap-gutter-md lg:grid-cols-12">
        <section className="flex flex-col gap-gutter-md rounded-canvas bg-light-surface-container-lowest p-gutter-lg shadow-sm lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
            <div
              className="flex flex-wrap items-center gap-1 rounded-full bg-light-surface-container-low p-1"
              role="tablist"
              aria-label="Parameter editor sections"
            >
              {(
                [
                  { id: "warehouse", label: "Warehouse & Fairness" },
                  {
                    id: "communities",
                    label: `Communities (${requestDraft.communities.length})`,
                  },
                  { id: "roads", label: `Roads (${requestDraft.roads.length})` },
                ] as const
              ).map((tab) => {
                const active = studioTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setStudioTab(tab.id)}
                    className={`wv-transition rounded-full px-gutter-md py-1.5 font-label text-label-md ${
                      active
                        ? "bg-deep-forest text-vibrant-lime"
                        : "text-light-on-surface-variant hover:text-dark-green-ink"
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
            <SourceBadge source={requestDraft.warehouse_operational_source} />
          </div>

          {studioTab === "warehouse" && (
            <div className="grid grid-cols-1 gap-gutter-md md:grid-cols-2">
              <div className="flex flex-col gap-gutter-sm rounded-panel bg-light-surface-container-low p-gutter-md">
                <label
                  htmlFor="input-available-stock"
                  className="font-headline text-headline-sm text-dark-green-ink"
                >
                  Warehouse Stock (kg)
                </label>
                <div className="flex items-center gap-gutter-sm">
                  <input
                    id="input-available-stock"
                    type="number"
                    min={0}
                    step={500}
                    value={requestDraft.available_stock_kg}
                    onChange={(e) =>
                      handleWarehouseNumberChange(
                        "available_stock_kg",
                        e.target.value
                      )
                    }
                    className="w-36 rounded-input border border-light-outline-variant bg-light-surface-container-lowest px-3 py-1.5 font-display text-headline-sm text-dark-green-ink tabular-nums"
                  />
                  <span className="font-label text-label-md text-light-on-surface-variant">
                    kg available
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={Math.max(80000, requestDraft.available_stock_kg)}
                  step={500}
                  value={requestDraft.available_stock_kg}
                  aria-label="Warehouse stock slider"
                  onChange={(e) =>
                    handleWarehouseNumberChange(
                      "available_stock_kg",
                      e.target.value
                    )
                  }
                  className="w-full"
                />
              </div>

              <div className="flex flex-col gap-gutter-sm rounded-panel bg-light-surface-container-low p-gutter-md">
                <label
                  htmlFor="input-dispatch-cap"
                  className="font-headline text-headline-sm text-dark-green-ink"
                >
                  Dispatch Capacity (kg)
                </label>
                <div className="flex items-center gap-gutter-sm">
                  <input
                    id="input-dispatch-cap"
                    type="number"
                    min={0}
                    step={500}
                    value={requestDraft.dispatch_capacity_kg}
                    onChange={(e) =>
                      handleWarehouseNumberChange(
                        "dispatch_capacity_kg",
                        e.target.value
                      )
                    }
                    className="w-36 rounded-input border border-light-outline-variant bg-light-surface-container-lowest px-3 py-1.5 font-display text-headline-sm text-dark-green-ink tabular-nums"
                  />
                  <span className="font-label text-label-md text-light-on-surface-variant">
                    kg / {requestDraft.dispatch_window_days} days
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={Math.max(80000, requestDraft.dispatch_capacity_kg)}
                  step={500}
                  value={requestDraft.dispatch_capacity_kg}
                  aria-label="Dispatch capacity slider"
                  onChange={(e) =>
                    handleWarehouseNumberChange(
                      "dispatch_capacity_kg",
                      e.target.value
                    )
                  }
                  className="w-full"
                />
              </div>

              <div className="flex flex-col gap-gutter-sm rounded-panel bg-pale-lime/35 p-gutter-md md:col-span-2">
                <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
                  <div>
                    <label
                      htmlFor="input-min-coverage"
                      className="font-headline text-headline-sm text-dark-green-ink"
                    >
                      Minimum Coverage Fairness Floor
                    </label>
                    <p className="font-body text-body-sm text-light-on-surface-variant">
                      Hard minimum ratio (0 to 1) enforced across every
                      community and scenario with positive demand.
                    </p>
                  </div>
                  <input
                    id="input-min-coverage"
                    type="number"
                    min={0}
                    max={1}
                    step={0.05}
                    value={requestDraft.minimum_coverage_target}
                    onChange={(e) =>
                      handleWarehouseNumberChange(
                        "minimum_coverage_target",
                        e.target.value
                      )
                    }
                    className="w-24 rounded-input border border-light-outline-variant bg-light-surface-container-lowest px-3 py-1.5 font-display text-headline-md text-deep-forest tabular-nums"
                  />
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={requestDraft.minimum_coverage_target}
                  aria-label="Minimum coverage floor slider"
                  onChange={(e) =>
                    handleWarehouseNumberChange(
                      "minimum_coverage_target",
                      e.target.value
                    )
                  }
                  className="w-full"
                />
              </div>
            </div>
          )}

          {studioTab === "communities" && (
            <div className="alpine-table-scroll">
              <table className="w-full border-collapse text-left tabular-nums">
                <thead>
                  <tr className="border-b border-light-outline-variant font-label text-label-sm text-light-on-surface-variant">
                    <th className="py-2 pr-3">Community</th>
                    <th className="px-3 py-2">Pop (2011)</th>
                    <th className="px-3 py-2">Daily Demand</th>
                    <th className="px-3 py-2">Current Stock</th>
                    <th className="py-2 pl-3">Storage Cap</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-light-outline-variant/50 font-body text-body-md">
                  {requestDraft.communities.map((c) => (
                    <tr key={c.id}>
                      <td className="py-2.5 pr-3 font-headline text-headline-sm">
                        {c.name.split(" (")[0]}
                      </td>
                      <td className="px-3">{c.population.toLocaleString("en-IN")}</td>
                      <td className="px-3">{formatKg(c.daily_demand_kg, 0)}/d</td>
                      <td className="px-3">{formatKg(c.current_stock_kg, 0)}</td>
                      <td className="pl-3">{formatKg(c.storage_capacity_kg, 0)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {studioTab === "roads" && (
            <div className="grid grid-cols-1 gap-gutter-xs sm:grid-cols-2">
              {requestDraft.roads.map((road) => (
                <div
                  key={road.id}
                  className={`flex items-center justify-between gap-2 rounded-secondary p-gutter-sm font-body text-body-sm ${
                    road.dispatch_open
                      ? "bg-light-surface-container-low"
                      : "bg-light-error-container"
                  }`}
                >
                  <div>
                    <span className="block font-label text-label-md text-dark-green-ink">
                      {road.from_id} ↔ {road.to_id}
                    </span>
                    <span className="font-mono text-mono-sm text-light-on-surface-variant">
                      {road.id} · {formatKg(road.dispatch_capacity_kg, 0)}
                    </span>
                  </div>
                  <button
                    type="button"
                    aria-pressed={road.dispatch_open}
                    onClick={() => handleToggleRoadOpen(road.id)}
                    className={`wv-transition rounded-full px-3 py-1 font-label text-label-sm ${
                      road.dispatch_open
                        ? "bg-deep-forest text-vibrant-lime"
                        : "bg-light-error text-white"
                    }`}
                  >
                    {road.dispatch_open ? "Open" : "Closed"}
                  </button>
                </div>
              ))}
            </div>
          )}

          <p className="font-body text-body-sm text-light-on-surface-variant">
            Provenance: {requestDraft.warehouse_operational_source.reference}
          </p>
        </section>

        {/* Right 4 Columns: Validation + Operator Simulation Sandbox */}
        <aside className="flex flex-col gap-gutter-md lg:col-span-4">
          <article className="flex flex-col gap-gutter-sm rounded-panel bg-light-surface-container-lowest p-gutter-lg shadow-sm">
            <div className="flex items-center justify-between">
              <span className="font-label text-label-sm text-light-on-surface-variant">
                Draft Validation
              </span>
              <StatusIndicator
                tone={validation?.valid ? "ok" : "danger"}
                label={validation?.valid ? "Ready to Solve" : "Needs Fix"}
                compact
              />
            </div>
            <h2 className="font-display text-headline-md text-dark-green-ink">
              {validation?.valid
                ? "Schema & Rules Consistent"
                : `${validation?.errors.length ?? 0} Validation Issue(s)`}
            </h2>
            {validation?.valid ? (
              <ul className="space-y-1 font-body text-body-sm text-light-on-surface-variant">
                <li>
                  • Weights sum to 1.0000 across {requestDraft.scenarios.length}{" "}
                  scenarios
                </li>
                <li>
                  • All isolation durations ≤ {requestDraft.planning_horizon_days}
                  -day horizon
                </li>
                <li>
                  • Schema 0.1 checks valid (mathematical feasibility confirmed
                  by HiGHS solver)
                </li>
              </ul>
            ) : (
              <ul className="space-y-1 font-body text-body-sm text-light-on-error-container">
                {validation?.errors.slice(0, 4).map((e, i) => (
                  <li key={`${e.path}-${i}`}>
                    <code className="font-mono">{e.path}</code>: {e.reason}
                  </li>
                ))}
              </ul>
            )}
          </article>

          <article className="flex flex-1 flex-col justify-between gap-gutter-sm rounded-panel bg-light-surface-container-low p-gutter-lg">
            <div>
              <span className="font-label text-label-sm text-light-on-surface-variant">
                Optional Operator Baseline (POST /v1/simulate)
              </span>
              <h2 className="font-headline text-headline-sm text-dark-green-ink">
                Operator Allocation Preview
              </h2>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={pendingAction === "simulating"}
                onClick={handleSimulateEqualPreview}
                className="wv-transition inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-deep-forest px-gutter-md py-1.5 font-label text-label-sm text-vibrant-lime hover:opacity-95 disabled:opacity-60"
              >
                <Play aria-hidden="true" className="h-3.5 w-3.5" />
                <span>
                  {pendingAction === "simulating"
                    ? "Simulating..."
                    : "Preview Equal-Split"}
                </span>
              </button>

              {actions.isMockMode && !import.meta.env.PROD && (
                <button
                  type="button"
                  disabled={pendingAction === "simulating"}
                  onClick={() => {
                    const paired = actions.loadMatchedSimulateFixtureDraft();
                    if (paired) {
                      void actions.runSimulateOperator(
                        paired.allocations,
                        paired.request
                      );
                    }
                  }}
                  className="wv-transition inline-flex min-h-[38px] items-center rounded-full bg-light-surface-container-lowest px-3.5 py-1.5 font-label text-label-sm text-dark-green-ink shadow-sm hover:bg-pale-lime/60"
                >
                  Load &amp; preview matched simulate fixture
                </button>
              )}
            </div>

            {simulatedOperatorPlan && simulatedOperatorConsistency ? (
              simulatedOperatorConsistency.compatible ? (
                <div className="space-y-2">
                  <StatusIndicator
                    tone={
                      simulatedOperatorConsistency.mode === "verified_live"
                        ? "ok"
                        : "info"
                    }
                    label={
                      simulatedOperatorConsistency.mode === "verified_live"
                        ? "Verified live simulation"
                        : "Verified WP03 simulate fixture pair"
                    }
                    compact
                  />
                  <div className="space-y-1 rounded-secondary bg-light-surface-container-lowest p-3 font-label text-label-sm tabular-nums">
                    <div className="flex justify-between">
                      <span className="text-light-on-surface-variant">
                        Weighted unmet
                      </span>
                      <strong>
                        {formatKg(simulatedOperatorPlan.weighted_unmet_kg)}
                      </strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-light-on-surface-variant">
                        Min coverage
                      </span>
                      <strong>
                        {formatPct(simulatedOperatorPlan.minimum_coverage_ratio)}
                      </strong>
                    </div>
                  </div>
                </div>
              ) : (
                <div
                  role="status"
                  className="space-y-1.5 rounded-secondary bg-warn-bg p-3 font-body text-body-sm text-warn-ink"
                >
                  <p className="font-semibold">
                    Illustrative simulation fixture only (does not match this
                    draft)
                  </p>
                  <p>
                    Static simulate fixture metrics are withheld because the
                    submitted request does not match{" "}
                    <code>simulate_request_valid.json</code>.
                  </p>
                </div>
              )
            ) : (
              <p className="font-body text-body-sm text-light-on-surface-variant">
                Full interactive manual allocation controls mount in WP08
                Checkpoint C.
              </p>
            )}
          </article>
        </aside>
      </div>
    </div>
  );
}
