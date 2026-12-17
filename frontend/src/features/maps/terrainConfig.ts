import type { StyleSpecification } from "maplibre-gl";

/**
 * Verified public elevation tile source for Zanskar Valley (Ladakh).
 * Source: Mapzen / AWS Open Data Registry Terrain Tiles (Terrarium PNG encoding).
 * Verified 2026-12-17: HTTP 200, Access-Control-Allow-Origin: *, z=10..15 coverage
 * over Padum (33.4691N, 76.8782E) and Zangla (33.6586N, 76.9915E), no API key.
 */
export const AWS_TERRARIUM_TILE_URL =
  "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";

export const TERRAIN_ATTRIBUTION_TEXT =
  "Elevation: Mapzen / AWS Open Data Terrain Tiles (SRTM, GMTED, ASTER) · Coordinates: © OpenStreetMap contributors (ODbL 1.0)";

export function createZanskarTerrainStyle(): StyleSpecification {
  return {
    version: 8,
    sources: {
      "zanskar-dem": {
        type: "raster-dem",
        tiles: [AWS_TERRARIUM_TILE_URL],
        tileSize: 256,
        encoding: "terrarium",
        minzoom: 0,
        maxzoom: 15,
        attribution:
          'Elevation: <a href="https://registry.opendata.aws/terrain-tiles/" target="_blank" rel="noreferrer">AWS Open Data / Mapzen Terrain</a>',
      },
      "roads-source": {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      },
    },
    layers: [
      {
        id: "alpine-background",
        type: "background",
        paint: {
          "background-color": "#E4EBDE",
        },
      },
      {
        // Calibrated to actual Zanskar Valley Himalayan elevations (3,450m - 6,000m)
        id: "zanskar-color-relief",
        type: "color-relief",
        source: "zanskar-dem",
        paint: {
          "color-relief-opacity": 0.94,
          "color-relief-color": [
            "interpolate",
            ["linear"],
            ["elevation"],
            3100,
            "#DCE8D4",
            3620,
            "#E5ECDF",
            3980,
            "#C2D1BC",
            4380,
            "#9BA996",
            4780,
            "#828E81",
            5150,
            "#C5CEC4",
            5520,
            "#EEF3EC",
            5950,
            "#FFFFFF",
          ],
        },
      },
      {
        // Dimensional NW directional Himalayan ridge shading
        id: "zanskar-hillshade",
        type: "hillshade",
        source: "zanskar-dem",
        paint: {
          "hillshade-method": "combined",
          "hillshade-exaggeration": 0.78,
          "hillshade-illumination-direction": 315,
          "hillshade-shadow-color": "#2E4237",
          "hillshade-highlight-color": "#FFFFFF",
          "hillshade-accent-color": "#6E8274",
        },
      },
      // High-contrast snow-white halo beneath corridor edges for legibility over ridges
      {
        id: "roads-halo",
        type: "line",
        source: "roads-source",
        layout: {
          "line-cap": "round",
          "line-join": "round",
        },
        paint: {
          "line-color": "#F7F9F4",
          "line-opacity": 0.88,
          "line-width": [
            "case",
            ["==", ["get", "selected"], true],
            12,
            ["==", ["get", "status"], "flow"],
            ["interpolate", ["linear"], ["get", "flow_ratio"], 0, 9, 1, 16],
            8.5,
          ],
        },
      },
      // Open roads (solid deep forest)
      {
        id: "roads-open",
        type: "line",
        source: "roads-source",
        filter: ["==", ["get", "status"], "open"],
        layout: {
          "line-cap": "round",
          "line-join": "round",
        },
        paint: {
          "line-color": "#123524",
          "line-width": [
            "case",
            ["==", ["get", "selected"], true],
            6.5,
            4.2,
          ],
        },
      },
      // Contextual post-dispatch closed roads (amber dashed)
      {
        id: "roads-closed-post",
        type: "line",
        source: "roads-source",
        filter: ["==", ["get", "status"], "closed_post"],
        layout: {
          "line-cap": "round",
          "line-join": "round",
        },
        paint: {
          "line-color": "#B45309",
          "line-width": [
            "case",
            ["==", ["get", "selected"], true],
            6,
            4,
          ],
          "line-dasharray": [2.2, 1.8],
        },
      },
      // Pre-dispatch closed roads (blocked red short dash)
      {
        id: "roads-closed-pre",
        type: "line",
        source: "roads-source",
        filter: ["==", ["get", "status"], "closed_pre"],
        layout: {
          "line-cap": "round",
          "line-join": "round",
        },
        paint: {
          "line-color": "#B91C1C",
          "line-width": [
            "case",
            ["==", ["get", "selected"], true],
            5.5,
            3.6,
          ],
          "line-dasharray": [1.5, 1.6],
        },
      },
      // Active optimized flows (vibrant lime proportional stroke + dark center line)
      {
        id: "roads-flow",
        type: "line",
        source: "roads-source",
        filter: ["==", ["get", "status"], "flow"],
        layout: {
          "line-cap": "round",
          "line-join": "round",
        },
        paint: {
          "line-color": "#9FE870",
          "line-width": [
            "interpolate",
            ["linear"],
            ["get", "flow_ratio"],
            0,
            5.5,
            1,
            12,
          ],
        },
      },
      {
        id: "roads-flow-core",
        type: "line",
        source: "roads-source",
        filter: ["==", ["get", "status"], "flow"],
        layout: {
          "line-cap": "round",
          "line-join": "round",
        },
        paint: {
          "line-color": "#123524",
          "line-width": 2,
          "line-dasharray": [2, 2],
        },
      },
      // Selected road outer emphasis ring
      {
        id: "roads-selected-accent",
        type: "line",
        source: "roads-source",
        filter: ["==", ["get", "selected"], true],
        layout: {
          "line-cap": "round",
          "line-join": "round",
        },
        paint: {
          "line-color": "#9FE870",
          "line-width": 2.5,
        },
      },
      // Wide invisible hit layer for comfortable pointer clicking on roads and parallel edges
      {
        id: "roads-hit",
        type: "line",
        source: "roads-source",
        layout: {
          "line-cap": "round",
          "line-join": "round",
        },
        paint: {
          "line-color": "#000000",
          "line-opacity": 0,
          "line-width": 22,
        },
      },
    ],
  };
}

export function detectWebGLSupport(): boolean {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return false;
  }
  try {
    const canvas = document.createElement("canvas");
    const gl =
      canvas.getContext("webgl2", { failIfMajorPerformanceCaveat: false }) ||
      canvas.getContext("webgl", { failIfMajorPerformanceCaveat: false });
    return Boolean(gl);
  } catch {
    return false;
  }
}
