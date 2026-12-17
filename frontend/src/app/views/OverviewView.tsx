import { useMemo, useState } from "react";
import { CloudSnow, RefreshCw } from "lucide-react";
import { useWorkspace } from "@/app/state/WorkspaceContext";
import {
  formatKg,
  formatPct,
  formatUtcTimestamp,
} from "@/app/state/workspaceUtils";
import { SourceBadge } from "@/app/components/SourceBadge";
import { StatusIndicator } from "@/app/components/StatusIndicator";
import { ZanskarSchematicPreview } from "@/app/components/ZanskarSchematicPreview";

export function OverviewView() {
  const { state, actions } = useWorkspace();
  const {
    networkSeed,
    requestDraft,
    weather,
    activeResult,
    activeResultConsistency,
    isResultStale,
    selectedNodeId,
    selectedRoadId,
    pendingAction,
  } = state;

  const [contextScenarioId, setContextScenarioId] = useState<string | null>(
    null
  );

  const activeFlows = useMemo(() => {
    if (
      activeResult &&
      activeResult.status === "optimal" &&
      activeResult.plan &&
      activeResultConsistency?.compatible === true &&
      !isResultStale
    ) {
      return activeResult.plan.flows;
    }
    return [];
  }, [activeResult, activeResultConsistency, isResultStale]);

  if (pendingAction === "loading_seed" && !networkSeed) {
    return (
      <div className="space-y-6" aria-busy="true">
        <h1
          id="main-content"
          tabIndex={-1}
          className="text-display font-bold text-ink"
        >
          Regional supply readiness
        </h1>
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1.45fr)_minmax(320px,1fr)]">
          <div className="h-[460px] animate-pulse rounded-lg border border-line bg-surface-subtle" />
          <div className="h-[460px] animate-pulse rounded-lg border border-line bg-surface-subtle" />
        </div>
      </div>
    );
  }

  if (!networkSeed || !requestDraft) {
    return (
      <div className="space-y-4">
        <h1
          id="main-content"
          tabIndex={-1}
          className="text-display font-bold text-ink"
        >
          Regional supply readiness
        </h1>
        <div className="wv-panel rounded-lg border border-line bg-surface p-6">
          <p className="text-body text-ink-secondary">
            Network seed data has not loaded yet. Verify API connectivity or
            reload the Zanskar planning seed.
          </p>
          <button
            type="button"
            onClick={() => void actions.reloadSeedAndWeather()}
            className="wv-transition mt-4 inline-flex min-h-[40px] items-center gap-2 rounded-md bg-accent-lime px-4 py-2 text-body font-semibold text-accent-ink hover:bg-accent-lime-hover"
          >
            <RefreshCw aria-hidden="true" className="h-4 w-4" />
            <span>Reload network seed</span>
          </button>
        </div>
      </div>
    );
  }

  const selectedCommunity = requestDraft.communities.find(
    (c) => c.id === selectedNodeId
  );
  const selectedJunction = networkSeed.junctions.find(
    (j) => j.id === selectedNodeId
  );
  const selectedWarehouse =
    selectedNodeId === networkSeed.warehouse.id ? networkSeed.warehouse : null;
  const selectedRoad = requestDraft.roads.find((r) => r.id === selectedRoadId);

  const effectiveBudgetKg = Math.min(
    requestDraft.available_stock_kg,
    requestDraft.dispatch_capacity_kg
  );
  const closedPreDispatchCount = requestDraft.roads.filter(
    (r) => !r.dispatch_open
  ).length;
  const totalPopulation = requestDraft.communities.reduce(
    (sum, c) => sum + c.population,
    0
  );
  const totalDailyDemand = requestDraft.communities.reduce(
    (sum, c) => sum + c.daily_demand_kg,
    0
  );

  const activeScenario =
    requestDraft.scenarios.find((s) => s.id === contextScenarioId) ??
    requestDraft.scenarios[0] ??
    null;

  const weatherTone =
    weather?.status === "fresh"
      ? "ok"
      : weather?.status === "stale"
        ? "warn"
        : "neutral";
  const weatherLabel =
    weather?.status === "fresh"
      ? "Forecast fresh"
      : weather?.status === "stale"
        ? "Forecast stale"
        : "Forecast unavailable";

  const firstWeatherLocation = weather?.locations[0] ?? null;
  const firstHourly = firstWeatherLocation?.hourly[0] ?? null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 border-b border-line pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-[65ch] space-y-1.5">
          <h1
            id="main-content"
            tabIndex={-1}
            className="text-display font-bold text-ink"
          >
            Regional supply readiness
          </h1>
          <p className="text-body text-ink-secondary">
            Representative Zanskar Valley food-grain prepositioning workspace.
            Padum acts as the central dispatch depot serving five communities
            via Rinam transit junction across nine modeled corridor roads.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => actions.setActiveTab("scenarios")}
            className="wv-transition inline-flex min-h-[40px] items-center rounded-md border border-line-strong bg-surface px-4 py-2 text-body font-medium text-ink hover:bg-surface-subtle"
          >
            Edit assumptions
          </button>
          <button
            type="button"
            disabled={pendingAction === "optimizing"}
            onClick={() => {
              actions.setActiveTab("optimize");
              void actions.runOptimize();
            }}
            className="wv-transition inline-flex min-h-[40px] items-center rounded-md bg-accent-lime px-4 py-2 text-body font-semibold text-accent-ink hover:bg-accent-lime-hover disabled:cursor-not-allowed disabled:opacity-60"
          >
            {pendingAction === "optimizing"
              ? "Optimizing..."
              : "Run optimization"}
          </button>
        </div>
      </div>

      {/* Explicit provenance & advisory ledger strip */}
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-4">
        <div className="bg-surface px-4 py-3.5">
          <p className="text-compact text-ink-muted">Effective dispatch budget</p>
          <p className="mt-1 font-display text-heading font-bold text-ink tabular-nums">
            {formatKg(effectiveBudgetKg, 0)}
          </p>
          <p className="mt-0.5 text-compact text-ink-muted tabular-nums">
            {formatKg(requestDraft.available_stock_kg, 0)} stock ·{" "}
            {requestDraft.dispatch_window_days}d window
          </p>
        </div>

        <div className="bg-surface px-4 py-3.5">
          <p className="text-compact text-ink-muted">Equitable coverage floor</p>
          <p className="mt-1 font-display text-heading font-bold text-ink tabular-nums">
            {formatPct(requestDraft.minimum_coverage_target, 0)}
          </p>
          <p className="mt-0.5 text-compact text-ink-muted tabular-nums">
            Hard constraint across {requestDraft.scenarios.length} scenarios
          </p>
        </div>

        <div className="bg-surface px-4 py-3.5">
          <p className="text-compact text-ink-muted">Combined daily demand</p>
          <p className="mt-1 font-display text-heading font-bold text-ink tabular-nums">
            {formatKg(totalDailyDemand, 0)}/day
          </p>
          <p className="mt-0.5 text-compact text-ink-muted tabular-nums">
            {totalPopulation.toLocaleString("en-IN")} people (Census 2011)
          </p>
        </div>

        <div className="bg-surface px-4 py-3.5">
          <p className="text-compact text-ink-muted">Pre-dispatch closures</p>
          <p className="mt-1 font-display text-heading font-bold text-ink tabular-nums">
            {closedPreDispatchCount} of {requestDraft.roads.length} roads
          </p>
          <p className="mt-0.5 text-compact text-ink-muted tabular-nums">
            Horizon: {requestDraft.planning_horizon_days} days max
          </p>
        </div>
      </div>

      {/* Main asymmetric spatial workbench */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1.45fr)_minmax(340px,1fr)]">
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="overview-scenario-context"
              className="text-compact font-medium text-ink-secondary"
            >
              Contextual post-dispatch closure overlay
            </label>
            <select
              id="overview-scenario-context"
              value={activeScenario?.id ?? ""}
              onChange={(e) => setContextScenarioId(e.target.value)}
              className="min-h-[36px] rounded-md border border-line-strong bg-surface px-3 py-1.5 text-compact text-ink"
            >
              {requestDraft.scenarios.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label} (weight {s.weight.toFixed(2)})
                </option>
              ))}
            </select>
          </div>

          <ZanskarSchematicPreview
            seed={networkSeed}
            draft={requestDraft}
            selectedNodeId={selectedNodeId}
            selectedRoadId={selectedRoadId}
            activeFlows={activeFlows}
            contextScenarioId={activeScenario?.id ?? null}
            onSelectNode={actions.selectNode}
            onSelectRoad={actions.selectRoad}
          />

          <p className="text-compact text-ink-muted">
            Operational stock, demand, road capacities, and scenario durations
            are synthetic planning assumptions labeled by source. Post-dispatch
            closures are scenario context only and never calculate isolation
            days.
          </p>
        </div>

        {/* Right contextual inspector & telemetry column */}
        <aside
          aria-label="Node inspector and weather context"
          className="space-y-5"
        >
          {/* Node or Road Inspector */}
          <section className="wv-panel rounded-lg border border-line bg-surface">
            <div className="border-b border-line bg-surface-subtle px-4 py-3">
              <h2 className="text-heading font-semibold text-ink">
                Network element inspector
              </h2>
            </div>

            <div className="space-y-3 px-4 py-4 text-compact">
              {selectedWarehouse && (
                <>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-body font-semibold text-ink">
                        {selectedWarehouse.name}
                      </p>
                      <p className="text-ink-muted tabular-nums">
                        ID: {selectedWarehouse.id} ·{" "}
                        {selectedWarehouse.latitude.toFixed(4)}°N,{" "}
                        {selectedWarehouse.longitude.toFixed(4)}°E
                      </p>
                    </div>
                    <StatusIndicator tone="ok" label="Depot" compact />
                  </div>
                  <dl className="divide-y divide-line border-t border-line pt-1">
                    <div className="flex justify-between py-2">
                      <dt className="text-ink-muted">Available grain stock</dt>
                      <dd className="font-semibold text-ink tabular-nums">
                        {formatKg(requestDraft.available_stock_kg, 0)}
                      </dd>
                    </div>
                    <div className="flex justify-between py-2">
                      <dt className="text-ink-muted">Dispatch fleet capacity</dt>
                      <dd className="font-semibold text-ink tabular-nums">
                        {formatKg(requestDraft.dispatch_capacity_kg, 0)}
                      </dd>
                    </div>
                    <div className="flex justify-between py-2">
                      <dt className="text-ink-muted">Dispatch window</dt>
                      <dd className="font-semibold text-ink tabular-nums">
                        {requestDraft.dispatch_window_days} days
                      </dd>
                    </div>
                  </dl>
                  <div className="border-t border-line pt-3">
                    <p className="mb-1 font-medium text-ink">
                      Warehouse operational provenance
                    </p>
                    <SourceBadge
                      source={requestDraft.warehouse_operational_source}
                      showReference
                    />
                  </div>
                </>
              )}

              {selectedJunction && (
                <>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-body font-semibold text-ink">
                        {selectedJunction.name}
                      </p>
                      <p className="text-ink-muted tabular-nums">
                        ID: {selectedJunction.id} ·{" "}
                        {selectedJunction.latitude.toFixed(4)}°N,{" "}
                        {selectedJunction.longitude.toFixed(4)}°E
                      </p>
                    </div>
                    <StatusIndicator tone="info" label="Transit node" compact />
                  </div>
                  <p className="text-ink-secondary">
                    Zero-demand transit junction enforcing flow conservation
                    (inflow equals outflow). Carries no local storage or
                    community grain requirement.
                  </p>
                  <div className="border-t border-line pt-3">
                    <SourceBadge
                      source={selectedJunction.geography_source}
                      showReference
                    />
                  </div>
                </>
              )}

              {selectedCommunity && (
                <>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-body font-semibold text-ink">
                        {selectedCommunity.name}
                      </p>
                      <p className="text-ink-muted tabular-nums">
                        ID: {selectedCommunity.id} ·{" "}
                        {selectedCommunity.latitude.toFixed(4)}°N,{" "}
                        {selectedCommunity.longitude.toFixed(4)}°E
                      </p>
                    </div>
                    <StatusIndicator tone="info" label="Community" compact />
                  </div>
                  <dl className="divide-y divide-line border-t border-line pt-1">
                    <div className="flex justify-between py-2">
                      <dt className="text-ink-muted">
                        Population (Census 2011)
                      </dt>
                      <dd className="font-semibold text-ink tabular-nums">
                        {selectedCommunity.population.toLocaleString("en-IN")}
                      </dd>
                    </div>
                    <div className="flex justify-between py-2">
                      <dt className="text-ink-muted">Daily grain demand</dt>
                      <dd className="font-semibold text-ink tabular-nums">
                        {formatKg(selectedCommunity.daily_demand_kg, 0)}/day
                      </dd>
                    </div>
                    <div className="flex justify-between py-2">
                      <dt className="text-ink-muted">Pre-dispatch local stock</dt>
                      <dd className="font-semibold text-ink tabular-nums">
                        {formatKg(selectedCommunity.current_stock_kg, 0)}
                      </dd>
                    </div>
                    <div className="flex justify-between py-2">
                      <dt className="text-ink-muted">Storage capacity</dt>
                      <dd className="font-semibold text-ink tabular-nums">
                        {formatKg(selectedCommunity.storage_capacity_kg, 0)}
                      </dd>
                    </div>
                  </dl>
                  <div className="space-y-2 border-t border-line pt-3">
                    <p className="font-medium text-ink">Provenance</p>
                    <SourceBadge
                      source={selectedCommunity.operational_source}
                      showReference
                    />
                    <SourceBadge
                      source={selectedCommunity.population_source}
                      showReference
                    />
                  </div>
                </>
              )}

              {selectedRoad && (
                <>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-body font-semibold text-ink">
                        {selectedRoad.id}
                      </p>
                      <p className="text-ink-muted">
                        {selectedRoad.from_id} to {selectedRoad.to_id}
                      </p>
                    </div>
                    <StatusIndicator
                      tone={selectedRoad.dispatch_open ? "ok" : "danger"}
                      label={
                        selectedRoad.dispatch_open
                          ? "Open pre-dispatch"
                          : "Closed pre-dispatch"
                      }
                      compact
                    />
                  </div>
                  <dl className="divide-y divide-line border-t border-line pt-1">
                    <div className="flex justify-between py-2">
                      <dt className="text-ink-muted">Corridor distance</dt>
                      <dd className="font-semibold text-ink tabular-nums">
                        {selectedRoad.distance_km.toFixed(1)} km
                      </dd>
                    </div>
                    <div className="flex justify-between py-2">
                      <dt className="text-ink-muted">
                        Shared bidirectional capacity
                      </dt>
                      <dd className="font-semibold text-ink tabular-nums">
                        {formatKg(selectedRoad.dispatch_capacity_kg, 0)}
                      </dd>
                    </div>
                  </dl>
                  <div className="space-y-2 border-t border-line pt-3">
                    <SourceBadge
                      source={selectedRoad.operational_source}
                      showReference
                    />
                    <SourceBadge
                      source={selectedRoad.geography_source}
                      showReference
                    />
                  </div>
                </>
              )}

              {!selectedWarehouse &&
                !selectedJunction &&
                !selectedCommunity &&
                !selectedRoad && (
                  <p className="text-ink-muted">
                    Select any node or corridor edge on the schematic to inspect
                    its capacities and provenance.
                  </p>
                )}
            </div>
          </section>

          {/* Weather Context Panel */}
          <section className="wv-panel rounded-lg border border-line bg-surface">
            <div className="flex items-center justify-between gap-2 border-b border-line bg-surface-subtle px-4 py-3">
              <div className="flex items-center gap-2">
                <CloudSnow
                  aria-hidden="true"
                  className="h-4 w-4 text-ink-secondary"
                />
                <h2 className="text-heading font-semibold text-ink">
                  Weather context
                </h2>
              </div>
              <StatusIndicator tone={weatherTone} label={weatherLabel} compact />
            </div>

            <div className="space-y-3 px-4 py-4 text-compact">
              {firstWeatherLocation && firstHourly ? (
                <div className="grid grid-cols-2 gap-3 rounded-md border border-line bg-surface-subtle/60 p-3">
                  <div>
                    <p className="text-ink-muted">
                      {firstWeatherLocation.name} temperature
                    </p>
                    <p className="mt-0.5 font-display text-heading font-bold text-ink tabular-nums">
                      {firstHourly.temperature_c !== null
                        ? `${firstHourly.temperature_c.toFixed(1)} °C`
                        : "Missing"}
                    </p>
                  </div>
                  <div>
                    <p className="text-ink-muted">Hourly snowfall</p>
                    <p className="mt-0.5 font-display text-heading font-bold text-ink tabular-nums">
                      {firstHourly.snowfall_cm !== null
                        ? `${firstHourly.snowfall_cm.toFixed(1)} cm`
                        : "Missing"}
                    </p>
                  </div>
                </div>
              ) : (
                <p className="text-ink-secondary">
                  Weather forecast points are currently unavailable. Manual
                  scenario planning and optimization remain fully available.
                </p>
              )}

              <p className="text-ink-secondary">
                {weather?.advisory_note ??
                  "Weather forecasts from Open-Meteo are contextual only. They never predict road closures or compute isolation durations."}
              </p>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-ink-muted">
                <span>
                  Retrieved: {formatUtcTimestamp(weather?.retrieved_at ?? null)}
                </span>
                <button
                  type="button"
                  onClick={() => void actions.refreshWeather()}
                  className="wv-transition inline-flex min-h-[32px] items-center gap-1.5 rounded border border-line-strong bg-surface px-2.5 py-1 font-medium text-ink hover:bg-surface-subtle"
                >
                  <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />
                  <span>Refresh</span>
                </button>
              </div>
            </div>
          </section>
        </aside>
      </div>

      {/* Communities & Provenance Ledger Table */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-heading font-semibold text-ink">
            Communities and data provenance
          </h2>
          <span className="text-compact text-ink-muted">
            Click any community row to inspect details above
          </span>
        </div>

        <div
          tabIndex={0}
          role="region"
          aria-labelledby="communities-ledger-caption"
          className="table-wrapper"
        >
          <table>
            <caption
              id="communities-ledger-caption"
              className="visually-hidden"
            >
              Zanskar communities, historical 2011 census population, synthetic
              daily demand, pre-dispatch stock, storage capacity, and data
              provenance
            </caption>
            <thead>
              <tr>
                <th scope="col">Community</th>
                <th scope="col" className="text-right">
                  Population (2011)
                </th>
                <th scope="col" className="text-right">
                  Daily demand
                </th>
                <th scope="col" className="text-right">
                  Current stock
                </th>
                <th scope="col" className="text-right">
                  Storage cap
                </th>
                <th scope="col" className="text-right">
                  Free headroom
                </th>
                <th scope="col">Geography</th>
                <th scope="col">Operations</th>
              </tr>
            </thead>
            <tbody>
              {requestDraft.communities.map((community) => {
                const headroom =
                  community.storage_capacity_kg - community.current_stock_kg;
                const isSelected = selectedNodeId === community.id;
                return (
                  <tr
                    key={community.id}
                    onClick={() => actions.selectNode(community.id)}
                    className={`cursor-pointer ${
                      isSelected ? "bg-[#EDF7E8]" : ""
                    }`}
                  >
                    <th scope="row">
                      <span className="block text-ink">{community.name}</span>
                      <span className="text-compact font-normal text-ink-muted">
                        {community.id}
                      </span>
                    </th>
                    <td className="text-right tabular-nums">
                      {community.population.toLocaleString("en-IN")}
                    </td>
                    <td className="text-right tabular-nums">
                      {formatKg(community.daily_demand_kg, 0)}/day
                    </td>
                    <td className="text-right tabular-nums">
                      {formatKg(community.current_stock_kg, 0)}
                    </td>
                    <td className="text-right tabular-nums">
                      {formatKg(community.storage_capacity_kg, 0)}
                    </td>
                    <td className="text-right tabular-nums">
                      {formatKg(headroom, 0)}
                    </td>
                    <td>
                      <SourceBadge source={community.geography_source} />
                    </td>
                    <td>
                      <SourceBadge source={community.operational_source} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
