import { useState } from "react";
import type { NetworkSeed, OptimizationRequest } from "@contracts/ts/index";
import {
  computeUpdatedCommunitySource,
  computeUpdatedRoadSource,
  computeUpdatedWarehouseSource,
  formatKg,
  formatPct,
} from "@/app/state/workspaceUtils";
import { SourceBadge } from "@/app/components/SourceBadge";
import { handleTablistKeyDown } from "@/app/components/tablistKeyboard";

type StudioTab = "warehouse" | "communities" | "roads";
const STUDIO_TABS: readonly StudioTab[] = ["warehouse", "communities", "roads"];

export interface ParameterTabsProps {
  seed: NetworkSeed;
  draft: OptimizationRequest;
  onUpdateDraft: (
    updater: (prev: OptimizationRequest) => OptimizationRequest
  ) => void;
}

export function ParameterTabs({
  seed,
  draft,
  onUpdateDraft,
}: ParameterTabsProps) {
  const [studioTab, setStudioTab] = useState<StudioTab>("warehouse");

  // Detect parallel road pairs so users see redundant corridors explicitly
  const pairCounts = new Map<string, number>();
  for (const r of draft.roads) {
    const key = [r.from_id, r.to_id].sort().join("::");
    pairCounts.set(key, (pairCounts.get(key) ?? 0) + 1);
  }

  // Human-readable node labels for corridor headings
  const nodeNameById = new Map<string, string>();
  nodeNameById.set(seed.warehouse.id, seed.warehouse.name.split(" (")[0]);
  for (const j of seed.junctions) {
    nodeNameById.set(j.id, j.name.split(" (")[0]);
  }
  for (const c of draft.communities) {
    nodeNameById.set(c.id, c.name.split(" (")[0]);
  }

  // Scale slider step/max gracefully for tiny contract fixtures (e.g. 100 kg)
  const stockSliderStep =
    draft.available_stock_kg > 0 && draft.available_stock_kg < 1000 ? 10 : 500;
  const stockSliderMax =
    draft.available_stock_kg <= 1000
      ? Math.max(1000, draft.available_stock_kg)
      : Math.max(80000, draft.available_stock_kg);
  const dispatchSliderStep =
    draft.dispatch_capacity_kg > 0 && draft.dispatch_capacity_kg < 1000
      ? 10
      : 500;
  const dispatchSliderMax =
    draft.dispatch_capacity_kg <= 1000
      ? Math.max(1000, draft.dispatch_capacity_kg)
      : Math.max(80000, draft.dispatch_capacity_kg);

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

    onUpdateDraft((prev) => {
      const nextValue =
        field === "dispatch_window_days" || field === "planning_horizon_days"
          ? Math.trunc(parsed)
          : parsed;

      const next: OptimizationRequest = {
        ...prev,
        [field]: nextValue,
      };
      if (field === "available_stock_kg" || field === "dispatch_capacity_kg") {
        next.warehouse_operational_source = computeUpdatedWarehouseSource(
          next,
          seed
        );
      }
      return next;
    });
  }

  function handleCommunityFieldChange(
    communityId: string,
    field: "daily_demand_kg" | "current_stock_kg" | "storage_capacity_kg",
    rawValue: string
  ) {
    const parsed = Number(rawValue);
    if (!Number.isFinite(parsed)) return;

    onUpdateDraft((prev) => {
      const seedComm = seed.communities.find((c) => c.id === communityId);
      return {
        ...prev,
        communities: prev.communities.map((c) => {
          if (c.id !== communityId) return c;
          const updated = {
            ...c,
            [field]: Math.max(0, parsed),
          };
          return {
            ...updated,
            operational_source: computeUpdatedCommunitySource(
              updated,
              seedComm
            ),
          };
        }),
      };
    });
  }

  function handleRoadToggleOpen(roadId: string) {
    onUpdateDraft((prev) => {
      const seedRoad = seed.roads.find((r) => r.id === roadId);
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

  function handleRoadCapacityChange(roadId: string, rawValue: string) {
    const parsed = Number(rawValue);
    if (!Number.isFinite(parsed)) return;

    onUpdateDraft((prev) => {
      const seedRoad = seed.roads.find((r) => r.id === roadId);
      return {
        ...prev,
        roads: prev.roads.map((r) => {
          if (r.id !== roadId) return r;
          const updated = { ...r, dispatch_capacity_kg: Math.max(0, parsed) };
          return {
            ...updated,
            operational_source: computeUpdatedRoadSource(updated, seedRoad),
          };
        }),
      };
    });
  }

  return (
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
                label: `Communities (${draft.communities.length})`,
              },
              { id: "roads", label: `Roads (${draft.roads.length})` },
            ] as const
          ).map((tab) => {
            const active = studioTab === tab.id;
            return (
              <button
                key={tab.id}
                id={`param-tab-${tab.id}`}
                type="button"
                role="tab"
                tabIndex={active ? 0 : -1}
                aria-selected={active}
                onClick={() => setStudioTab(tab.id)}
                onKeyDown={(e) =>
                  handleTablistKeyDown(e, STUDIO_TABS, studioTab, setStudioTab)
                }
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
        {studioTab === "warehouse" && (
          <SourceBadge source={draft.warehouse_operational_source} />
        )}
      </div>

      {/* Tab 1: Warehouse Resources, Horizon & Fairness Floor */}
      {studioTab === "warehouse" && (
        <div
          role="tabpanel"
          aria-labelledby="param-tab-warehouse"
          className="grid grid-cols-1 gap-gutter-md md:grid-cols-2"
        >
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
                value={draft.available_stock_kg}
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
              max={stockSliderMax}
              step={stockSliderStep}
              value={draft.available_stock_kg}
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
              Total Dispatch Capacity (kg)
            </label>
            <div className="flex items-center gap-gutter-sm">
              <input
                id="input-dispatch-cap"
                type="number"
                min={0}
                step={500}
                value={draft.dispatch_capacity_kg}
                onChange={(e) =>
                  handleWarehouseNumberChange(
                    "dispatch_capacity_kg",
                    e.target.value
                  )
                }
                className="w-36 rounded-input border border-light-outline-variant bg-light-surface-container-lowest px-3 py-1.5 font-display text-headline-sm text-dark-green-ink tabular-nums"
              />
              <span className="font-label text-label-md text-light-on-surface-variant">
                kg total fleet cap
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={dispatchSliderMax}
              step={dispatchSliderStep}
              value={draft.dispatch_capacity_kg}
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

          <div className="flex flex-col gap-gutter-sm rounded-panel bg-light-surface-container-low p-gutter-md">
            <label
              htmlFor="input-dispatch-window"
              className="font-headline text-headline-sm text-dark-green-ink"
            >
              Dispatch Window (days)
            </label>
            <div className="flex items-center gap-gutter-sm">
              <input
                id="input-dispatch-window"
                type="number"
                min={1}
                max={7}
                step={1}
                value={draft.dispatch_window_days}
                onChange={(e) =>
                  handleWarehouseNumberChange(
                    "dispatch_window_days",
                    e.target.value
                  )
                }
                className="w-24 rounded-input border border-light-outline-variant bg-light-surface-container-lowest px-3 py-1.5 font-display text-headline-sm text-dark-green-ink tabular-nums"
              />
              <span className="font-label text-label-md text-light-on-surface-variant">
                days (schema 1–7)
              </span>
            </div>
            <input
              type="range"
              min={1}
              max={7}
              step={1}
              value={draft.dispatch_window_days}
              aria-label="Dispatch window days slider"
              onChange={(e) =>
                handleWarehouseNumberChange(
                  "dispatch_window_days",
                  e.target.value
                )
              }
              className="w-full"
            />
          </div>

          <div className="flex flex-col gap-gutter-sm rounded-panel bg-light-surface-container-low p-gutter-md">
            <label
              htmlFor="input-planning-horizon"
              className="font-headline text-headline-sm text-dark-green-ink"
            >
              Planning Horizon (days)
            </label>
            <div className="flex items-center gap-gutter-sm">
              <input
                id="input-planning-horizon"
                type="number"
                min={1}
                max={90}
                step={1}
                value={draft.planning_horizon_days}
                onChange={(e) =>
                  handleWarehouseNumberChange(
                    "planning_horizon_days",
                    e.target.value
                  )
                }
                className="w-24 rounded-input border border-light-outline-variant bg-light-surface-container-lowest px-3 py-1.5 font-display text-headline-sm text-dark-green-ink tabular-nums"
              />
              <span className="font-label text-label-md text-light-on-surface-variant">
                days (schema 1–90)
              </span>
            </div>
            <input
              type="range"
              min={1}
              max={90}
              step={1}
              value={draft.planning_horizon_days}
              aria-label="Planning horizon days slider"
              onChange={(e) =>
                handleWarehouseNumberChange(
                  "planning_horizon_days",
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
                  Minimum Coverage Fairness Floor (
                  {formatPct(draft.minimum_coverage_target, 0)})
                </label>
                <p className="font-body text-body-sm text-light-on-surface-variant">
                  Hard minimum ratio (0 to 1) enforced across every community
                  and scenario with positive demand. Never silently relaxed.
                </p>
              </div>
              <input
                id="input-min-coverage"
                type="number"
                min={0}
                max={1}
                step={0.05}
                value={draft.minimum_coverage_target}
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
              value={draft.minimum_coverage_target}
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

      {/* Tab 2: Communities Operational Parameters + ADR 011 Mixed Provenance */}
      {studioTab === "communities" && (
        <div
          role="tabpanel"
          aria-labelledby="param-tab-communities"
          className="flex flex-col gap-gutter-sm"
        >
          {draft.communities.map((comm) => {
            const stockExceedsStorage =
              comm.current_stock_kg > comm.storage_capacity_kg;
            const headroomKg = Math.max(
              0,
              comm.storage_capacity_kg - comm.current_stock_kg
            );
            return (
              <div
                key={comm.id}
                className={`flex flex-col gap-gutter-sm rounded-panel p-gutter-md ${
                  stockExceedsStorage
                    ? "bg-light-error-container"
                    : "bg-light-surface-container-low"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-headline text-headline-sm text-dark-green-ink">
                      {comm.name.split(" (")[0]}
                    </span>
                    <span className="ml-2 font-label text-label-sm text-light-on-surface-variant tabular-nums">
                      Census 2011 Pop: {comm.population.toLocaleString("en-IN")}{" "}
                      · Free storage: {formatKg(headroomKg, 0)}
                    </span>
                  </div>
                  <SourceBadge source={comm.operational_source} />
                </div>

                <div className="grid grid-cols-1 gap-gutter-sm sm:grid-cols-3">
                  <label className="flex flex-col gap-1 font-label text-label-sm text-light-on-surface-variant">
                    <span>Daily Demand (kg/day)</span>
                    <input
                      aria-label={`Daily demand for ${comm.name}`}
                      type="number"
                      min={0}
                      step={10}
                      value={comm.daily_demand_kg}
                      onChange={(e) =>
                        handleCommunityFieldChange(
                          comm.id,
                          "daily_demand_kg",
                          e.target.value
                        )
                      }
                      className="rounded-input border border-light-outline-variant bg-light-surface-container-lowest px-3 py-1.5 font-headline text-body-md text-dark-green-ink tabular-nums"
                    />
                  </label>

                  <label className="flex flex-col gap-1 font-label text-label-sm text-light-on-surface-variant">
                    <span>Current Local Stock (kg)</span>
                    <input
                      aria-label={`Current stock for ${comm.name}`}
                      type="number"
                      min={0}
                      step={100}
                      value={comm.current_stock_kg}
                      onChange={(e) =>
                        handleCommunityFieldChange(
                          comm.id,
                          "current_stock_kg",
                          e.target.value
                        )
                      }
                      className="rounded-input border border-light-outline-variant bg-light-surface-container-lowest px-3 py-1.5 font-headline text-body-md text-dark-green-ink tabular-nums"
                    />
                  </label>

                  <label className="flex flex-col gap-1 font-label text-label-sm text-light-on-surface-variant">
                    <span>Storage Capacity (kg)</span>
                    <input
                      aria-label={`Storage capacity for ${comm.name}`}
                      type="number"
                      min={0}
                      step={500}
                      value={comm.storage_capacity_kg}
                      onChange={(e) =>
                        handleCommunityFieldChange(
                          comm.id,
                          "storage_capacity_kg",
                          e.target.value
                        )
                      }
                      className="rounded-input border border-light-outline-variant bg-light-surface-container-lowest px-3 py-1.5 font-headline text-body-md text-dark-green-ink tabular-nums"
                    />
                  </label>
                </div>

                {stockExceedsStorage && (
                  <p
                    role="alert"
                    className="font-body text-body-sm font-medium text-light-on-error-container"
                  >
                    Current stock ({formatKg(comm.current_stock_kg, 0)}) exceeds
                    storage capacity ({formatKg(comm.storage_capacity_kg, 0)}).
                  </p>
                )}

                <p className="font-body text-[11px] text-light-on-surface-variant">
                  {comm.operational_source.reference}
                </p>
              </div>
            );
          })}
        </div>
      )}

      {/* Tab 3: Roads Pre-Dispatch Availability & Individual Capacities */}
      {studioTab === "roads" && (
        <div
          role="tabpanel"
          aria-labelledby="param-tab-roads"
          className="grid grid-cols-1 gap-gutter-sm sm:grid-cols-2"
        >
          {draft.roads.map((road) => {
            const pairKey = [road.from_id, road.to_id].sort().join("::");
            const isParallel = (pairCounts.get(pairKey) ?? 1) > 1;
            const fromLabel = nodeNameById.get(road.from_id) ?? road.from_id;
            const toLabel = nodeNameById.get(road.to_id) ?? road.to_id;
            return (
              <div
                key={road.id}
                className={`flex flex-col gap-gutter-xs rounded-panel p-gutter-md ${
                  road.dispatch_open
                    ? "bg-light-surface-container-low"
                    : "bg-light-error-container"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-headline text-headline-sm text-dark-green-ink">
                        {fromLabel} ↔ {toLabel}
                      </span>
                      {isParallel && (
                        <span className="rounded-full bg-pale-lime px-2 py-0.5 font-label text-[10px] font-semibold text-dark-green-ink">
                          Parallel
                        </span>
                      )}
                    </div>
                    <span className="font-mono text-mono-sm text-light-on-surface-variant">
                      {road.id} · {road.distance_km.toFixed(1)} km
                    </span>
                  </div>

                  <button
                    type="button"
                    aria-pressed={road.dispatch_open}
                    aria-label={`Toggle pre-dispatch availability for ${road.id}`}
                    onClick={() => handleRoadToggleOpen(road.id)}
                    className={`wv-transition shrink-0 rounded-full px-3 py-1 font-label text-label-sm ${
                      road.dispatch_open
                        ? "bg-deep-forest text-vibrant-lime"
                        : "bg-light-error text-white"
                    }`}
                  >
                    {road.dispatch_open ? "Open" : "Closed"}
                  </button>
                </div>

                <label className="flex items-center justify-between gap-2 pt-1 font-label text-label-sm text-light-on-surface-variant">
                  <span>Dispatch capacity (kg)</span>
                  <input
                    aria-label={`Dispatch capacity for ${road.id}`}
                    type="number"
                    min={0}
                    step={500}
                    value={road.dispatch_capacity_kg}
                    onChange={(e) =>
                      handleRoadCapacityChange(road.id, e.target.value)
                    }
                    className="w-28 rounded-input border border-light-outline-variant bg-light-surface-container-lowest px-2.5 py-1 text-right font-mono text-mono-sm text-dark-green-ink tabular-nums"
                  />
                </label>

                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <span className="truncate font-body text-[11px] text-light-on-surface-variant">
                    {road.operational_source.reference}
                  </span>
                  <SourceBadge source={road.operational_source} />
                </div>
              </div>
            );
          })}
        </div>
      )}

      <p className="font-body text-body-sm text-light-on-surface-variant">
        Warehouse provenance: {draft.warehouse_operational_source.reference}
      </p>
    </section>
  );
}
