import { useMemo } from "react";
import { RotateCcw, Play } from "lucide-react";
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

export function ScenarioBuilderView() {
  const { state, actions } = useWorkspace();
  const {
    networkSeed,
    requestDraft,
    simulatedOperatorPlan,
    simulatedOperatorConsistency,
    pendingAction,
  } = state;

  const validation = useMemo(
    () => (requestDraft ? validateOptimizationRequestClient(requestDraft) : null),
    [requestDraft]
  );

  if (!requestDraft || !networkSeed) {
    return (
      <div className="space-y-4">
        <h1
          id="main-content"
          tabIndex={-1}
          className="text-display font-bold text-ink"
        >
          Scenario and assumption editor
        </h1>
        <p className="text-body text-ink-secondary">
          Waiting for Zanskar network seed before editing assumptions.
        </p>
      </div>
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

    actions.updateRequestDraft((prev) => {
      const scenarios = prev.scenarios.map((s, idx) =>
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
      );
      return { ...prev, scenarios };
    });
  }

  function handleIsolationDaysChange(
    scenarioIndex: number,
    communityId: string,
    rawValue: string
  ) {
    const parsed = Math.trunc(Number(rawValue));
    if (!Number.isFinite(parsed)) return;

    actions.updateRequestDraft((prev) => {
      const scenarios = prev.scenarios.map((s, idx) =>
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
      );
      return { ...prev, scenarios };
    });
  }

  function handleToggleRoadOpen(roadId: string) {
    actions.updateRequestDraft((prev) => {
      const seedRoad = networkSeed?.roads.find((r) => r.id === roadId);
      const roads = prev.roads.map((r) => {
        if (r.id !== roadId) return r;
        const updated = { ...r, dispatch_open: !r.dispatch_open };
        return {
          ...updated,
          operational_source: computeUpdatedRoadSource(updated, seedRoad),
        };
      });
      return { ...prev, roads };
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
    <div className="space-y-6">
      <div className="flex flex-col gap-3 border-b border-line pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-[65ch] space-y-1.5">
          <h1
            id="main-content"
            tabIndex={-1}
            className="text-display font-bold text-ink"
          >
            Scenario and assumption editor
          </h1>
          <p className="text-body text-ink-secondary">
            Modify warehouse resources, corridor availability, coverage floor,
            and operator-entered isolation scenarios. Any edit marks prior
            results stale until re-solved.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={actions.resetDraftToSeed}
            className="wv-transition inline-flex min-h-[40px] items-center gap-2 rounded-md border border-line-strong bg-surface px-3.5 py-2 text-body font-medium text-ink hover:bg-surface-subtle"
          >
            <RotateCcw aria-hidden="true" className="h-4 w-4" />
            <span>Reset to Zanskar seed</span>
          </button>
          <button
            type="button"
            disabled={pendingAction === "optimizing"}
            onClick={() => {
              actions.setActiveTab("optimize");
              void actions.runOptimize();
            }}
            className="wv-transition inline-flex min-h-[40px] items-center gap-2 rounded-md bg-accent-lime px-4 py-2 text-body font-semibold text-accent-ink hover:bg-accent-lime-hover disabled:cursor-not-allowed disabled:opacity-60"
          >
            <span>Solve current draft</span>
          </button>
        </div>
      </div>

      {/* Warehouse & Global Policy Parameters */}
      <section className="wv-panel rounded-lg border border-line bg-surface">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface-subtle px-4 py-3">
          <h2 className="text-heading font-semibold text-ink">
            Depot stock, fleet capacity, and fairness floor
          </h2>
          <SourceBadge source={requestDraft.warehouse_operational_source} />
        </div>

        <div className="grid grid-cols-1 gap-4 p-4 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <label
              htmlFor="input-available-stock"
              className="block text-compact font-medium text-ink"
            >
              Warehouse stock (kg)
            </label>
            <input
              id="input-available-stock"
              type="number"
              min={0}
              step={500}
              value={requestDraft.available_stock_kg}
              onChange={(e) =>
                handleWarehouseNumberChange("available_stock_kg", e.target.value)
              }
              className="mt-1.5 min-h-[38px] w-full rounded-md border border-line-strong bg-surface px-3 py-1.5 text-body text-ink tabular-nums"
            />
          </div>

          <div>
            <label
              htmlFor="input-dispatch-cap"
              className="block text-compact font-medium text-ink"
            >
              Dispatch capacity (kg)
            </label>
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
              className="mt-1.5 min-h-[38px] w-full rounded-md border border-line-strong bg-surface px-3 py-1.5 text-body text-ink tabular-nums"
            />
          </div>

          <div>
            <label
              htmlFor="input-dispatch-window"
              className="block text-compact font-medium text-ink"
            >
              Dispatch window (days)
            </label>
            <input
              id="input-dispatch-window"
              type="number"
              min={1}
              max={7}
              step={1}
              value={requestDraft.dispatch_window_days}
              onChange={(e) =>
                handleWarehouseNumberChange(
                  "dispatch_window_days",
                  e.target.value
                )
              }
              className="mt-1.5 min-h-[38px] w-full rounded-md border border-line-strong bg-surface px-3 py-1.5 text-body text-ink tabular-nums"
            />
          </div>

          <div>
            <label
              htmlFor="input-planning-horizon"
              className="block text-compact font-medium text-ink"
            >
              Planning horizon (days)
            </label>
            <input
              id="input-planning-horizon"
              type="number"
              min={1}
              max={90}
              step={1}
              value={requestDraft.planning_horizon_days}
              onChange={(e) =>
                handleWarehouseNumberChange(
                  "planning_horizon_days",
                  e.target.value
                )
              }
              className="mt-1.5 min-h-[38px] w-full rounded-md border border-line-strong bg-surface px-3 py-1.5 text-body text-ink tabular-nums"
            />
          </div>

          <div>
            <label
              htmlFor="input-min-coverage"
              className="block text-compact font-medium text-ink"
            >
              Minimum coverage target (0 to 1)
            </label>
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
              className="mt-1.5 min-h-[38px] w-full rounded-md border border-line-strong bg-surface px-3 py-1.5 text-body text-ink tabular-nums"
            />
          </div>
        </div>

        <div className="border-t border-line px-4 py-2.5 text-compact text-ink-muted">
          Provenance record: {requestDraft.warehouse_operational_source.reference}
        </div>
      </section>

      {/* Weighted Isolation Scenarios */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-heading font-semibold text-ink">
              Weighted winter isolation scenarios
            </h2>
            <p className="text-compact text-ink-muted">
              Weights are operator planning priorities, not calibrated weather
              probabilities. Weights must sum to 1.0 within 1e-8 (never
              normalized silently).
            </p>
          </div>
          <StatusIndicator
            tone={weightSumValid ? "ok" : "danger"}
            label={`Weight sum: ${validation?.weightSum.toFixed(4) ?? "0.0000"}`}
          />
        </div>

        <div
          tabIndex={0}
          role="region"
          aria-labelledby="scenarios-table-caption"
          className="table-wrapper"
        >
          <table>
            <caption id="scenarios-table-caption" className="visually-hidden">
              Editable scenario weights and operator-entered isolation durations
              in days per community
            </caption>
            <thead>
              <tr>
                <th scope="col">Scenario</th>
                <th scope="col">Weight</th>
                {requestDraft.communities.map((c) => (
                  <th key={c.id} scope="col" className="text-right">
                    {c.name.split(" (")[0]} (d)
                  </th>
                ))}
                <th scope="col" className="text-right">
                  Post closures
                </th>
              </tr>
            </thead>
            <tbody>
              {requestDraft.scenarios.map((scenario, sIdx) => (
                <tr key={scenario.id}>
                  <th scope="row">
                    <span className="block max-w-[230px] truncate text-ink">
                      {scenario.label}
                    </span>
                    <span className="text-compact font-normal text-ink-muted">
                      {scenario.id}
                    </span>
                  </th>
                  <td>
                    <input
                      aria-label={`Weight for ${scenario.label}`}
                      type="number"
                      min={0.01}
                      max={1}
                      step={0.05}
                      value={scenario.weight}
                      onChange={(e) =>
                        handleScenarioWeightChange(sIdx, e.target.value)
                      }
                      className="min-h-[34px] w-20 rounded border border-line-strong bg-surface px-2 py-1 text-compact text-ink tabular-nums"
                    />
                  </td>
                  {requestDraft.communities.map((c) => (
                    <td key={c.id} className="text-right">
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
                        className="min-h-[34px] w-16 rounded border border-line-strong bg-surface px-2 py-1 text-right text-compact text-ink tabular-nums"
                      />
                    </td>
                  ))}
                  <td className="text-right text-compact text-ink-muted tabular-nums">
                    {scenario.post_dispatch_closed_road_ids.length} road(s)
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Pre-dispatch Road Availability & Operator Simulation Preview */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="wv-panel rounded-lg border border-line bg-surface">
          <div className="border-b border-line bg-surface-subtle px-4 py-3">
            <h2 className="text-heading font-semibold text-ink">
              Pre-dispatch corridor status
            </h2>
            <p className="text-compact text-ink-muted">
              Closed pre-dispatch roads carry exact 0 kg flow during the
              dispatch window.
            </p>
          </div>
          <ul className="divide-y divide-line">
            {requestDraft.roads.map((road) => (
              <li
                key={road.id}
                className="flex items-center justify-between gap-3 px-4 py-2.5 text-compact"
              >
                <div>
                  <p className="font-medium text-ink">{road.id}</p>
                  <p className="text-ink-muted tabular-nums">
                    {road.from_id} to {road.to_id} · {road.distance_km} km ·{" "}
                    {formatKg(road.dispatch_capacity_kg, 0)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleToggleRoadOpen(road.id)}
                  aria-pressed={road.dispatch_open}
                  className={`wv-transition min-h-[34px] rounded border px-3 py-1 font-medium ${
                    road.dispatch_open
                      ? "border-[#86EFAC] bg-[#ECFDF3] text-[#14532D] hover:bg-[#DCFCE7]"
                      : "border-[#FCA5A5] bg-[#FEF2F2] text-[#991B1B] hover:bg-[#FEE2E2]"
                  }`}
                >
                  {road.dispatch_open ? "Open" : "Closed"}
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section className="wv-panel flex flex-col justify-between rounded-lg border border-line bg-surface">
          <div>
            <div className="border-b border-line bg-surface-subtle px-4 py-3">
              <h2 className="text-heading font-semibold text-ink">
                Operator baseline simulation preview
              </h2>
              <p className="text-compact text-ink-muted">
                Tests POST /v1/simulate with monotonic sequence protection.
                Deterministic 503 SOLVER_TIMEOUT errors are never auto-retried.
              </p>
            </div>

            <div className="space-y-4 p-4 text-compact">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={pendingAction === "simulating"}
                  onClick={handleSimulateEqualPreview}
                  className="wv-transition inline-flex min-h-[38px] items-center gap-2 rounded-md border border-line-strong bg-surface px-3.5 py-2 font-medium text-ink hover:bg-surface-subtle disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <Play aria-hidden="true" className="h-3.5 w-3.5" />
                  <span>
                    {pendingAction === "simulating"
                      ? "Simulating operator plan..."
                      : "Preview equal-split operator plan"}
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
                    className="wv-transition inline-flex min-h-[38px] items-center gap-2 rounded-md border border-line-strong bg-surface-subtle px-3.5 py-2 font-medium text-ink hover:bg-line/40 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <span>Load & preview matched simulate fixture</span>
                  </button>
                )}
              </div>

              {simulatedOperatorPlan && simulatedOperatorConsistency ? (
                simulatedOperatorConsistency.compatible ? (
                  <div className="space-y-2.5">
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
                    <dl className="divide-y divide-line rounded-md border border-line bg-surface-subtle/50 px-3.5 py-1">
                      <div className="flex justify-between py-2">
                        <dt className="text-ink-muted">Evaluated strategy</dt>
                        <dd className="font-semibold text-ink">
                          {simulatedOperatorPlan.strategy}
                        </dd>
                      </div>
                      <div className="flex justify-between py-2">
                        <dt className="text-ink-muted">Weighted unmet demand</dt>
                        <dd className="font-semibold text-ink tabular-nums">
                          {formatKg(simulatedOperatorPlan.weighted_unmet_kg)}
                        </dd>
                      </div>
                      <div className="flex justify-between py-2">
                        <dt className="text-ink-muted">Worst-scenario unmet</dt>
                        <dd className="font-semibold text-ink tabular-nums">
                          {formatKg(simulatedOperatorPlan.worst_unmet_kg)}
                        </dd>
                      </div>
                      <div className="flex justify-between py-2">
                        <dt className="text-ink-muted">
                          Minimum coverage ratio
                        </dt>
                        <dd className="font-semibold text-ink tabular-nums">
                          {formatPct(
                            simulatedOperatorPlan.minimum_coverage_ratio
                          )}
                        </dd>
                      </div>
                    </dl>
                  </div>
                ) : (
                  <div
                    role="status"
                    className="space-y-2 rounded-md border border-[#FDBA74] bg-[#FFF7ED] p-3.5 text-compact text-[#7C2D12]"
                  >
                    <p className="font-semibold">
                      Illustrative simulation fixture only (does not match this
                      draft)
                    </p>
                    <p>
                      Metrics from the static{" "}
                      <code>simulate_result_envelope.json</code> fixture are
                      withheld from verified presentation because the submitted
                      draft and allocations do not match its paired input.
                    </p>
                    <ul className="list-disc space-y-0.5 pl-4">
                      {simulatedOperatorConsistency.reasons.map((r, i) => (
                        <li key={i}>{r}</li>
                      ))}
                    </ul>
                  </div>
                )
              ) : (
                <p className="text-ink-muted">
                  No operator preview run yet. Full manual allocation inputs and
                  interactive MapLibre editing mount in WP08.
                </p>
              )}
            </div>
          </div>

          {validation && !validation.valid && (
            <div className="border-t border-[#FCA5A5] bg-[#FEF2F2] px-4 py-3 text-compact text-[#991B1B]">
              <p className="font-semibold">
                Draft validation issues ({validation.errors.length})
              </p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4">
                {validation.errors.slice(0, 5).map((err, i) => (
                  <li key={`${err.path}-${i}`}>
                    <code className="font-medium">{err.path}</code>: {err.reason}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
