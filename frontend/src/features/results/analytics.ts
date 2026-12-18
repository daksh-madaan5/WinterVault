/**
 * Pure analytical data derivations for Optimize, Compare, and Supply Plan (WP09).
 *
 * Strict honesty & contract invariants:
 * - Derives presentation series strictly from backend-returned OptimizationResult
 *   and its exact paired lastSolvedRequest snapshot.
 * - Never executes substitute optimization or modifies returned solver metrics.
 * - Never divides by zero when computing relative shortage deltas.
 * - Uses unrounded coverage ratios with contract 1e-8 tolerance for fairness-floor
 *   classification (never rounded display percentages).
 * - Never turns missing scenario outcomes into 0 kg unmet demand.
 * - Uses a schema-forbidden aggregate sentinel ("::aggregate::") that cannot
 *   collide with any valid scenario ID matching ^[A-Za-z0-9_-]{1,64}$.
 */

import type {
  OptimizationRequest,
  OptimizationResult,
  Plan,
} from "@contracts/ts/index";
import { formatKg, formatPct } from "@/app/state/workspaceUtils";

export type StrategyKey = Plan["strategy"];

/**
 * Guaranteed non-colliding aggregate selection sentinel.
 * Schema scenario IDs match ^[A-Za-z0-9_-]{1,64}$, so colons are impossible
 * in any valid scenario ID.
 */
export const AGGREGATE_SCENARIO_KEY = "::aggregate::" as const;

export type ScenarioSelectionKey = typeof AGGREGATE_SCENARIO_KEY | (string & {});

export type FairnessFloorStatus = "pass" | "below" | "na";

export interface StrategyVisualMeta {
  key: StrategyKey;
  label: string;
  shortLabel: string;
  /** Accessible Soft Alpine series color (non-danger for baselines). */
  color: string;
  /** Subtle tint fill for secondary accents/chips. */
  softTint: string;
  description: string;
}

export const STRATEGY_META: Record<StrategyKey, StrategyVisualMeta> = {
  optimized: {
    key: "optimized",
    label: "WinterVault Optimized",
    shortLabel: "Optimized",
    color: "#123524",
    softTint: "#E3F2DB",
    description:
      "Deterministic 3-stage lexicographic HiGHS LP respecting all network capacities and hard fairness floor.",
  },
  operator: {
    key: "operator",
    label: "Operator Baseline",
    shortLabel: "Operator",
    color: "#2E7D52",
    softTint: "#E6F4EC",
    description:
      "Optional manual allocation supplied by the district officer and verified through the backend evaluator.",
  },
  population: {
    key: "population",
    label: "Population Proportional",
    shortLabel: "Population",
    color: "#436B85",
    softTint: "#E8F0F5",
    description:
      "Water-filling heuristic allocating budget proportionally to Census 2011 population within physical caps.",
  },
  equal: {
    key: "equal",
    label: "Equal Share",
    shortLabel: "Equal",
    color: "#6B8072",
    softTint: "#ECF1ED",
    description:
      "Water-filling heuristic splitting effective dispatch budget equally across communities within physical caps.",
  },
  gap: {
    key: "gap",
    label: "Demand-Gap Heuristic",
    shortLabel: "Demand-Gap",
    color: "#7C6487",
    softTint: "#F1ECF4",
    description:
      "Water-filling heuristic targeting weighted demand gaps without enforcing the hard minimum coverage floor.",
  },
};

export const COVERAGE_RATIO_TOLERANCE = 1e-8;

/**
 * ADR 012 lexicographic kg tolerance:
 *   eps_lex(Z*) = max(1e-7, min(1e-2, 1e-9 * |Z*|)) kg.
 */
export function computeLexicographicToleranceKg(referenceKg: number): number {
  if (!Number.isFinite(referenceKg)) {
    return 1e-7;
  }
  return Math.max(1e-7, Math.min(1e-2, 1e-9 * Math.abs(referenceKg)));
}

/**
 * Symmetric ADR 012 tie tolerance (kg) when comparing two solver/evaluator
 * weighted unmet objectives so Stage 2/3 HiGHS epsilon drift (e.g. ~8.3e-6 kg
 * at 8,299.25 kg) is classified honestly as a tie rather than a fake "-0 kg" win.
 */
export function computeWeightedUnmetTieToleranceKg(
  aKg: number,
  bKg: number
): number {
  return (
    computeLexicographicToleranceKg(aKg) + computeLexicographicToleranceKg(bKg)
  );
}

export function classifyFairnessFloor(
  coverageRatio: number | null,
  targetAlpha: number
): FairnessFloorStatus {
  if (coverageRatio === null) {
    return "na";
  }
  return coverageRatio + COVERAGE_RATIO_TOLERANCE >= targetAlpha
    ? "pass"
    : "below";
}

/**
 * Ensures the active scenario selection key is valid for the currently
 * displayed solved snapshot; resets invalid/stale IDs to AGGREGATE_SCENARIO_KEY.
 */
export function resolveValidScenarioSelection(
  selectedKey: string,
  solvedRequest: OptimizationRequest,
  plan?: Plan | null
): ScenarioSelectionKey {
  if (selectedKey === AGGREGATE_SCENARIO_KEY) {
    return AGGREGATE_SCENARIO_KEY;
  }
  const inRequest = solvedRequest.scenarios.some((s) => s.id === selectedKey);
  if (!inRequest) {
    return AGGREGATE_SCENARIO_KEY;
  }
  if (plan && !plan.outcomes.some((o) => o.scenario_id === selectedKey)) {
    return AGGREGATE_SCENARIO_KEY;
  }
  return selectedKey;
}

export type StrategyComparisonOutcome =
  | "reference"
  | "optimized_better"
  | "tied"
  | "baseline_better";

export interface StrategyComparisonRow {
  strategy: StrategyKey;
  label: string;
  shortLabel: string;
  color: string;
  plan: Plan;
  weightedUnmetKg: number;
  worstUnmetKg: number;
  minCoverageRatio: number | null;
  minCoveragePct: number | null;
  floorStatus: FairnessFloorStatus;
  /** Convenience boolean true when floorStatus === "pass". */
  meetsFairnessFloor: boolean;
  totalAllocatedKg: number;
  unusedDispatchCapKg: number;
  remainingDepotStockKg: number;
  /** Positive means baseline has MORE weighted unmet demand than Optimized. */
  deltaWeightedUnmetKg: number;
  /** Positive means baseline has MORE worst-scenario unmet demand than Optimized. */
  deltaWorstUnmetKg: number;
  /**
   * Percentage reduction achieved by Optimized relative to this baseline's
   * weighted unmet demand. Strictly null when baseline weighted unmet is 0
   * (zero-denominator protection) or for the optimized reference row.
   */
  relativeWeightedReductionPct: number | null;
  comparisonOutcome: StrategyComparisonOutcome;
}

export interface ScenarioShortagePoint {
  scenarioId: string;
  label: string;
  shortLabel: string;
  weight: number;
  weightPct: number;
  totalUnmetKg: number;
  totalRequirementKg: number;
  weightedContributionKg: number;
  minCoverageRatio: number | null;
  minCoveragePct: number | null;
  communities: Array<{
    communityId: string;
    name: string;
    requirementKg: number;
    unmetKg: number;
    coverageRatio: number | null;
    coveragePct: number | null;
  }>;
}

export interface CommunityCoveragePoint {
  communityId: string;
  name: string;
  allocatedKg: number;
  currentStockKg: number;
  storageCapacityKg: number;
  storageUsedPct: number;
  /** Null if the requested scenario outcome is absent from the plan. */
  requirementKg: number | null;
  /** Null if the requested scenario outcome is absent from the plan. */
  unmetKg: number | null;
  weightedUnmetKg: number | null;
  worstUnmetKg: number | null;
  /** Unrounded ratio from backend outcome (null for zero-demand or missing outcome). */
  coverageRatio: number | null;
  /** Display percentage derived from coverageRatio (null when N/A). */
  coveragePct: number | null;
  floorStatus: FairnessFloorStatus;
  meetsFloor: boolean;
}

export interface CommunityStrategyCell {
  /** Display value (percentage 0-100 for coverage, kg for unmet; null when N/A or missing). */
  value: number | null;
  /** Exact unrounded coverage ratio when metric === "coverage" (null when zero demand or missing). */
  rawCoverageRatio: number | null;
  /** Exact fairness floor classification computed from unrounded rawCoverageRatio. */
  floorStatus: FairnessFloorStatus;
}

export interface CommunityStrategyChartRow {
  communityId: string;
  name: string;
  /** Dynamic strategy values keyed by StrategyKey (for Recharts plotting). */
  values: Partial<Record<StrategyKey, number | null>>;
  /** Rich per-strategy cell metadata preserving unrounded ratio & floor status. */
  cells: Partial<Record<StrategyKey, CommunityStrategyCell>>;
}

export interface CorridorUtilizationRow {
  roadId: string;
  fromId: string;
  toId: string;
  fromName: string;
  toName: string;
  quantityKg: number;
  capacityKg: number | null;
  utilizationPct: number | null;
  /** True when corridor flow reaches >= 99.5% of dispatch capacity. */
  isAtCapacity: boolean;
  /** True when corridor flow is high (85% to <99.5% of dispatch capacity). */
  isNearCapacity: boolean;
  isParallel: boolean;
}

/**
 * Computes a clean, human-readable upper bound for zero-based Recharts axes
 * (e.g. 288 -> 300, 1076 -> 1200, 2689 -> 3000) so tick grids stay legible.
 */
export function niceAxisMax(maxValue: number): number {
  if (!Number.isFinite(maxValue) || maxValue <= 0) {
    return 10;
  }
  const padded = maxValue * 1.12;
  const magnitude = Math.pow(10, Math.floor(Math.log10(padded)));
  const normalized = padded / magnitude;
  let niceNormalized: number;
  if (normalized <= 1.2) niceNormalized = 1.2;
  else if (normalized <= 1.5) niceNormalized = 1.5;
  else if (normalized <= 2) niceNormalized = 2;
  else if (normalized <= 2.5) niceNormalized = 2.5;
  else if (normalized <= 3) niceNormalized = 3;
  else if (normalized <= 4) niceNormalized = 4;
  else if (normalized <= 5) niceNormalized = 5;
  else if (normalized <= 6) niceNormalized = 6;
  else if (normalized <= 8) niceNormalized = 8;
  else niceNormalized = 10;
  return Math.ceil(niceNormalized * magnitude);
}

export interface ResourceBudgetBreakdown {
  availableStockKg: number;
  dispatchCapacityKg: number;
  effectiveDispatchBudgetKg: number;
  totalAllocatedKg: number;
  /** Unused portion of effective dispatch budget: min(stock, dispatch_cap) - allocated. */
  unusedDispatchCapKg: number;
  /** Portion of available depot stock above effective dispatch budget: stock - min(stock, dispatch_cap). */
  dispatchCappedReserveKg: number;
  /** Total remaining depot stock: stock - allocated (= unusedDispatchCapKg + dispatchCappedReserveKg). */
  remainingDepotStockKg: number;
  /** Mutually exclusive stacked-bar shares of availableStockKg (all 0 when availableStockKg <= 0). */
  deliveredStockPct: number;
  unusedBudgetStockPct: number;
  aboveBudgetStockPct: number;
}

export function computeResourceBudgetBreakdown(
  plan: Plan,
  solvedRequest: OptimizationRequest
): ResourceBudgetBreakdown {
  const totalAllocatedKg = plan.allocations.reduce(
    (sum, a) => sum + a.quantity_kg,
    0
  );
  const availableStockKg = solvedRequest.available_stock_kg;
  const dispatchCapacityKg = solvedRequest.dispatch_capacity_kg;
  const effectiveDispatchBudgetKg = Math.min(
    availableStockKg,
    dispatchCapacityKg
  );
  const unusedDispatchCapKg = Math.max(
    0,
    effectiveDispatchBudgetKg - totalAllocatedKg
  );
  const dispatchCappedReserveKg = Math.max(
    0,
    availableStockKg - effectiveDispatchBudgetKg
  );
  const remainingDepotStockKg = Math.max(0, availableStockKg - totalAllocatedKg);

  // Zero-stock safety: when availableStockKg <= 0, all bar segments MUST be 0%
  const deliveredStockPct =
    availableStockKg > 0
      ? Math.min(100, (totalAllocatedKg / availableStockKg) * 100)
      : 0;
  const unusedBudgetStockPct =
    availableStockKg > 0
      ? Math.min(100 - deliveredStockPct, (unusedDispatchCapKg / availableStockKg) * 100)
      : 0;
  const aboveBudgetStockPct =
    availableStockKg > 0
      ? Math.max(
          0,
          Math.min(
            100 - deliveredStockPct - unusedBudgetStockPct,
            (dispatchCappedReserveKg / availableStockKg) * 100
          )
        )
      : 0;

  return {
    availableStockKg,
    dispatchCapacityKg,
    effectiveDispatchBudgetKg,
    totalAllocatedKg,
    unusedDispatchCapKg,
    dispatchCappedReserveKg,
    remainingDepotStockKg,
    deliveredStockPct,
    unusedBudgetStockPct,
    aboveBudgetStockPct,
  };
}

export function buildStrategyComparisonRows(
  result: OptimizationResult,
  solvedRequest: OptimizationRequest
): StrategyComparisonRow[] {
  if (result.status !== "optimal" || !result.plan) {
    return [];
  }

  const optimizedPlan = result.plan;
  const allPlans: Plan[] = [optimizedPlan, ...result.baselines];
  const targetAlpha = solvedRequest.minimum_coverage_target;
  const effectiveBudget = Math.min(
    solvedRequest.available_stock_kg,
    solvedRequest.dispatch_capacity_kg
  );

  return allPlans.map((plan) => {
    const meta = STRATEGY_META[plan.strategy];
    const totalAllocatedKg = plan.allocations.reduce(
      (sum, a) => sum + a.quantity_kg,
      0
    );
    const unusedDispatchCapKg = Math.max(0, effectiveBudget - totalAllocatedKg);
    const remainingDepotStockKg = Math.max(
      0,
      solvedRequest.available_stock_kg - totalAllocatedKg
    );
    const floorStatus = classifyFairnessFloor(
      plan.minimum_coverage_ratio,
      targetAlpha
    );
    const meetsFairnessFloor = floorStatus === "pass";

    const deltaWeightedUnmetKg =
      plan.weighted_unmet_kg - optimizedPlan.weighted_unmet_kg;
    const deltaWorstUnmetKg =
      plan.worst_unmet_kg - optimizedPlan.worst_unmet_kg;
    const unmetTieToleranceKg = computeWeightedUnmetTieToleranceKg(
      optimizedPlan.weighted_unmet_kg,
      plan.weighted_unmet_kg
    );

    let comparisonOutcome: StrategyComparisonOutcome = "reference";
    let relativeWeightedReductionPct: number | null = null;

    if (plan.strategy !== "optimized") {
      if (Math.abs(deltaWeightedUnmetKg) <= unmetTieToleranceKg) {
        comparisonOutcome = "tied";
      } else if (deltaWeightedUnmetKg > unmetTieToleranceKg) {
        comparisonOutcome = "optimized_better";
      } else {
        comparisonOutcome = "baseline_better";
      }

      // Zero-denominator protection: NEVER divide by 0
      if (
        comparisonOutcome !== "tied" &&
        plan.weighted_unmet_kg > computeLexicographicToleranceKg(0)
      ) {
        relativeWeightedReductionPct =
          ((plan.weighted_unmet_kg - optimizedPlan.weighted_unmet_kg) /
            plan.weighted_unmet_kg) *
          100;
      } else if (
        comparisonOutcome === "tied" &&
        plan.weighted_unmet_kg > computeLexicographicToleranceKg(0)
      ) {
        relativeWeightedReductionPct = 0;
      }
    }

    return {
      strategy: plan.strategy,
      label: meta.label,
      shortLabel: meta.shortLabel,
      color: meta.color,
      plan,
      weightedUnmetKg: plan.weighted_unmet_kg,
      worstUnmetKg: plan.worst_unmet_kg,
      minCoverageRatio: plan.minimum_coverage_ratio,
      minCoveragePct:
        plan.minimum_coverage_ratio !== null
          ? Number((plan.minimum_coverage_ratio * 100).toFixed(1))
          : null,
      floorStatus,
      meetsFairnessFloor,
      totalAllocatedKg,
      unusedDispatchCapKg,
      remainingDepotStockKg,
      deltaWeightedUnmetKg,
      deltaWorstUnmetKg,
      relativeWeightedReductionPct,
      comparisonOutcome,
    };
  });
}

export function buildHonestComparisonNarrative(
  rows: StrategyComparisonRow[],
  targetAlpha: number
): { headline: string; detail: string } {
  const opt = rows.find((r) => r.strategy === "optimized");
  if (!opt) {
    return {
      headline: "No verified optimization result available.",
      detail: "Run deterministic optimization to compare strategies.",
    };
  }

  const baselines = rows.filter((r) => r.strategy !== "optimized");
  if (baselines.length === 0) {
    return {
      headline: `Optimized plan holds weighted unmet demand to ${formatKg(opt.weightedUnmetKg)} with ${formatPct(opt.minCoverageRatio)} minimum coverage.`,
      detail: "No baseline comparison strategies were returned for this run.",
    };
  }

  const allTiedUnmet = baselines.every(
    (b) => b.comparisonOutcome === "tied"
  );
  const allTiedCoverage = baselines.every(
    (b) =>
      (b.minCoverageRatio === null && opt.minCoverageRatio === null) ||
      (b.minCoverageRatio !== null &&
        opt.minCoverageRatio !== null &&
        Math.abs(b.minCoverageRatio - opt.minCoverageRatio) <=
          COVERAGE_RATIO_TOLERANCE)
  );

  if (
    opt.weightedUnmetKg <= computeLexicographicToleranceKg(0) &&
    allTiedUnmet
  ) {
    return {
      headline: `All evaluated strategies achieve 0 kg weighted unmet demand under the submitted assumptions.`,
      detail: `Returned outcomes show zero remaining shortage across all modeled scenarios for every evaluated strategy.`,
    };
  }

  if (allTiedUnmet && allTiedCoverage) {
    return {
      headline: `All ${rows.length} evaluated strategies tie at ${formatKg(opt.weightedUnmetKg)} weighted unmet demand and ${formatPct(opt.minCoverageRatio)} minimum coverage.`,
      detail: `Returned metrics show identical weighted unmet demand and minimum community coverage across all ${rows.length} strategies under the submitted assumptions.`,
    };
  }

  const anyBaselineLowerUnmet = baselines.find(
    (b) => b.comparisonOutcome === "baseline_better"
  );
  if (anyBaselineLowerUnmet) {
    const violatedFloor = anyBaselineLowerUnmet.floorStatus === "below";
    return {
      headline: `Optimized plan achieves ${formatKg(opt.weightedUnmetKg)} weighted unmet demand while strictly enforcing the ${formatPct(targetAlpha, 0)} fairness floor.`,
      detail: violatedFloor
        ? `${anyBaselineLowerUnmet.label} records lower weighted unmet (${formatKg(anyBaselineLowerUnmet.weightedUnmetKg)}) because baseline heuristics do not enforce the hard ${formatPct(targetAlpha, 0)} floor (its minimum coverage is ${formatPct(anyBaselineLowerUnmet.minCoverageRatio)}).`
        : `${anyBaselineLowerUnmet.label} achieves ${formatKg(anyBaselineLowerUnmet.weightedUnmetKg)} weighted unmet; inspect scenario-level and coverage outcomes below.`,
    };
  }

  const strictlyWorseUnmet = baselines.filter(
    (b) => b.comparisonOutcome === "optimized_better"
  );
  const tiedUnmetLowerCov = baselines.filter(
    (b) =>
      b.comparisonOutcome === "tied" &&
      b.minCoverageRatio !== null &&
      opt.minCoverageRatio !== null &&
      b.minCoverageRatio + COVERAGE_RATIO_TOLERANCE < opt.minCoverageRatio
  );
  const tiedUnmetHigherOrEqualCov = baselines.filter(
    (b) =>
      b.comparisonOutcome === "tied" &&
      (b.minCoverageRatio === null ||
        opt.minCoverageRatio === null ||
        b.minCoverageRatio + COVERAGE_RATIO_TOLERANCE >= opt.minCoverageRatio)
  );
  const belowFloorCount = baselines.filter(
    (b) => b.floorStatus === "below"
  ).length;

  const detailParts: string[] = [];
  if (strictlyWorseUnmet.length > 0) {
    const worst = strictlyWorseUnmet.reduce((acc, b) =>
      b.weightedUnmetKg > acc.weightedUnmetKg ? b : acc
    );
    const savedKg = worst.weightedUnmetKg - opt.weightedUnmetKg;
    detailParts.push(
      `Reduces weighted unmet demand by up to ${formatKg(savedKg)} versus ${worst.label}.`
    );
  }
  if (tiedUnmetLowerCov.length > 0) {
    const tiedNames = tiedUnmetLowerCov.map((b) => b.shortLabel).join(" & ");
    const lowestTiedCov = Math.min(
      ...tiedUnmetLowerCov.map((b) => b.minCoverageRatio ?? 1)
    );
    detailParts.push(
      `Ties ${tiedNames} on weighted unmet (${formatKg(opt.weightedUnmetKg)}) while achieving higher minimum community coverage (${formatPct(opt.minCoverageRatio)} vs ${formatPct(lowestTiedCov)}).`
    );
  }
  if (tiedUnmetHigherOrEqualCov.length > 0) {
    const tiedSummaries = tiedUnmetHigherOrEqualCov.map(
      (b) => `${b.shortLabel} (${formatPct(b.minCoverageRatio)} min coverage)`
    );
    detailParts.push(
      `Ties ${tiedSummaries.join(" & ")} on weighted unmet (${formatKg(opt.weightedUnmetKg)} within solver tolerance).`
    );
  }
  if (belowFloorCount > 0) {
    detailParts.push(
      `${belowFloorCount} baseline ${belowFloorCount === 1 ? "strategy falls" : "strategies fall"} below the hard ${formatPct(targetAlpha, 0)} fairness floor.`
    );
  }

  return {
    headline: `Optimized plan holds weighted unmet demand to ${formatKg(opt.weightedUnmetKg)} with ${formatPct(opt.minCoverageRatio)} minimum community coverage.`,
    detail:
      detailParts.join(" ") ||
      `All baselines evaluated under identical warehouse stock, dispatch budget, and corridor constraints.`,
  };
}

export function buildScenarioShortageSeries(
  plan: Plan,
  solvedRequest: OptimizationRequest
): ScenarioShortagePoint[] {
  const scenarioMap = new Map(solvedRequest.scenarios.map((s) => [s.id, s]));
  const commMap = new Map(solvedRequest.communities.map((c) => [c.id, c]));

  return plan.outcomes.map((outcome) => {
    const scen = scenarioMap.get(outcome.scenario_id);
    const weight = scen?.weight ?? 0;
    const totalRequirementKg = outcome.communities.reduce(
      (sum, c) => sum + c.requirement_kg,
      0
    );
    const ratios = outcome.communities
      .map((c) => c.coverage_ratio)
      .filter((r): r is number => typeof r === "number");
    const minCoverageRatio = ratios.length > 0 ? Math.min(...ratios) : null;
    const label = scen?.label ?? outcome.scenario_id;

    return {
      scenarioId: outcome.scenario_id,
      label,
      shortLabel: label.split(" (")[0],
      weight,
      weightPct: Math.round(weight * 100),
      totalUnmetKg: outcome.total_unmet_kg,
      totalRequirementKg,
      weightedContributionKg: Number(
        (weight * outcome.total_unmet_kg).toFixed(2)
      ),
      minCoverageRatio,
      minCoveragePct:
        minCoverageRatio !== null
          ? Number((minCoverageRatio * 100).toFixed(1))
          : null,
      communities: outcome.communities.map((c) => ({
        communityId: c.community_id,
        name: commMap.get(c.community_id)?.name.split(" (")[0] ?? c.community_id,
        requirementKg: c.requirement_kg,
        unmetKg: c.unmet_kg,
        coverageRatio: c.coverage_ratio,
        coveragePct:
          c.coverage_ratio !== null
            ? Number((c.coverage_ratio * 100).toFixed(1))
            : null,
      })),
    };
  });
}

export function buildCommunityCoverageSeries(
  plan: Plan,
  solvedRequest: OptimizationRequest,
  scenarioKey: ScenarioSelectionKey = AGGREGATE_SCENARIO_KEY
): CommunityCoveragePoint[] {
  const weightByScenario = new Map(
    solvedRequest.scenarios.map((s) => [s.id, s.weight])
  );
  const allocByComm = new Map(
    plan.allocations.map((a) => [a.community_id, a.quantity_kg])
  );
  const targetAlpha = solvedRequest.minimum_coverage_target;

  return solvedRequest.communities.map((comm) => {
    const allocatedKg = allocByComm.get(comm.id) ?? 0;
    let foundAnyOutcome = false;
    let weightedUnmetKg = 0;
    let worstUnmetKg = 0;
    let minCov: number | null = null;
    let maxReq = 0;

    for (const outcome of plan.outcomes) {
      const cOut = outcome.communities.find((c) => c.community_id === comm.id);
      if (!cOut) continue;
      foundAnyOutcome = true;
      const w = weightByScenario.get(outcome.scenario_id) ?? 0;
      weightedUnmetKg += w * cOut.unmet_kg;
      worstUnmetKg = Math.max(worstUnmetKg, cOut.unmet_kg);
      maxReq = Math.max(maxReq, cOut.requirement_kg);
      if (cOut.coverage_ratio !== null) {
        minCov =
          minCov === null
            ? cOut.coverage_ratio
            : Math.min(minCov, cOut.coverage_ratio);
      }
    }

    let selectedCov: number | null = foundAnyOutcome ? minCov : null;
    let selectedUnmet: number | null = foundAnyOutcome ? worstUnmetKg : null;
    let selectedReq: number | null = foundAnyOutcome ? maxReq : null;

    if (scenarioKey !== AGGREGATE_SCENARIO_KEY) {
      const targetOutcome = plan.outcomes.find(
        (o) => o.scenario_id === scenarioKey
      );
      const cOut = targetOutcome?.communities.find(
        (c) => c.community_id === comm.id
      );
      // Never fabricate 0 kg unmet when a scenario or community outcome is missing
      if (cOut) {
        selectedCov = cOut.coverage_ratio;
        selectedUnmet = cOut.unmet_kg;
        selectedReq = cOut.requirement_kg;
      } else {
        selectedCov = null;
        selectedUnmet = null;
        selectedReq = null;
      }
    }

    const totalStoredKg = comm.current_stock_kg + allocatedKg;
    const storageUsedPct =
      comm.storage_capacity_kg > 0
        ? Math.min(100, (totalStoredKg / comm.storage_capacity_kg) * 100)
        : 0;

    const floorStatus = classifyFairnessFloor(selectedCov, targetAlpha);

    return {
      communityId: comm.id,
      name: comm.name.split(" (")[0],
      allocatedKg,
      currentStockKg: comm.current_stock_kg,
      storageCapacityKg: comm.storage_capacity_kg,
      storageUsedPct,
      requirementKg: selectedReq,
      unmetKg: selectedUnmet,
      weightedUnmetKg: foundAnyOutcome
        ? Number(weightedUnmetKg.toFixed(2))
        : null,
      worstUnmetKg: foundAnyOutcome ? worstUnmetKg : null,
      coverageRatio: selectedCov,
      coveragePct:
        selectedCov !== null ? Number((selectedCov * 100).toFixed(1)) : null,
      floorStatus,
      meetsFloor: floorStatus !== "below",
    };
  });
}

export function buildCommunityStrategyMatrix(
  plans: Plan[],
  solvedRequest: OptimizationRequest,
  scenarioKey: ScenarioSelectionKey,
  metric: "coverage" | "unmet"
): CommunityStrategyChartRow[] {
  const weightByScenario = new Map(
    solvedRequest.scenarios.map((s) => [s.id, s.weight])
  );
  const targetAlpha = solvedRequest.minimum_coverage_target;

  return solvedRequest.communities.map((comm) => {
    const values: Partial<Record<StrategyKey, number | null>> = {};
    const cells: Partial<Record<StrategyKey, CommunityStrategyCell>> = {};

    for (const plan of plans) {
      if (scenarioKey === AGGREGATE_SCENARIO_KEY) {
        let foundAnyOutcome = false;
        let weightedUnmet = 0;
        const ratios: number[] = [];

        for (const outcome of plan.outcomes) {
          const cOut = outcome.communities.find(
            (c) => c.community_id === comm.id
          );
          if (!cOut) continue;
          foundAnyOutcome = true;
          weightedUnmet +=
            (weightByScenario.get(outcome.scenario_id) ?? 0) * cOut.unmet_kg;
          if (typeof cOut.coverage_ratio === "number") {
            ratios.push(cOut.coverage_ratio);
          }
        }

        const rawMinCov = ratios.length > 0 ? Math.min(...ratios) : null;
        const floorStatus = classifyFairnessFloor(rawMinCov, targetAlpha);

        if (metric === "coverage") {
          const displayPct =
            rawMinCov !== null ? Number((rawMinCov * 100).toFixed(1)) : null;
          values[plan.strategy] = displayPct;
          cells[plan.strategy] = {
            value: displayPct,
            rawCoverageRatio: rawMinCov,
            floorStatus,
          };
        } else {
          const displayUnmet = foundAnyOutcome
            ? Number(weightedUnmet.toFixed(2))
            : null;
          values[plan.strategy] = displayUnmet;
          cells[plan.strategy] = {
            value: displayUnmet,
            rawCoverageRatio: rawMinCov,
            floorStatus,
          };
        }
      } else {
        const outcome = plan.outcomes.find((o) => o.scenario_id === scenarioKey);
        const cOut = outcome?.communities.find(
          (c) => c.community_id === comm.id
        );

        // Missing scenario or community outcome -> explicit null (never fabricated 0)
        if (!cOut) {
          values[plan.strategy] = null;
          cells[plan.strategy] = {
            value: null,
            rawCoverageRatio: null,
            floorStatus: "na",
          };
          continue;
        }

        const rawCov = cOut.coverage_ratio;
        const floorStatus = classifyFairnessFloor(rawCov, targetAlpha);

        if (metric === "coverage") {
          const displayPct =
            rawCov !== null ? Number((rawCov * 100).toFixed(1)) : null;
          values[plan.strategy] = displayPct;
          cells[plan.strategy] = {
            value: displayPct,
            rawCoverageRatio: rawCov,
            floorStatus,
          };
        } else {
          const displayUnmet = Number(cOut.unmet_kg.toFixed(2));
          values[plan.strategy] = displayUnmet;
          cells[plan.strategy] = {
            value: displayUnmet,
            rawCoverageRatio: rawCov,
            floorStatus,
          };
        }
      }
    }

    return {
      communityId: comm.id,
      name: comm.name.split(" (")[0],
      values,
      cells,
    };
  });
}

export function buildCorridorUtilizationRows(
  plan: Plan,
  solvedRequest: OptimizationRequest,
  nodeNameById?: Map<string, string>
): CorridorUtilizationRow[] {
  const roadById = new Map(solvedRequest.roads.map((r) => [r.id, r]));
  const pairCounts = new Map<string, number>();
  for (const road of solvedRequest.roads) {
    const key = [road.from_id, road.to_id].sort().join("::");
    pairCounts.set(key, (pairCounts.get(key) ?? 0) + 1);
  }

  return plan.flows.map((flow) => {
    const road = roadById.get(flow.road_id);
    const capacityKg = road ? road.dispatch_capacity_kg : null;
    const utilizationPct =
      capacityKg !== null && capacityKg > 0
        ? Math.min(100, (flow.quantity_kg / capacityKg) * 100)
        : null;
    const pairKey = road
      ? [road.from_id, road.to_id].sort().join("::")
      : [flow.from_id, flow.to_id].sort().join("::");

    return {
      roadId: flow.road_id,
      fromId: flow.from_id,
      toId: flow.to_id,
      fromName: nodeNameById?.get(flow.from_id) ?? flow.from_id,
      toName: nodeNameById?.get(flow.to_id) ?? flow.to_id,
      quantityKg: flow.quantity_kg,
      capacityKg,
      utilizationPct:
        utilizationPct !== null ? Number(utilizationPct.toFixed(1)) : null,
      isAtCapacity: utilizationPct !== null && utilizationPct >= 99.5,
      isNearCapacity:
        utilizationPct !== null && utilizationPct >= 85 && utilizationPct < 99.5,
      isParallel: (pairCounts.get(pairKey) ?? 1) > 1,
    };
  });
}
