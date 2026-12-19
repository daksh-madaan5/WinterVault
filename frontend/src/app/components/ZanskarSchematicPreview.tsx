import { useMemo } from "react";
import type {
  Flow,
  NetworkSeed,
  OptimizationRequest,
  Road,
} from "@contracts/ts/index";
import { formatKg } from "@/app/state/workspaceUtils";
import { computeReachableNodeIds } from "@/features/maps/networkGeoJson";

interface ZanskarSchematicPreviewProps {
  seed: NetworkSeed;
  draft: OptimizationRequest;
  selectedNodeId: string | null;
  selectedRoadId: string | null;
  activeFlows: Flow[];
  contextScenarioId: string | null;
  onSelectNode: (nodeId: string) => void;
  onSelectRoad: (roadId: string) => void;
  compact?: boolean;
}

interface ProjectedNode {
  id: string;
  name: string;
  role: "warehouse" | "junction" | "community";
  latitude: number;
  longitude: number;
  coordinateSource: "seed" | "synthetic_fallback";
  x: number;
  y: number;
  reachable: boolean;
}

const VIEW_WIDTH = 720;
const VIEW_HEIGHT = 420;
const PAD_X = 88;
const PAD_Y = 56;

export function ZanskarSchematicPreview({
  seed,
  draft,
  selectedNodeId,
  selectedRoadId,
  activeFlows,
  contextScenarioId,
  onSelectNode,
  onSelectRoad,
  compact = false,
}: ZanskarSchematicPreviewProps) {
  const { nodes, nodeMap, parallelGroups } = useMemo(() => {
    const reachableIds = computeReachableNodeIds(
      draft.warehouse_id,
      draft.roads
    );
    const seedJunctionById = new Map(seed.junctions.map((j) => [j.id, j]));
    const warehouseName =
      seed.warehouse.id === draft.warehouse_id
        ? seed.warehouse.name.split(" (")[0].replace(" Central Depot", " Depot")
        : draft.warehouse_id;

    const baseNodes: Array<Omit<ProjectedNode, "x" | "y">> = [
      {
        id: draft.warehouse_id,
        name: warehouseName,
        role: "warehouse",
        latitude: seed.warehouse.latitude,
        longitude: seed.warehouse.longitude,
        coordinateSource:
          seed.warehouse.id === draft.warehouse_id
            ? "seed"
            : "synthetic_fallback",
        reachable: true,
      },
      ...draft.communities.map((c) => ({
        id: c.id,
        name: c.name.split(" (")[0],
        role: "community" as const,
        latitude: c.latitude,
        longitude: c.longitude,
        coordinateSource: "seed" as const,
        reachable: reachableIds.has(c.id),
      })),
    ];

    const baseCoordById = new Map<string, [number, number]>(
      baseNodes.map((n) => [n.id, [n.longitude, n.latitude]])
    );

    const referencedNodeIds = new Set<string>([draft.warehouse_id]);
    for (const r of draft.roads) {
      referencedNodeIds.add(r.from_id);
      referencedNodeIds.add(r.to_id);
    }

    const junctionItems: Array<Omit<ProjectedNode, "x" | "y">> = [];
    for (const jId of draft.junction_ids) {
      if (!referencedNodeIds.has(jId)) continue;
      const sj = seedJunctionById.get(jId);
      if (sj) {
        junctionItems.push({
          id: sj.id,
          name: sj.name.split(" (")[0].replace(" Corridor Junction", " Jct"),
          role: "junction",
          latitude: sj.latitude,
          longitude: sj.longitude,
          coordinateSource: "seed",
          reachable: reachableIds.has(sj.id),
        });
      } else {
        const neighbors: [number, number][] = [];
        for (const r of draft.roads) {
          if (r.from_id === jId && baseCoordById.has(r.to_id)) {
            neighbors.push(baseCoordById.get(r.to_id)!);
          } else if (r.to_id === jId && baseCoordById.has(r.from_id)) {
            neighbors.push(baseCoordById.get(r.from_id)!);
          }
        }
        const avgLon =
          neighbors.length > 0
            ? neighbors.reduce((s, p) => s + p[0], 0) / neighbors.length
            : seed.warehouse.longitude;
        const avgLat =
          neighbors.length > 0
            ? neighbors.reduce((s, p) => s + p[1], 0) / neighbors.length
            : seed.warehouse.latitude;
        junctionItems.push({
          id: jId,
          name: jId,
          role: "junction",
          latitude: avgLat,
          longitude: avgLon,
          coordinateSource: "synthetic_fallback",
          reachable: reachableIds.has(jId),
        });
      }
    }

    const rawNodes = [baseNodes[0], ...junctionItems, ...baseNodes.slice(1)];

    const lats = rawNodes.map((n) => n.latitude);
    const lons = rawNodes.map((n) => n.longitude);
    const minLat = Math.min(...lats);
    const maxLat = Math.max(...lats);
    const minLon = Math.min(...lons);
    const maxLon = Math.max(...lons);

    const spanLon = Math.max(maxLon - minLon, 0.01);
    const spanLat = Math.max(maxLat - minLat, 0.01);

    const projected: ProjectedNode[] = rawNodes.map((n) => ({
      ...n,
      x: PAD_X + ((n.longitude - minLon) / spanLon) * (VIEW_WIDTH - PAD_X * 2),
      y:
        VIEW_HEIGHT -
        PAD_Y -
        ((n.latitude - minLat) / spanLat) * (VIEW_HEIGHT - PAD_Y * 2),
    }));

    const byId = new Map(projected.map((n) => [n.id, n]));

    const pairCounts = new Map<string, string[]>();
    for (const road of draft.roads) {
      const pairKey = [road.from_id, road.to_id].sort().join("::");
      const list = pairCounts.get(pairKey) ?? [];
      list.push(road.id);
      pairCounts.set(pairKey, list);
    }
    for (const list of pairCounts.values()) {
      list.sort((a, b) => a.localeCompare(b));
    }

    return { nodes: projected, nodeMap: byId, parallelGroups: pairCounts };
  }, [seed, draft]);

  const activeScenario = useMemo(
    () =>
      draft.scenarios.find((s) => s.id === contextScenarioId) ??
      draft.scenarios[0] ??
      null,
    [draft.scenarios, contextScenarioId]
  );

  const postDispatchClosedSet = useMemo(
    () => new Set(activeScenario?.post_dispatch_closed_road_ids ?? []),
    [activeScenario]
  );

  const flowByRoadId = useMemo(
    () => new Map(activeFlows.map((f) => [f.road_id, f])),
    [activeFlows]
  );

  function computeRoadPath(
    road: Road,
    originId: string,
    destId: string
  ): {
    d: string;
    labelX: number;
    labelY: number;
  } | null {
    const [canonFromId, canonToId] =
      road.from_id <= road.to_id
        ? [road.from_id, road.to_id]
        : [road.to_id, road.from_id];

    const canonA = nodeMap.get(canonFromId);
    const canonB = nodeMap.get(canonToId);
    if (!canonA || !canonB) return null;

    const reversed = originId === canonToId && destId === canonFromId;
    const startNode = reversed ? canonB : canonA;
    const endNode = reversed ? canonA : canonB;

    const pairKey = `${canonFromId}::${canonToId}`;
    const siblings = parallelGroups.get(pairKey) ?? [road.id];
    const index = siblings.indexOf(road.id);

    const midX = (canonA.x + canonB.x) / 2;
    const midY = (canonA.y + canonB.y) / 2;

    if (siblings.length === 1) {
      return {
        d: `M ${startNode.x} ${startNode.y} L ${endNode.x} ${endNode.y}`,
        labelX: midX,
        labelY: midY,
      };
    }

    const dx = canonB.x - canonA.x;
    const dy = canonB.y - canonA.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const offset = (index - (siblings.length - 1) / 2) * 34;

    const cx = midX + nx * offset;
    const cy = midY + ny * offset;

    return {
      d: `M ${startNode.x} ${startNode.y} Q ${cx} ${cy} ${endNode.x} ${endNode.y}`,
      labelX: (canonA.x + 2 * cx + canonB.x) / 4,
      labelY: (canonA.y + 2 * cy + canonB.y) / 4,
    };
  }

  const warehouseDisplay =
    nodes.find((n) => n.role === "warehouse")?.name ?? draft.warehouse_id;
  const junctionCount = nodes.filter((n) => n.role === "junction").length;

  return (
    <div className="flex flex-col overflow-hidden rounded-md bg-surface">
      {!compact && (
        <div className="flex flex-wrap items-center justify-between gap-xs border-b border-border bg-surface-soft px-md py-sm">
          <div>
            <h2 className="font-ui text-ui font-semibold text-ink">
              Zanskar dispatch corridor schematic fallback
            </h2>
            <p className="font-body text-caption text-muted">
              Coordinate-projected network fallback (simplified corridor edges,
              not surveyed road geometry)
            </p>
          </div>
          <span className="font-mono text-technical text-muted tabular-nums">
            {draft.communities.length} communities · {draft.roads.length} roads
          </span>
        </div>
      )}

      <div className="relative bg-canvas">
        <svg
          role="img"
          aria-label={`Interactive Zanskar supply network schematic showing ${warehouseDisplay}, ${junctionCount} transit junction${junctionCount === 1 ? "" : "s"}, ${draft.communities.length} communit${draft.communities.length === 1 ? "y" : "ies"}, and ${draft.roads.length} corridor road${draft.roads.length === 1 ? "" : "s"}`}
          viewBox={`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`}
          className="block h-auto w-full"
        >
          <defs>
            <pattern
              id="wv-grid"
              width="48"
              height="48"
              patternUnits="userSpaceOnUse"
            >
              <path
                d="M 48 0 L 0 0 0 48"
                fill="none"
                stroke="#E4DFD4"
                strokeWidth="1"
              />
            </pattern>
            <marker
              id="wv-flow-arrow-svg"
              viewBox="0 0 10 10"
              refX="6"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 1 1 L 9 5 L 1 9 L 3 5 z" fill="#1A3A3A" />
            </marker>
          </defs>
          <rect width={VIEW_WIDTH} height={VIEW_HEIGHT} fill="url(#wv-grid)" />

          {/* Road edges (keyboard operable via role="button" + Enter/Space) */}
          {draft.roads.map((road) => {
            const isClosedPre = !road.dispatch_open;
            const isZeroCap = road.dispatch_open && road.dispatch_capacity_kg <= 0;
            const isBlockedPre = isClosedPre || isZeroCap;
            const isClosedPost = postDispatchClosedSet.has(road.id);
            const flow = flowByRoadId.get(road.id);
            const hasFlow =
              !isBlockedPre && Boolean(flow && flow.quantity_kg > 1e-7);
            const originId = hasFlow && flow ? flow.from_id : road.from_id;
            const destId = hasFlow && flow ? flow.to_id : road.to_id;
            const geom = computeRoadPath(road, originId, destId);
            if (!geom) return null;
            const isSelected = selectedRoadId === road.id;

            let stroke = "#5A5A54";
            let strokeWidth = 2.6;
            let dashArray: string | undefined;

            if (isClosedPre) {
              stroke = "#A12626";
              strokeWidth = 2.6;
              dashArray = "6 5";
            } else if (isZeroCap) {
              stroke = "#62625D";
              strokeWidth = 2.8;
              dashArray = "2 3";
            } else if (hasFlow) {
              stroke = "#1A3A3A";
              strokeWidth = 4.6;
            } else if (isClosedPost) {
              stroke = "#805000";
              strokeWidth = 2.8;
              dashArray = "2 4";
            }

            const statusDesc = isClosedPre
              ? "closed pre-dispatch"
              : isZeroCap
                ? "zero capacity blocked"
                : hasFlow && flow
                  ? `active flow ${formatKg(flow.quantity_kg, 0)}`
                  : isClosedPost
                    ? "contextual post-dispatch closure"
                    : "open pre-dispatch";

            return (
              <g key={road.id}>
                {/* Selected outer halo behind road status */}
                {isSelected && (
                  <path
                    d={geom.d}
                    fill="none"
                    stroke="#63C8C1"
                    strokeWidth={strokeWidth + 6}
                    strokeLinecap="round"
                    pointerEvents="none"
                  />
                )}
                {/* Wide keyboard & pointer hit target */}
                <path
                  d={geom.d}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={18}
                  className="cursor-pointer"
                  role="button"
                  tabIndex={0}
                  aria-label={`Inspect corridor ${road.id} (${statusDesc}, ${formatKg(road.dispatch_capacity_kg, 0)} capacity)`}
                  onClick={() => onSelectRoad(road.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onSelectRoad(road.id);
                    }
                  }}
                />
                <path
                  d={geom.d}
                  fill="none"
                  stroke={stroke}
                  strokeWidth={strokeWidth}
                  strokeDasharray={dashArray}
                  strokeLinecap="round"
                  markerMid={hasFlow ? "url(#wv-flow-arrow-svg)" : undefined}
                  markerEnd={hasFlow ? "url(#wv-flow-arrow-svg)" : undefined}
                  pointerEvents="none"
                />
                {isClosedPre && (
                  <g
                    transform={`translate(${geom.labelX}, ${geom.labelY})`}
                    pointerEvents="none"
                  >
                    <circle
                      r={7}
                      fill="#FCE8E5"
                      stroke="#A12626"
                      strokeWidth={1.5}
                    />
                    <path
                      d="M -3 -3 L 3 3 M 3 -3 L -3 3"
                      stroke="#A12626"
                      strokeWidth={1.6}
                    />
                  </g>
                )}
                {isSelected && (
                  <g pointerEvents="none">
                    <rect
                      x={geom.labelX - 54}
                      y={geom.labelY - 12}
                      width={108}
                      height={22}
                      rx={4}
                      fill="#111111"
                    />
                    <text
                      x={geom.labelX}
                      y={geom.labelY + 3}
                      textAnchor="middle"
                      fill="#FFFFFF"
                      fontSize="11"
                      fontWeight="500"
                      fontFamily="IBM Plex Mono, monospace"
                    >
                      {formatKg(road.dispatch_capacity_kg, 0)}
                    </text>
                  </g>
                )}
              </g>
            );
          })}

          {/* Nodes */}
          {nodes.map((node) => {
            const isSelected = selectedNodeId === node.id;
            const isWarehouse = node.role === "warehouse";
            const isJunction = node.role === "junction";

            const labelOffsetY =
              node.id === "COM_ZANGLA"
                ? -18
                : node.id === "WH_PADUM"
                  ? 26
                  : node.id === "JNC_RINAM"
                    ? -16
                    : 24;

            return (
              <g
                key={node.id}
                transform={`translate(${node.x}, ${node.y})`}
                className="cursor-pointer"
                onClick={() => onSelectNode(node.id)}
                role="button"
                tabIndex={0}
                aria-label={`Inspect ${node.name} (${node.role}${
                  node.coordinateSource === "synthetic_fallback"
                    ? ", estimated midpoint position"
                    : ""
                })`}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelectNode(node.id);
                  }
                }}
              >
                {isSelected && (
                  <circle
                    r={isWarehouse ? 18 : 15}
                    fill="none"
                    stroke="#176B70"
                    strokeWidth={2.5}
                    strokeDasharray="3 2"
                  />
                )}

                {isWarehouse ? (
                  <rect
                    x={-11}
                    y={-11}
                    width={22}
                    height={22}
                    rx={3}
                    fill="#111111"
                    stroke="#63C8C1"
                    strokeWidth={2.5}
                  />
                ) : isJunction ? (
                  <polygon
                    points="0,-9 9,0 0,9 -9,0"
                    fill="#FFFFFF"
                    stroke="#111111"
                    strokeWidth={2.25}
                  />
                ) : (
                  <circle
                    r={8.5}
                    fill={node.reachable ? "#FFFFFF" : "#FCE8E5"}
                    stroke={node.reachable ? "#1A3A3A" : "#A12626"}
                    strokeWidth={2.5}
                  />
                )}

                {!isWarehouse && !isJunction && (
                  <circle
                    r={3}
                    fill={node.reachable ? "#1A3A3A" : "#A12626"}
                  />
                )}

                <text
                  y={labelOffsetY}
                  textAnchor="middle"
                  fill="#111111"
                  fontSize="12.5"
                  fontWeight={isWarehouse || isSelected ? "700" : "600"}
                  fontFamily="Inter, system-ui, sans-serif"
                  stroke="#F8F6EF"
                  strokeWidth="3.5"
                  paintOrder="stroke"
                >
                  {node.name}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Explicit accessible map legend and OSM attribution (fixed legacy classes — Defect #1) */}
      <div className="flex flex-wrap items-center justify-between gap-sm border-t border-border bg-surface px-md py-sm text-caption text-body">
        <div className="flex flex-wrap items-center gap-x-md gap-y-1.5">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-3 w-3 rounded-[2px] border-2 border-action bg-ink" />
            <span>Warehouse ({warehouseDisplay})</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rotate-45 border-2 border-ink bg-surface" />
            <span>Transit junction</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-full border-2 border-deep-teal bg-surface" />
            <span>Community</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-5 bg-[#5A5A54]" />
            <span>Open road</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-5 border-t-2 border-dashed border-error" />
            <span>Pre-dispatch closed (×)</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-5 border-t-2 border-dotted border-warning" />
            <span>Post-dispatch context</span>
          </span>
        </div>
        <span className="font-mono text-technical text-muted">
          Coordinates: © OpenStreetMap contributors (ODbL 1.0)
          {nodes.some((n) => n.coordinateSource === "synthetic_fallback")
            ? " · Synthetic midpoint fallback position(s) used for unmatched snapshot node(s) (not surveyed OSM coordinates)."
            : ""}
        </span>
      </div>
    </div>
  );
}
