import { Plus, RotateCcw, Trash2 } from "lucide-react";
import type { OptimizationRequest, Scenario } from "@contracts/ts/index";
import { WEIGHT_SUM_TOLERANCE } from "@/services/validation";

const MAX_SCENARIOS = 20;

export interface ScenarioStudioProps {
  draft: OptimizationRequest;
  weightSum: number;
  onUpdateDraft: (
    updater: (prev: OptimizationRequest) => OptimizationRequest
  ) => void;
  onResetToSeed: () => void;
}

function nowUtcIso(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
}

function nextCustomScenarioId(existing: Scenario[]): string {
  const used = new Set(existing.map((s) => s.id));
  let idx = existing.length + 1;
  while (used.has(`SCN_CUSTOM_${idx}`)) {
    idx += 1;
  }
  return `SCN_CUSTOM_${idx}`;
}

export function ScenarioStudio({
  draft,
  weightSum,
  onUpdateDraft,
  onResetToSeed,
}: ScenarioStudioProps) {
  const weightSumValid = Math.abs(weightSum - 1.0) <= WEIGHT_SUM_TOLERANCE;
  const canAddScenario = draft.scenarios.length < MAX_SCENARIOS;
  const canRemoveScenario = draft.scenarios.length > 1;

  function handleAddScenario() {
    if (!canAddScenario) return;
    onUpdateDraft((prev) => {
      const id = nextCustomScenarioId(prev.scenarios);
      const defaultDays = Math.min(20, prev.planning_horizon_days);
      const isolationMap: Record<string, number> = {};
      for (const c of prev.communities) {
        isolationMap[c.id] = defaultDays;
      }
      const newScenario: Scenario = {
        id,
        label: `Custom Scenario ${prev.scenarios.length + 1}`,
        weight: 0.1,
        isolation_days_by_community: isolationMap,
        post_dispatch_closed_road_ids: [],
        source: {
          kind: "operator",
          reference: `Operator-created planning scenario ${id}`,
          as_of: nowUtcIso(),
        },
      };
      return {
        ...prev,
        scenarios: [...prev.scenarios, newScenario],
      };
    });
  }

  function handleRemoveScenario(scenarioId: string) {
    if (!canRemoveScenario) return;
    onUpdateDraft((prev) => {
      if (prev.scenarios.length <= 1) return prev;
      return {
        ...prev,
        scenarios: prev.scenarios.filter((s) => s.id !== scenarioId),
      };
    });
  }

  function handleLabelChange(scenarioIndex: number, label: string) {
    onUpdateDraft((prev) => ({
      ...prev,
      scenarios: prev.scenarios.map((s, idx) =>
        idx === scenarioIndex
          ? {
              ...s,
              label,
              source: {
                kind: "operator" as const,
                reference: `Operator-edited label for ${s.id}`,
                as_of: nowUtcIso(),
              },
            }
          : s
      ),
    }));
  }

  function handleWeightChange(scenarioIndex: number, rawValue: string) {
    const parsed = Number(rawValue);
    if (!Number.isFinite(parsed)) return;
    onUpdateDraft((prev) => ({
      ...prev,
      scenarios: prev.scenarios.map((s, idx) =>
        idx === scenarioIndex
          ? {
              ...s,
              weight: Math.max(0, Math.min(1, parsed)),
              source: {
                kind: "operator" as const,
                reference: `Operator-edited planning weight for ${s.id}`,
                as_of: nowUtcIso(),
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
    onUpdateDraft((prev) => ({
      ...prev,
      scenarios: prev.scenarios.map((s, idx) =>
        idx === scenarioIndex
          ? {
              ...s,
              isolation_days_by_community: {
                ...s.isolation_days_by_community,
                [communityId]: Math.max(0, parsed),
              },
              source: {
                kind: "operator" as const,
                reference: `Operator-edited isolation durations for ${s.id}`,
                as_of: nowUtcIso(),
              },
            }
          : s
      ),
    }));
  }

  function handleTogglePostDispatchClosedRoad(
    scenarioIndex: number,
    roadId: string
  ) {
    onUpdateDraft((prev) => ({
      ...prev,
      scenarios: prev.scenarios.map((s, idx) => {
        if (idx !== scenarioIndex) return s;
        const exists = s.post_dispatch_closed_road_ids.includes(roadId);
        const nextClosed = exists
          ? s.post_dispatch_closed_road_ids.filter((id) => id !== roadId)
          : [...s.post_dispatch_closed_road_ids, roadId];
        return {
          ...s,
          post_dispatch_closed_road_ids: nextClosed,
          source: {
            kind: "operator" as const,
            reference: `Operator-edited contextual post-dispatch road closures for ${s.id}`,
            as_of: nowUtcIso(),
          },
        };
      }),
    }));
  }

  return (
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
            Winter Isolation Scenarios &amp; Planning Weights
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-gutter-xs">
          <span
            role="status"
            className={`rounded-full px-gutter-md py-1.5 font-label text-label-md tabular-nums ${
              weightSumValid
                ? "bg-vibrant-lime text-dark-green-ink"
                : "bg-light-error-container text-light-on-error-container"
            }`}
          >
            Weight Sum: {(weightSum * 100).toFixed(1)}% (
            {weightSumValid ? "Valid" : "Must equal 100%"})
          </span>

          <button
            type="button"
            disabled={!canAddScenario}
            onClick={handleAddScenario}
            className="wv-transition inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-vibrant-lime px-3.5 py-1.5 font-label text-label-sm font-semibold text-dark-green-ink hover:bg-pale-lime disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Plus aria-hidden="true" className="h-3.5 w-3.5" />
            <span>Add Scenario</span>
          </button>

          <button
            type="button"
            onClick={onResetToSeed}
            className="wv-transition inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-white/15 px-3.5 py-1.5 font-label text-label-sm text-white hover:bg-white/25"
          >
            <RotateCcw aria-hidden="true" className="h-3.5 w-3.5" />
            <span>Reset to seed</span>
          </button>
        </div>
      </div>

      {!weightSumValid && (
        <p
          role="alert"
          className="rounded-secondary bg-light-error-container px-gutter-md py-2 font-body text-body-sm text-light-on-error-container"
        >
          Scenario weights currently sum to{" "}
          <strong className="tabular-nums">{weightSum.toFixed(4)}</strong> (
          <strong className="tabular-nums">
            {weightSum > 1
              ? `+${((weightSum - 1) * 100).toFixed(1)}% over`
              : `${((1 - weightSum) * 100).toFixed(1)}% remaining`}
          </strong>
          ) and must equal <strong className="tabular-nums">1.0000</strong>{" "}
          (±1e-8) before optimization. Weights are never normalized silently.
        </p>
      )}

      <div className="grid grid-cols-1 gap-gutter-md lg:grid-cols-3">
        {draft.scenarios.map((scenario, sIdx) => {
          const daysList = draft.communities.map(
            (c) => scenario.isolation_days_by_community[c.id] ?? 0
          );
          const minDays = daysList.length > 0 ? Math.min(...daysList) : 0;
          const maxDays = daysList.length > 0 ? Math.max(...daysList) : 0;
          const hasExceededHorizon = maxDays > draft.planning_horizon_days;
          const barPct = Math.min(
            100,
            (maxDays / Math.max(1, draft.planning_horizon_days)) * 100
          );

          return (
            <div
              key={scenario.id}
              className="flex flex-col gap-gutter-sm rounded-panel bg-white/10 p-gutter-md"
            >
              {/* Scenario Title (Full-Width Top Row) + Weight & Remove Controls */}
              <div className="flex flex-col gap-1.5">
                <input
                  type="text"
                  aria-label={`Scenario label for ${scenario.id}`}
                  value={scenario.label}
                  maxLength={120}
                  onChange={(e) => handleLabelChange(sIdx, e.target.value)}
                  className="w-full rounded-control border border-white/15 bg-white/10 px-2.5 py-1.5 font-body text-body-md font-semibold text-vibrant-lime placeholder:text-pale-lime/60"
                />
                <div className="flex items-center justify-between gap-2">
                  <span className="font-label text-label-sm text-pale-lime">
                    Planning weight
                  </span>
                  <div className="flex items-center gap-1.5">
                    <input
                      aria-label={`Planning weight for ${scenario.label}`}
                      type="number"
                      min={0.01}
                      max={1}
                      step={0.05}
                      value={scenario.weight}
                      onChange={(e) => handleWeightChange(sIdx, e.target.value)}
                      className="w-20 shrink-0 rounded-full border border-white/15 bg-white/20 px-2.5 py-1 text-center font-mono text-mono-sm text-white tabular-nums"
                    />
                    <button
                      type="button"
                      disabled={!canRemoveScenario}
                      aria-label={`Remove scenario ${scenario.label}`}
                      onClick={() => handleRemoveScenario(scenario.id)}
                      className="wv-transition inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10 text-pale-lime hover:bg-light-error hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
                    >
                      <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Weight Range Slider */}
              <input
                type="range"
                min={0.01}
                max={1}
                step={0.01}
                value={scenario.weight}
                aria-label={`Planning weight slider for ${scenario.label}`}
                onChange={(e) => handleWeightChange(sIdx, e.target.value)}
                className="w-full"
              />

              {/* Aggregate Min–Max Community Isolation Range */}
              <div className="flex flex-col gap-1">
                <div className="flex justify-between font-label text-label-sm text-pale-lime tabular-nums">
                  <span>Isolation range (min–max)</span>
                  <span
                    className={
                      hasExceededHorizon ? "font-semibold text-amber-200" : ""
                    }
                  >
                    {minDays}–{maxDays} of {draft.planning_horizon_days}d
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/15">
                  <div
                    className={`h-full rounded-full ${
                      hasExceededHorizon ? "bg-amber-400" : "bg-vibrant-lime"
                    }`}
                    style={{ width: `${barPct}%` }}
                  />
                </div>
              </div>

              {/* Individual Per-Community Isolation Durations */}
              <div className="grid grid-cols-2 gap-1.5 pt-1 text-label-sm">
                {draft.communities.map((c) => {
                  const val = scenario.isolation_days_by_community[c.id] ?? 0;
                  const exceeds = val > draft.planning_horizon_days;
                  const reqKg = Math.round(val * c.daily_demand_kg);
                  return (
                    <label
                      key={c.id}
                      title={`${c.name.split(" (")[0]}: ${val} days × ${c.daily_demand_kg} kg/day = ${reqKg.toLocaleString("en-IN")} kg`}
                      className={`flex items-center justify-between gap-1 rounded-control px-2 py-1 ${
                        exceeds
                          ? "bg-light-error/30 ring-1 ring-amber-300"
                          : "bg-white/10"
                      }`}
                    >
                      <span className="truncate text-pale-lime">
                        {c.name.split(" (")[0]}
                      </span>
                      <span className="inline-flex shrink-0 items-center gap-0.5">
                        <input
                          aria-label={`Isolation days for ${c.name} in ${scenario.label}`}
                          type="number"
                          min={0}
                          max={90}
                          step={1}
                          value={val}
                          onChange={(e) =>
                            handleIsolationDaysChange(sIdx, c.id, e.target.value)
                          }
                          className="w-12 rounded-control border-0 bg-deep-forest/80 px-1.5 py-0.5 text-right font-mono text-mono-sm text-white tabular-nums"
                        />
                        <span
                          aria-hidden="true"
                          className="font-mono text-[10px] text-pale-lime/80"
                        >
                          d
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>

              {/* Contextual Post-Dispatch Closures (Non-Blocking Context Only) */}
              <details className="rounded-control bg-white/5 px-2.5 py-1.5">
                <summary className="cursor-pointer font-label text-label-sm text-pale-lime">
                  Post-dispatch context closures (
                  {scenario.post_dispatch_closed_road_ids.length})
                </summary>
                <p className="mt-1 font-body text-[11px] leading-snug text-pale-lime/80">
                  Context only — never blocks pre-dispatch flow and never
                  computes isolation days.
                </p>
                <div className="mt-2 flex flex-wrap gap-1">
                  {draft.roads.map((road) => {
                    const checked =
                      scenario.post_dispatch_closed_road_ids.includes(road.id);
                    return (
                      <button
                        key={road.id}
                        type="button"
                        aria-pressed={checked}
                        aria-label={`Toggle post-dispatch closure ${road.id} in ${scenario.label}`}
                        onClick={() =>
                          handleTogglePostDispatchClosedRoad(sIdx, road.id)
                        }
                        className={`wv-transition rounded-full px-2 py-0.5 font-mono text-[10px] ${
                          checked
                            ? "bg-amber-300 font-semibold text-dark-green-ink"
                            : "bg-white/10 text-pale-lime hover:bg-white/20"
                        }`}
                      >
                        {road.id.replace(/^RD_/, "")}
                      </button>
                    );
                  })}
                </div>
              </details>

              <div className="flex items-center justify-between pt-0.5 font-mono text-[10px] text-pale-lime/75">
                <span>{scenario.id}</span>
                <span>Source: {scenario.source.kind}</span>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
