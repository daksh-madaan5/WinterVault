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

  const pairCounts = new Map<string, number>();
  for (const r of draft.roads) {
    const key = [r.from_id, r.to_id].sort().join("::");
    pairCounts.set(key, (pairCounts.get(key) ?? 0) + 1);
  }

  const nodeNameById = new Map<string, string>();
  nodeNameById.set(seed.warehouse.id, seed.warehouse.name.split(" (")[0]);
  for (const j of seed.junctions) {
    nodeNameById.set(j.id, j.name.split(" (")[0]);
  }
  for (const c of draft.communities) {
    nodeNameById.set(c.id, c.name.split(" (")[0]);
  }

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
    <section
      aria-label="Physical network and fairness parameters"
      className="flex flex-col rounded-md border border-border bg-surface desktop:col-span-8"
    >
      {/* Tab Header Strip */}
      <div className="flex flex-wrap items-center justify-between gap-sm border-b border-border px-lg">
        <div
          className="flex items-center gap-md overflow-x-auto"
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
                aria-controls={`param-panel-${tab.id}`}
                onClick={() => setStudioTab(tab.id)}
                onKeyDown={(e) =>
                  handleTablistKeyDown(e, STUDIO_TABS, studioTab, setStudioTab)
                }
                className={`wv-tab wv-transition min-h-[48px] shrink-0 whitespace-nowrap px-xs py-sm font-ui text-ui ${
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
        {studioTab === "warehouse" && (
          <div className="py-xs">
            <SourceBadge source={draft.warehouse_operational_source} />
          </div>
        )}
      </div>

      <div className="flex flex-col gap-md p-lg">
        {/* Tab 1: Warehouse Resources, Horizon & Fairness Floor */}
        {studioTab === "warehouse" && (
          <div
            id="param-panel-warehouse"
            role="tabpanel"
            aria-labelledby="param-tab-warehouse"
            className="grid grid-cols-1 gap-md md:grid-cols-2"
          >
            <div className="flex flex-col gap-sm rounded-sm border border-border bg-canvas p-md">
              <label
                htmlFor="input-available-stock"
                className="font-ui text-ui font-semibold text-ink"
              >
                Warehouse Stock (kg)
              </label>
              <div className="flex items-center gap-sm">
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
                  className="min-h-[44px] w-36 rounded-sm border border-border-strong bg-surface px-sm py-xs font-mono text-body-md text-ink tabular-nums sm:text-ui"
                />
                <span className="font-ui text-caption text-muted">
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

            <div className="flex flex-col gap-sm rounded-sm border border-border bg-canvas p-md">
              <label
                htmlFor="input-dispatch-cap"
                className="font-ui text-ui font-semibold text-ink"
              >
                Total Dispatch Capacity (kg)
              </label>
              <div className="flex items-center gap-sm">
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
                  className="min-h-[44px] w-36 rounded-sm border border-border-strong bg-surface px-sm py-xs font-mono text-body-md text-ink tabular-nums sm:text-ui"
                />
                <span className="font-ui text-caption text-muted">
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

            <div className="flex flex-col gap-sm rounded-sm border border-border bg-canvas p-md">
              <label
                htmlFor="input-dispatch-window"
                className="font-ui text-ui font-semibold text-ink"
              >
                Dispatch Window (days)
              </label>
              <div className="flex items-center gap-sm">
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
                  className="min-h-[44px] w-24 rounded-sm border border-border-strong bg-surface px-sm py-xs font-mono text-body-md text-ink tabular-nums sm:text-ui"
                />
                <span className="font-ui text-caption text-muted">
                  days (schema 1–7, descriptive)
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

            <div className="flex flex-col gap-sm rounded-sm border border-border bg-canvas p-md">
              <label
                htmlFor="input-planning-horizon"
                className="font-ui text-ui font-semibold text-ink"
              >
                Planning Horizon (days)
              </label>
              <div className="flex items-center gap-sm">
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
                  className="min-h-[44px] w-24 rounded-sm border border-border-strong bg-surface px-sm py-xs font-mono text-body-md text-ink tabular-nums sm:text-ui"
                />
                <span className="font-ui text-caption text-muted">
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

            <div className="flex flex-col gap-sm rounded-sm border border-action-strong/35 bg-action-soft/40 p-md md:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-sm">
                <div>
                  <label
                    htmlFor="input-min-coverage"
                    className="font-ui text-ui font-semibold text-ink"
                  >
                    Minimum Coverage Fairness Floor (
                    {formatPct(draft.minimum_coverage_target, 0)})
                  </label>
                  <p className="mt-0.5 font-body text-caption text-body">
                    Hard minimum ratio (0 to 1) enforced across every community
                    and modeled scenario with positive demand. Never silently
                    relaxed.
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
                  className="min-h-[44px] w-24 rounded-sm border border-border-strong bg-surface px-sm py-xs font-mono text-body-md font-medium text-deep-teal tabular-nums sm:text-ui"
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
            id="param-panel-communities"
            role="tabpanel"
            aria-labelledby="param-tab-communities"
            className="flex flex-col divide-y divide-border"
          >
            {draft.communities.map((comm) => {
              const stockExceedsStorage =
                comm.current_stock_kg > comm.storage_capacity_kg;
              const headroomKg = Math.max(
                0,
                comm.storage_capacity_kg - comm.current_stock_kg
              );
              const errId = `comm-stock-error-${comm.id}`;
              return (
                <div
                  key={comm.id}
                  className={`flex flex-col gap-sm py-md first:pt-0 last:pb-0 ${
                    stockExceedsStorage
                      ? "rounded-sm border border-error/40 bg-error-soft p-md"
                      : ""
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-xs">
                    <div>
                      <span className="font-ui text-title text-ink">
                        {comm.name.split(" (")[0]}
                      </span>
                      <span className="ml-sm font-mono text-technical text-muted tabular-nums">
                        Census 2011 Pop:{" "}
                        {comm.population.toLocaleString("en-IN")} · Free
                        storage: {formatKg(headroomKg, 0)}
                      </span>
                    </div>
                    <SourceBadge source={comm.operational_source} />
                  </div>

                  <div className="grid grid-cols-1 gap-sm sm:grid-cols-3">
                    <label className="flex flex-col gap-1 font-ui text-caption text-body">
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
                        className="min-h-[44px] rounded-sm border border-border-strong bg-surface px-sm py-xs font-mono text-body-md text-ink tabular-nums sm:text-ui"
                      />
                    </label>

                    <label className="flex flex-col gap-1 font-ui text-caption text-body">
                      <span>Current Local Stock (kg)</span>
                      <input
                        aria-label={`Current stock for ${comm.name}`}
                        type="number"
                        min={0}
                        step={100}
                        value={comm.current_stock_kg}
                        aria-invalid={stockExceedsStorage || undefined}
                        aria-describedby={
                          stockExceedsStorage ? errId : undefined
                        }
                        onChange={(e) =>
                          handleCommunityFieldChange(
                            comm.id,
                            "current_stock_kg",
                            e.target.value
                          )
                        }
                        className={`min-h-[44px] rounded-sm border bg-surface px-sm py-xs font-mono text-body-md text-ink tabular-nums sm:text-ui ${
                          stockExceedsStorage
                            ? "border-error"
                            : "border-border-strong"
                        }`}
                      />
                    </label>

                    <label className="flex flex-col gap-1 font-ui text-caption text-body">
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
                        className="min-h-[44px] rounded-sm border border-border-strong bg-surface px-sm py-xs font-mono text-body-md text-ink tabular-nums sm:text-ui"
                      />
                    </label>
                  </div>

                  {stockExceedsStorage && (
                    <p
                      id={errId}
                      role="alert"
                      className="font-ui text-caption font-medium text-error"
                    >
                      Current stock ({formatKg(comm.current_stock_kg, 0)})
                      exceeds storage capacity (
                      {formatKg(comm.storage_capacity_kg, 0)}).
                    </p>
                  )}

                  <p className="font-mono text-technical text-muted">
                    {comm.operational_source.reference}
                  </p>
                </div>
              );
            })}
          </div>
        )}

        {/* Tab 3: Roads Pre-Dispatch Availability & Capacities */}
        {studioTab === "roads" && (
          <div
            id="param-panel-roads"
            role="tabpanel"
            aria-labelledby="param-tab-roads"
            className="flex flex-col gap-sm"
          >
            <p className="rounded-sm border border-border bg-surface-soft px-sm py-xs font-body text-caption text-body">
              <strong className="text-ink">Pre-dispatch phase only:</strong>{" "}
              Closing a road or setting capacity to{" "}
              <span className="font-mono">0 kg</span> physically blocks
              pre-closure shipments and affects community reachability.
            </p>
            <div className="grid grid-cols-1 gap-sm sm:grid-cols-2">
              {draft.roads.map((road) => {
                const pairKey = [road.from_id, road.to_id].sort().join("::");
                const isParallel = (pairCounts.get(pairKey) ?? 1) > 1;
                const fromLabel =
                  nodeNameById.get(road.from_id) ?? road.from_id;
                const toLabel = nodeNameById.get(road.to_id) ?? road.to_id;
                const isBlocked =
                  !road.dispatch_open || road.dispatch_capacity_kg <= 0;
                return (
                  <div
                    key={road.id}
                    className={`flex flex-col gap-xs rounded-sm border p-md ${
                      isBlocked
                        ? "border-error/45 bg-error-soft/65"
                        : "border-border bg-canvas"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-xs">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-ui text-ui font-semibold text-ink">
                            {fromLabel} ↔ {toLabel}
                          </span>
                          {isParallel && (
                            <span className="rounded-xs border border-action-strong/35 bg-action-soft px-1.5 py-0.5 font-mono text-technical text-deep-teal">
                              Parallel
                            </span>
                          )}
                        </div>
                        <span className="font-mono text-technical text-muted">
                          {road.id} · {road.distance_km.toFixed(1)} km
                        </span>
                      </div>

                      <button
                        type="button"
                        aria-pressed={road.dispatch_open}
                        aria-label={`Toggle pre-dispatch availability for ${road.id}`}
                        onClick={() => handleRoadToggleOpen(road.id)}
                        className={`wv-transition min-h-[38px] shrink-0 rounded-sm border px-sm py-1 font-ui text-caption font-semibold ${
                          road.dispatch_open
                            ? "border-deep-teal bg-deep-teal text-on-rail hover:opacity-90"
                            : "border-error bg-error text-on-rail hover:opacity-90"
                        }`}
                      >
                        {road.dispatch_open ? "Open" : "Closed"}
                      </button>
                    </div>

                    <label className="flex items-center justify-between gap-xs pt-xxs font-ui text-caption text-body">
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
                        className="min-h-[40px] w-28 rounded-sm border border-border-strong bg-surface px-sm py-1 text-right font-mono text-body-md text-ink tabular-nums sm:text-ui"
                      />
                    </label>

                    <div className="flex items-center justify-between gap-xs pt-xxs">
                      <span
                        className="truncate font-mono text-technical text-muted"
                        title={road.operational_source.reference}
                      >
                        {road.operational_source.reference}
                      </span>
                      <SourceBadge source={road.operational_source} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <p className="border-t border-border pt-sm font-mono text-technical text-muted">
          Warehouse provenance: {draft.warehouse_operational_source.reference}
        </p>
      </div>
    </section>
  );
}
