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

    // Group undirected parallel roads so shared endpoints curve cleanly apart
    const pairCounts = new Map<string, string[]>();
    for (const road of draft.roads) {
      const pairKey = [road.from_id, road.to_id].sort().join("::");
      const list = pairCounts.get(pairKey) ?? [];
      list.push(road.id);
      pairCounts.set(pairKey, list);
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

  function computeRoadPath(road: Road): {
    d: string;
    labelX: number;
    labelY: number;
  } | null {
    const a = nodeMap.get(road.from_id);
    const b = nodeMap.get(road.to_id);
    if (!a || !b) return null;

    const pairKey = [road.from_id, road.to_id].sort().join("::");
    const siblings = parallelGroups.get(pairKey) ?? [road.id];
    const index = siblings.indexOf(road.id);

    const midX = (a.x + b.x) / 2;
    const midY = (a.y + b.y) / 2;

    if (siblings.length === 1) {
      return {
        d: `M ${a.x} ${a.y} L ${b.x} ${b.y}`,
        labelX: midX,
        labelY: midY,
      };
    }

    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const offset = (index - (siblings.length - 1) / 2) * 34;

    const cx = midX + nx * offset;
    const cy = midY + ny * offset;

    return {
      d: `M ${a.x} ${a.y} Q ${cx} ${cy} ${b.x} ${b.y}`,
      labelX: (a.x + 2 * cx + b.x) / 4,
      labelY: (a.y + 2 * cy + b.y) / 4,
    };
  }

  return (
    <div className="wv-panel flex flex-col overflow-hidden rounded-lg border border-line bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface-subtle px-4 py-2.5">
        <div>
          <h2 className="text-heading font-semibold text-ink">
            Zanskar dispatch corridor schematic
          </h2>
          <p className="text-compact text-ink-muted">
            Coordinate-projected network preview (simplified corridor edges, not surveyed road geometry; MapLibre layer mounted in WP08)
          </p>
        </div>
        <span className="text-compact font-medium text-ink-secondary tabular-nums">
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
          </defs>
          <rect width={VIEW_WIDTH} height={VIEW_HEIGHT} fill="url(#wv-grid)" />

          {/* Valley river orientation line (Zanskar / Tsarap confluence context) */}
          <path
            d="M 45 275 C 190 250, 290 290, 415 245 C 510 205, 560 120, 650 35"
            fill="none"
            stroke="#CBE0EA"
            strokeWidth="12"
            strokeLinecap="round"
            opacity="0.7"
          />

          {/* Road edges */}
          {draft.roads.map((road) => {
            const geom = computeRoadPath(road);
            if (!geom) return null;

            const isClosedPre = !road.dispatch_open;
            const isClosedPost = postDispatchClosedSet.has(road.id);
            const flow = flowByRoadId.get(road.id);
            const hasFlow = Boolean(flow && flow.quantity_kg > 1e-7);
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
