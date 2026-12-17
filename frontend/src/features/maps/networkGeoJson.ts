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

export interface NetworkGeoJsonBundle {
  nodes: MapNodeItem[];
  roadsGeoJson: RoadFeatureCollection;
  bounds: [[number, number], [number, number]];
  center: [number, number];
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
    if (!road.dispatch_open || road.dispatch_capacity_kg <= 0) continue;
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
 * Generates an 18-point quadratic Bezier curve between two geographic endpoints.
 * Parallel edges sharing endpoints receive opposite perpendicular offsets so
 * each corridor is visually distinct and individually clickable.
 */
function buildCorridorCoordinates(
  fromCoord: [number, number],
  toCoord: [number, number],
  siblingIndex: number,
  siblingCount: number
): [number, number][] {
  if (siblingCount <= 1) {
    return [fromCoord, toCoord];
  }

  const [x1, y1] = fromCoord;
  const [x2, y2] = toCoord;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dist = Math.hypot(dx, dy) || 0.001;

  // Unit perpendicular vector scaled proportionally to corridor length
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
      shortName: seed.warehouse.name.split(" (")[0].replace(" Central Depot", " Depot"),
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
      const closedIncidentCount = incidentRoads.filter(
        (r) => !r.dispatch_open
      ).length;
      const isReachable = reachableIds.has(c.id);

      // Never claim unreachable merely because one parallel edge is closed
      const accessState: CommunityAccessState = !isReachable
        ? "unreachable"
        : closedIncidentCount > 0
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

  // Group undirected parallel roads
  const pairGroups = new Map<string, string[]>();
  for (const road of draft.roads) {
    const key = [road.from_id, road.to_id].sort().join("::");
    const list = pairGroups.get(key) ?? [];
    list.push(road.id);
    pairGroups.set(key, list);
  }

  const activeScenario =
    draft.scenarios.find((s) => s.id === contextScenarioId) ??
    draft.scenarios[0] ??
    null;
  const postClosedSet = new Set(
    activeScenario?.post_dispatch_closed_road_ids ?? []
  );

  const flowByRoadId = new Map(activeFlows.map((f) => [f.road_id, f]));
  const maxFlowKg = Math.max(
    ...activeFlows.map((f) => f.quantity_kg),
    1
  );

  const features: RoadGeoJsonFeature[] = [];
  for (const road of draft.roads) {
    const flow = flowByRoadId.get(road.id);
    const hasFlow = showFlows && Boolean(flow && flow.quantity_kg > 1e-7);

    // Orient directed flow edges along actual flow direction
    const originId = hasFlow && flow ? flow.from_id : road.from_id;
    const destId = hasFlow && flow ? flow.to_id : road.to_id;

    const fromCoord = coordById.get(originId);
    const toCoord = coordById.get(destId);
    if (!fromCoord || !toCoord) continue;

    const pairKey = [road.from_id, road.to_id].sort().join("::");
    const siblings = pairGroups.get(pairKey) ?? [road.id];
    const siblingIndex = siblings.indexOf(road.id);

    const isClosedPre = !road.dispatch_open;
    const isClosedPost = postClosedSet.has(road.id);

    let status: RoadVisualStatus = "open";
    if (isClosedPre) {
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
        coordinates: buildCorridorCoordinates(
          fromCoord,
          toCoord,
          siblingIndex,
          siblings.length
        ),
      },
    });
  }

  const lons = nodes.map((n) => n.longitude);
  const lats = nodes.map((n) => n.latitude);
  const minLon = Math.min(...lons);
  const maxLon = Math.max(...lons);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);

  // Add subtle geographic margin for single-node/small fixtures
  const padLon = Math.max(0.035, (maxLon - minLon) * 0.14);
  const padLat = Math.max(0.025, (maxLat - minLat) * 0.14);

  const bounds: [[number, number], [number, number]] = [
    [minLon - padLon, minLat - padLat],
    [maxLon + padLon, maxLat + padLat],
  ];

  const center: [number, number] = [(minLon + maxLon) / 2, (minLat + maxLat) / 2];

  return {
    nodes,
    roadsGeoJson: {
      type: "FeatureCollection",
      features,
    },
    bounds,
    center,
  };
}
