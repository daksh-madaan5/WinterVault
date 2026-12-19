import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import {
  AlertTriangle,
  Eye,
  EyeOff,
  Maximize2,
  Minus,
  Mountain,
  Plus,
} from "lucide-react";
import type {
  Allocation,
  Flow,
  NetworkSeed,
  OptimizationRequest,
} from "@contracts/ts/index";
import { formatKg } from "@/app/state/workspaceUtils";
import { ZanskarSchematicPreview } from "@/app/components/ZanskarSchematicPreview";
import {
  resolveLabelPlacements,
  type LabelPlacement,
  type ProjectedLabelCandidate,
} from "./labelCollision";
import { buildNetworkGeoJson, type MapNodeItem } from "./networkGeoJson";
import {
  createClosedXImageData,
  createFlowArrowImageData,
  createZanskarTerrainStyle,
  detectWebGLSupport,
  TERRAIN_ATTRIBUTION_TEXT,
} from "./terrainConfig";

export type TerrainMapMode = "overview" | "optimize" | "plan";

export interface ZanskarTerrainMapProps {
  mode: TerrainMapMode;
  seed: NetworkSeed;
  draft: OptimizationRequest;
  selectedNodeId: string | null;
  selectedRoadId: string | null;
  activeFlows: Flow[];
  allocations?: Allocation[];
  contextScenarioId: string | null;
  onSelectNode: (nodeId: string) => void;
  onSelectRoad: (roadId: string) => void;
  /** Optional test/diagnostic override to verify fallback UI deterministically. */
  forceFallbackReason?: "webgl_unavailable" | "terrain_tiles_failed" | null;
}

interface MarkerHandle {
  node: MapNodeItem;
  marker: maplibregl.Marker;
  pillEl: HTMLSpanElement | null;
  dotRadius: number;
  labelText: string;
}

function getMarkerPriority(node: MapNodeItem): number {
  if (node.selected) return 100;
  if (node.role === "warehouse") return 80;
  if (node.role === "community") {
    return (
      60 + (node.allocationKg !== null ? Math.min(15, node.allocationKg / 1000) : 0)
    );
  }
  return 30;
}

function applyPillPlacement(
  pill: HTMLSpanElement,
  placement: LabelPlacement,
  dotRadius: number
) {
  if (placement === "hidden") {
    pill.style.opacity = "0";
    pill.style.pointerEvents = "none";
    pill.setAttribute("aria-hidden", "true");
    return;
  }

  pill.style.opacity = "1";
  pill.style.pointerEvents = "auto";
  pill.removeAttribute("aria-hidden");

  const gap = 5;
  pill.style.top = "";
  pill.style.bottom = "";
  pill.style.left = "";
  pill.style.right = "";
  pill.style.transform = "";

  switch (placement) {
    case "bottom":
      pill.style.top = `calc(50% + ${dotRadius + gap}px)`;
      pill.style.left = "50%";
      pill.style.transform = "translateX(-50%)";
      break;
    case "top":
      pill.style.bottom = `calc(50% + ${dotRadius + gap}px)`;
      pill.style.left = "50%";
      pill.style.transform = "translateX(-50%)";
      break;
    case "right":
      pill.style.left = `calc(50% + ${dotRadius + gap}px)`;
      pill.style.top = "50%";
      pill.style.transform = "translateY(-50%)";
      break;
    case "left":
      pill.style.right = `calc(50% + ${dotRadius + gap}px)`;
      pill.style.top = "50%";
      pill.style.transform = "translateY(-50%)";
      break;
  }
}

function buildMarkerElement(
  node: MapNodeItem,
  mode: TerrainMapMode,
  showLabels: boolean,
  onSelect: () => void
): {
  element: HTMLButtonElement;
  pillEl: HTMLSpanElement | null;
  dotRadius: number;
  labelText: string;
} {
  const compact = mode === "plan";

  const labelText =
    node.role === "warehouse"
      ? node.shortName
      : node.allocationKg !== null && (mode === "optimize" || mode === "plan")
        ? `${node.shortName} · ${formatKg(node.allocationKg, 0)}`
        : node.shortName;

  const btn = document.createElement("button");
  btn.type = "button";
  // Visible focus indicator applied via .wv-map-marker:focus-visible .wv-map-marker-dot (WCAG 2.4.7)
  btn.className = "wv-map-marker group focus-visible:outline-none";
  btn.style.display = "inline-flex";
  btn.style.alignItems = "center";
  btn.style.justifyContent = "center";
  btn.style.cursor = "pointer";
  btn.style.background = "transparent";
  btn.style.border = "0";
  btn.style.padding = "0";
  const fallbackSuffix =
    node.coordinateSource === "synthetic_fallback"
      ? ", estimated midpoint position"
      : "";
  btn.title = `${labelText}${
    node.coordinateSource === "synthetic_fallback"
      ? " (estimated midpoint position)"
      : ""
  }`;
  btn.setAttribute(
    "aria-label",
    `Inspect ${node.shortName} (${node.role}${
      node.allocationKg !== null
        ? `, ${formatKg(node.allocationKg, 0)} allocated`
        : ""
    }${fallbackSuffix})`
  );
  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    onSelect();
  });

  const dot = document.createElement("span");
  dot.className = "wv-map-marker-dot";
  let dotRadius = 11;

  if (node.role === "warehouse") {
    // Warehouse = crisp square (DESIGN.md §12)
    dotRadius = compact ? 13 : 17;
    dot.textContent = compact ? "H" : "HUB";
    dot.style.display = "inline-flex";
    dot.style.alignItems = "center";
    dot.style.justifyContent = "center";
    dot.style.width = `${dotRadius * 2}px`;
    dot.style.height = `${dotRadius * 2}px`;
    dot.style.borderRadius = "4px";
    dot.style.background = "#111111";
    dot.style.color = "#63C8C1";
    dot.style.border = node.selected
      ? "3px solid #63C8C1"
      : "2px solid #63C8C1";
    dot.style.fontFamily = '"IBM Plex Mono", monospace';
    dot.style.fontWeight = "500";
    dot.style.fontSize = compact ? "10px" : "11px";
    dot.style.boxShadow = node.selected
      ? "0 0 0 4px rgba(99, 200, 193, 0.55)"
      : "0 2px 8px rgba(17, 17, 17, 0.28)";
  } else if (node.role === "junction") {
    // Junction = diamond (DESIGN.md §12)
    dotRadius = compact ? 7 : 9;
    dot.style.display = "inline-block";
    dot.style.width = `${dotRadius * 2}px`;
    dot.style.height = `${dotRadius * 2}px`;
    dot.style.borderRadius = "2px";
    dot.style.transform = "rotate(45deg)";
    dot.style.background = "#FFFFFF";
    dot.style.border = node.selected
      ? "3px solid #176B70"
      : "2.5px solid #111111";
    dot.style.boxShadow = node.selected
      ? "0 0 0 3px rgba(99, 200, 193, 0.7)"
      : "0 2px 6px rgba(17, 17, 17, 0.2)";
  } else {
    // Community = circle (DESIGN.md §12)
    dotRadius = compact ? 7 : 10;
    dot.style.display = "inline-block";
    dot.style.width = `${dotRadius * 2}px`;
    dot.style.height = `${dotRadius * 2}px`;
    dot.style.borderRadius = "9999px";
    if (node.accessState === "unreachable") {
      dot.style.background = "#FCE8E5";
      dot.style.border = "2.5px solid #A12626";
    } else if (node.accessState === "partial") {
      dot.style.background = "#FFF0CE";
      dot.style.border = "2.5px solid #805000";
    } else if (mode === "optimize" || mode === "plan") {
      dot.style.background = "#1A3A3A";
      dot.style.border = "2.5px solid #63C8C1";
    } else {
      dot.style.background = "#FFFFFF";
      dot.style.border = "2.5px solid #1A3A3A";
    }
    if (node.selected) {
      dot.style.boxShadow = "0 0 0 4px rgba(99, 200, 193, 0.85)";
    } else {
      dot.style.boxShadow = "0 2px 6px rgba(17, 17, 17, 0.22)";
    }
  }
  btn.style.width = `${dotRadius * 2}px`;
  btn.style.height = `${dotRadius * 2}px`;
  btn.appendChild(dot);

  let pillEl: HTMLSpanElement | null = null;
  if (showLabels) {
    const pill = document.createElement("span");
    pill.textContent = labelText;
    pill.style.position = "absolute";
    pill.style.whiteSpace = "nowrap";
    pill.style.padding = compact ? "2px 6px" : "2px 8px";
    pill.style.borderRadius = "4px";
    pill.style.fontFamily = '"Inter", system-ui, sans-serif';
    pill.style.fontWeight = "600";
    pill.style.fontSize = compact ? "11px" : "12px";
    pill.style.lineHeight = "15px";
    pill.style.boxShadow = "0 2px 6px rgba(17, 17, 17, 0.14)";
    pill.style.transition = "opacity 140ms ease";

    if (node.role === "warehouse" || node.selected) {
      pill.style.background = "#111111";
      pill.style.color = "#FFFFFF";
      pill.style.border = "1px solid #111111";
    } else if (node.accessState === "unreachable") {
      pill.style.background = "#FCE8E5";
      pill.style.color = "#A12626";
      pill.style.border = "1px solid #A12626";
    } else if (node.accessState === "partial") {
      pill.style.background = "#FFF0CE";
      pill.style.color = "#805000";
      pill.style.border = "1px solid #805000";
    } else {
      pill.style.background = "rgba(255, 255, 255, 0.96)";
      pill.style.color = "#111111";
      pill.style.border = "1px solid #77776F";
    }

    applyPillPlacement(pill, "bottom", dotRadius);
    btn.appendChild(pill);
    pillEl = pill;
  }

  return { element: btn, pillEl, dotRadius, labelText };
}

export function ZanskarTerrainMap({
  mode,
  seed,
  draft,
  selectedNodeId,
  selectedRoadId,
  activeFlows,
  allocations,
  contextScenarioId,
  onSelectNode,
  onSelectRoad,
  forceFallbackReason = null,
}: ZanskarTerrainMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markerHandlesRef = useRef<MarkerHandle[]>([]);
  const onSelectRoadRef = useRef(onSelectRoad);
  onSelectRoadRef.current = onSelectRoad;
  const onSelectNodeRef = useRef(onSelectNode);
  onSelectNodeRef.current = onSelectNode;

  const [fallbackReason, setFallbackReason] = useState<
    "webgl_unavailable" | "terrain_tiles_failed" | null
  >(() => {
    if (forceFallbackReason) return forceFallbackReason;
    return detectWebGLSupport() ? null : "webgl_unavailable";
  });
  const [is3DEnabled, setIs3DEnabled] = useState(false);
  const [showLabels, setShowLabels] = useState(true);
  const [mapReady, setMapReady] = useState(false);

  const effectiveFallback = forceFallbackReason ?? fallbackReason;

  const allocationsMap = useMemo(() => {
    if (!allocations) return undefined;
    return new Map(allocations.map((a) => [a.community_id, a.quantity_kg]));
  }, [allocations]);

  const geoBundle = useMemo(
    () =>
      buildNetworkGeoJson({
        seed,
        draft,
        activeFlows,
        allocationsByCommunityId: allocationsMap,
        contextScenarioId,
        selectedNodeId,
        selectedRoadId,
        showFlows: activeFlows.length > 0,
      }),
    [
      seed,
      draft,
      activeFlows,
      allocationsMap,
      contextScenarioId,
      selectedNodeId,
      selectedRoadId,
    ]
  );

  const boundsRef = useRef(geoBundle.bounds);
  boundsRef.current = geoBundle.bounds;

  const getFitPadding = useCallback((targetMode: TerrainMapMode) => {
    const containerWidth = containerRef.current?.clientWidth ?? 800;
    const isNarrow = containerWidth < 520;
    if (targetMode === "plan") {
      return { top: 28, bottom: 28, left: 44, right: 44 };
    }
    if (isNarrow) {
      return { top: 96, bottom: 42, left: 44, right: 44 };
    }
    return { top: 76, bottom: 52, left: 72, right: 72 };
  }, []);

  const getMaxZoom = useCallback((targetMode: TerrainMapMode) => {
    const containerWidth = containerRef.current?.clientWidth ?? 800;
    if (targetMode === "plan") return 10.6;
    return containerWidth < 520 ? 10.6 : 11.4;
  }, []);

  const relayoutMarkerLabels = useCallback(() => {
    const map = mapRef.current;
    const container = containerRef.current;
    if (!map || !container) return;

    const width = container.clientWidth;
    const height = container.clientHeight;
    if (width <= 0 || height <= 0) return;

    const handles = markerHandlesRef.current;
    const candidates: ProjectedLabelCandidate[] = [];

    for (const h of handles) {
      if (!h.pillEl) continue;
      const projected = map.project([h.node.longitude, h.node.latitude]);
      const measuredW =
        h.pillEl.offsetWidth || Math.max(46, h.labelText.length * 6.4 + 18);
      const measuredH = h.pillEl.offsetHeight || (mode === "plan" ? 18 : 22);
      candidates.push({
        id: h.node.id,
        x: projected.x,
        y: projected.y,
        dotRadius: h.dotRadius,
        pillWidth: measuredW,
        pillHeight: measuredH,
        priority: getMarkerPriority(h.node),
      });
    }

    const isNarrow = width < 520;
    const placements = resolveLabelPlacements(candidates, {
      width,
      height,
      insetTop: mode === "plan" ? 6 : isNarrow ? 92 : 58,
      insetBottom: mode === "plan" ? 6 : 24,
      insetLeft: 8,
      insetRight: 8,
    });

    for (const h of handles) {
      if (!h.pillEl) continue;
      const placement = placements.get(h.node.id) ?? "hidden";
      applyPillPlacement(h.pillEl, placement, h.dotRadius);
      const markerEl = h.marker.getElement();
      markerEl.style.zIndex = h.node.selected
        ? "30"
        : h.node.role === "warehouse"
          ? "20"
          : placement === "hidden"
            ? "5"
            : "12";
    }
  }, [mode]);

  const relayoutRef = useRef(relayoutMarkerLabels);
  relayoutRef.current = relayoutMarkerLabels;

  // Initialize MapLibre GL once when WebGL is available (scrollZoom disabled to prevent page scroll trapping)
  useEffect(() => {
    if (effectiveFallback !== null || !containerRef.current) {
      return;
    }

    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({
        container: containerRef.current,
        style: createZanskarTerrainStyle(),
        bounds: boundsRef.current,
        fitBoundsOptions: {
          padding: getFitPadding(mode),
          maxZoom: getMaxZoom(mode),
        },
        pitch: 0,
        bearing: 0,
        attributionControl: false,
        interactive: mode !== "plan",
        scrollZoom: false,
      });
    } catch {
      setFallbackReason("webgl_unavailable");
      return;
    }

    mapRef.current = map;

    if (mode !== "plan") {
      map.addControl(
        new maplibregl.ScaleControl({ maxWidth: 110, unit: "metric" }),
        "bottom-right"
      );
    }

    let tileErrors = 0;
    let demTileLoaded = false;

    const handleSourceData = (event: maplibregl.MapSourceDataEvent) => {
      if (event.sourceId === "zanskar-dem" && event.isSourceLoaded) {
        demTileLoaded = true;
      }
    };

    const handleError = (event: maplibregl.ErrorEvent) => {
      const msg = String(event.error?.message ?? "").toLowerCase();
      if (
        msg.includes("terrarium") ||
        msg.includes("elevation-tiles-prod") ||
        msg.includes("failed to fetch") ||
        msg.includes("ajaxerror") ||
        msg.includes("network")
      ) {
        tileErrors += 1;
        if (!demTileLoaded && tileErrors >= 4) {
          setFallbackReason("terrain_tiles_failed");
        }
      }
    };

    let hydrated = false;
    const hydrateStyleLayers = () => {
      if (hydrated) return;
      hydrated = true;
      if (!map.hasImage("wv-flow-arrow")) {
        map.addImage("wv-flow-arrow", createFlowArrowImageData());
      }
      if (!map.hasImage("wv-closed-x")) {
        map.addImage("wv-closed-x", createClosedXImageData());
      }
      map.resize();
      map.fitBounds(boundsRef.current, {
        padding: getFitPadding(mode),
        maxZoom: getMaxZoom(mode),
        duration: 0,
      });
      setMapReady(true);
    };

    const handleLoad = () => {
      hydrateStyleLayers();
      map.resize();
      relayoutRef.current();
    };

    const handleMoveOrZoom = () => {
      relayoutRef.current();
    };

    const rafId =
      typeof requestAnimationFrame === "function"
        ? requestAnimationFrame(() => {
            map.resize();
            relayoutRef.current();
          })
        : null;
    const settleTimer = setTimeout(() => {
      map.resize();
      relayoutRef.current();
    }, 180);

    const handleRoadClick = (e: maplibregl.MapLayerMouseEvent) => {
      const roadId = e.features?.[0]?.properties?.id;
      if (typeof roadId === "string") {
        onSelectRoadRef.current(roadId);
      }
    };

    const handleRoadEnter = () => {
      map.getCanvas().style.cursor = "pointer";
    };
    const handleRoadLeave = () => {
      map.getCanvas().style.cursor = "";
    };

    map.on("sourcedata", handleSourceData);
    map.on("error", handleError);
    map.on("style.load", hydrateStyleLayers);
    map.on("load", handleLoad);
    if (map.isStyleLoaded()) {
      hydrateStyleLayers();
    }
    map.on("moveend", handleMoveOrZoom);
    map.on("zoomend", handleMoveOrZoom);
    map.on("resize", handleMoveOrZoom);
    map.on("click", "roads-hit", handleRoadClick);
    map.on("mouseenter", "roads-hit", handleRoadEnter);
    map.on("mouseleave", "roads-hit", handleRoadLeave);

    const resizeObserver =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => {
            map.resize();
            relayoutRef.current();
          })
        : null;
    if (resizeObserver && containerRef.current) {
      resizeObserver.observe(containerRef.current);
    }

    return () => {
      if (rafId !== null && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(rafId);
      }
      clearTimeout(settleTimer);
      resizeObserver?.disconnect();
      for (const h of markerHandlesRef.current) {
        h.marker.remove();
      }
      markerHandlesRef.current = [];
      map.off("sourcedata", handleSourceData);
      map.off("error", handleError);
      map.off("style.load", hydrateStyleLayers);
      map.off("load", handleLoad);
      map.off("moveend", handleMoveOrZoom);
      map.off("zoomend", handleMoveOrZoom);
      map.off("resize", handleMoveOrZoom);
      map.off("click", "roads-hit", handleRoadClick);
      map.off("mouseenter", "roads-hit", handleRoadEnter);
      map.off("mouseleave", "roads-hit", handleRoadLeave);
      map.remove();
      mapRef.current = null;
      setMapReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveFallback, mode]);

  // Synchronize GeoJSON roads, directional flow arrows, closed-X icons, and markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || effectiveFallback !== null) return;

    const roadSource = map.getSource("roads-source") as
      | maplibregl.GeoJSONSource
      | undefined;
    if (roadSource) {
      roadSource.setData(
        geoBundle.roadsGeoJson as unknown as GeoJSON.FeatureCollection
      );
    }

    const arrowSource = map.getSource("flow-arrows-source") as
      | maplibregl.GeoJSONSource
      | undefined;
    if (arrowSource) {
      arrowSource.setData(
        geoBundle.flowArrowsGeoJson as unknown as GeoJSON.FeatureCollection
      );
    }

    const closedSource = map.getSource("closed-markers-source") as
      | maplibregl.GeoJSONSource
      | undefined;
    if (closedSource) {
      closedSource.setData(
        geoBundle.closedMarkersGeoJson as unknown as GeoJSON.FeatureCollection
      );
    }

    for (const h of markerHandlesRef.current) {
      h.marker.remove();
    }
    markerHandlesRef.current = [];

    for (const node of geoBundle.nodes) {
      const built = buildMarkerElement(
        node,
        mode,
        mode === "plan" ? node.role !== "junction" && showLabels : showLabels,
        () => onSelectNodeRef.current(node.id)
      );
      const marker = new maplibregl.Marker({
        element: built.element,
        anchor: "center",
      })
        .setLngLat([node.longitude, node.latitude])
        .addTo(map);
      markerHandlesRef.current.push({
        node,
        marker,
        pillEl: built.pillEl,
        dotRadius: built.dotRadius,
        labelText: built.labelText,
      });
    }

    relayoutMarkerLabels();
    const relayoutRaf =
      typeof requestAnimationFrame === "function"
        ? requestAnimationFrame(() => relayoutRef.current())
        : null;
    return () => {
      if (relayoutRaf !== null && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(relayoutRaf);
      }
    };
  }, [geoBundle, mapReady, mode, showLabels, effectiveFallback, relayoutMarkerLabels]);

  const topologyKey = `${draft.warehouse_id}:${draft.communities
    .map((c) => c.id)
    .join(",")}`;
  const prevTopologyKeyRef = useRef<string | null>(null);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || effectiveFallback !== null) return;
    if (prevTopologyKeyRef.current === null) {
      prevTopologyKeyRef.current = topologyKey;
      return;
    }
    if (prevTopologyKeyRef.current !== topologyKey) {
      prevTopologyKeyRef.current = topologyKey;
      map.resize();
      map.fitBounds(geoBundle.bounds, {
        padding: getFitPadding(mode),
        duration: 240,
        maxZoom: getMaxZoom(mode),
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topologyKey, mapReady]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || effectiveFallback !== null) return;
    if (is3DEnabled) {
      map.setTerrain({ source: "zanskar-dem", exaggeration: 1.25 });
      map.easeTo({ pitch: 44, duration: 300 });
    } else {
      map.setTerrain(null);
      map.easeTo({ pitch: 0, duration: 300 });
    }
  }, [is3DEnabled, mapReady, effectiveFallback]);

  function handleZoomIn() {
    mapRef.current?.zoomIn({ duration: 200 });
  }

  function handleZoomOut() {
    mapRef.current?.zoomOut({ duration: 200 });
  }

  function handleFitBounds() {
    mapRef.current?.resize();
    mapRef.current?.fitBounds(geoBundle.bounds, {
      padding: getFitPadding(mode),
      duration: 260,
      maxZoom: getMaxZoom(mode),
    });
  }

  const nodeShortNameById = useMemo(
    () => new Map(geoBundle.nodes.map((n) => [n.id, n.shortName])),
    [geoBundle.nodes]
  );

  // Graceful accessible schematic fallback if WebGL or terrain tiles are unavailable
  if (effectiveFallback !== null) {
    return (
      <div className="flex h-full flex-col gap-xs">
        <div
          role="status"
          className="flex items-center gap-xs rounded-md border border-warning/35 border-l-[3px] border-l-warning bg-warning-soft px-sm py-xs font-ui text-caption text-warning"
        >
          <AlertTriangle aria-hidden="true" className="h-4 w-4 shrink-0" />
          <span>
            {effectiveFallback === "webgl_unavailable"
              ? "WebGL unavailable in this environment — showing coordinate-projected schematic fallback."
              : "Elevation terrain tiles could not be loaded — showing coordinate-projected schematic fallback."}
          </span>
        </div>
        <div className="flex-1 overflow-hidden rounded-md border border-border">
          <ZanskarSchematicPreview
            seed={seed}
            draft={draft}
            selectedNodeId={selectedNodeId}
            selectedRoadId={selectedRoadId}
            activeFlows={activeFlows}
            contextScenarioId={contextScenarioId}
            onSelectNode={onSelectNode}
            onSelectRoad={onSelectRoad}
          />
        </div>
      </div>
    );
  }

  const heightClass =
    mode === "plan"
      ? "h-[210px] min-h-[210px]"
      : mode === "optimize"
        ? "min-h-[340px] sm:min-h-[420px] flex-1"
        : "min-h-[340px] sm:min-h-[440px] flex-1";

  return (
    <div className="flex h-full flex-col overflow-hidden rounded-lg border border-border bg-surface">
      {/* MapLibre GL Topographic Relief Canvas */}
      <div className={`relative w-full overflow-hidden bg-[#ECE7DC] ${heightClass}`}>
        <div
          ref={containerRef}
          className="absolute inset-0 h-full w-full"
          aria-label="Interactive MapLibre Zanskar Valley terrain and supply network map"
        />

        {/* Top Overlay Controls (Overview & Optimize modes) */}
        {mode !== "plan" && (
          <div className="pointer-events-none absolute inset-x-3 top-3 z-10 flex flex-wrap items-center justify-between gap-xs">
            <span className="pointer-events-auto inline-flex items-center gap-1.5 rounded-sm border border-border-strong/60 bg-surface/95 px-sm py-1 font-mono text-technical text-ink shadow-overlay">
              <Mountain
                aria-hidden="true"
                className="h-3.5 w-3.5 shrink-0 text-deep-teal"
              />
              <span>Zanskar Relief · Simplified corridors</span>
            </span>

            <div className="pointer-events-auto flex items-center gap-1 rounded-sm border border-border-strong/60 bg-surface/95 p-1 shadow-overlay">
              <button
                type="button"
                onClick={handleZoomIn}
                aria-label="Zoom in map"
                className="wv-transition inline-flex h-8 w-8 items-center justify-center rounded-xs text-ink hover:bg-surface-soft"
              >
                <Plus aria-hidden="true" className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={handleZoomOut}
                aria-label="Zoom out map"
                className="wv-transition inline-flex h-8 w-8 items-center justify-center rounded-xs text-ink hover:bg-surface-soft"
              >
                <Minus aria-hidden="true" className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={handleFitBounds}
                aria-label="Fit network bounds"
                className="wv-transition inline-flex h-8 items-center gap-1 rounded-xs px-xs font-ui text-caption font-medium text-ink hover:bg-surface-soft"
              >
                <Maximize2 aria-hidden="true" className="h-3.5 w-3.5" />
                <span>Fit</span>
              </button>
              <button
                type="button"
                aria-pressed={is3DEnabled}
                onClick={() => setIs3DEnabled((prev) => !prev)}
                className={`wv-transition inline-flex h-8 items-center rounded-xs px-xs font-mono text-technical ${
                  is3DEnabled
                    ? "bg-deep-teal text-on-rail"
                    : "text-ink hover:bg-surface-soft"
                }`}
              >
                {is3DEnabled ? "3D On" : "2D"}
              </button>
              <button
                type="button"
                aria-pressed={showLabels}
                aria-label={showLabels ? "Hide map labels" : "Show map labels"}
                onClick={() => setShowLabels((prev) => !prev)}
                className="wv-transition inline-flex h-8 w-8 items-center justify-center rounded-xs text-ink hover:bg-surface-soft"
              >
                {showLabels ? (
                  <Eye aria-hidden="true" className="h-3.5 w-3.5" />
                ) : (
                  <EyeOff aria-hidden="true" className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Docked Legend, Attribution & Keyboard-Accessible Corridor Selector (All Viewports) */}
      {mode !== "plan" ? (
        <div className="flex flex-col gap-xs border-t border-border bg-surface px-md py-sm">
          <div className="flex flex-wrap items-center gap-x-md gap-y-1.5 font-ui text-caption text-body">
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="inline-block h-3 w-3 rounded-[2px] border-2 border-action bg-ink"
              />
              <span>Warehouse</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="inline-block h-2.5 w-2.5 rotate-45 border-2 border-ink bg-surface"
              />
              <span>Junction</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="inline-block h-2.5 w-2.5 rounded-full border-2 border-deep-teal bg-surface"
              />
              <span>Community</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="inline-block h-2.5 w-2.5 rounded-full border-2 border-warning bg-warning-soft"
              />
              <span>Partial Access</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="inline-block h-0.5 w-4 bg-[#5A5A54]"
              />
              <span>Open Road</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="inline-block h-0.5 w-4 border-t-2 border-dashed border-error"
              />
              <span>Pre-Dispatch Closed (×)</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="inline-block h-0.5 w-4 border-t-2 border-dotted border-muted"
              />
              <span>0 kg Cap (Blocked)</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="inline-block h-0.5 w-4 border-t-2 border-dotted border-warning"
              />
              <span>Post-Dispatch (Context)</span>
            </span>
            {activeFlows.length > 0 && (
              <span className="inline-flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="inline-block h-1.5 w-4 rounded-xs bg-deep-teal"
                />
                <span>Directed Flow (kg)</span>
              </span>
            )}
          </div>

          {/* Keyboard-accessible Corridor Quick-Select Strip (Desktop + Mobile, Defect #3 fix) */}
          <div
            role="group"
            aria-label="Keyboard corridor selector"
            className="flex flex-wrap items-center gap-1.5 border-t border-border/70 pt-xs"
          >
            <span className="shrink-0 font-mono text-technical text-muted">
              Corridors:
            </span>
            {draft.roads.map((road) => {
              const selected = road.id === selectedRoadId;
              const fromName = nodeShortNameById.get(road.from_id) ?? road.from_id;
              const toName = nodeShortNameById.get(road.to_id) ?? road.to_id;
              return (
                <button
                  key={road.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => onSelectRoad(road.id)}
                  className={`wv-transition min-h-[28px] shrink-0 whitespace-nowrap rounded-xs border px-2 py-0.5 font-mono text-[11px] leading-tight ${
                    selected
                      ? "border-ink bg-action font-medium text-on-action"
                      : "border-border bg-surface-soft text-body hover:border-border-strong hover:text-ink"
                  }`}
                >
                  {fromName.split(" ")[0]}–{toName.split(" ")[0]}
                  {road.id.includes("BYPASS") ? " (Bypass)" : ""}
                </button>
              );
            })}
          </div>

          <p className="font-mono text-technical text-muted">
            {TERRAIN_ATTRIBUTION_TEXT}
            {geoBundle.nodes.some(
              (n) => n.coordinateSource === "synthetic_fallback"
            )
              ? " · Synthetic midpoint fallback position(s) used for unmatched snapshot node(s) (not surveyed OSM coordinates)."
              : ""}
          </p>
        </div>
      ) : (
        <div className="border-t border-border bg-surface-soft px-sm py-xs font-mono text-technical text-muted">
          {TERRAIN_ATTRIBUTION_TEXT}
          {geoBundle.nodes.some(
            (n) => n.coordinateSource === "synthetic_fallback"
          )
            ? " · Synthetic midpoint fallback position(s) used for unmatched snapshot node(s) (not surveyed OSM coordinates)."
            : ""}
        </div>
      )}
    </div>
  );
}
