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
import zanskarVignetteLg from "@/assets/zanskar-relief-vignette.webp";
import zanskarVignetteSm from "@/assets/zanskar-relief-vignette-sm.webp";

type InspectorTab = "community" | "corridor" | "weather";
const INSPECTOR_TABS: readonly InspectorTab[] = [
  "community",
  "corridor",
  "weather",
];

const SCENARIO_SWATCH_CLASSES = [
  "bg-lavender border-ink/30",
  "bg-peach border-ink/30",
  "bg-ochre border-ink/30",
];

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
        className="flex flex-1 flex-col gap-lg"
        aria-busy="true"
      >
        <div className="flex flex-wrap items-end justify-between gap-md border-b border-border pb-md">
          <div>
            <h1
              id="main-content"
              tabIndex={-1}
              className="font-display text-page-title-mobile text-ink sm:text-page-title-tablet desktop:text-page-title"
            >
              LOADING WINTER READINESS
            </h1>
            <p className="mt-1 font-body text-body-md text-muted">
              Loading Zanskar regional network, weather context, and planning
              templates…
            </p>
          </div>
        </div>
        <div className="grid flex-1 grid-cols-1 items-stretch gap-lg desktop:grid-cols-12">
          <div className="min-h-[460px] animate-pulse rounded-lg border border-border bg-surface-soft desktop:col-span-8" />
          <div className="flex flex-col gap-md desktop:col-span-4">
            <div className="h-52 animate-pulse rounded-lg bg-deep-teal/20" />
            <div className="flex-1 animate-pulse rounded-md border border-border bg-surface" />
          </div>
        </div>
      </div>
    );
  }

  if (!networkSeed || !requestDraft) {
    return (
      <section
        data-route-view="overview"
        className="flex flex-col items-start gap-md rounded-md border border-border bg-surface p-xl"
      >
        <h1
          id="main-content"
          tabIndex={-1}
          className="font-display text-page-title-mobile text-ink sm:text-page-title-tablet desktop:text-page-title"
        >
          WINTER READINESS
        </h1>
        <h2 className="font-ui text-section text-ink">
          Network seed unavailable
        </h2>
        <p className="max-w-[62ch] font-body text-body-md text-body">
          Unable to load the Zanskar supply network seed. Verify API
          connectivity or reload the planning seed.
        </p>
        <button
          type="button"
          onClick={() => void actions.reloadSeedAndWeather()}
          className="wv-transition inline-flex min-h-[44px] items-center gap-xs rounded-md border border-ink/20 bg-action px-md py-2 font-ui text-ui font-semibold text-on-action hover:bg-action-hover"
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
      className="flex flex-1 flex-col gap-lg"
    >
      {/* 1. Page Header Row — Single Authoritative Primary CTA */}
      <div className="flex flex-wrap items-end justify-between gap-md border-b border-border pb-md">
        <div className="max-w-[72ch]">
          <h1
            id="main-content"
            tabIndex={-1}
            className="font-display text-page-title-mobile text-ink sm:text-page-title-tablet desktop:text-page-title"
          >
            WINTER READINESS
          </h1>
          <p className="mt-1 font-body text-body-md text-body">
            Zanskar Valley advance food-grain prepositioning network — advisory
            simulation combining historical Census &amp; OpenStreetMap geography
            with synthetic operational defaults.
          </p>
        </div>

        <button
          type="button"
          onClick={() => actions.setActiveTab("scenarios")}
          className="wv-transition inline-flex min-h-[44px] shrink-0 items-center gap-xs rounded-md border border-ink/20 bg-action px-md py-2.5 font-ui text-ui font-semibold text-on-action hover:bg-action-hover"
        >
          <span>Configure Scenarios</span>
          <ArrowRight aria-hidden="true" className="h-4 w-4" />
        </button>
      </div>

      {/* 2. Compact Baseline Ledger + Conceptual Zanskar Clay-Relief Vignette (Desktop Only) */}
      <section
        aria-label="Regional planning baseline and conceptual terrain illustration"
        className="grid grid-cols-1 items-stretch gap-lg desktop:grid-cols-12"
      >
        {/* 4-Metric Flat Field Manual Ledger separated by 1px hairline rules (non-duplicative with Depot panel) */}
        <div className="grid grid-cols-2 divide-y divide-border rounded-md border border-border bg-surface sm:grid-cols-4 sm:divide-x sm:divide-y-0 desktop:col-span-8">
          <div className="flex flex-col justify-between p-md">
            <span className="font-ui text-caption text-muted">
              Fleet Dispatch Cap
            </span>
            <span className="mt-1 font-mono text-metric-sm text-deep-teal tabular-nums">
              {formatKg(requestDraft.dispatch_capacity_kg, 0)}
            </span>
            <span className="mt-1 font-mono text-technical text-muted tabular-nums">
              {dispatchSharePct.toFixed(1)}% of depot stock
            </span>
          </div>

          <div className="flex flex-col justify-between p-md">
            <span className="font-ui text-caption text-muted">
              Planning Horizon
            </span>
            <span className="mt-1 font-mono text-metric-sm text-ink tabular-nums">
              {requestDraft.planning_horizon_days} days
            </span>
            <span className="mt-1 font-mono text-technical text-muted">
              Isolation ceiling
            </span>
          </div>

          <div className="flex flex-col justify-between p-md">
            <span className="font-ui text-caption text-muted">
              Hard Fairness Floor
            </span>
            <span className="mt-1 font-mono text-metric-sm text-ink tabular-nums">
              {formatPct(requestDraft.minimum_coverage_target, 0)}
            </span>
            <span className="mt-1 font-mono text-technical text-muted">
              Across all scenarios
            </span>
          </div>

          <div className="flex flex-col justify-between p-md">
            <span className="font-ui text-caption text-muted">
              Modeled Network
            </span>
            <span className="mt-1 whitespace-nowrap font-mono text-metric-sm text-ink tabular-nums">
              {requestDraft.communities.length} Comm.
            </span>
            <span className="mt-1 font-mono text-technical text-muted tabular-nums">
              {requestDraft.roads.length} Roads · 1 Depot ·{" "}
              {networkSeed.junctions.length} Jct
            </span>
          </div>
        </div>

        {/* Original Matte Clay-Relief Himalayan Vignette — Desktop Only, Conceptual Caption */}
        <figure className="hidden overflow-hidden rounded-feature border border-border bg-surface-soft desktop:col-span-4 desktop:flex desktop:flex-col">
          <div className="relative h-[108px] w-full flex-1 overflow-hidden bg-canvas">
            <img
              src={zanskarVignetteLg}
              srcSet={`${zanskarVignetteSm} 640w, ${zanskarVignetteLg} 1120w`}
              sizes="(min-width: 1200px) 440px, 100vw"
              width={1120}
              height={520}
              alt="Conceptual matte clay-relief miniature diorama of Zanskar Himalayan snow ridges, river valley, grain storehouse with stacked sacks, and mountain settlements"
              className="h-full w-full object-cover object-center"
            />
          </div>
          <figcaption className="flex items-center justify-between gap-xs border-t border-border bg-surface px-sm py-1.5 font-mono text-[11px] leading-tight text-muted">
            <span className="truncate">Zanskar clay-relief vignette</span>
            <span className="shrink-0 whitespace-nowrap text-ink/70">
              Conceptual · Not a map
            </span>
          </figcaption>
        </figure>
      </section>

      {/* 3. Main 8/4 Spatial Map & Depot/Entity Inspector Stage */}
      <div className="grid flex-1 grid-cols-1 items-stretch gap-lg desktop:grid-cols-12">
        {/* Left 8 Columns: Scenario Context Bar + Real MapLibre Terrain */}
        <section
          aria-label="Zanskar geographic network map"
          className="flex flex-col gap-sm desktop:col-span-8"
        >
          <div className="flex flex-wrap items-center justify-between gap-sm rounded-md border border-border bg-surface px-md py-sm">
            <div
              className="flex flex-wrap items-center gap-1.5"
              role="group"
              aria-label="Scenario post-dispatch context selector"
            >
              {requestDraft.scenarios.map((scenario, idx) => {
                const isSelected = activeScenario?.id === scenario.id;
                const swatchClass =
                  SCENARIO_SWATCH_CLASSES[idx] ??
                  "bg-surface-soft border-border-strong";
                return (
                  <button
                    key={scenario.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => setContextScenarioId(scenario.id)}
                    className={`wv-transition inline-flex min-h-[36px] items-center gap-xs rounded-sm border px-sm py-1 font-ui text-caption font-medium ${
                      isSelected
                        ? "border-ink bg-ink text-on-rail"
                        : "border-border bg-surface-soft text-body hover:border-border-strong hover:text-ink"
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`inline-block h-2.5 w-2.5 rounded-xs border ${swatchClass}`}
                    />
                    <span>
                      {scenario.label.split(" (")[0]} ·{" "}
                      {Math.round(scenario.weight * 100)}%
                    </span>
                  </button>
                );
              })}
            </div>
            <span className="font-mono text-technical text-muted tabular-nums">
              {networkSeed.warehouse.latitude.toFixed(2)}°N ·{" "}
              {networkSeed.warehouse.longitude.toFixed(2)}°E
            </span>
          </div>

          <div className="flex-1">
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

        {/* Right 4 Columns: Single Deep-Teal Depot Context Panel + Structured Inspector */}
        <aside
          aria-label="Warehouse reserves and regional inspector"
          className="flex flex-col gap-md desktop:col-span-4"
        >
          {/* Single Deep-Teal Contrast Anchor for Depot Capacity Breakdown */}
          <article className="dark-surface flex flex-col gap-md rounded-lg bg-deep-teal p-lg text-on-rail">
            <div className="flex items-start justify-between gap-sm">
              <div>
                <span className="block font-mono text-technical text-action-soft">
                  {networkSeed.warehouse.name.split(" (")[0]} · Available Stock
                  ({requestDraft.warehouse_operational_source.kind})
                </span>
                <p className="mt-1 font-mono text-metric text-on-rail tabular-nums">
                  {formatKg(requestDraft.available_stock_kg, 0)}
                </p>
              </div>
              <span className="shrink-0 rounded-xs border border-action/40 bg-action/15 px-xs py-1 font-mono text-technical text-action">
                {requestDraft.dispatch_window_days}-Day Window
              </span>
            </div>

            <div className="flex flex-col gap-xs">
              <div
                className="flex h-3 w-full overflow-hidden rounded-xs bg-white/15"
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
                      className="h-full bg-action"
                      style={{ width: `${dispatchSharePct}%` }}
                      title={`Max dispatch budget: up to ${formatKg(effectiveBudgetKg, 0)}`}
                    />
                    <div
                      className="h-full bg-white/35"
                      style={{ width: `${aboveCapSharePct}%` }}
                      title={`Stock above dispatch cap: ${formatKg(stockAboveDispatchCapKg, 0)}`}
                    />
                  </>
                )}
              </div>

              <div className="flex flex-wrap justify-between gap-xs font-mono text-technical text-action-soft tabular-nums">
                <span>
                  Max Dispatch Budget:{" "}
                  <strong className="text-on-rail">
                    {formatKg(effectiveBudgetKg, 0)}
                  </strong>{" "}
                  ({dispatchSharePct.toFixed(1)}%)
                </span>
                <span>
                  Above Dispatch Cap:{" "}
                  <strong className="text-on-rail">
                    {formatKg(stockAboveDispatchCapKg, 0)}
                  </strong>
                </span>
              </div>
              <p className="font-body text-caption text-on-rail/80">
                Upper dispatch limit = min(stock, fleet cap). Actual delivery
                may be lower due to road, storage, or demand constraints; final
                remaining stock includes any unused dispatch budget.
              </p>
            </div>
          </article>

          {/* Flat Bordered Contextual Inspector (Community | Corridor | Weather) */}
          <article className="flex flex-1 flex-col rounded-md border border-border bg-surface">
            <div
              className="flex border-b border-border px-md"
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
                    aria-controls={`overview-panel-${tab.id}`}
                    onClick={() => setInspectorTab(tab.id)}
                    onKeyDown={(e) =>
                      handleTablistKeyDown(
                        e,
                        INSPECTOR_TABS,
                        inspectorTab,
                        setInspectorTab
                      )
                    }
                    className={`wv-tab wv-transition min-h-[44px] flex-1 px-xs py-2.5 text-center font-ui text-ui ${
                      active
                        ? "font-semibold text-ink"
                        : "text-muted hover:text-ink"
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-1 flex-col gap-md p-md">
              {/* Tab 1: Community & Node Inspector */}
              {inspectorTab === "community" && activeCommunity && (
                <div
                  id="overview-panel-community"
                  role="tabpanel"
                  aria-labelledby="overview-tab-community"
                  className="flex flex-col gap-md"
                >
                  {(isWarehouseSelected || selectedJunction) && (
                    <div className="flex items-start justify-between gap-xs rounded-sm border border-action-strong/30 bg-action-soft/55 px-sm py-xs">
                      <div className="min-w-0">
                        <span className="block font-ui text-caption font-semibold text-deep-teal">
                          {isWarehouseSelected
                            ? `${networkSeed.warehouse.name.split(" (")[0]} · Central Warehouse`
                            : `${selectedJunction!.name.split(" (")[0]} · Transit Junction`}
                        </span>
                        <p className="font-mono text-technical text-body">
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
                          className={`wv-transition min-h-[34px] rounded-sm border px-sm py-1 font-ui text-caption ${
                            selected
                              ? "border-ink bg-action font-semibold text-on-action"
                              : "border-border bg-surface-soft text-body hover:border-border-strong hover:text-ink"
                          }`}
                        >
                          {comm.name.split(" (")[0]}
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex flex-col gap-md border-t border-border pt-md">
                    <div className="flex flex-wrap items-start justify-between gap-xs">
                      <div>
                        <h2 className="font-ui text-title text-ink">
                          {activeCommunity.name.split(" (")[0]}
                        </h2>
                        <span className="font-mono text-technical text-muted tabular-nums">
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

                    {/* Scenario-Reactive Pre-Delivery Exposure Meter */}
                    <div className="flex flex-col gap-xs rounded-sm border border-border bg-canvas p-sm">
                      <div className="flex flex-wrap justify-between gap-1 font-mono text-technical text-ink tabular-nums">
                        <span>
                          Local Stock:{" "}
                          <strong>
                            {formatKg(activeCommunity.current_stock_kg, 0)}
                          </strong>
                        </span>
                        <span>
                          {activeScenario &&
                          activeIsolationDays !== null &&
                          scenarioNeedKg !== null ? (
                            <>
                              {activeScenario.label.split(" (")[0]} (
                              {activeIsolationDays}d):{" "}
                              <strong>{formatKg(scenarioNeedKg, 0)}</strong>
                            </>
                          ) : (
                            <>
                              {requestDraft.planning_horizon_days}d Gross:{" "}
                              <strong>
                                {formatKg(communityHorizonNeedKg, 0)}
                              </strong>
                            </>
                          )}
                        </span>
                      </div>
                      <div className="h-2.5 w-full overflow-hidden rounded-xs bg-border/60">
                        <div
                          className={`h-full ${
                            preDeliveryShortfallKg !== null &&
                            preDeliveryShortfallKg > 0
                              ? "bg-error"
                              : "bg-deep-teal"
                          }`}
                          style={{ width: `${communityStockPct}%` }}
                        />
                      </div>
                      {activeScenario &&
                        preDeliveryShortfallKg !== null &&
                        scenarioNeedKg !== null && (
                          <div className="flex flex-wrap justify-between gap-1 font-ui text-caption tabular-nums">
                            <span className="text-muted">
                              Pre-delivery coverage:{" "}
                              <strong className="font-mono text-ink">
                                {formatPct(preDeliveryCoverageRatio)}
                              </strong>
                            </span>
                            <span
                              className={
                                preDeliveryShortfallKg > 0
                                  ? "font-semibold text-error"
                                  : "font-semibold text-success"
                              }
                            >
                              {preDeliveryShortfallKg > 0
                                ? `${formatKg(preDeliveryShortfallKg, 0)} pre-delivery shortfall`
                                : "Covered by local stock"}
                            </span>
                          </div>
                        )}
                    </div>

                    <div className="grid grid-cols-2 divide-x divide-border border-y border-border py-sm">
                      <div className="pr-sm">
                        <span className="block font-ui text-caption text-muted">
                          Daily Demand
                        </span>
                        <span className="font-mono text-ui font-medium text-ink tabular-nums">
                          {formatKg(activeCommunity.daily_demand_kg, 0)}/day
                        </span>
                      </div>
                      <div className="pl-sm">
                        <span className="block font-ui text-caption text-muted">
                          Storage Capacity
                        </span>
                        <span className="font-mono text-ui font-medium text-ink tabular-nums">
                          {formatKg(activeCommunity.storage_capacity_kg, 0)}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-xs">
                      <SourceBadge source={activeCommunity.operational_source} />
                      <button
                        type="button"
                        onClick={() => actions.setActiveTab("scenarios")}
                        className="font-ui text-caption font-medium text-action-strong underline underline-offset-2 hover:text-deep-teal"
                      >
                        Edit in Scenario Builder →
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Tab 2: Corridor Inspector */}
              {inspectorTab === "corridor" && (
                <div
                  id="overview-panel-corridor"
                  role="tabpanel"
                  aria-labelledby="overview-tab-corridor"
                  className="flex flex-col gap-md"
                >
                  <div className="flex flex-wrap gap-1.5">
                    {requestDraft.roads.map((road) => {
                      const selected = road.id === activeRoad?.id;
                      const fromLabel =
                        nodeNameById.get(road.from_id) ?? road.from_id;
                      const toLabel =
                        nodeNameById.get(road.to_id) ?? road.to_id;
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
                          className={`wv-transition min-h-[34px] rounded-sm border px-sm py-1 font-ui text-caption ${
                            selected
                              ? "border-ink bg-action font-semibold text-on-action"
                              : "border-border bg-surface-soft text-body hover:border-border-strong hover:text-ink"
                          }`}
                        >
                          {fromLabel.split(" ")[0]}–{toLabel.split(" ")[0]}
                          {suffix}
                        </button>
                      );
                    })}
                  </div>

                  {activeRoad ? (
                    <div className="flex flex-col gap-md border-t border-border pt-md">
                      <div className="flex flex-wrap items-start justify-between gap-xs">
                        <div>
                          <span className="font-mono text-technical text-muted">
                            {parallelSiblings.length > 0
                              ? `Parallel Corridor (${parallelSiblings.length + 1} edges)`
                              : "Modeled Corridor"}
                          </span>
                          <h2 className="font-ui text-title text-ink">
                            {nodeNameById.get(activeRoad.from_id) ??
                              activeRoad.from_id}{" "}
                            ↔{" "}
                            {nodeNameById.get(activeRoad.to_id) ??
                              activeRoad.to_id}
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

                      <div className="grid grid-cols-2 divide-x divide-border border-y border-border py-sm">
                        <div className="pr-sm">
                          <span className="block font-ui text-caption text-muted">
                            Dispatch Capacity
                          </span>
                          <span className="font-mono text-ui font-medium text-deep-teal tabular-nums">
                            {formatKg(activeRoad.dispatch_capacity_kg, 0)}
                          </span>
                        </div>
                        <div className="pl-sm">
                          <span className="block font-ui text-caption text-muted">
                            Modeled Distance
                          </span>
                          <span className="font-mono text-ui font-medium text-ink tabular-nums">
                            {activeRoad.distance_km.toFixed(1)} km
                          </span>
                        </div>
                      </div>

                      {postDispatchClosedSet.has(activeRoad.id) &&
                        activeScenario && (
                          <div className="rounded-sm border border-warning/35 border-l-[3px] border-l-warning bg-warning-soft p-sm font-body text-caption text-warning">
                            <strong>
                              Contextual closure (
                              {activeScenario.label.split(" (")[0]}):
                            </strong>{" "}
                            Post-dispatch road closure is scenario context only
                            and never blocks pre-dispatch flow or computes
                            isolation days.
                          </div>
                        )}

                      <div className="flex flex-wrap items-center justify-between gap-xs">
                        <span className="font-mono text-technical text-muted">
                          {activeRoad.id}
                        </span>
                        <SourceBadge source={activeRoad.operational_source} />
                      </div>
                    </div>
                  ) : (
                    <p className="font-body text-caption text-muted">
                      No corridors modeled in this network.
                    </p>
                  )}
                </div>
              )}

              {/* Tab 3: Weather Context */}
              {inspectorTab === "weather" && (
                <div
                  id="overview-panel-weather"
                  role="tabpanel"
                  aria-labelledby="overview-tab-weather"
                  className="flex flex-col gap-md"
                >
                  <div className="flex flex-wrap items-start justify-between gap-xs">
                    <div>
                      <span className="inline-flex items-center gap-1.5 font-mono text-technical text-muted">
                        <CloudSnow aria-hidden="true" className="h-3.5 w-3.5" />
                        <span>
                          {firstWeatherLocation?.name ?? "Padum Station"}{" "}
                          Context
                        </span>
                      </span>
                      <h2 className="mt-1 font-mono text-metric-sm text-ink tabular-nums">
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

                  <p className="max-w-[60ch] border-l-2 border-border-strong pl-sm font-editorial text-editorial text-body">
                    {weather?.advisory_note ??
                      "Forecast weather from Open-Meteo provides regional situational context only. It does not predict road closures or automatically calculate isolation durations."}
                  </p>

                  <div className="flex flex-wrap items-center justify-between gap-xs border-t border-border pt-sm">
                    <span className="font-mono text-technical text-muted">
                      {formatUtcTimestamp(weather?.retrieved_at ?? null)}
                    </span>
                    <button
                      type="button"
                      onClick={() => void actions.refreshWeather()}
                      className="wv-transition inline-flex min-h-[38px] items-center gap-1.5 rounded-sm border border-border-strong bg-surface px-sm py-1 font-ui text-caption font-medium text-ink hover:bg-surface-soft"
                    >
                      <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />
                      <span>Refresh</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Subtle Secondary Shortcut to Optimize (Never competes with Primary Page CTA) */}
              <div className="mt-auto border-t border-border pt-sm">
                <button
                  type="button"
                  onClick={() => actions.setActiveTab("optimize")}
                  className="wv-transition inline-flex min-h-[42px] w-full items-center justify-center gap-xs rounded-md border border-border-strong bg-surface px-md py-2 font-ui text-ui font-medium text-ink hover:bg-surface-soft"
                >
                  <span>Review &amp; Run Optimization</span>
                  <ArrowRight aria-hidden="true" className="h-4 w-4" />
                </button>
              </div>
            </div>
          </article>
        </aside>
      </div>
    </div>
  );
}
