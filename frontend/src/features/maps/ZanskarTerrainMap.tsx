import { useEffect, useMemo, useRef, useState } from "react";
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
import { buildNetworkGeoJson, type MapNodeItem } from "./networkGeoJson";
import {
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

function buildMarkerElement(
  node: MapNodeItem,
  mode: TerrainMapMode,
  showLabels: boolean,
  onSelect: () => void
): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className =
    "group flex flex-col items-center gap-1 focus-visible:outline-none";
  btn.style.cursor = "pointer";
  btn.style.background = "transparent";
  btn.style.border = "0";
  btn.style.padding = "0";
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

  const compact = mode === "plan";

  // Node symbol
  const dot = document.createElement("span");
  if (node.role === "warehouse") {
    dot.textContent = compact ? "H" : "HUB";
    dot.style.display = "inline-flex";
    dot.style.alignItems = "center";
    dot.style.justifyContent = "center";
    dot.style.width = compact ? "26px" : "38px";
    dot.style.height = compact ? "26px" : "38px";
    dot.style.borderRadius = compact ? "9px" : "12px";
    dot.style.background = "#123524";
    dot.style.color = "#9FE870";
    dot.style.border = node.selected ? "3.5px solid #CDFFAD" : "3px solid #9FE870";
    dot.style.fontFamily = '"Plus Jakarta Sans", sans-serif';
    dot.style.fontWeight = "800";
    dot.style.fontSize = compact ? "10px" : "11px";
    dot.style.boxShadow = "0 4px 12px rgba(16, 37, 27, 0.35)";
  } else if (node.role === "junction") {
    dot.style.display = "inline-block";
    dot.style.width = compact ? "14px" : "20px";
    dot.style.height = compact ? "14px" : "20px";
    dot.style.borderRadius = "9999px";
    dot.style.background = "#FFFFFF";
    dot.style.border = node.selected
      ? "4px solid #9FE870"
      : "3px solid #123524";
    dot.style.boxShadow = "0 2px 8px rgba(16, 37, 27, 0.25)";
  } else {
    dot.style.display = "inline-block";
    dot.style.width = compact ? "14px" : "22px";
    dot.style.height = compact ? "14px" : "22px";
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
  btn.appendChild(dot);

  if (showLabels) {
    const pill = document.createElement("span");
    const labelText =
      node.role === "warehouse"
        ? node.shortName
        : node.allocationKg !== null && (mode === "optimize" || mode === "plan")
          ? `${node.shortName} · ${formatKg(node.allocationKg, 0)}`
          : node.shortName;

    pill.textContent = labelText;
    pill.style.whiteSpace = "nowrap";
    pill.style.padding = compact ? "2px 7px" : "3px 10px";
    pill.style.borderRadius = "9999px";
    pill.style.fontFamily = '"Manrope", sans-serif';
    pill.style.fontWeight = "700";
    pill.style.fontSize = compact ? "10px" : "11.5px";
    pill.style.lineHeight = "15px";
    pill.style.boxShadow = "0 2px 6px rgba(16, 37, 27, 0.16)";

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
      pill.style.background = "rgba(255, 255, 255, 0.95)";
      pill.style.color = "#10251B";
      pill.style.border = "1px solid #C9D8C6";
    }
    btn.appendChild(pill);
  }

  return btn;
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
  const markersRef = useRef<maplibregl.Marker[]>([]);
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
      mode,
    ]
  );

  const boundsRef = useRef(geoBundle.bounds);
  boundsRef.current = geoBundle.bounds;

  const getFitPadding = (targetMode: TerrainMapMode) =>
    targetMode === "plan"
      ? { top: 28, bottom: 44, left: 48, right: 48 }
      : { top: 88, bottom: 132, left: 76, right: 76 };

  const getMaxZoom = (targetMode: TerrainMapMode) =>
    targetMode === "plan" ? 10.6 : 11.4;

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
      map.resize();
      setMapReady(true);
    };

    const rafId =
      typeof requestAnimationFrame === "function"
        ? requestAnimationFrame(() => map.resize())
        : null;
    const settleTimer = setTimeout(() => {
      map.resize();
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
    map.on("click", "roads-hit", handleRoadClick);
    map.on("mouseenter", "roads-hit", handleRoadEnter);
    map.on("mouseleave", "roads-hit", handleRoadLeave);

    const resizeObserver =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => {
            map.resize();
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
      for (const marker of markersRef.current) {
        marker.remove();
      }
      markersRef.current = [];
      map.off("sourcedata", handleSourceData);
      map.off("error", handleError);
      map.off("load", handleLoad);
      map.off("click", "roads-hit", handleRoadClick);
      map.off("mouseenter", "roads-hit", handleRoadEnter);
      map.off("mouseleave", "roads-hit", handleRoadLeave);
      map.remove();
      mapRef.current = null;
      setMapReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveFallback, mode]);

  // Synchronize GeoJSON roads source & HTML markers whenever network/selection changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || effectiveFallback !== null) return;

    const source = map.getSource("roads-source") as
      | maplibregl.GeoJSONSource
      | undefined;
    if (source) {
      source.setData(geoBundle.roadsGeoJson as unknown as GeoJSON.FeatureCollection);
    }

    for (const marker of markersRef.current) {
      marker.remove();
    }
    markersRef.current = [];

    for (const node of geoBundle.nodes) {
      const el = buildMarkerElement(
        node,
        mode,
        mode === "plan" ? node.role !== "junction" && showLabels : showLabels,
        () => onSelectNodeRef.current(node.id)
      );
      const marker = new maplibregl.Marker({ element: el, anchor: "top" })
        .setLngLat([node.longitude, node.latitude])
        .addTo(map);
      markersRef.current.push(marker);
    }
  }, [geoBundle, mapReady, mode, showLabels, effectiveFallback]);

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
        ? "min-h-[480px] h-full"
        : "min-h-[540px] h-full";

  return (
    <div
      className={`relative w-full overflow-hidden ${
        mode === "plan" ? "rounded-panel" : "rounded-canvas"
      } bg-[#E4EBDE] ${heightClass}`}
    >
      {/* Live MapLibre GL Canvas */}
      <div
        ref={containerRef}
        className="absolute inset-0 h-full w-full"
        aria-label="Interactive MapLibre Zanskar Valley terrain and supply network map"
      />

      {/* Top Floating Controls (Overview & Optimize modes) */}
      {mode !== "plan" && (
        <div className="pointer-events-none absolute inset-x-4 top-4 z-10 flex flex-wrap items-center justify-between gap-2">
          <span className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full bg-light-surface-container-lowest/95 px-3 py-1.5 font-label text-label-sm text-dark-green-ink shadow-sm">
            <Mountain aria-hidden="true" className="h-3.5 w-3.5 text-deep-forest" />
            <span>
              Zanskar Terrain Relief · Simplified corridors (not surveyed road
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

      {/* Bottom Floating Legend & Geographic Attribution (hidden inside narrow mobile canvas so markers stay unobstructed) */}
      {mode !== "plan" ? (
        <div className="pointer-events-none absolute inset-x-4 bottom-3 z-10 hidden flex-wrap items-end justify-between gap-2 pr-28 sm:flex">
          <div className="pointer-events-auto flex flex-wrap items-center gap-x-3.5 gap-y-1.5 rounded-secondary bg-light-surface-container-lowest/95 px-3.5 py-2 font-label text-label-sm text-dark-green-ink shadow-sm">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full border border-deep-forest bg-vibrant-lime" />
              <span>Open Community</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-4 bg-deep-forest" />
              <span>Open Road</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-4 border-t-2 border-dashed border-light-error" />
              <span>Pre-Dispatch Closed</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-4 border-t-2 border-dashed border-warn-amber" />
              <span>Post-Dispatch Context</span>
            </span>
            {(mode === "optimize" || activeFlows.length > 0) && (
              <span className="inline-flex items-center gap-1.5">
                <span className="h-1.5 w-4 rounded-full bg-vibrant-lime ring-1 ring-deep-forest" />
                <span>Recommended Flow</span>
              </span>
            )}
          </div>
          <span className="pointer-events-auto rounded-full bg-light-surface-container-lowest/90 px-2.5 py-1 font-label text-[11px] text-light-on-surface-variant shadow-sm">
            {TERRAIN_ATTRIBUTION_TEXT}
          </span>
        </div>
      ) : (
        <span className="pointer-events-none absolute bottom-2 left-3 z-10 rounded-full bg-light-surface-container-lowest/90 px-2.5 py-0.5 font-mono text-[10px] text-light-on-surface-variant">
          AWS Terrarium DEM · Simplified Corridors
        </span>
      )}
    </div>
  );
}
