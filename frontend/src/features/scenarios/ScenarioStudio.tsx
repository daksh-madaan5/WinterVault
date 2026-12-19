import { Plus, Trash2 } from "lucide-react";
import type { OptimizationRequest, Scenario } from "@contracts/ts/index";
import { WEIGHT_SUM_TOLERANCE } from "@/services/validation";

const MAX_SCENARIOS = 20;

const SCENARIO_ACCENT_BARS = [
  { bar: "bg-lavender", label: "Series A" },
  { bar: "bg-peach", label: "Series B" },
  { bar: "bg-ochre", label: "Series C" },
];

export interface ScenarioStudioProps {
  draft: OptimizationRequest;
  weightSum: number;
  selectedScenarioId: string | null;
  onSelectScenario: (scenarioId: string) => void;
  onUpdateDraft: (
    updater: (prev: OptimizationRequest) => OptimizationRequest
  ) => void;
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
  selectedScenarioId,
  onSelectScenario,
  onUpdateDraft,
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
    <section
      aria-label="Winter isolation scenarios and planning weights"
      className="flex flex-col gap-md rounded-md border border-border bg-surface p-lg"
    >
      <div className="flex flex-wrap items-start justify-between gap-md border-b border-border pb-md">
        <div className="max-w-[68ch]">
          <h2 className="font-ui text-section text-ink">
            Winter Isolation Scenarios &amp; Planning Weights
          </h2>
          <p className="mt-1 font-editorial text-editorial text-body">
            Weights express operator planning priorities rather than calibrated
            probabilities. Post-dispatch road closures are contextual labels and
            never calculate isolation days.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-xs">
          <span
            role="status"
            className={`rounded-xs border px-sm py-1.5 font-mono text-technical font-medium tabular-nums ${
              weightSumValid
                ? "border-success/35 bg-success-soft text-success"
                : "border-error/35 bg-error-soft text-error"
            }`}
          >
            Weight Sum: {(weightSum * 100).toFixed(1)}% (
            {weightSumValid ? "Valid" : "Must equal 100%"})
          </span>

          <button
            type="button"
            disabled={!canAddScenario}
            onClick={handleAddScenario}
            className="wv-transition inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-border-strong bg-surface px-sm py-1.5 font-ui text-ui font-medium text-ink hover:bg-surface-soft disabled:cursor-not-allowed disabled:bg-disabled disabled:text-on-disabled"
          >
            <Plus aria-hidden="true" className="h-4 w-4" />
            <span>Add Scenario</span>
          </button>
        </div>
      </div>

      {!weightSumValid && (
        <p
          role="alert"
          className="rounded-sm border border-error/35 border-l-[3px] border-l-error bg-error-soft px-md py-sm font-body text-ui text-error"
        >
          Scenario weights currently sum to{" "}
          <strong className="font-mono tabular-nums">
            {weightSum.toFixed(4)}
          </strong>{" "}
          (
          <strong className="font-mono tabular-nums">
            {weightSum > 1
              ? `+${((weightSum - 1) * 100).toFixed(1)}% over`
              : `${((1 - weightSum) * 100).toFixed(1)}% remaining`}
          </strong>
          ) and must equal{" "}
          <strong className="font-mono tabular-nums">1.0000</strong> (±1e-8)
          before optimization. Weights are never normalized silently.
        </p>
      )}

      <div className="grid grid-cols-1 gap-md desktop:grid-cols-3">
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
          const accent = SCENARIO_ACCENT_BARS[sIdx] ?? {
            bar: "bg-border-strong",
            label: `Series ${sIdx + 1}`,
          };
          const isFocused = selectedScenarioId === scenario.id;

          return (
            <article
              key={scenario.id}
              onClick={() => onSelectScenario(scenario.id)}
              className={`flex flex-col overflow-hidden rounded-md border bg-canvas ${
                isFocused ? "border-ink" : "border-border"
              }`}
            >
              {/* Restrained Clay Categorical Top Identifier Bar (Never Risk Severity) */}
              <div className={`h-1.5 w-full ${accent.bar}`} />

              <div className="flex flex-1 flex-col gap-sm p-md">
                {/* Title Row */}
                <div className="flex flex-col gap-xs">
                  <div className="flex items-center justify-between gap-xs">
                    <span className="font-mono text-technical text-muted">
                      {accent.label} · {scenario.id}
                    </span>
                    <button
                      type="button"
                      disabled={!canRemoveScenario}
                      aria-label={`Remove scenario ${scenario.label}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleRemoveScenario(scenario.id);
                      }}
                      className="wv-transition inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-sm border border-border-strong/60 bg-surface text-body hover:border-error hover:bg-error-soft hover:text-error disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Trash2 aria-hidden="true" className="h-4 w-4" />
                    </button>
                  </div>

                  <input
                    type="text"
                    aria-label={`Scenario label for ${scenario.id}`}
                    value={scenario.label}
                    maxLength={120}
                    onChange={(e) => handleLabelChange(sIdx, e.target.value)}
                    className="min-h-[44px] w-full rounded-sm border border-border-strong bg-surface px-sm py-xs font-ui text-body-md font-semibold text-ink sm:text-ui"
                  />

                  <div className="flex items-center justify-between gap-sm pt-xxs">
                    <span className="font-ui text-caption text-muted">
                      Planning weight
                    </span>
                    <input
                      aria-label={`Planning weight for ${scenario.label}`}
                      type="number"
                      min={0.01}
                      max={1}
                      step={0.05}
                      value={scenario.weight}
                      onChange={(e) => handleWeightChange(sIdx, e.target.value)}
                      className="min-h-[40px] w-24 shrink-0 rounded-sm border border-border-strong bg-surface px-sm py-1 text-right font-mono text-body-md text-ink tabular-nums sm:text-ui"
                    />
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

                {/* Isolation Range Bar */}
                <div className="flex flex-col gap-1 border-t border-border pt-sm">
                  <div className="flex justify-between font-mono text-technical text-muted tabular-nums">
                    <span>Isolation range</span>
                    <span
                      className={
                        hasExceededHorizon ? "font-semibold text-error" : "text-ink"
                      }
                    >
                      {minDays}–{maxDays} of {draft.planning_horizon_days}d
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-xs bg-border/60">
                    <div
                      className={`h-full ${
                        hasExceededHorizon ? "bg-error" : "bg-deep-teal"
                      }`}
                      style={{ width: `${barPct}%` }}
                    />
                  </div>
                </div>

                {/* Per-Community Isolation Durations */}
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {draft.communities.map((c) => {
                    const val = scenario.isolation_days_by_community[c.id] ?? 0;
                    const exceeds = val > draft.planning_horizon_days;
                    const reqKg = Math.round(val * c.daily_demand_kg);
                    return (
                      <label
                        key={c.id}
                        title={`${c.name.split(" (")[0]}: ${val} days × ${c.daily_demand_kg} kg/day = ${reqKg.toLocaleString("en-IN")} kg`}
                        className={`flex min-h-[40px] items-center justify-between gap-xs rounded-sm border px-xs py-1 ${
                          exceeds
                            ? "border-error bg-error-soft text-error"
                            : "border-border bg-surface text-ink"
                        }`}
                      >
                        <span className="truncate font-ui text-caption">
                          {c.name.split(" (")[0]}
                        </span>
                        <span className="inline-flex shrink-0 items-center gap-1">
                          <input
                            aria-label={`Isolation days for ${c.name} in ${scenario.label}`}
                            type="number"
                            min={0}
                            max={90}
                            step={1}
                            value={val}
                            aria-invalid={exceeds || undefined}
                            onChange={(e) =>
                              handleIsolationDaysChange(
                                sIdx,
                                c.id,
                                e.target.value
                              )
                            }
                            className="w-14 rounded-xs border border-border-strong bg-canvas px-1.5 py-0.5 text-right font-mono text-ui text-ink tabular-nums"
                          />
                          <span
                            aria-hidden="true"
                            className="font-mono text-technical text-muted"
                          >
                            d
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>

                {/* Contextual Post-Dispatch Closures (Non-Blocking Context Only) */}
                <details className="mt-auto rounded-sm border border-border bg-surface px-sm py-xs">
                  <summary className="cursor-pointer font-ui text-caption font-medium text-ink">
                    Post-dispatch context closures (
                    {scenario.post_dispatch_closed_road_ids.length})
                  </summary>
                  <p className="mt-1 font-body text-caption text-muted">
                    Context only — never blocks pre-dispatch flow and never
                    computes isolation days.
                  </p>
                  <div className="mt-xs flex flex-wrap gap-1.5">
                    {draft.roads.map((road) => {
                      const checked =
                        scenario.post_dispatch_closed_road_ids.includes(road.id);
                      return (
                        <button
                          key={road.id}
                          type="button"
                          aria-pressed={checked}
                          aria-label={`Toggle post-dispatch closure ${road.id} in ${scenario.label}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleTogglePostDispatchClosedRoad(sIdx, road.id);
                          }}
                          className={`wv-transition min-h-[28px] rounded-xs border px-xs py-0.5 font-mono text-technical ${
                            checked
                              ? "border-warning bg-warning-soft font-medium text-warning"
                              : "border-border bg-surface-soft text-body hover:border-border-strong"
                          }`}
                        >
                          {road.id.replace(/^RD_/, "")}
                        </button>
                      );
                    })}
                  </div>
                </details>

                <div className="flex items-center justify-between pt-xxs font-mono text-technical text-muted">
                  <span>Source: {scenario.source.kind}</span>
                  <span>{Math.round(scenario.weight * 100)}%</span>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
