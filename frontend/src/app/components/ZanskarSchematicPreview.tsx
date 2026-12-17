import { useMemo } from "react";
import type {
  Flow,
  NetworkSeed,
  OptimizationRequest,
  Road,
} from "@contracts/ts/index";
import { formatKg } from "@/app/state/workspaceUtils";

interface ZanskarSchematicPreviewProps {
  seed: NetworkSeed;
  draft: OptimizationRequest;
  selectedNodeId: string | null;
  selectedRoadId: string | null;
  activeFlows: Flow[];
  contextScenarioId: string | null;
  onSelectNode: (nodeId: string) => void;
  onSelectRoad: (roadId: string) => void;
}

interface ProjectedNode {
  id: string;
  name: string;
  role: "warehouse" | "junction" | "community";
  latitude: number;
  longitude: number;
  x: number;
  y: number;
}

const VIEW_WIDTH = 720;
const VIEW_HEIGHT = 440;
const PAD_X = 88;
const PAD_Y = 58;

export function ZanskarSchematicPreview({
  seed,
  draft,
  selectedNodeId,
  selectedRoadId,
  activeFlows,
  contextScenarioId,
  onSelectNode,
  onSelectRoad,
}: ZanskarSchematicPreviewProps) {
  const { nodes, nodeMap, parallelGroups } = useMemo(() => {
    const rawNodes: Array<Omit<ProjectedNode, "x" | "y">> = [
      {
        id: seed.warehouse.id,
        name: "Padum Depot",
        role: "warehouse",
        latitude: seed.warehouse.latitude,
        longitude: seed.warehouse.longitude,
      },
      ...seed.junctions.map((j) => ({
        id: j.id,
        name: j.name.split(" (")[0],
        role: "junction" as const,
        latitude: j.latitude,
        longitude: j.longitude,
      })),
      ...draft.communities.map((c) => ({
        id: c.id,
        name: c.name.split(" (")[0],
        role: "community" as const,
        latitude: c.latitude,
        longitude: c.longitude,
      })),
    ];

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

    // Group undirected parallel roads and sort canonically by road ID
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
  }, [seed, draft.communities, draft.roads]);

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

  return (
    <div className="flex flex-col overflow-hidden rounded-panel bg-light-surface-container-lowest shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 bg-light-surface-container-low px-4 py-2.5">
        <div>
          <h2 className="font-headline text-headline-sm text-dark-green-ink">
            Zanskar dispatch corridor schematic fallback
          </h2>
          <p className="font-body text-body-sm text-light-on-surface-variant">
            Coordinate-projected network fallback (simplified corridor edges, not surveyed road geometry)
          </p>
        </div>
        <span className="font-label text-label-sm text-light-on-surface-variant tabular-nums">
          {draft.communities.length} communities · {draft.roads.length} roads
        </span>
      </div>

      <div className="relative bg-[#EFF4EE]">
        <svg
          role="img"
          aria-label="Interactive Zanskar supply network schematic showing Padum depot, Rinam junction, five communities, and nine corridor roads"
          viewBox={`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`}
          className="block h-auto w-full"
        >
          {/* Subtle topographic contour grid */}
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
                stroke="#DCE6DA"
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
              <path d="M 1 1 L 9 5 L 1 9 L 3 5 z" fill="#123524" />
            </marker>
          </defs>
          <rect width={VIEW_WIDTH} height={VIEW_HEIGHT} fill="url(#wv-grid)" />

          {/* Road edges */}
          {draft.roads.map((road) => {
            const isClosedPre =
              !road.dispatch_open || road.dispatch_capacity_kg <= 0;
            const isClosedPost = postDispatchClosedSet.has(road.id);
            const flow = flowByRoadId.get(road.id);
            const hasFlow =
              !isClosedPre && Boolean(flow && flow.quantity_kg > 1e-7);
            const originId = hasFlow && flow ? flow.from_id : road.from_id;
            const destId = hasFlow && flow ? flow.to_id : road.to_id;
            const geom = computeRoadPath(road, originId, destId);
            if (!geom) return null;
            const isSelected = selectedRoadId === road.id;

            let stroke = "#2B5B44";
            let strokeWidth = 2.5;
            let dashArray: string | undefined;

            if (isClosedPre) {
              stroke = "#B91C1C";
              strokeWidth = 2.5;
              dashArray = "6 5";
            } else if (hasFlow) {
              stroke = "#0F291E";
              strokeWidth = 4.5;
            } else if (isClosedPost) {
              stroke = "#B45309";
              strokeWidth = 2.75;
              dashArray = "3 4";
            }

            if (isSelected) {
              strokeWidth += 1.5;
            }

            return (
              <g key={road.id}>
                {/* Wide transparent hit target for accessible clicking */}
                <path
                  d={geom.d}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={16}
                  className="cursor-pointer"
                  onClick={() => onSelectRoad(road.id)}
                />
                {hasFlow && (
                  <path
                    d={geom.d}
                    fill="none"
                    stroke="#9FE870"
                    strokeWidth={strokeWidth + 4}
                    strokeLinecap="round"
                    opacity="0.85"
                    pointerEvents="none"
                  />
                )}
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
                {isSelected && (
                  <g pointerEvents="none">
                    <rect
                      x={geom.labelX - 52}
                      y={geom.labelY - 12}
                      width={104}
                      height={22}
                      rx={4}
                      fill="#0F291E"
                    />
                    <text
                      x={geom.labelX}
                      y={geom.labelY + 3}
                      textAnchor="middle"
                      fill="#F2F7F3"
                      fontSize="11"
                      fontWeight="600"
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
                aria-label={`Inspect ${node.name} (${node.role})`}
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
                    stroke="#14532D"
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
                    rx={4}
                    fill="#0F291E"
                    stroke="#9FE870"
                    strokeWidth={2.5}
                  />
                ) : isJunction ? (
                  <polygon
                    points="0,-9 9,0 0,9 -9,0"
                    fill="#FFFFFF"
                    stroke="#0F291E"
                    strokeWidth={2.25}
                  />
                ) : (
                  <circle
                    r={8.5}
                    fill="#FFFFFF"
                    stroke="#14532D"
                    strokeWidth={2.5}
                  />
                )}

                {!isWarehouse && !isJunction && (
                  <circle r={3} fill="#14532D" />
                )}

                <text
                  y={labelOffsetY}
                  textAnchor="middle"
                  fill="#102018"
                  fontSize="12.5"
                  fontWeight={isWarehouse || isSelected ? "700" : "600"}
                  stroke="#EFF4EE"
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

      {/* Explicit accessible map legend and OSM attribution */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-surface px-4 py-2.5 text-compact text-ink-secondary">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-3 w-3 rounded-sm border-2 border-[#9FE870] bg-[#0F291E]" />
            <span>Warehouse (Padum)</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rotate-45 border-2 border-[#0F291E] bg-white" />
            <span>Transit junction</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-full border-2 border-[#14532D] bg-white" />
            <span>Community</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-5 bg-[#2B5B44]" />
            <span>Open road</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-5 border-t-2 border-dashed border-[#B91C1C]" />
            <span>Pre-dispatch closed</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-5 border-t-2 border-dotted border-[#B45309]" />
            <span>Post-dispatch context closure</span>
          </span>
        </div>
        <span className="text-ink-muted">
          Coordinates: © OpenStreetMap contributors (ODbL 1.0)
        </span>
      </div>
    </div>
  );
}
