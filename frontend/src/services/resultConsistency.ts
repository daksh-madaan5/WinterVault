/**
 * Pure request/result consistency verification (WP10).
 *
 * Prevents static mock fixtures or structurally mismatched responses from
 * being presented as verified plans or exported against an unrelated request.
 * Never performs solver math or mutates backend metrics.
 */

import type {
  Allocation,
  OptimizationRequest,
  OptimizationResult,
  Plan,
  SimulateRequest,
} from "@contracts/ts/index";
import { areRequestsEqual, stableSerialize } from "@/app/state/workspaceUtils";

export type ResultProvenanceMode =
  | "verified_live"
  | "verified_fixture_match"
  | "illustrative_fixture_mismatch"
  | "structural_mismatch";

export interface ResultConsistencyReport {
  /**
   * True only when the response is structurally consistent with the submitted
   * request AND (in dev mock mode) the submitted request exactly matches the
   * fixture's paired input.
   */
  compatible: boolean;
  mode: ResultProvenanceMode;
  reasons: string[];
}

function sameIdSet(a: Iterable<string>, b: Iterable<string>): boolean {
  const setA = new Set(a);
  const setB = new Set(b);
  if (setA.size !== setB.size) return false;
  for (const id of setA) {
    if (!setB.has(id)) return false;
  }
  return true;
}

function collectPlanStructuralMismatches(
  plan: Plan,
  request: OptimizationRequest,
  label: string
): string[] {
  const reasons: string[] = [];
  const reqCommunityIds = request.communities.map((c) => c.id);
  const reqRoadIds = new Set(request.roads.map((r) => r.id));
  const reqNodeIds = new Set([
    request.warehouse_id,
    ...request.junction_ids,
    ...reqCommunityIds,
  ]);
  const reqScenarioIds = request.scenarios.map((s) => s.id);

  const allocIds = plan.allocations.map((a) => a.community_id);
  if (!sameIdSet(allocIds, reqCommunityIds)) {
    reasons.push(
      `${label} allocations cover [${allocIds.join(", ")}], but submitted request has communities [${reqCommunityIds.join(", ")}].`
    );
  }

  for (const flow of plan.flows) {
    if (!reqRoadIds.has(flow.road_id)) {
      reasons.push(
        `${label} flow references road '${flow.road_id}' which is absent from the submitted request.`
      );
      break;
    }
    if (!reqNodeIds.has(flow.from_id) || !reqNodeIds.has(flow.to_id)) {
      reasons.push(
        `${label} flow references unknown endpoints (${flow.from_id} -> ${flow.to_id}).`
      );
      break;
    }
  }

  const outcomeScenarioIds = plan.outcomes.map((o) => o.scenario_id);
  if (!sameIdSet(outcomeScenarioIds, reqScenarioIds)) {
    reasons.push(
      `${label} outcomes cover scenarios [${outcomeScenarioIds.join(", ")}], but submitted request has [${reqScenarioIds.join(", ")}].`
    );
  } else {
    for (const outcome of plan.outcomes) {
      const outcomeCommIds = outcome.communities.map((c) => c.community_id);
      if (!sameIdSet(outcomeCommIds, reqCommunityIds)) {
        reasons.push(
          `${label} scenario '${outcome.scenario_id}' outcomes do not match submitted community IDs.`
        );
        break;
      }
    }
  }

  return reasons;
}

export function checkOptimizationResultConsistency(params: {
  result: OptimizationResult;
  submittedRequest: OptimizationRequest;
  isMockMode: boolean;
  pairedFixtureRequest?: OptimizationRequest | null;
}): ResultConsistencyReport {
  const { result, submittedRequest, isMockMode, pairedFixtureRequest } = params;
  const structuralReasons: string[] = [];

  if (result.status === "optimal" && result.plan) {
    structuralReasons.push(
      ...collectPlanStructuralMismatches(
        result.plan,
        submittedRequest,
        "Optimized plan"
      )
    );
    const mismatchedBaselines: string[] = [];
    for (const baseline of result.baselines) {
      const bReasons = collectPlanStructuralMismatches(
        baseline,
        submittedRequest,
        `Baseline '${baseline.strategy}'`
      );
      if (bReasons.length > 0) {
        mismatchedBaselines.push(baseline.strategy);
        if (structuralReasons.length === 0) {
          structuralReasons.push(...bReasons);
        }
      }
    }
    if (mismatchedBaselines.length > 0 && structuralReasons.length > 0) {
      structuralReasons.push(
        `Baseline plans (${mismatchedBaselines.join(", ")}) also disagree with the submitted request's communities, roads, or scenarios.`
      );
    }
  }

  if (isMockMode) {
    const exactMatch =
      pairedFixtureRequest !== undefined &&
      pairedFixtureRequest !== null &&
      areRequestsEqual(submittedRequest, pairedFixtureRequest);

    if (exactMatch && structuralReasons.length === 0) {
      return {
        compatible: true,
        mode: "verified_fixture_match",
        reasons: [],
      };
    }

    const reasons = [...structuralReasons];
    if (!exactMatch) {
      reasons.push(
        "Submitted request does not match the static WP03 contract fixture's paired input. Development mock mode cannot re-solve arbitrary networks or edited drafts."
      );
    }

    return {
      compatible: false,
      mode: "illustrative_fixture_mismatch",
      reasons,
    };
  }

  if (structuralReasons.length > 0) {
    return {
      compatible: false,
      mode: "structural_mismatch",
      reasons: structuralReasons,
    };
  }

  return {
    compatible: true,
    mode: "verified_live",
    reasons: [],
  };
}

export function checkSimulatedPlanConsistency(params: {
  plan: Plan;
  submittedRequest: OptimizationRequest;
  submittedAllocations: Allocation[];
  isMockMode: boolean;
  pairedSimulateFixture?: SimulateRequest | null;
}): ResultConsistencyReport {
  const {
    plan,
    submittedRequest,
    submittedAllocations,
    isMockMode,
    pairedSimulateFixture,
  } = params;

  const structuralReasons = collectPlanStructuralMismatches(
    plan,
    submittedRequest,
    "Operator preview"
  );

  if (isMockMode) {
    const requestMatches =
      pairedSimulateFixture !== undefined &&
      pairedSimulateFixture !== null &&
      areRequestsEqual(submittedRequest, pairedSimulateFixture.request);

    const allocationsMatch =
      pairedSimulateFixture !== undefined &&
      pairedSimulateFixture !== null &&
      stableSerialize(
        [...submittedAllocations].sort((a, b) =>
          a.community_id.localeCompare(b.community_id)
        )
      ) ===
        stableSerialize(
          [...pairedSimulateFixture.allocations].sort((a, b) =>
            a.community_id.localeCompare(b.community_id)
          )
        );

    if (requestMatches && allocationsMatch && structuralReasons.length === 0) {
      return {
        compatible: true,
        mode: "verified_fixture_match",
        reasons: [],
      };
    }

    const reasons = [...structuralReasons];
    if (!requestMatches || !allocationsMatch) {
      reasons.push(
        "Submitted operator simulation request/allocations do not match the static simulate_request_valid.json fixture pair. Development mock mode cannot run live operator flow LPs."
      );
    }

    return {
      compatible: false,
      mode: "illustrative_fixture_mismatch",
      reasons,
    };
  }

  if (structuralReasons.length > 0) {
    return {
      compatible: false,
      mode: "structural_mismatch",
      reasons: structuralReasons,
    };
  }

  return {
    compatible: true,
    mode: "verified_live",
    reasons: [],
  };
}
