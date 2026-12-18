import type {
  Flow,
  NetworkSeed,
  OptimizationRequest,
  Road,
} from "@contracts/ts/index";

export type MapNodeRole = "warehouse" | "junction" | "community";
export type CommunityAccessState = "open" | "partial" | "unreachable";
export type RoadVisualStatus = "open" | "closed_pre" | "closed_post" | "flow";

export interface MapNodeItem {
  id: string;
  name: string;
  shortName: string;
  role: MapNodeRole;
  latitude: number;
  longitude: number;
  accessState: CommunityAccessState;
  allocationKg: number | null;
  selected: boolean;
}

export interface RoadFeatureProperties {
  id: string;
  from_id: string;
  to_id: string;
  distance_km: number;
  dispatch_capacity_kg: number;
  dispatch_open: boolean;
  zero_capacity: boolean;
  post_dispatch_closed: boolean;
  flow_kg: number;
  flow_ratio: number;
  status: RoadVisualStatus;
  selected: boolean;
  is_parallel: boolean;
  parallel_index: number;
}

export interface RoadGeoJsonFeature {
  type: "Feature";
  properties: RoadFeatureProperties;
  geometry: {
    type: "LineString";
    coordinates: [number, number][];
  };
}

export interface RoadFeatureCollection {
  type: "FeatureCollection";
  features: RoadGeoJsonFeature[];
}

export interface FlowArrowFeature {
  type: "Feature";
  properties: {
    road_id: string;
    from_id: string;
    to_id: string;
    flow_kg: number;
    bearing_deg: number;
  };
  geometry: {
    type: "Point";
    coordinates: [number, number];
  };
}

export interface FlowArrowFeatureCollection {
  type: "FeatureCollection";
  features: FlowArrowFeature[];
}

export interface NetworkGeoJsonBundle {
  nodes: MapNodeItem[];
  roadsGeoJson: RoadFeatureCollection;
  flowArrowsGeoJson: FlowArrowFeatureCollection;
  bounds: [[number, number], [number, number]];
  center: [number, number];
}

/**
 * Returns true if a road cannot carry any pre-dispatch shipment under WP04
 * physical network rules (either closed pre-dispatch or zero dispatch capacity).
 */
export function isRoadNonTraversablePreDispatch(road: Road): boolean {
  return !road.dispatch_open || road.dispatch_capacity_kg <= 0;
}

/**
 * Computes BFS reachability from warehouse over open dispatch roads with
 * positive dispatch_capacity_kg (matching WP04 DispatchNetwork semantics).
 */
export function computeReachableNodeIds(
  warehouseId: string,
  roads: Road[]
): Set<string> {
  const adjacency = new Map<string, string[]>();
  for (const road of roads) {
    if (isRoadNonTraversablePreDispatch(road)) continue;
    const fromList = adjacency.get(road.from_id) ?? [];
    fromList.push(road.to_id);
    adjacency.set(road.from_id, fromList);

    const toList = adjacency.get(road.to_id) ?? [];
    toList.push(road.from_id);
    adjacency.set(road.to_id, toList);
  }

  const visited = new Set<string>([warehouseId]);
  const queue: string[] = [warehouseId];
  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const neighbor of adjacency.get(current) ?? []) {
      if (!visited.has(neighbor)) {
        visited.add(neighbor);
        queue.push(neighbor);
      }
    }
  }
  return visited;
}

/**
 * Generates an 18-point quadratic Bezier curve between two CANONICALLY ORDERED
 * geographic endpoints (canonFromCoord -> canonToCoord).
 * Because endpoints and sibling IDs are sorted canonically before computing the
 * perpendicular offset, parallel corridors occupy immutable distinct lanes
 * regardless of road definition direction or directed flow reversal.
 */
function buildCanonicalCorridorCoordinates(
  canonFromCoord: [number, number],
  canonToCoord: [number, number],
  siblingIndex: number,
  siblingCount: number
): [number, number][] {
  if (siblingCount <= 1) {
    return [canonFromCoord, canonToCoord];
  }

  const [x1, y1] = canonFromCoord;
  const [x2, y2] = canonToCoord;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dist = Math.hypot(dx, dy) || 0.001;

  // Unit perpendicular vector in canonical orientation
  const nx = -dy / dist;
  const ny = dx / dist;
  const spreadFactor = Math.max(0.016, Math.min(0.035, dist * 0.28));
  const offset = (siblingIndex - (siblingCount - 1) / 2) * spreadFactor;

  const cx = (x1 + x2) / 2 + nx * offset;
  const cy = (y1 + y2) / 2 + ny * offset;

  const steps = 18;
  const coords: [number, number][] = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const inv = 1 - t;
    const lon = inv * inv * x1 + 2 * inv * t * cx + t * t * x2;
    const lat = inv * inv * y1 + 2 * inv * t * cy + t * t * y2;
    coords.push([lon, lat]);
  }
  return coords;
}

/**
 * Computes clockwise compass bearing (0 = North, 90 = East) for a directed
 * segment on Web Mercator using cosine-latitude longitude scaling.
 */
function computeSegmentBearingDeg(
  from: [number, number],
  to: [number, number]
): number {
  const meanLatRad = (((from[1] + to[1]) / 2) * Math.PI) / 180;
  const dx = (to[0] - from[0]) * Math.cos(meanLatRad);
  const dy = to[1] - from[1];
  const rad = Math.atan2(dx, dy);
  return ((rad * 180) / Math.PI + 360) % 360;
}

/**
 * Samples a point and its forward tangent bearing at fraction t in [0, 1] along
 * a directed polyline so directional flow arrows sit accurately on curved edges.
 */
function samplePolylineAtFraction(
  coords: [number, number][],
  fraction: number
): { point: [number, number]; bearingDeg: number } {
  if (coords.length < 2) {
    return { point: coords[0] ?? [0, 0], bearingDeg: 0 };
  }

  const segLengths: number[] = [];
  let totalLength = 0;
  for (let i = 0; i < coords.length - 1; i += 1) {
    const len = Math.hypot(
      coords[i + 1][0] - coords[i][0],
      coords[i + 1][1] - coords[i][1]
    );
    segLengths.push(len);
    totalLength += len;
  }

  const targetDist = Math.max(0, Math.min(1, fraction)) * totalLength;
  let accum = 0;
  for (let i = 0; i < segLengths.length; i += 1) {
    const segLen = segLengths[i];
    if (accum + segLen >= targetDist || i === segLengths.length - 1) {
      const localT = segLen > 0 ? (targetDist - accum) / segLen : 0;
      const a = coords[i];
      const b = coords[i + 1];
      return {
        point: [a[0] + (b[0] - a[0]) * localT, a[1] + (b[1] - a[1]) * localT],
        bearingDeg: computeSegmentBearingDeg(a, b),
      };
    }
    accum += segLen;
  }

  const last = coords.length - 1;
  return {
    point: coords[last],
    bearingDeg: computeSegmentBearingDeg(coords[last - 1], coords[last]),
  };
}

export function buildNetworkGeoJson(params: {
  seed: NetworkSeed;
  draft: OptimizationRequest;
  activeFlows: Flow[];
  allocationsByCommunityId?: Map<string, number>;
  contextScenarioId: string | null;
  selectedNodeId: string | null;
  selectedRoadId: string | null;
  showFlows: boolean;
}): NetworkGeoJsonBundle {
  const {
    seed,
    draft,
    activeFlows,
    allocationsByCommunityId,
    contextScenarioId,
    selectedNodeId,
    selectedRoadId,
    showFlows,
  } = params;

  const reachableIds = computeReachableNodeIds(draft.warehouse_id, draft.roads);

  const referencedNodeIds = new Set<string>([draft.warehouse_id]);
  for (const road of draft.roads) {
    referencedNodeIds.add(road.from_id);
    referencedNodeIds.add(road.to_id);
  }

  const activeJunctions = seed.junctions.filter((j) =>
    referencedNodeIds.has(j.id)
  );

  const nodes: MapNodeItem[] = [
    {
      id: seed.warehouse.id,
      name: seed.warehouse.name,
      shortName: seed.warehouse.name
        .split(" (")[0]
        .replace(" Central Depot", " Depot"),
      role: "warehouse",
      latitude: seed.warehouse.latitude,
      longitude: seed.warehouse.longitude,
      accessState: "open",
      allocationKg: null,
      selected: selectedNodeId === seed.warehouse.id,
    },
    ...activeJunctions.map((j) => ({
      id: j.id,
      name: j.name,
      shortName: j.name.split(" (")[0].replace(" Corridor Junction", " Jct"),
      role: "junction" as const,
      latitude: j.latitude,
      longitude: j.longitude,
      accessState: reachableIds.has(j.id)
        ? ("open" as const)
        : ("unreachable" as const),
      allocationKg: null,
      selected: selectedNodeId === j.id,
    })),
    ...draft.communities.map((c) => {
      const incidentRoads = draft.roads.filter(
        (r) => r.from_id === c.id || r.to_id === c.id
      );
      const nonTraversableIncidentCount = incidentRoads.filter((r) =>
        isRoadNonTraversablePreDispatch(r)
      ).length;
      const isReachable = reachableIds.has(c.id);

      // Never claim unreachable merely because one parallel edge is closed/zero-cap
      const accessState: CommunityAccessState = !isReachable
        ? "unreachable"
        : nonTraversableIncidentCount > 0
          ? "partial"
          : "open";

      return {
        id: c.id,
        name: c.name,
        shortName: c.name.split(" (")[0],
        role: "community" as const,
        latitude: c.latitude,
        longitude: c.longitude,
        accessState,
        allocationKg: allocationsByCommunityId?.get(c.id) ?? null,
        selected: selectedNodeId === c.id,
      };
    }),
  ];

  const coordById = new Map<string, [number, number]>(
    nodes.map((n) => [n.id, [n.longitude, n.latitude]])
  );

  // Group undirected parallel roads and sort each sibling group canonically by road ID
  const pairGroups = new Map<string, string[]>();
  for (const road of draft.roads) {
    const key = [road.from_id, road.to_id].sort().join("::");
    const list = pairGroups.get(key) ?? [];
    list.push(road.id);
    pairGroups.set(key, list);
  }
  for (const list of pairGroups.values()) {
    list.sort((a, b) => a.localeCompare(b));
  }

  const activeScenario =
    draft.scenarios.find((s) => s.id === contextScenarioId) ??
    draft.scenarios[0] ??
    null;
  const postClosedSet = new Set(
    activeScenario?.post_dispatch_closed_road_ids ?? []
  );

  const flowByRoadId = new Map(activeFlows.map((f) => [f.road_id, f]));
  const maxFlowKg = Math.max(...activeFlows.map((f) => f.quantity_kg), 1);

  const features: RoadGeoJsonFeature[] = [];
  const arrowFeatures: FlowArrowFeature[] = [];

  for (const road of draft.roads) {
    const flow = flowByRoadId.get(road.id);
    const hasFlow = showFlows && Boolean(flow && flow.quantity_kg > 1e-7);

    // Desired directed orientation (oriented along actual flow direction when active)
    const originId = hasFlow && flow ? flow.from_id : road.from_id;
    const destId = hasFlow && flow ? flow.to_id : road.to_id;

    // Canonical endpoint ordering guarantees parallel lanes never swap when flow reverses
    const [canonFromId, canonToId] =
      road.from_id <= road.to_id
        ? [road.from_id, road.to_id]
        : [road.to_id, road.from_id];

    const canonFromCoord = coordById.get(canonFromId);
    const canonToCoord = coordById.get(canonToId);
    if (!canonFromCoord || !canonToCoord) continue;

    const pairKey = `${canonFromId}::${canonToId}`;
    const siblings = pairGroups.get(pairKey) ?? [road.id];
    const siblingIndex = siblings.indexOf(road.id);

    const canonicalCoords = buildCanonicalCorridorCoordinates(
      canonFromCoord,
      canonToCoord,
      siblingIndex,
      siblings.length
    );

    // Reverse coordinates only AFTER canonical lane computation when directed flow runs canonTo -> canonFrom
    const directedCoords =
      originId === canonToId && destId === canonFromId
        ? [...canonicalCoords].reverse()
        : canonicalCoords;

    const isNonTraversablePre = isRoadNonTraversablePreDispatch(road);
    const isZeroCapOpen = road.dispatch_open && road.dispatch_capacity_kg <= 0;
    const isClosedPost = postClosedSet.has(road.id);

    let status: RoadVisualStatus = "open";
    if (isNonTraversablePre) {
      status = "closed_pre";
    } else if (hasFlow) {
      status = "flow";
    } else if (isClosedPost) {
      status = "closed_post";
    }

    features.push({
      type: "Feature",
      properties: {
        id: road.id,
        from_id: originId,
        to_id: destId,
        distance_km: road.distance_km,
        dispatch_capacity_kg: road.dispatch_capacity_kg,
        dispatch_open: road.dispatch_open,
        zero_capacity: isZeroCapOpen,
        post_dispatch_closed: isClosedPost,
        flow_kg: hasFlow && flow ? flow.quantity_kg : 0,
        flow_ratio:
          hasFlow && flow ? Math.min(1, flow.quantity_kg / maxFlowKg) : 0,
        status,
        selected: selectedRoadId === road.id,
        is_parallel: siblings.length > 1,
        parallel_index: siblingIndex,
      },
      geometry: {
        type: "LineString",
        coordinates: directedCoords,
      },
    });

    if (status === "flow" && flow) {
      for (const frac of [0.42, 0.7]) {
        const sample = samplePolylineAtFraction(directedCoords, frac);
        arrowFeatures.push({
          type: "Feature",
          properties: {
            road_id: road.id,
            from_id: originId,
            to_id: destId,
            flow_kg: flow.quantity_kg,
            bearing_deg: sample.bearingDeg,
          },
          geometry: {
            type: "Point",
            coordinates: sample.point,
          },
        });
      }
    }
  }

  const lons = nodes.map((n) => n.longitude);
  const lats = nodes.map((n) => n.latitude);
  const minLon = Math.min(...lons);
  const maxLon = Math.max(...lons);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);

  const padLon = Math.max(0.035, (maxLon - minLon) * 0.14);
  const padLat = Math.max(0.025, (maxLat - minLat) * 0.14);

  const bounds: [[number, number], [number, number]] = [
    [minLon - padLon, minLat - padLat],
    [maxLon + padLon, maxLat + padLat],
  ];

  const center: [number, number] = [
    (minLon + maxLon) / 2,
    (minLat + maxLat) / 2,
  ];

  return {
    nodes,
    roadsGeoJson: {
      type: "FeatureCollection",
      features,
    },
    flowArrowsGeoJson: {
      type: "FeatureCollection",
      features: arrowFeatures,
    },
    bounds,
    center,
  };
}
