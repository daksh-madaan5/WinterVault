/**
 * Pure analytical data derivations for Optimize, Compare, and Supply Plan (WP09).
 *
 * Strict honesty & contract invariants:
 * - Derives presentation series strictly from backend-returned OptimizationResult
 *   and its exact paired lastSolvedRequest snapshot.
 * - Never executes substitute optimization or modifies returned solver metrics.
 * - Never divides by zero when computing relative shortage deltas.
 * - Uses dignified non-danger colors for baseline strategies so baselines are
 *   not visually stigmatized merely for being baselines.
 */

import type {
  OptimizationRequest,
  OptimizationResult,
  Plan,
} from "@contracts/ts/index";
import { formatKg, formatPct } from "@/app/state/workspaceUtils";

export type StrategyKey = Plan["strategy"];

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

const EPS = 1e-8;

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
  requirementKg: number;
  unmetKg: number;
  weightedUnmetKg: number;
  worstUnmetKg: number;
  coverageRatio: number | null;
  coveragePct: number | null;
  meetsFloor: boolean;
}

export interface CommunityStrategyChartRow {
  communityId: string;
  name: string;
  /** Dynamic strategy values keyed by StrategyKey (percentage 0-100 or unmet kg). */
  values: Partial<Record<StrategyKey, number | null>>;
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
  isNearCapacity: boolean;
  isParallel: boolean;
}

export interface ResourceBudgetBreakdown {
  availableStockKg: number;
  dispatchCapacityKg: number;
  effectiveDispatchBudgetKg: number;
  totalAllocatedKg: number;
  unusedDispatchCapKg: number;
  remainingDepotStockKg: number;
  /** Portion of available stock retained purely because dispatch cap < stock. */
  dispatchCappedReserveKg: number;
}

export function computeResourceBudgetBreakdown(
  plan: Plan,
  solvedRequest: OptimizationRequest
): ResourceBudgetBreakdown {
  const totalAllocatedKg = plan.allocations.reduce(
    (sum, a) => sum + a.quantity_kg,
    0
  );
  const effectiveDispatchBudgetKg = Math.min(
    solvedRequest.available_stock_kg,
    solvedRequest.dispatch_capacity_kg
  );
  const unusedDispatchCapKg = Math.max(
    0,
    effectiveDispatchBudgetKg - totalAllocatedKg
  );
  const remainingDepotStockKg = Math.max(
    0,
    solvedRequest.available_stock_kg - totalAllocatedKg
  );
  const dispatchCappedReserveKg = Math.max(
    0,
    solvedRequest.available_stock_kg - effectiveDispatchBudgetKg
  );

  return {
    availableStockKg: solvedRequest.available_stock_kg,
    dispatchCapacityKg: solvedRequest.dispatch_capacity_kg,
    effectiveDispatchBudgetKg,
    totalAllocatedKg,
    unusedDispatchCapKg,
    remainingDepotStockKg,
    dispatchCappedReserveKg,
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
    const meetsFairnessFloor =
      plan.minimum_coverage_ratio !== null &&
      plan.minimum_coverage_ratio + EPS >= targetAlpha;

    const deltaWeightedUnmetKg =
      plan.weighted_unmet_kg - optimizedPlan.weighted_unmet_kg;
    const deltaWorstUnmetKg =
      plan.worst_unmet_kg - optimizedPlan.worst_unmet_kg;

    let comparisonOutcome: StrategyComparisonOutcome = "reference";
    let relativeWeightedReductionPct: number | null = null;

    if (plan.strategy !== "optimized") {
      if (Math.abs(deltaWeightedUnmetKg) <= EPS) {
        comparisonOutcome = "tied";
      } else if (deltaWeightedUnmetKg > EPS) {
        comparisonOutcome = "optimized_better";
      } else {
        comparisonOutcome = "baseline_better";
      }

      // Zero-denominator protection: NEVER divide by 0
      if (plan.weighted_unmet_kg > EPS) {
        relativeWeightedReductionPct =
          ((plan.weighted_unmet_kg - optimizedPlan.weighted_unmet_kg) /
            plan.weighted_unmet_kg) *
          100;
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
    (b) => Math.abs(b.weightedUnmetKg - opt.weightedUnmetKg) <= EPS
  );
  const allTiedCoverage = baselines.every(
    (b) =>
      b.minCoverageRatio !== null &&
      opt.minCoverageRatio !== null &&
      Math.abs(b.minCoverageRatio - opt.minCoverageRatio) <= EPS
  );

  if (opt.weightedUnmetKg <= EPS && allTiedUnmet) {
    return {
      headline: `All evaluated strategies achieve 0 kg weighted unmet demand under these assumptions.`,
      detail: `Resources and open corridors satisfy all modeled isolation requirements across scenarios while meeting the ${formatPct(targetAlpha, 0)} fairness floor.`,
    };
  }

  if (allTiedUnmet && allTiedCoverage) {
    return {
      headline: `All ${rows.length} evaluated strategies tie at ${formatKg(opt.weightedUnmetKg)} weighted unmet demand and ${formatPct(opt.minCoverageRatio)} minimum coverage.`,
      detail: `Physical bottleneck or storage limits bind every strategy identically under the submitted network.`,
    };
  }

  const anyBaselineLowerUnmet = baselines.find(
    (b) => b.weightedUnmetKg + EPS < opt.weightedUnmetKg
  );
  if (anyBaselineLowerUnmet) {
    const violatedFloor = !anyBaselineLowerUnmet.meetsFairnessFloor;
    return {
      headline: `Optimized plan achieves ${formatKg(opt.weightedUnmetKg)} weighted unmet demand while strictly enforcing the ${formatPct(targetAlpha, 0)} fairness floor.`,
      detail: violatedFloor
        ? `${anyBaselineLowerUnmet.label} records lower weighted unmet (${formatKg(anyBaselineLowerUnmet.weightedUnmetKg)}) because heuristics do not enforce the hard ${formatPct(targetAlpha, 0)} floor (its minimum coverage drops to ${formatPct(anyBaselineLowerUnmet.minCoverageRatio)}).`
        : `${anyBaselineLowerUnmet.label} achieves ${formatKg(anyBaselineLowerUnmet.weightedUnmetKg)} weighted unmet; review scenario-level and coverage trade-offs below.`,
    };
  }

  const strictlyWorseUnmet = baselines.filter(
    (b) => b.weightedUnmetKg - opt.weightedUnmetKg > EPS
  );
  const tiedUnmetLowerCov = baselines.filter(
    (b) =>
      Math.abs(b.weightedUnmetKg - opt.weightedUnmetKg) <= EPS &&
      b.minCoverageRatio !== null &&
      opt.minCoverageRatio !== null &&
      b.minCoverageRatio + EPS < opt.minCoverageRatio
  );
  const belowFloorCount = baselines.filter((b) => !b.meetsFairnessFloor).length;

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
      `Ties ${tiedNames} on weighted unmet (${formatKg(opt.weightedUnmetKg)}) while raising minimum community coverage from ${formatPct(lowestTiedCov)} to ${formatPct(opt.minCoverageRatio)}.`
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
      weightedContributionKg: Number((weight * outcome.total_unmet_kg).toFixed(2)),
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
  scenarioId: "min" | string = "min"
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
    let weightedUnmetKg = 0;
    let worstUnmetKg = 0;
    let minCov: number | null = null;
    let maxReq = 0;

    for (const outcome of plan.outcomes) {
      const cOut = outcome.communities.find((c) => c.community_id === comm.id);
      if (!cOut) continue;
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

    let selectedCov = minCov;
    let selectedUnmet = worstUnmetKg;
    let selectedReq = maxReq;

    if (scenarioId !== "min") {
      const targetOutcome = plan.outcomes.find(
        (o) => o.scenario_id === scenarioId
      );
      const cOut = targetOutcome?.communities.find(
        (c) => c.community_id === comm.id
      );
      selectedCov = cOut?.coverage_ratio ?? null;
      selectedUnmet = cOut?.unmet_kg ?? 0;
      selectedReq = cOut?.requirement_kg ?? 0;
    }

    const totalStoredKg = comm.current_stock_kg + allocatedKg;
    const storageUsedPct =
      comm.storage_capacity_kg > 0
        ? Math.min(100, (totalStoredKg / comm.storage_capacity_kg) * 100)
        : 0;

    return {
      communityId: comm.id,
      name: comm.name.split(" (")[0],
      allocatedKg,
      currentStockKg: comm.current_stock_kg,
      storageCapacityKg: comm.storage_capacity_kg,
      storageUsedPct,
      requirementKg: selectedReq,
      unmetKg: selectedUnmet,
      weightedUnmetKg: Number(weightedUnmetKg.toFixed(2)),
      worstUnmetKg,
      coverageRatio: selectedCov,
      coveragePct:
        selectedCov !== null ? Number((selectedCov * 100).toFixed(1)) : null,
      meetsFloor: selectedCov === null || selectedCov + EPS >= targetAlpha,
    };
  });
}

export function buildCommunityStrategyMatrix(
  plans: Plan[],
  solvedRequest: OptimizationRequest,
  scenarioId: "min" | string,
  metric: "coverage" | "unmet"
): CommunityStrategyChartRow[] {
  const weightByScenario = new Map(
    solvedRequest.scenarios.map((s) => [s.id, s.weight])
  );

  return solvedRequest.communities.map((comm) => {
    const values: Partial<Record<StrategyKey, number | null>> = {};

    for (const plan of plans) {
      if (scenarioId === "min") {
        if (metric === "coverage") {
          const ratios = plan.outcomes
            .map(
              (o) =>
                o.communities.find((c) => c.community_id === comm.id)
                  ?.coverage_ratio
            )
            .filter((r): r is number => typeof r === "number");
          values[plan.strategy] =
            ratios.length > 0
              ? Number((Math.min(...ratios) * 100).toFixed(1))
              : null;
        } else {
          let weightedUnmet = 0;
          for (const outcome of plan.outcomes) {
            const cOut = outcome.communities.find(
              (c) => c.community_id === comm.id
            );
            if (!cOut) continue;
            weightedUnmet +=
              (weightByScenario.get(outcome.scenario_id) ?? 0) * cOut.unmet_kg;
          }
          values[plan.strategy] = Number(weightedUnmet.toFixed(2));
        }
      } else {
        const outcome = plan.outcomes.find((o) => o.scenario_id === scenarioId);
        const cOut = outcome?.communities.find(
          (c) => c.community_id === comm.id
        );
        if (metric === "coverage") {
          values[plan.strategy] =
            cOut?.coverage_ratio !== null && cOut?.coverage_ratio !== undefined
              ? Number((cOut.coverage_ratio * 100).toFixed(1))
              : null;
        } else {
          values[plan.strategy] = cOut ? Number(cOut.unmet_kg.toFixed(2)) : 0;
        }
      }
    }

    return {
      communityId: comm.id,
      name: comm.name.split(" (")[0],
      values,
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
      isNearCapacity: utilizationPct !== null && utilizationPct >= 90,
      isParallel: (pairCounts.get(pairKey) ?? 1) > 1,
    };
  });
}
