import type { StyleSpecification } from "maplibre-gl";

/**
 * Verified public elevation tile source for Zanskar Valley (Ladakh).
 * Source: Mapzen / AWS Open Data Registry Terrain Tiles (Terrarium PNG encoding).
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
      "flow-arrows-source": {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      },
      "closed-markers-source": {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      },
    },
    layers: [
      {
        id: "alpine-background",
        type: "background",
        paint: {
          "background-color": "#ECE7DC",
        },
      },
      {
        // Muted Alpine Field Manual warm parchment/limestone/slate/snow relief (3,100m – 6,000m)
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
            "#EAE4D7",
            3620,
            "#E3DDD0",
            3980,
            "#D6CFC0",
            4380,
            "#BCB6A8",
            4780,
            "#9E9B92",
            5150,
            "#C8C5BC",
            5520,
            "#E8E6E0",
            5950,
            "#FFFFFF",
          ],
        },
      },
      {
        // Warm charcoal NW directional Himalayan ridge shading
        id: "zanskar-hillshade",
        type: "hillshade",
        source: "zanskar-dem",
        paint: {
          "hillshade-method": "combined",
          "hillshade-exaggeration": 0.78,
          "hillshade-illumination-direction": 315,
          "hillshade-shadow-color": "#3D3D3D",
          "hillshade-highlight-color": "#FFFFFF",
          "hillshade-accent-color": "#77776F",
        },
      },
      // Selected road outer emphasis halo (placed BELOW road strokes so status/dashes remain unobscured)
      {
        id: "roads-selected-halo",
        type: "line",
        source: "roads-source",
        filter: ["==", ["get", "selected"], true],
        layout: {
          "line-cap": "round",
          "line-join": "round",
        },
        paint: {
          "line-color": "#63C8C1",
          "line-opacity": 0.95,
          "line-width": [
            "case",
            ["==", ["get", "status"], "flow"],
            ["interpolate", ["linear"], ["get", "flow_ratio"], 0, 13, 1, 19],
            12,
          ],
        },
      },
      // Warm-paper halo beneath corridors for crisp legibility over ridges
      {
        id: "roads-halo",
        type: "line",
        source: "roads-source",
        layout: {
          "line-cap": "round",
          "line-join": "round",
        },
        paint: {
          "line-color": "#F8F6EF",
          "line-opacity": 0.9,
          "line-width": [
            "case",
            ["==", ["get", "status"], "flow"],
            ["interpolate", ["linear"], ["get", "flow_ratio"], 0, 8.5, 1, 14.5],
            7.5,
          ],
        },
      },
      // Open roads (neutral slate-gray solid)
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
          "line-color": "#5A5A54",
          "line-width": [
            "case",
            ["==", ["get", "selected"], true],
            5.2,
            3.6,
          ],
        },
      },
      // Contextual post-dispatch closed roads (amber dotted, explicitly contextual)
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
          "line-color": "#805000",
          "line-width": [
            "case",
            ["==", ["get", "selected"], true],
            5.2,
            3.8,
          ],
          "line-dasharray": [0.8, 1.8],
        },
      },
      // Pre-dispatch closed roads (!dispatch_open): crimson dashed
      {
        id: "roads-closed-pre",
        type: "line",
        source: "roads-source",
        filter: [
          "all",
          ["==", ["get", "status"], "closed_pre"],
          ["==", ["get", "zero_capacity"], false],
        ],
        layout: {
          "line-cap": "round",
          "line-join": "round",
        },
        paint: {
          "line-color": "#A12626",
          "line-width": [
            "case",
            ["==", ["get", "selected"], true],
            5.0,
            3.6,
          ],
          "line-dasharray": [2.2, 1.8],
        },
      },
      // Zero-capacity open roads (distinctly blocked: charcoal/crimson short-dot stroke)
      {
        id: "roads-zero-cap",
        type: "line",
        source: "roads-source",
        filter: [
          "all",
          ["==", ["get", "status"], "closed_pre"],
          ["==", ["get", "zero_capacity"], true],
        ],
        layout: {
          "line-cap": "butt",
          "line-join": "round",
        },
        paint: {
          "line-color": "#62625D",
          "line-width": [
            "case",
            ["==", ["get", "selected"], true],
            5.2,
            4.0,
          ],
          "line-dasharray": [1.0, 1.0],
        },
      },
      // Midpoint X icon on pre-dispatch closed roads
      {
        id: "roads-closed-x",
        type: "symbol",
        source: "closed-markers-source",
        layout: {
          "icon-image": "wv-closed-x",
          "icon-size": 0.8,
          "icon-allow-overlap": true,
          "icon-ignore-placement": true,
        },
      },
      // Active positive directed flows (deep teal proportional stroke)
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
          "line-color": "#1A3A3A",
          "line-width": [
            "interpolate",
            ["linear"],
            ["get", "flow_ratio"],
            0,
            4.5,
            1,
            10.5,
          ],
        },
      },
      // Subtle teal centerline inside positive directed flow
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
          "line-color": "#63C8C1",
          "line-width": 1.6,
        },
      },
      // Directional chevron arrows along positive directed flows
      {
        id: "roads-flow-arrows",
        type: "symbol",
        source: "flow-arrows-source",
        layout: {
          "icon-image": "wv-flow-arrow",
          "icon-size": 0.85,
          "icon-rotate": ["get", "bearing_deg"],
          "icon-rotation-alignment": "map",
          "icon-allow-overlap": true,
          "icon-ignore-placement": true,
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

/**
 * Self-contained 24x24 RGBA north-pointing chevron arrow (deep teal #1A3A3A + crisp #F8F6EF halo).
 */
export function createFlowArrowImageData(): {
  width: number;
  height: number;
  data: Uint8Array;
} {
  const size = 24;
  const data = new Uint8Array(size * size * 4);
  const cx = (size - 1) / 2;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const idx = (y * size + x) * 4;
      const dx = Math.abs(x - cx);
      const topLimit = 3;
      const bottomLimit = 19;
      const halfWidthAtY = ((y - topLimit) / (bottomLimit - topLimit)) * 8.5;
      const notchY = 15.5 + dx * 0.45;

      const insideCore =
        y >= topLimit + 1.5 &&
        y <= bottomLimit - 1 &&
        dx <= halfWidthAtY - 1.4 &&
        y <= notchY - 1;

      const insideHalo =
        y >= topLimit &&
        y <= bottomLimit &&
        dx <= halfWidthAtY &&
        y <= notchY + 0.5;

      if (insideCore) {
        // Deep Teal #1A3A3A
        data[idx] = 26;
        data[idx + 1] = 58;
        data[idx + 2] = 58;
        data[idx + 3] = 255;
      } else if (insideHalo) {
        // Warm paper crisp halo #F8F6EF
        data[idx] = 248;
        data[idx + 1] = 246;
        data[idx + 2] = 239;
        data[idx + 3] = 250;
      }
    }
  }
  return { width: size, height: size, data };
}

/**
 * Self-contained 20x20 RGBA crimson X badge for pre-dispatch closed corridors.
 */
export function createClosedXImageData(): {
  width: number;
  height: number;
  data: Uint8Array;
} {
  const size = 20;
  const data = new Uint8Array(size * size * 4);
  const c = (size - 1) / 2;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const idx = (y * size + x) * 4;
      const dx = x - c;
      const dy = y - c;
      const dist = Math.hypot(dx, dy);
      const onDiag =
        Math.abs(Math.abs(dx) - Math.abs(dy)) <= 1.6 &&
        Math.abs(dx) <= 4.8 &&
        Math.abs(dy) <= 4.8;

      if (onDiag) {
        // Crimson #A12626
        data[idx] = 161;
        data[idx + 1] = 38;
        data[idx + 2] = 38;
        data[idx + 3] = 255;
      } else if (dist <= 8.2) {
        // White backing with crimson ring
        if (dist >= 6.8) {
          data[idx] = 161;
          data[idx + 1] = 38;
          data[idx + 2] = 38;
          data[idx + 3] = 255;
        } else {
          data[idx] = 252;
          data[idx + 1] = 232;
          data[idx + 2] = 229;
          data[idx + 3] = 245;
        }
      }
    }
  }
  return { width: size, height: size, data };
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
