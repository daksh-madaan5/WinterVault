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
    return 60 + (node.allocationKg !== null ? Math.min(15, node.allocationKg / 1000) : 0);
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
  btn.className = "group focus-visible:outline-none";
  // Do NOT override `position` on the MapLibre marker root element: MapLibre requires
  // `.maplibregl-marker { position: absolute }` to anchor the dot strictly on [lon, lat].
  // An absolutely positioned root already serves as the containing block for the pill child.
  btn.style.display = "inline-flex";
  btn.style.alignItems = "center";
  btn.style.justifyContent = "center";
  btn.style.cursor = "pointer";
  btn.style.background = "transparent";
  btn.style.border = "0";
  btn.style.padding = "0";
  btn.title = labelText;
  btn.setAttribute(
    "aria-label",
    `Inspect ${node.shortName} (${node.role}${
      node.allocationKg !== null
        ? `, ${formatKg(node.allocationKg, 0)} allocated`
        : ""
    })`
  );
  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    onSelect();
  });

  // Node symbol anchored strictly on true geographic coordinate (center)
  const dot = document.createElement("span");
  let dotRadius = 11;

  if (node.role === "warehouse") {
    dotRadius = compact ? 13 : 19;
    dot.textContent = compact ? "H" : "HUB";
    dot.style.display = "inline-flex";
    dot.style.alignItems = "center";
    dot.style.justifyContent = "center";
    dot.style.width = `${dotRadius * 2}px`;
    dot.style.height = `${dotRadius * 2}px`;
    dot.style.borderRadius = compact ? "9px" : "12px";
    dot.style.background = "#123524";
    dot.style.color = "#9FE870";
    dot.style.border = node.selected ? "3.5px solid #CDFFAD" : "3px solid #9FE870";
    dot.style.fontFamily = '"Plus Jakarta Sans", sans-serif';
    dot.style.fontWeight = "800";
    dot.style.fontSize = compact ? "10px" : "11px";
    dot.style.boxShadow = "0 4px 12px rgba(16, 37, 27, 0.35)";
  } else if (node.role === "junction") {
    dotRadius = compact ? 7 : 10;
    dot.style.display = "inline-block";
    dot.style.width = `${dotRadius * 2}px`;
    dot.style.height = `${dotRadius * 2}px`;
    dot.style.borderRadius = "9999px";
    dot.style.background = "#FFFFFF";
    dot.style.border = node.selected
      ? "4px solid #9FE870"
      : "3px solid #123524";
    dot.style.boxShadow = "0 2px 8px rgba(16, 37, 27, 0.25)";
  } else {
    dotRadius = compact ? 7 : 11;
    dot.style.display = "inline-block";
    dot.style.width = `${dotRadius * 2}px`;
    dot.style.height = `${dotRadius * 2}px`;
    dot.style.borderRadius = "9999px";
    if (node.accessState === "unreachable") {
      dot.style.background = "#FEE2E2";
      dot.style.border = "3px solid #B91C1C";
    } else if (node.accessState === "partial") {
      dot.style.background = "#FEF3C7";
      dot.style.border = "2.5px solid #B45309";
    } else if (mode === "optimize" || mode === "plan") {
      dot.style.background = "#123524";
      dot.style.border = "2.5px solid #9FE870";
    } else {
      dot.style.background = "#9FE870";
      dot.style.border = "2.5px solid #123524";
    }
    if (node.selected) {
      dot.style.boxShadow = "0 0 0 4px rgba(159, 232, 112, 0.85)";
    } else {
      dot.style.boxShadow = "0 2px 8px rgba(16, 37, 27, 0.25)";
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
    pill.style.padding = compact ? "2px 7px" : "3px 9px";
    pill.style.borderRadius = "9999px";
    pill.style.fontFamily = '"Manrope", sans-serif';
    pill.style.fontWeight = "700";
    pill.style.fontSize = compact ? "10px" : "11px";
    pill.style.lineHeight = compact ? "13px" : "14px";
    pill.style.boxShadow = "0 2px 6px rgba(16, 37, 27, 0.16)";
    pill.style.transition = "opacity 140ms ease";

    if (node.role === "warehouse" || node.selected) {
      pill.style.background = "#123524";
      pill.style.color = "#FFFFFF";
      pill.style.border = "1px solid #123524";
    } else if (node.accessState === "unreachable") {
      pill.style.background = "#FEE2E2";
      pill.style.color = "#7F1D1D";
      pill.style.border = "1px solid #B91C1C";
    } else if (node.accessState === "partial") {
      pill.style.background = "#FEF3C7";
      pill.style.color = "#78350F";
      pill.style.border = "1px solid #B45309";
    } else {
      pill.style.background = "rgba(255, 255, 255, 0.96)";
      pill.style.color = "#10251B";
      pill.style.border = "1px solid #C9D8C6";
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

  const getFitPadding = useCallback(
    (targetMode: TerrainMapMode) => {
      const containerWidth = containerRef.current?.clientWidth ?? 800;
      const isNarrow = containerWidth < 520;
      if (targetMode === "plan") {
        return { top: 28, bottom: 28, left: 44, right: 44 };
      }
      if (isNarrow) {
        return { top: 96, bottom: 42, left: 46, right: 46 };
      }
      return { top: 76, bottom: 52, left: 72, right: 72 };
    },
    []
  );

  const getMaxZoom = useCallback((targetMode: TerrainMapMode) => {
    const containerWidth = containerRef.current?.clientWidth ?? 800;
    if (targetMode === "plan") return 10.6;
    return containerWidth < 520 ? 10.6 : 11.4;
  }, []);

  /**
   * Runs screen-space collision resolution across all active markers so labels
   * never overlap each other or clip outside the map canvas — without altering
   * any geographic coordinates.
   */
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
      // Estimate pill dimensions reliably even before paint
      const measuredW = h.pillEl.offsetWidth || Math.max(46, h.labelText.length * 6.4 + 18);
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
      // Raise z-index for selected/warehouse markers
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

  // Initialize MapLibre GL once when WebGL is available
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

    const handleLoad = () => {
      if (!map.hasImage("wv-flow-arrow")) {
        map.addImage("wv-flow-arrow", createFlowArrowImageData());
      }
      map.resize();
      map.fitBounds(boundsRef.current, {
        padding: getFitPadding(mode),
        maxZoom: getMaxZoom(mode),
        duration: 0,
      });
      setMapReady(true);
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
    map.on("load", handleLoad);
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

  // Synchronize GeoJSON roads, directional flow arrows, and collision-aware HTML markers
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

  // Re-fit bounds ONLY when network topology actually changes (e.g., Zanskar seed <-> WP03 fixture)
  const topologyKey = `${seed.warehouse.id}:${draft.communities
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
        duration: 280,
        maxZoom: getMaxZoom(mode),
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topologyKey, mapReady]);

  // Optional 3D terrain toggle
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || effectiveFallback !== null) return;
    if (is3DEnabled) {
      map.setTerrain({ source: "zanskar-dem", exaggeration: 1.25 });
      map.easeTo({ pitch: 46, duration: 350 });
    } else {
      map.setTerrain(null);
      map.easeTo({ pitch: 0, duration: 350 });
    }
  }, [is3DEnabled, mapReady, effectiveFallback]);

  function handleZoomIn() {
    mapRef.current?.zoomIn({ duration: 220 });
  }

  function handleZoomOut() {
    mapRef.current?.zoomOut({ duration: 220 });
  }

  function handleFitBounds() {
    mapRef.current?.resize();
    mapRef.current?.fitBounds(geoBundle.bounds, {
      padding: getFitPadding(mode),
      duration: 320,
      maxZoom: getMaxZoom(mode),
    });
  }

  // Graceful accessible schematic fallback if WebGL or terrain tiles are unavailable
  if (effectiveFallback !== null) {
    return (
      <div className="flex h-full flex-col gap-2">
        <div
          role="status"
          className="flex items-center gap-2 rounded-secondary bg-warn-bg px-3.5 py-2 font-label text-label-sm text-warn-ink"
        >
          <AlertTriangle aria-hidden="true" className="h-4 w-4 shrink-0" />
          <span>
            {effectiveFallback === "webgl_unavailable"
              ? "WebGL unavailable in this environment — showing coordinate-projected schematic fallback."
              : "Elevation terrain tiles could not be loaded — showing coordinate-projected schematic fallback."}
          </span>
        </div>
        <div className="flex-1 overflow-hidden rounded-panel">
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
      ? "h-48 min-h-[192px]"
      : mode === "optimize"
        ? "min-h-[430px] flex-1"
        : "min-h-[480px] flex-1";

  return (
    <div className="flex h-full flex-col">
      {/* Pure Rounded MapLibre GL Terrain Canvas (Zero Bottom Legend Overlap) */}
      <div
        className={`relative w-full overflow-hidden ${
          mode === "plan" ? "rounded-panel" : "rounded-t-canvas"
        } bg-[#E4EBDE] ${heightClass}`}
      >
        <div
          ref={containerRef}
          className="absolute inset-0 h-full w-full"
          aria-label="Interactive MapLibre Zanskar Valley terrain and supply network map"
        />

        {/* Top Floating Controls (Overview & Optimize modes) */}
        {mode !== "plan" && (
          <div className="pointer-events-none absolute inset-x-3 top-3 z-10 flex flex-wrap items-center justify-between gap-2 sm:inset-x-4 sm:top-4">
            <span className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full bg-light-surface-container-lowest/95 px-3 py-1 font-label text-[11px] text-dark-green-ink shadow-sm sm:py-1.5 sm:text-label-sm">
              <Mountain
                aria-hidden="true"
                className="h-3.5 w-3.5 shrink-0 text-deep-forest"
              />
              <span>
                Zanskar Terrain Relief · Simplified corridors (not surveyed
                geometry)
              </span>
            </span>

            <div className="pointer-events-auto flex items-center gap-1 rounded-full bg-light-surface-container-lowest/95 p-1 shadow-sm">
              <button
                type="button"
                onClick={handleZoomIn}
                aria-label="Zoom in map"
                className="wv-transition inline-flex h-8 w-8 items-center justify-center rounded-full text-dark-green-ink hover:bg-light-surface-container-low"
              >
                <Plus aria-hidden="true" className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={handleZoomOut}
                aria-label="Zoom out map"
                className="wv-transition inline-flex h-8 w-8 items-center justify-center rounded-full text-dark-green-ink hover:bg-light-surface-container-low"
              >
                <Minus aria-hidden="true" className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={handleFitBounds}
                aria-label="Fit network bounds"
                className="wv-transition inline-flex h-8 items-center gap-1 rounded-full px-2.5 font-label text-label-sm text-dark-green-ink hover:bg-light-surface-container-low"
              >
                <Maximize2 aria-hidden="true" className="h-3.5 w-3.5" />
                <span>Fit</span>
              </button>
              <button
                type="button"
                aria-pressed={is3DEnabled}
                onClick={() => setIs3DEnabled((prev) => !prev)}
                className={`wv-transition inline-flex h-8 items-center rounded-full px-2.5 font-label text-label-sm ${
                  is3DEnabled
                    ? "bg-deep-forest text-vibrant-lime"
                    : "text-dark-green-ink hover:bg-light-surface-container-low"
                }`}
              >
                {is3DEnabled ? "3D On" : "2D"}
              </button>
              <button
                type="button"
                aria-pressed={showLabels}
                aria-label={showLabels ? "Hide map labels" : "Show map labels"}
                onClick={() => setShowLabels((prev) => !prev)}
                className="wv-transition inline-flex h-8 w-8 items-center justify-center rounded-full text-dark-green-ink hover:bg-light-surface-container-low"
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

      {/* Docked Legend, Attribution & Mobile Quick Corridor Selector (Zero Map Occlusion) */}
      {mode !== "plan" ? (
        <div className="flex flex-col gap-2 rounded-b-canvas bg-light-surface-container-lowest px-gutter-md py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 font-label text-label-sm text-dark-green-ink">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full border border-deep-forest bg-vibrant-lime" />
                <span>Open Community</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full border-2 border-warn-amber bg-warn-bg" />
                <span>Partial Access</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full border-2 border-deep-forest bg-white" />
                <span>Junction</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-0.5 w-4 bg-deep-forest" />
                <span>Open Road</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-0.5 w-4 border-t-2 border-dashed border-light-error" />
                <span>Closed / 0 kg Cap</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-0.5 w-4 border-t-2 border-dashed border-warn-amber" />
                <span>Post-Dispatch Context</span>
              </span>
              {(mode === "optimize" || activeFlows.length > 0) && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-1.5 w-4 rounded-full bg-vibrant-lime ring-1 ring-deep-forest" />
                  <span>Directed Flow →</span>
                </span>
              )}
            </div>
            <span className="font-label text-[11px] text-light-on-surface-variant">
              {TERRAIN_ATTRIBUTION_TEXT}
            </span>
          </div>

          {/* Mobile-accessible corridor picker so narrow touchscreens can inspect parallel & closed corridors easily */}
          <div
            className="flex items-center gap-1.5 overflow-x-auto pb-0.5 sm:hidden"
            aria-label="Inspect modeled corridors"
          >
            <span className="shrink-0 font-label text-[11px] font-semibold text-light-on-surface-variant">
              Corridors:
            </span>
            {draft.roads.map((road) => {
              const isSelected = selectedRoadId === road.id;
              const isBlocked =
                !road.dispatch_open || road.dispatch_capacity_kg <= 0;
              return (
                <button
                  key={road.id}
                  type="button"
                  onClick={() => onSelectRoad(road.id)}
                  className={`wv-transition shrink-0 rounded-full px-2.5 py-1 font-mono text-[10px] ${
                    isSelected
                      ? "bg-deep-forest text-vibrant-lime"
                      : isBlocked
                        ? "bg-light-error-container text-light-on-error-container"
                        : "bg-light-surface-container-low text-dark-green-ink"
                  }`}
                >
                  {road.id.replace(/^RD_/, "")}
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-1 pt-1.5 font-mono text-[10px] text-light-on-surface-variant">
          <span>AWS Terrarium DEM · Simplified Corridors · Directed Flow Arrows</span>
          <span>© OpenStreetMap contributors</span>
        </div>
      )}
    </div>
  );
}
