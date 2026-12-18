import {
  SCHEMA_VERSION_0_1,
  type Allocation,
  type Community,
  type NetworkSeed,
  type OptimizationRequest,
  type Road,
  type Scenario,
  type Source,
  type WeatherResource,
} from "@contracts/ts/index";

/**
 * Builds an initial canonical OptimizationRequest from GET /v1/network,
 * GET /v1/scenario/templates, and optional GET /v1/weather.
 */
export function buildRequestDraftFromSeed(
  seed: NetworkSeed,
  templates: Scenario[],
  weather: WeatherResource | null
): OptimizationRequest {
  return {
    schema_version: SCHEMA_VERSION_0_1,
    warehouse_id: seed.warehouse.id,
    warehouse_operational_source: structuredClone(
      seed.defaults.warehouse_operational_source
    ),
    available_stock_kg: seed.defaults.available_stock_kg,
    dispatch_capacity_kg: seed.defaults.dispatch_capacity_kg,
    dispatch_window_days: seed.defaults.dispatch_window_days,
    planning_horizon_days: seed.defaults.planning_horizon_days,
    minimum_coverage_target: seed.defaults.minimum_coverage_target,
    communities: structuredClone(seed.communities),
    junction_ids: seed.junctions.map((j) => j.id),
    roads: structuredClone(seed.roads),
    scenarios: structuredClone(templates),
    baseline_allocations: null,
    weather_snapshot_id: weather?.id ?? null,
  };
}

/**
 * Canonical JSON serialization with sorted object keys for deterministic
 * equality checks between requestDraft and lastSolvedRequest (staleness check).
 */
export function stableSerialize(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableSerialize(item)).join(",")}]`;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  return `{${keys
    .map((key) => `${JSON.stringify(key)}:${stableSerialize(record[key])}`)
    .join(",")}}`;
}

export function areRequestsEqual(
  a: OptimizationRequest | null,
  b: OptimizationRequest | null
): boolean {
  if (a === null || b === null) {
    return a === b;
  }
  return stableSerialize(a) === stableSerialize(b);
}

export function areAllocationsEqual(
  a: Allocation[] | null,
  b: Allocation[] | null
): boolean {
  if (a === null || b === null) {
    return a === b;
  }
  const normA = [...a].sort((x, y) =>
    x.community_id.localeCompare(y.community_id)
  );
  const normB = [...b].sort((x, y) =>
    x.community_id.localeCompare(y.community_id)
  );
  return stableSerialize(normA) === stableSerialize(normB);
}

/**
 * Reconciles manual operator allocation inputs with a target request's communities.
 * Preserves existing quantities for matching community IDs unless preferBaseline is true
 * or explicit allocations are provided.
 */
export function syncOperatorAllocationsForDraft(
  draft: OptimizationRequest,
  existing: Allocation[] = [],
  options?: { preferBaseline?: boolean }
): Allocation[] {
  const existingMap = new Map(existing.map((a) => [a.community_id, a.quantity_kg]));
  const baselineMap = new Map(
    (draft.baseline_allocations ?? []).map((a) => [a.community_id, a.quantity_kg])
  );
  const preferBaseline = options?.preferBaseline === true;

  return draft.communities.map((c) => {
    if (preferBaseline && baselineMap.has(c.id)) {
      return { community_id: c.id, quantity_kg: baselineMap.get(c.id)! };
    }
    if (existingMap.has(c.id)) {
      return { community_id: c.id, quantity_kg: existingMap.get(c.id)! };
    }
    if (baselineMap.has(c.id)) {
      return { community_id: c.id, quantity_kg: baselineMap.get(c.id)! };
    }
    return { community_id: c.id, quantity_kg: 0 };
  });
}

/**
 * ADR 011 honest provenance preservation helper.
 * When an operator edits one or more grouped operational fields, preserves
 * attribution of unchanged synthetic/historical defaults in Source.reference.
 */
export function buildMixedOperationalSource(params: {
  originalSeedSource: Source;
  editedFields: string[];
  preservedFields: string[];
}): Source {
  const { originalSeedSource, editedFields, preservedFields } = params;
  const nowUtc = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");

  if (editedFields.length === 0) {
    return structuredClone(originalSeedSource);
  }

  if (preservedFields.length === 0) {
    return {
      kind: "operator",
      reference: `Operator-edited fields (${editedFields.join(", ")}); replaces prior ${originalSeedSource.kind} defaults`,
      as_of: nowUtc,
    };
  }

  const ref = `Mixed provenance: operator-edited ${editedFields.join(", ")}; preserved ${originalSeedSource.kind} defaults for ${preservedFields.join(", ")} (${originalSeedSource.reference})`;
  return {
    kind: "operator",
    reference: ref.slice(0, 500),
    as_of: nowUtc,
  };
}

export function computeUpdatedWarehouseSource(
  draft: OptimizationRequest,
  seed: NetworkSeed | null
): Source {
  if (!seed) {
    return draft.warehouse_operational_source;
  }
  const edited: string[] = [];
  const preserved: string[] = [];

  if (draft.available_stock_kg !== seed.defaults.available_stock_kg) {
    edited.push("available_stock_kg");
  } else {
    preserved.push("available_stock_kg");
  }

  if (draft.dispatch_capacity_kg !== seed.defaults.dispatch_capacity_kg) {
    edited.push("dispatch_capacity_kg");
  } else {
    preserved.push("dispatch_capacity_kg");
  }

  return buildMixedOperationalSource({
    originalSeedSource: seed.defaults.warehouse_operational_source,
    editedFields: edited,
    preservedFields: preserved,
  });
}

export function computeUpdatedCommunitySource(
  community: Community,
  seedCommunity: Community | undefined
): Source {
  if (!seedCommunity) {
    return community.operational_source;
  }
  const edited: string[] = [];
  const preserved: string[] = [];

  if (community.daily_demand_kg !== seedCommunity.daily_demand_kg) {
    edited.push("daily_demand_kg");
  } else {
    preserved.push("daily_demand_kg");
  }
  if (community.current_stock_kg !== seedCommunity.current_stock_kg) {
    edited.push("current_stock_kg");
  } else {
    preserved.push("current_stock_kg");
  }
  if (community.storage_capacity_kg !== seedCommunity.storage_capacity_kg) {
    edited.push("storage_capacity_kg");
  } else {
    preserved.push("storage_capacity_kg");
  }

  return buildMixedOperationalSource({
    originalSeedSource: seedCommunity.operational_source,
    editedFields: edited,
    preservedFields: preserved,
  });
}

export function computeUpdatedRoadSource(
  road: Road,
  seedRoad: Road | undefined
): Source {
  if (!seedRoad) {
    return road.operational_source;
  }
  const edited: string[] = [];
  const preserved: string[] = [];

  if (road.dispatch_capacity_kg !== seedRoad.dispatch_capacity_kg) {
    edited.push("dispatch_capacity_kg");
  } else {
    preserved.push("dispatch_capacity_kg");
  }
  if (road.dispatch_open !== seedRoad.dispatch_open) {
    edited.push("dispatch_open");
  } else {
    preserved.push("dispatch_open");
  }

  return buildMixedOperationalSource({
    originalSeedSource: seedRoad.operational_source,
    editedFields: edited,
    preservedFields: preserved,
  });
}

export function formatKg(value: number, maxFractionDigits = 1): string {
  const halfStep = 0.5 * Math.pow(10, -maxFractionDigits);
  const normalized = Math.abs(value) < halfStep ? 0 : value;
  return `${normalized.toLocaleString("en-IN", {
    maximumFractionDigits: maxFractionDigits,
  })} kg`;
}

export function formatPct(ratio: number | null, digits = 1): string {
  if (ratio === null) {
    return "N/A";
  }
  return `${(ratio * 100).toFixed(digits)}%`;
}

export function formatUtcTimestamp(utc: string | null): string {
  if (!utc) return "Unknown";
  const parsed = new Date(utc);
  if (Number.isNaN(parsed.getTime())) return utc;
  return `${parsed.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}
