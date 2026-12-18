import { useMemo, useState } from "react";
import { ArrowRight, CloudSnow, RefreshCw } from "lucide-react";
import { useWorkspace } from "@/app/state/WorkspaceContext";
import {
  formatKg,
  formatPct,
  formatUtcTimestamp,
} from "@/app/state/workspaceUtils";
import { SourceBadge } from "@/app/components/SourceBadge";
import { StatusIndicator } from "@/app/components/StatusIndicator";
import { handleTablistKeyDown } from "@/app/components/tablistKeyboard";
import { ZanskarTerrainMap } from "@/features/maps/ZanskarTerrainMap";
import { computeReachableNodeIds } from "@/features/maps/networkGeoJson";

type InspectorTab = "community" | "corridor" | "weather";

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

  const [inspectorTab, setInspectorTab] = useState<InspectorTab>("community");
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
      <div
        data-route-view="overview"
        className="grid flex-1 grid-cols-1 items-stretch gap-gutter-md lg:grid-cols-12"
        aria-busy="true"
      >
        <h1 id="main-content" tabIndex={-1} className="visually-hidden">
          WinterVault Regional Overview
        </h1>
        <div className="min-h-[560px] animate-pulse rounded-canvas bg-light-surface-container-low lg:col-span-8" />
        <div className="flex flex-col gap-gutter-md lg:col-span-4">
          <div className="h-60 animate-pulse rounded-panel bg-deep-forest/20" />
          <div className="flex-1 animate-pulse rounded-panel bg-light-surface-container-lowest" />
        </div>
      </div>
    );
  }

  if (!networkSeed || !requestDraft) {
    return (
      <section
        data-route-view="overview"
        className="flex flex-col items-start gap-gutter-md rounded-canvas bg-light-surface-container-lowest p-gutter-xl shadow-sm"
      >
        <h1
          id="main-content"
          tabIndex={-1}
          className="font-display text-headline-lg text-dark-green-ink"
        >
          Network seed unavailable
        </h1>
        <p className="max-w-[60ch] font-body text-body-md text-light-on-surface-variant">
          Unable to load the Zanskar supply network seed. Verify API
          connectivity or reload the planning seed.
        </p>
        <button
          type="button"
          onClick={() => void actions.reloadSeedAndWeather()}
          className="wv-transition inline-flex min-h-[40px] items-center gap-2 rounded-full bg-vibrant-lime px-gutter-md py-2 font-label text-label-lg text-dark-green-ink hover:bg-pale-lime"
        >
          <RefreshCw aria-hidden="true" className="h-4 w-4" />
          <span>Reload Network Seed</span>
        </button>
      </section>
    );
  }

  const activeScenario =
    requestDraft.scenarios.find((s) => s.id === contextScenarioId) ??
    requestDraft.scenarios[0] ??
    null;

  const effectiveBudgetKg = Math.min(
    requestDraft.available_stock_kg,
    requestDraft.dispatch_capacity_kg
  );
  const stockAboveDispatchCapKg = Math.max(
    0,
    requestDraft.available_stock_kg - effectiveBudgetKg
  );
  const dispatchSharePct =
    requestDraft.available_stock_kg > 0
      ? Math.min(
          100,
          (effectiveBudgetKg / requestDraft.available_stock_kg) * 100
        )
      : 0;
  const aboveCapSharePct =
    requestDraft.available_stock_kg > 0
      ? Math.max(0, 100 - dispatchSharePct)
      : 0;

  const activeCommunity =
    requestDraft.communities.find((c) => c.id === selectedNodeId) ??
    requestDraft.communities[0] ??
    null;

  const activeRoad =
    requestDraft.roads.find((r) => r.id === selectedRoadId) ??
    requestDraft.roads[0] ??
    null;

  const parallelSiblings = activeRoad
    ? requestDraft.roads.filter(
        (r) =>
          r.id !== activeRoad.id &&
          ((r.from_id === activeRoad.from_id && r.to_id === activeRoad.to_id) ||
            (r.from_id === activeRoad.to_id && r.to_id === activeRoad.from_id))
      )
    : [];

  const postDispatchClosedSet = new Set(
    activeScenario?.post_dispatch_closed_road_ids ?? []
  );

  const reachableNodeIds = computeReachableNodeIds(
    requestDraft.warehouse_id,
    requestDraft.roads
  );

  const selectedJunction =
    networkSeed.junctions.find((j) => j.id === selectedNodeId) ?? null;
  const isWarehouseSelected = selectedNodeId === networkSeed.warehouse.id;

  // Reachability matches WP04 BFS semantics (open roads with positive dispatch capacity from warehouse)
  function getCommunityAccessStatus(communityId: string) {
    if (!reachableNodeIds.has(communityId)) {
      return { label: "Unreachable Pre-Dispatch", tone: "danger" as const };
    }
    const incidentRoads = requestDraft!.roads.filter(
      (r) => r.from_id === communityId || r.to_id === communityId
    );
    const openIncident = incidentRoads.filter(
      (r) => r.dispatch_open && r.dispatch_capacity_kg > 0
    );
    if (openIncident.length < incidentRoads.length) {
      return { label: "Partial Corridor Access", tone: "warn" as const };
    }
    return { label: "Open Corridor", tone: "ok" as const };
  }

  const communityHorizonNeedKg = activeCommunity
    ? activeCommunity.daily_demand_kg * requestDraft.planning_horizon_days
    : 0;
  const activeIsolationDays =
    activeCommunity && activeScenario
      ? activeScenario.isolation_days_by_community[activeCommunity.id] ?? 0
      : null;
  const scenarioNeedKg =
    activeCommunity && activeIsolationDays !== null
      ? activeCommunity.daily_demand_kg * activeIsolationDays
      : null;
  const preDeliveryShortfallKg =
    activeCommunity && scenarioNeedKg !== null
      ? Math.max(0, scenarioNeedKg - activeCommunity.current_stock_kg)
      : null;
  const preDeliveryCoverageRatio =
    activeCommunity && scenarioNeedKg !== null
      ? scenarioNeedKg > 0
        ? Math.min(1, activeCommunity.current_stock_kg / scenarioNeedKg)
        : null
      : null;
  const communityStockPct =
    activeCommunity && scenarioNeedKg !== null && scenarioNeedKg > 0
      ? Math.min(100, (activeCommunity.current_stock_kg / scenarioNeedKg) * 100)
      : activeCommunity && communityHorizonNeedKg > 0
        ? Math.min(
            100,
            (activeCommunity.current_stock_kg / communityHorizonNeedKg) * 100
          )
        : 0;

  const nodeNameById = new Map<string, string>();
  nodeNameById.set(
    networkSeed.warehouse.id,
    networkSeed.warehouse.name.split(" (")[0]
  );
  for (const j of networkSeed.junctions) {
    nodeNameById.set(j.id, j.name.split(" (")[0]);
  }
  for (const c of requestDraft.communities) {
    nodeNameById.set(c.id, c.name.split(" (")[0]);
  }

  const INSPECTOR_TABS = ["community", "corridor", "weather"] as const;

  const weatherTone =
    weather?.status === "fresh"
      ? "ok"
      : weather?.status === "stale"
        ? "warn"
        : "neutral";
  const weatherLabel =
    weather?.status === "fresh"
      ? "Fresh"
      : weather?.status === "stale"
        ? "Stale"
        : "Unavailable";

  const firstWeatherLocation = weather?.locations[0] ?? null;
  const firstHourly = firstWeatherLocation?.hourly[0] ?? null;

  return (
    <div
      data-route-view="overview"
      className="flex flex-1 flex-col gap-gutter-sm"
    >
      {/* Compact Regional Framing Header (Meaningful Page H1 & Operational Scope) */}
      <div className="flex flex-wrap items-baseline justify-between gap-gutter-xs px-1">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
          <h1
            id="main-content"
            tabIndex={-1}
            className="font-display text-headline-md text-dark-green-ink sm:text-headline-lg"
          >
            Zanskar Winter Pre-Positioning Overview
          </h1>
          <span className="font-body text-body-sm text-light-on-surface-variant">
            Advisory pre-closure grain planning · Historical Census &amp; OSM
            geography with synthetic operational defaults
          </span>
        </div>
      </div>

      <div className="grid flex-1 grid-cols-1 items-stretch gap-gutter-md lg:grid-cols-12">
      {/* Left 8 Columns: Spatial Workspace Canvas */}
      <section className="flex flex-col gap-gutter-sm lg:col-span-8">
        {/* Scenario Overlay Selector Pill Strip */}
        <div className="flex flex-wrap items-center justify-between gap-gutter-sm rounded-panel bg-light-surface-container-lowest px-gutter-md py-2.5 shadow-sm">
          <div
            className="flex flex-wrap items-center gap-1"
            role="group"
            aria-label="Scenario post-dispatch context selector"
          >
            {requestDraft.scenarios.map((scenario) => {
              const isSelected = activeScenario?.id === scenario.id;
              return (
                <button
                  key={scenario.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => setContextScenarioId(scenario.id)}
                  className={`wv-transition rounded-full px-3 py-1.5 font-label text-label-md ${
                    isSelected
                      ? "bg-deep-forest text-vibrant-lime"
                      : "bg-light-surface-container-low text-light-on-surface-variant hover:text-dark-green-ink"
                  }`}
                >
                  {scenario.label.split(" (")[0]} ·{" "}
                  {Math.round(scenario.weight * 100)}%
                </button>
              );
            })}
          </div>
          <span className="font-mono text-mono-sm text-light-on-surface-variant">
            {networkSeed.warehouse.latitude.toFixed(2)}°N ·{" "}
            {networkSeed.warehouse.longitude.toFixed(2)}°E
          </span>
        </div>

        {/* Rounded-Canvas Spatial MapLibre GL Himalayan Terrain Frame */}
        <div className="flex-1 overflow-hidden rounded-canvas bg-light-surface-container-low shadow-sm">
          <ZanskarTerrainMap
            mode="overview"
            seed={networkSeed}
            draft={requestDraft}
            selectedNodeId={selectedNodeId}
            selectedRoadId={selectedRoadId}
            activeFlows={activeFlows}
            contextScenarioId={activeScenario?.id ?? null}
            onSelectNode={(nodeId) => {
              actions.selectNode(nodeId);
              setInspectorTab("community");
            }}
            onSelectRoad={(roadId) => {
              actions.selectRoad(roadId);
              setInspectorTab("corridor");
            }}
          />
        </div>
      </section>

      {/* Right 4 Columns: Deep Forest Warehouse Reserve + Contextual Inspector */}
      <aside
        aria-label="Warehouse reserves and regional inspector"
        className="flex flex-col gap-gutter-md lg:col-span-4"
      >
        {/* Deep Forest Focal Depot Panel */}
        <article className="forest-scope flex flex-col gap-gutter-md rounded-panel bg-deep-forest p-gutter-lg text-white">
          <div className="flex items-start justify-between gap-gutter-sm">
            <div>
              <span className="font-label text-label-sm text-pale-lime">
                {networkSeed.warehouse.name.split(" (")[0]} · Available Stock (
                {requestDraft.warehouse_operational_source.kind})
              </span>
              <p className="mt-0.5 font-display text-display-lg-mobile text-white tabular-nums xl:text-display-lg">
                {formatKg(requestDraft.available_stock_kg, 0)}
              </p>
            </div>
            <span className="shrink-0 rounded-full bg-vibrant-lime px-gutter-sm py-1 font-label text-label-sm font-semibold text-dark-green-ink">
              {requestDraft.dispatch_window_days}-Day Window
            </span>
          </div>

          {/* Layered Max Dispatch Budget vs Stock Above Dispatch Cap Bar */}
          <div className="flex flex-col gap-gutter-xs">
            <div
              className="flex h-4 w-full overflow-hidden rounded-full bg-white/15"
              role="img"
              aria-label={
                requestDraft.available_stock_kg > 0
                  ? `Depot capacity split: up to ${formatKg(effectiveBudgetKg, 0)} maximum dispatch budget (${dispatchSharePct.toFixed(1)}%) and ${formatKg(stockAboveDispatchCapKg, 0)} stock above dispatch cap`
                  : "Depot capacity split: 0 kg available warehouse stock"
              }
            >
              {requestDraft.available_stock_kg > 0 && (
                <>
                  <div
                    className="h-full bg-vibrant-lime"
                    style={{ width: `${dispatchSharePct}%` }}
                    title={`Max dispatch budget: up to ${formatKg(effectiveBudgetKg, 0)} (min of stock and fleet capacity; actual allocation may be lower)`}
                  />
                  <div
                    className="h-full bg-pale-lime/35"
                    style={{ width: `${aboveCapSharePct}%` }}
                    title={`Stock above dispatch cap: ${formatKg(stockAboveDispatchCapKg, 0)} (cannot be dispatched under current fleet limit)`}
                  />
                </>
              )}
            </div>
            <div className="flex flex-wrap justify-between gap-1 font-label text-label-sm text-pale-lime tabular-nums">
              <span>
                Max Dispatch Budget:{" "}
                <strong className="text-white">
                  {formatKg(effectiveBudgetKg, 0)}
                </strong>{" "}
                ({dispatchSharePct.toFixed(1)}%)
              </span>
              <span>
                Above Dispatch Cap:{" "}
                <strong className="text-white">
                  {formatKg(stockAboveDispatchCapKg, 0)}
                </strong>
              </span>
            </div>
            <p className="font-body text-[11px] leading-snug text-pale-lime/80">
              Upper dispatch limit = min(stock, fleet cap). Actual delivery may
              be lower due to road, storage, or demand constraints; final
              remaining stock includes any unused dispatch budget.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-gutter-xs pt-1">
            <div className="rounded-secondary bg-white/10 p-2.5">
              <span className="block font-label text-label-sm text-pale-lime">
                Horizon
              </span>
              <span className="font-headline text-headline-sm text-white tabular-nums">
                {requestDraft.planning_horizon_days} days
              </span>
            </div>
            <div className="rounded-secondary bg-white/10 p-2.5">
              <span className="block font-label text-label-sm text-pale-lime">
                Min Floor
              </span>
              <span className="font-headline text-headline-sm text-vibrant-lime tabular-nums">
                {formatPct(requestDraft.minimum_coverage_target, 0)}
              </span>
            </div>
            <div className="rounded-secondary bg-white/10 p-2.5">
              <span className="block font-label text-label-sm text-pale-lime">
                Network
              </span>
              <span className="font-headline text-headline-sm text-white tabular-nums">
                {requestDraft.communities.length} +{" "}
                {networkSeed.junctions.length} Jct
              </span>
            </div>
          </div>
        </article>

        {/* Contextual Inspector (Community | Corridor | Weather) */}
        <article className="flex flex-1 flex-col gap-gutter-md rounded-panel bg-light-surface-container-lowest p-gutter-md shadow-sm">
          <div
            className="flex items-center gap-1 rounded-full bg-light-surface-container-low p-1"
            role="tablist"
            aria-label="Overview Inspector"
          >
            {(
              [
                { id: "community", label: "Community" },
                { id: "corridor", label: "Corridor" },
                { id: "weather", label: "Weather" },
              ] as const
            ).map((tab) => {
              const active = inspectorTab === tab.id;
              return (
                <button
                  key={tab.id}
                  id={`overview-tab-${tab.id}`}
                  type="button"
                  role="tab"
                  tabIndex={active ? 0 : -1}
                  aria-selected={active}
                  onClick={() => setInspectorTab(tab.id)}
                  onKeyDown={(e) =>
                    handleTablistKeyDown(
                      e,
                      INSPECTOR_TABS,
                      inspectorTab,
                      setInspectorTab
                    )
                  }
                  className={`wv-transition flex-1 rounded-full px-2 py-1.5 font-label text-label-md ${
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

          {/* Tab 1: Community & Node Inspector */}
          {inspectorTab === "community" && activeCommunity && (
            <div
              role="tabpanel"
              aria-labelledby="overview-tab-community"
              className="flex flex-col gap-gutter-sm"
            >
              {(isWarehouseSelected || selectedJunction) && (
                <div className="flex items-start justify-between gap-2 rounded-secondary bg-pale-lime/45 px-gutter-sm py-2">
                  <div className="font-body text-body-sm text-dark-green-ink">
                    <span className="font-label text-label-sm font-semibold text-deep-forest">
                      {isWarehouseSelected
                        ? `${networkSeed.warehouse.name.split(" (")[0]} · Central Warehouse`
                        : `${selectedJunction!.name.split(" (")[0]} · Transit Junction`}
                    </span>
                    <p className="font-mono text-mono-sm text-light-on-surface-variant">
                      {isWarehouseSelected
                        ? `${networkSeed.warehouse.latitude.toFixed(4)}°N, ${networkSeed.warehouse.longitude.toFixed(4)}°E · ${networkSeed.warehouse.id}`
                        : `${selectedJunction!.latitude.toFixed(4)}°N, ${selectedJunction!.longitude.toFixed(4)}°E · ${selectedJunction!.id} · ${
                            reachableNodeIds.has(selectedJunction!.id)
                              ? "Reachable"
                              : "Unreachable"
                          }`}
                    </p>
                  </div>
                  <StatusIndicator
                    tone={
                      isWarehouseSelected ||
                      (selectedJunction &&
                        reachableNodeIds.has(selectedJunction.id))
                        ? "ok"
                        : "danger"
                    }
                    label={isWarehouseSelected ? "Supply Hub" : "Junction"}
                    compact
                  />
                </div>
              )}

              <div className="flex flex-wrap gap-1.5">
                {requestDraft.communities.map((comm) => {
                  const selected = comm.id === activeCommunity.id;
                  return (
                    <button
                      key={comm.id}
                      type="button"
                      onClick={() => actions.selectNode(comm.id)}
                      className={`wv-transition rounded-full px-2.5 py-1 font-label text-label-sm ${
                        selected
                          ? "bg-pale-lime font-semibold text-dark-green-ink"
                          : "bg-light-surface-container-low text-light-on-surface-variant hover:text-dark-green-ink"
                      }`}
                    >
                      {comm.name.split(" (")[0]}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-col gap-gutter-sm rounded-secondary bg-light-surface-container-low p-gutter-md">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="font-display text-headline-md text-dark-green-ink">
                      {activeCommunity.name.split(" (")[0]}
                    </h2>
                    <span className="font-label text-label-sm text-light-on-surface-variant tabular-nums">
                      Census 2011 Pop:{" "}
                      {activeCommunity.population.toLocaleString("en-IN")} ·{" "}
                      {activeCommunity.population_source.kind}
                    </span>
                  </div>
                  <StatusIndicator
                    {...getCommunityAccessStatus(activeCommunity.id)}
                    compact
                  />
                </div>

                {/* Scenario-Reactive Pre-Delivery Exposure Bar */}
                <div className="flex flex-col gap-1">
                  <div className="flex flex-wrap justify-between gap-1 font-label text-label-sm text-dark-green-ink tabular-nums">
                    <span>
                      Local Stock:{" "}
                      <strong>
                        {formatKg(activeCommunity.current_stock_kg, 0)}
                      </strong>
                    </span>
                    <span>
                      {activeScenario && activeIsolationDays !== null && scenarioNeedKg !== null ? (
                        <>
                          {activeScenario.label.split(" (")[0]} ({activeIsolationDays}d):{" "}
                          <strong>{formatKg(scenarioNeedKg, 0)}</strong>
                        </>
                      ) : (
                        <>
                          {requestDraft.planning_horizon_days}d Gross:{" "}
                          <strong>{formatKg(communityHorizonNeedKg, 0)}</strong>
                        </>
                      )}
                    </span>
                  </div>
                  <div className="h-3 w-full overflow-hidden rounded-full bg-alpine-sage">
                    <div
                      className={`h-full rounded-full ${
                        preDeliveryShortfallKg !== null &&
                        preDeliveryShortfallKg > 0
                          ? "bg-shortage-terra"
                          : "bg-deep-forest"
                      }`}
                      style={{ width: `${communityStockPct}%` }}
                    />
                  </div>
                  {activeScenario &&
                    preDeliveryShortfallKg !== null &&
                    scenarioNeedKg !== null && (
                      <div className="flex flex-wrap justify-between gap-1 font-label text-[11px] tabular-nums">
                        <span className="text-light-on-surface-variant">
                          Pre-delivery coverage:{" "}
                          <strong className="text-dark-green-ink">
                            {formatPct(preDeliveryCoverageRatio)}
                          </strong>
                        </span>
                        <span
                          className={
                            preDeliveryShortfallKg > 0
                              ? "font-semibold text-shortage-ink"
                              : "font-semibold text-deep-forest"
                          }
                        >
                          {preDeliveryShortfallKg > 0
                            ? `${formatKg(preDeliveryShortfallKg, 0)} pre-delivery shortfall`
                            : "Covered by local stock"}
                        </span>
                      </div>
                    )}
                </div>

                <div className="grid grid-cols-2 gap-gutter-xs font-label text-label-sm">
                  <div className="rounded-input bg-light-surface-container-lowest p-2.5">
                    <span className="block text-light-on-surface-variant">
                      Daily Demand
                    </span>
                    <span className="font-headline text-headline-sm text-dark-green-ink tabular-nums">
                      {formatKg(activeCommunity.daily_demand_kg, 0)}/day
                    </span>
                  </div>
                  <div className="rounded-input bg-light-surface-container-lowest p-2.5">
                    <span className="block text-light-on-surface-variant">
                      Storage Capacity
                    </span>
                    <span className="font-headline text-headline-sm text-dark-green-ink tabular-nums">
                      {formatKg(activeCommunity.storage_capacity_kg, 0)}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <span className="font-label text-label-sm text-light-on-surface-variant">
                    Ops provenance
                  </span>
                  <SourceBadge source={activeCommunity.operational_source} />
                </div>
              </div>
            </div>
          )}

          {/* Tab 2: Corridor Inspector */}
          {inspectorTab === "corridor" && (
            <div
              role="tabpanel"
              aria-labelledby="overview-tab-corridor"
              className="flex flex-col gap-gutter-sm"
            >
              <div className="flex flex-wrap gap-1.5">
                {requestDraft.roads.map((road) => {
                  const selected = road.id === activeRoad?.id;
                  const fromLabel = nodeNameById.get(road.from_id) ?? road.from_id;
                  const toLabel = nodeNameById.get(road.to_id) ?? road.to_id;
                  const suffix = road.id.includes("PRIMARY")
                    ? " (Primary)"
                    : road.id.includes("BYPASS")
                      ? " (Bypass)"
                      : "";
                  return (
                    <button
                      key={road.id}
                      type="button"
                      onClick={() => actions.selectRoad(road.id)}
                      className={`wv-transition rounded-full px-2.5 py-1 font-label text-label-sm ${
                        selected
                          ? "bg-pale-lime font-semibold text-dark-green-ink"
                          : "bg-light-surface-container-low text-light-on-surface-variant hover:text-dark-green-ink"
                      }`}
                    >
                      {fromLabel.split(" ")[0]}–{toLabel.split(" ")[0]}
                      {suffix}
                    </button>
                  );
                })}
              </div>

              {activeRoad ? (
                <div className="flex flex-col gap-gutter-sm rounded-secondary bg-light-surface-container-low p-gutter-md">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="font-label text-label-sm text-light-on-surface-variant">
                        {parallelSiblings.length > 0
                          ? `Parallel Corridor (${parallelSiblings.length + 1} edges)`
                          : "Modeled Corridor"}
                      </span>
                      <h2 className="font-display text-headline-sm text-dark-green-ink">
                        {nodeNameById.get(activeRoad.from_id) ??
                          activeRoad.from_id}{" "}
                        ↔{" "}
                        {nodeNameById.get(activeRoad.to_id) ?? activeRoad.to_id}
                      </h2>
                    </div>
                    <StatusIndicator
                      tone={
                        activeRoad.dispatch_open &&
                        activeRoad.dispatch_capacity_kg > 0
                          ? "ok"
                          : "danger"
                      }
                      label={
                        !activeRoad.dispatch_open
                          ? "Closed Pre-Dispatch"
                          : activeRoad.dispatch_capacity_kg <= 0
                            ? "0 kg Cap (Blocked)"
                            : "Open Pre-Dispatch"
                      }
                      compact
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-gutter-xs font-label text-label-sm">
                    <div className="rounded-input bg-light-surface-container-lowest p-2.5">
                      <span className="block text-light-on-surface-variant">
                        Dispatch Capacity
                      </span>
                      <span className="font-headline text-headline-sm text-deep-forest tabular-nums">
                        {formatKg(activeRoad.dispatch_capacity_kg, 0)}
                      </span>
                    </div>
                    <div className="rounded-input bg-light-surface-container-lowest p-2.5">
                      <span className="block text-light-on-surface-variant">
                        Modeled Distance
                      </span>
                      <span className="font-headline text-headline-sm text-dark-green-ink tabular-nums">
                        {activeRoad.distance_km.toFixed(1)} km
                      </span>
                    </div>
                  </div>

                  {postDispatchClosedSet.has(activeRoad.id) && activeScenario && (
                    <div className="rounded-input bg-warn-bg p-2.5 font-body text-body-sm text-warn-ink">
                      <strong>Contextual closure ({activeScenario.label.split(" (")[0]}):</strong>{" "}
                      Post-dispatch road closure is scenario context only and
                      never blocks pre-dispatch flow or computes isolation days.
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-mono-sm text-light-on-surface-variant">
                      {activeRoad.id}
                    </span>
                    <SourceBadge source={activeRoad.operational_source} />
                  </div>
                </div>
              ) : (
                <p className="font-body text-body-sm text-light-on-surface-variant">
                  No corridors modeled in this network.
                </p>
              )}
            </div>
          )}

          {/* Tab 3: Weather Context */}
          {inspectorTab === "weather" && (
            <div
              role="tabpanel"
              aria-labelledby="overview-tab-weather"
              className="flex flex-col gap-gutter-sm"
            >
              <div className="flex flex-col gap-gutter-sm rounded-secondary bg-light-surface-container-low p-gutter-md">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="inline-flex items-center gap-1.5 font-label text-label-sm text-light-on-surface-variant">
                      <CloudSnow aria-hidden="true" className="h-3.5 w-3.5" />
                      <span>
                        {firstWeatherLocation?.name ?? "Padum Station"} Context
                      </span>
                    </span>
                    <h2 className="mt-0.5 font-display text-headline-md text-dark-green-ink tabular-nums">
                      {firstHourly
                        ? `${
                            firstHourly.temperature_c !== null
                              ? `${firstHourly.temperature_c.toFixed(1)} °C`
                              : "Missing °C"
                          } · ${
                            firstHourly.snowfall_cm !== null
                              ? `${firstHourly.snowfall_cm.toFixed(1)} cm`
                              : "Missing cm"
                          }`
                        : "Forecast unavailable"}
                    </h2>
                  </div>
                  <StatusIndicator
                    tone={weatherTone}
                    label={weatherLabel}
                    compact
                  />
                </div>

                <p className="font-body text-body-sm text-light-on-surface-variant">
                  {weather?.advisory_note ??
                    "Forecast weather from Open-Meteo provides regional situational context only. It does not predict road closures or automatically calculate isolation durations."}
                </p>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 font-label text-label-sm text-light-on-surface-variant">
                  <span className="font-mono text-mono-sm">
                    {formatUtcTimestamp(weather?.retrieved_at ?? null)}
                  </span>
                  <button
                    type="button"
                    onClick={() => void actions.refreshWeather()}
                    className="wv-transition inline-flex min-h-[32px] items-center gap-1.5 rounded-full bg-light-surface-container-lowest px-3 py-1 font-label text-label-sm text-dark-green-ink shadow-sm hover:bg-pale-lime/60"
                  >
                    <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />
                    <span>Refresh</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => actions.setActiveTab("optimize")}
            className="wv-transition mt-auto inline-flex min-h-[42px] items-center justify-center gap-2 rounded-full bg-deep-forest px-gutter-md py-2.5 font-label text-label-lg text-vibrant-lime hover:opacity-95"
          >
            <span>Review &amp; Run Optimization</span>
            <ArrowRight aria-hidden="true" className="h-4 w-4" />
          </button>
        </article>
      </aside>
      </div>
    </div>
  );
}
