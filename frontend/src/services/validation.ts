/**
 * Frontend structural & semantic request validation reusing canonical WP03 artifacts:
 * - contracts/schema/wintervault.0.1.schema.json
 * - contracts/ts/validation.ts (Ajv Draft 2020-12)
 * - architecture/DATA_CONTRACTS.md semantic checks
 */

import canonicalSchema from "@contracts/schema/wintervault.0.1.schema.json";
import {
  createContractValidators,
  isStrictUtcTimestamp,
  isValidId,
  runValidator,
  type Allocation,
  type ErrorDetail,
  type OptimizationRequest,
  type Source,
} from "@contracts/ts/index";
import { MAX_REQUEST_BODY_BYTES } from "./config";

export const WEIGHT_SUM_TOLERANCE = 1e-8;

const validators = createContractValidators(
  canonicalSchema as unknown as Record<string, unknown>
);

export interface RequestValidationReport {
  valid: boolean;
  errors: ErrorDetail[];
  weightSum: number;
  payloadBytes: number;
}

function checkSourceTimestamp(
  source: Source | undefined,
  path: string,
  errors: ErrorDetail[]
): void {
  if (!source) return;
  if (source.as_of !== null && !isStrictUtcTimestamp(source.as_of)) {
    errors.push({
      path: `${path}/as_of`,
      reason: "Timestamp must be strict ISO 8601 UTC ending in Z or +00:00",
    });
  }
}

export function measureJsonPayloadBytes(payload: unknown): number {
  const serialized = JSON.stringify(payload);
  return new TextEncoder().encode(serialized).byteLength;
}

export function validateOptimizationRequestClient(
  request: OptimizationRequest
): RequestValidationReport {
  const errors: ErrorDetail[] = [];

  // 1. Structural JSON Schema Draft 2020-12 validation via WP03 Ajv validator
  const structural = runValidator(validators.validateOptimizationRequest, request);
  if (!structural.valid) {
    errors.push(...structural.errors);
  }

  // 2. Semantic validation (DATA_CONTRACTS.md)
  const communityIds = new Set<string>();
  const communityDemandById = new Map<string, number>();
  const junctionIds = new Set<string>();
  const roadIds = new Set<string>();
  const scenarioIds = new Set<string>();

  if (!isValidId(request.warehouse_id)) {
    errors.push({
      path: "/warehouse_id",
      reason: "Warehouse ID must match ^[A-Za-z0-9_-]{1,64}$",
    });
  }
  checkSourceTimestamp(
    request.warehouse_operational_source,
    "/warehouse_operational_source",
    errors
  );

  for (let i = 0; i < request.junction_ids.length; i += 1) {
    const jId = request.junction_ids[i];
    if (jId === request.warehouse_id) {
      errors.push({
        path: `/junction_ids/${i}`,
        reason: `Junction ID '${jId}' collides with warehouse_id`,
      });
    }
    if (junctionIds.has(jId)) {
      errors.push({
        path: `/junction_ids/${i}`,
        reason: `Duplicate junction ID '${jId}'`,
      });
    }
    junctionIds.add(jId);
  }

  for (let i = 0; i < request.communities.length; i += 1) {
    const c = request.communities[i];
    if (c.id === request.warehouse_id || junctionIds.has(c.id)) {
      errors.push({
        path: `/communities/${i}/id`,
        reason: `Community ID '${c.id}' collides with warehouse or junction node`,
      });
    }
    if (communityIds.has(c.id)) {
      errors.push({
        path: `/communities/${i}/id`,
        reason: `Duplicate community ID '${c.id}'`,
      });
    }
    communityIds.add(c.id);
    communityDemandById.set(c.id, c.daily_demand_kg);

    if (c.current_stock_kg > c.storage_capacity_kg) {
      errors.push({
        path: `/communities/${i}/current_stock_kg`,
        reason: `Current stock (${c.current_stock_kg} kg) exceeds storage capacity (${c.storage_capacity_kg} kg)`,
      });
    }

    checkSourceTimestamp(c.geography_source, `/communities/${i}/geography_source`, errors);
    checkSourceTimestamp(c.population_source, `/communities/${i}/population_source`, errors);
    checkSourceTimestamp(
      c.operational_source,
      `/communities/${i}/operational_source`,
      errors
    );
  }

  const allNodeIds = new Set<string>([
    request.warehouse_id,
    ...junctionIds,
    ...communityIds,
  ]);

  for (let i = 0; i < request.roads.length; i += 1) {
    const r = request.roads[i];
    if (roadIds.has(r.id)) {
      errors.push({
        path: `/roads/${i}/id`,
        reason: `Duplicate road ID '${r.id}'`,
      });
    }
    roadIds.add(r.id);

    if (r.from_id === r.to_id) {
      errors.push({
        path: `/roads/${i}`,
        reason: `Road '${r.id}' cannot connect node '${r.from_id}' to itself`,
      });
    }
    if (!allNodeIds.has(r.from_id)) {
      errors.push({
        path: `/roads/${i}/from_id`,
        reason: `Unknown endpoint '${r.from_id}'`,
      });
    }
    if (!allNodeIds.has(r.to_id)) {
      errors.push({
        path: `/roads/${i}/to_id`,
        reason: `Unknown endpoint '${r.to_id}'`,
      });
    }
    checkSourceTimestamp(r.geography_source, `/roads/${i}/geography_source`, errors);
    checkSourceTimestamp(r.operational_source, `/roads/${i}/operational_source`, errors);
  }

  let weightSum = 0;
  let hasPositiveDemand = false;

  for (let i = 0; i < request.scenarios.length; i += 1) {
    const s = request.scenarios[i];
    if (scenarioIds.has(s.id)) {
      errors.push({
        path: `/scenarios/${i}/id`,
        reason: `Duplicate scenario ID '${s.id}'`,
      });
    }
    scenarioIds.add(s.id);
    weightSum += s.weight;
    checkSourceTimestamp(s.source, `/scenarios/${i}/source`, errors);

    const isoKeys = Object.keys(s.isolation_days_by_community);
    for (const key of isoKeys) {
      if (!communityIds.has(key)) {
        errors.push({
          path: `/scenarios/${i}/isolation_days_by_community/${key}`,
          reason: `Unknown community ID '${key}' in scenario '${s.id}'`,
        });
      }
      const days = s.isolation_days_by_community[key];
      if (!Number.isInteger(days) || days < 0) {
        errors.push({
          path: `/scenarios/${i}/isolation_days_by_community/${key}`,
          reason: `Isolation days must be a non-negative integer`,
        });
      } else if (days > request.planning_horizon_days) {
        errors.push({
          path: `/scenarios/${i}/isolation_days_by_community/${key}`,
          reason: `Isolation days (${days}) exceed planning horizon (${request.planning_horizon_days} days)`,
        });
      }
      if (days > 0 && (communityDemandById.get(key) ?? 0) > 0) {
        hasPositiveDemand = true;
      }
    }

    for (const cId of communityIds) {
      if (!(cId in s.isolation_days_by_community)) {
        errors.push({
          path: `/scenarios/${i}/isolation_days_by_community`,
          reason: `Missing isolation days entry for community '${cId}'`,
        });
      }
    }

    for (let j = 0; j < s.post_dispatch_closed_road_ids.length; j += 1) {
      const closedRoadId = s.post_dispatch_closed_road_ids[j];
      if (!roadIds.has(closedRoadId)) {
        errors.push({
          path: `/scenarios/${i}/post_dispatch_closed_road_ids/${j}`,
          reason: `Unknown road ID '${closedRoadId}'`,
        });
      }
    }
  }

  if (Math.abs(weightSum - 1.0) > WEIGHT_SUM_TOLERANCE) {
    errors.push({
      path: "/scenarios",
      reason: `Scenario weights must sum to 1.0 within 1e-8 (currently ${weightSum.toFixed(6)})`,
    });
  }

  if (request.scenarios.length > 0 && request.communities.length > 0 && !hasPositiveDemand) {
    errors.push({
      path: "/scenarios",
      reason:
        "At least one community-scenario pair must have positive isolation days (all-zero demand is rejected)",
    });
  }

  if (request.baseline_allocations !== null) {
    validateOperatorAllocationsClient(
      request.communities.map((c) => c.id),
      request.baseline_allocations,
      "/baseline_allocations",
      errors
    );
  }

  const payloadBytes = measureJsonPayloadBytes(request);
  if (payloadBytes > MAX_REQUEST_BODY_BYTES) {
    errors.push({
      path: "/",
      reason: `Request size (${payloadBytes} bytes) exceeds 128 KiB limit (${MAX_REQUEST_BODY_BYTES} bytes)`,
    });
  }

  return {
    valid: errors.length === 0,
    errors,
    weightSum,
    payloadBytes,
  };
}

export function validateOperatorAllocationsClient(
  expectedCommunityIds: string[],
  allocations: Allocation[],
  basePath = "/allocations",
  targetErrors?: ErrorDetail[]
): ErrorDetail[] {
  const errors = targetErrors ?? [];
  const expectedSet = new Set(expectedCommunityIds);
  const seen = new Set<string>();

  for (let i = 0; i < allocations.length; i += 1) {
    const item = allocations[i];
    if (!expectedSet.has(item.community_id)) {
      errors.push({
        path: `${basePath}/${i}/community_id`,
        reason: `Unknown community ID '${item.community_id}'`,
      });
    }
    if (seen.has(item.community_id)) {
      errors.push({
        path: `${basePath}/${i}/community_id`,
        reason: `Duplicate allocation for community '${item.community_id}'`,
      });
    }
    seen.add(item.community_id);

    if (!Number.isFinite(item.quantity_kg) || item.quantity_kg < 0) {
      errors.push({
        path: `${basePath}/${i}/quantity_kg`,
        reason: `Allocation quantity must be a finite number >= 0`,
      });
    }
  }

  for (const cId of expectedSet) {
    if (!seen.has(cId)) {
      errors.push({
        path: basePath,
        reason: `Missing operator allocation entry for community '${cId}'`,
      });
    }
  }

  return errors;
}

export { validators as contractValidators };
