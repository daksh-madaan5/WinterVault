import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import zanskarNetwork from "@datasets/zanskar_network.json";
import zanskarScenarios from "@datasets/zanskar_scenarios.json";
import type { NetworkSeed, Scenario } from "@contracts/ts/index";
import { buildRequestDraftFromSeed } from "@/app/state/workspaceUtils";
import {
  buildNetworkGeoJson,
  computeReachableNodeIds,
  isRoadNonTraversablePreDispatch,
} from "@/features/maps/networkGeoJson";
import { resolveLabelPlacements } from "@/features/maps/labelCollision";
import {
  AWS_TERRARIUM_TILE_URL,
  createClosedXImageData,
  createFlowArrowImageData,
  createZanskarTerrainStyle,
} from "@/features/maps/terrainConfig";
import { ZanskarTerrainMap } from "@/features/maps/ZanskarTerrainMap";
import { ZanskarSchematicPreview } from "@/app/components/ZanskarSchematicPreview";

const ZANSKAR_SEED = zanskarNetwork as unknown as NetworkSeed;
const ZANSKAR_TEMPLATES = zanskarScenarios as unknown as Scenario[];

function makeZanskarDraft() {
  return buildRequestDraftFromSeed(ZANSKAR_SEED, ZANSKAR_TEMPLATES, null);
}

describe("Zanskar terrain workbench & geospatial semantics", () => {
  it("configures MapLibre style with AWS Terrarium DEM, color-relief, hillshade, and corridor layers", () => {
    const style = createZanskarTerrainStyle();
    const demSource = style.sources["zanskar-dem"] as {
      type: string;
      encoding?: string;
      tiles?: string[];
    };

    expect(demSource.type).toBe("raster-dem");
    expect(demSource.encoding).toBe("terrarium");
    expect(demSource.tiles?.[0]).toBe(AWS_TERRARIUM_TILE_URL);

    const layerIds = style.layers.map((l) => l.id);
    expect(layerIds).toContain("zanskar-color-relief");
    expect(layerIds).toContain("zanskar-hillshade");
    expect(layerIds).toContain("roads-open");
    expect(layerIds).toContain("roads-closed-pre");
    expect(layerIds).toContain("roads-closed-post");
    expect(layerIds).toContain("roads-flow");
    expect(layerIds).toContain("roads-hit");
  });

  it("separates parallel corridors into distinct non-overlapping curved geometries", () => {
    const draft = makeZanskarDraft();
    const bundle = buildNetworkGeoJson({
      seed: ZANSKAR_SEED,
      draft,
      activeFlows: [],
      contextScenarioId: draft.scenarios[0]?.id ?? null,
      selectedNodeId: null,
      selectedRoadId: null,
      showFlows: false,
    });

    // 1 warehouse + 1 junction + 5 communities = 7 nodes; 9 modeled roads
    expect(bundle.nodes).toHaveLength(7);
    expect(bundle.roadsGeoJson.features).toHaveLength(9);

    const primary = bundle.roadsGeoJson.features.find(
      (f) => f.properties.id === "RD_RINAM_ZANGLA_PRIMARY"
    );
    const bypass = bundle.roadsGeoJson.features.find(
      (f) => f.properties.id === "RD_RINAM_ZANGLA_BYPASS"
    );

    expect(primary?.properties.is_parallel).toBe(true);
    expect(bypass?.properties.is_parallel).toBe(true);
    expect(primary!.geometry.coordinates.length).toBeGreaterThan(2);
    expect(bypass!.geometry.coordinates.length).toBeGreaterThan(2);

    const midIdx = Math.floor(primary!.geometry.coordinates.length / 2);
    const primaryMid = primary!.geometry.coordinates[midIdx];
    const bypassMid = bypass!.geometry.coordinates[midIdx];
    expect(primaryMid).not.toEqual(bypassMid);
  });

  it("preserves WP04 reachability semantics when one parallel corridor closes versus all corridors closing", () => {
    const draft = makeZanskarDraft();

    // Closing only primary Rinam-Zangla corridor leaves Zangla reachable via bypass ("partial")
    const oneClosedDraft = {
      ...draft,
      roads: draft.roads.map((r) =>
        r.id === "RD_RINAM_ZANGLA_PRIMARY" ? { ...r, dispatch_open: false } : r
      ),
    };
    const reachableOneClosed = computeReachableNodeIds(
      oneClosedDraft.warehouse_id,
      oneClosedDraft.roads
    );
    expect(reachableOneClosed.has("COM_ZANGLA")).toBe(true);

    const bundlePartial = buildNetworkGeoJson({
      seed: ZANSKAR_SEED,
      draft: oneClosedDraft,
      activeFlows: [],
      contextScenarioId: null,
      selectedNodeId: null,
      selectedRoadId: null,
      showFlows: false,
    });
    const zanglaPartial = bundlePartial.nodes.find(
      (n) => n.id === "COM_ZANGLA"
    );
    expect(zanglaPartial?.accessState).toBe("partial");

    // Closing all three corridors into Zangla (primary, bypass, and west-bank Karsha-Zangla) makes Zangla unreachable
    const allClosedDraft = {
      ...draft,
      roads: draft.roads.map((r) =>
        r.id === "RD_RINAM_ZANGLA_PRIMARY" ||
        r.id === "RD_RINAM_ZANGLA_BYPASS" ||
        r.id === "RD_KARSHA_ZANGLA_WEST"
          ? { ...r, dispatch_open: false }
          : r
      ),
    };
    const reachableAllClosed = computeReachableNodeIds(
      allClosedDraft.warehouse_id,
      allClosedDraft.roads
    );
    expect(reachableAllClosed.has("COM_ZANGLA")).toBe(false);

    const bundleUnreachable = buildNetworkGeoJson({
      seed: ZANSKAR_SEED,
      draft: allClosedDraft,
      activeFlows: [],
      contextScenarioId: null,
      selectedNodeId: null,
      selectedRoadId: null,
      showFlows: false,
    });
    const zanglaUnreachable = bundleUnreachable.nodes.find(
      (n) => n.id === "COM_ZANGLA"
    );
    expect(zanglaUnreachable?.accessState).toBe("unreachable");
  });

  it("classifies pre-dispatch closures, contextual post-dispatch closures, and directed flows distinctly", () => {
    const draft = makeZanskarDraft();
    const openRoadIds = new Set(
      draft.roads.filter((r) => r.dispatch_open).map((r) => r.id)
    );
    const severeScenario = draft.scenarios.find((s) =>
      s.post_dispatch_closed_road_ids.some((id) => openRoadIds.has(id))
    );
    expect(severeScenario).toBeDefined();
    const postClosedId = severeScenario!.post_dispatch_closed_road_ids.find(
      (id) => openRoadIds.has(id)
    )!;

    const bundle = buildNetworkGeoJson({
      seed: ZANSKAR_SEED,
      draft,
      activeFlows: [
        {
          road_id: "RD_PADUM_PIBITING",
          from_id: "WH_PADUM",
          to_id: "COM_UPTI_PIBITING",
          quantity_kg: 5200,
        },
      ],
      contextScenarioId: severeScenario!.id,
      selectedNodeId: null,
      selectedRoadId: null,
      showFlows: true,
    });

    const preClosed = bundle.roadsGeoJson.features.find(
      (f) => f.properties.id === "RD_SANI_KARSHA_WINTER"
    );
    const postClosed = bundle.roadsGeoJson.features.find(
      (f) => f.properties.id === postClosedId
    );
    const flowRoad = bundle.roadsGeoJson.features.find(
      (f) => f.properties.id === "RD_PADUM_PIBITING"
    );

    expect(preClosed?.properties.status).toBe("closed_pre");
    expect(postClosed?.properties.status).toBe("closed_post");
    expect(flowRoad?.properties.status).toBe("flow");
    expect(flowRoad?.properties.flow_kg).toBe(5200);
  });

  it("degrades gracefully with explicit banner when WebGL is unavailable and preserves interactive selection", () => {
    const draft = makeZanskarDraft();
    const onSelectNode = vi.fn();
    const onSelectRoad = vi.fn();

    render(
      <ZanskarTerrainMap
        mode="overview"
        seed={ZANSKAR_SEED}
        draft={draft}
        selectedNodeId={null}
        selectedRoadId={null}
        activeFlows={[]}
        contextScenarioId={draft.scenarios[0]?.id ?? null}
        onSelectNode={onSelectNode}
        onSelectRoad={onSelectRoad}
      />
    );

    expect(screen.getByRole("status")).toHaveTextContent(
      /WebGL unavailable in this environment/i
    );

    const zanglaBtn = screen.getByRole("button", {
      name: /Inspect Zangla \(community\)/i,
    });
    fireEvent.click(zanglaBtn);
    expect(onSelectNode).toHaveBeenCalledWith("COM_ZANGLA");

    // Keyboard-accessible corridor selection on schematic fallback (Defect #3 regression check)
    const corridorBtn = screen.getByRole("button", {
      name: /Inspect corridor RD_RINAM_ZANGLA_PRIMARY/i,
    });
    fireEvent.keyDown(corridorBtn, { key: "Enter" });
    expect(onSelectRoad).toHaveBeenCalledWith("RD_RINAM_ZANGLA_PRIMARY");
  });

  it("renders explicit terrain-tile-failure banner and schematic fallback when elevation tiles fail", () => {
    const draft = makeZanskarDraft();

    render(
      <ZanskarTerrainMap
        mode="overview"
        seed={ZANSKAR_SEED}
        draft={draft}
        selectedNodeId={null}
        selectedRoadId={null}
        activeFlows={[]}
        contextScenarioId={draft.scenarios[0]?.id ?? null}
        onSelectNode={vi.fn()}
        onSelectRoad={vi.fn()}
        forceFallbackReason="terrain_tiles_failed"
      />
    );

    expect(screen.getByRole("status")).toHaveTextContent(
      /Elevation terrain tiles could not be loaded/i
    );
    expect(
      screen.getByRole("img", {
        name: /Interactive Zanskar supply network schematic/i,
      })
    ).toBeInTheDocument();
  });

  it("keeps parallel corridor curves on distinct canonical lanes when directed flow reverses and emits directional flow arrows", () => {
    const draft = makeZanskarDraft();

    const forwardBundle = buildNetworkGeoJson({
      seed: ZANSKAR_SEED,
      draft,
      activeFlows: [
        {
          road_id: "RD_RINAM_ZANGLA_PRIMARY",
          from_id: "JNC_RINAM",
          to_id: "COM_ZANGLA",
          quantity_kg: 4000,
        },
      ],
      contextScenarioId: null,
      selectedNodeId: null,
      selectedRoadId: null,
      showFlows: true,
    });

    const reversedBundle = buildNetworkGeoJson({
      seed: ZANSKAR_SEED,
      draft,
      activeFlows: [
        {
          road_id: "RD_RINAM_ZANGLA_PRIMARY",
          from_id: "COM_ZANGLA",
          to_id: "JNC_RINAM",
          quantity_kg: 4000,
        },
      ],
      contextScenarioId: null,
      selectedNodeId: null,
      selectedRoadId: null,
      showFlows: true,
    });

    const fwdPrimary = forwardBundle.roadsGeoJson.features.find(
      (f) => f.properties.id === "RD_RINAM_ZANGLA_PRIMARY"
    )!;
    const revPrimary = reversedBundle.roadsGeoJson.features.find(
      (f) => f.properties.id === "RD_RINAM_ZANGLA_PRIMARY"
    )!;
    const revBypass = reversedBundle.roadsGeoJson.features.find(
      (f) => f.properties.id === "RD_RINAM_ZANGLA_BYPASS"
    )!;

    const midIdx = Math.floor(fwdPrimary.geometry.coordinates.length / 2);

    // Midpoint stays on the exact same canonical curve (never swaps onto bypass lane)
    expect(revPrimary.geometry.coordinates[midIdx][0]).toBeCloseTo(
      fwdPrimary.geometry.coordinates[midIdx][0],
      8
    );
    expect(revPrimary.geometry.coordinates[midIdx][1]).toBeCloseTo(
      fwdPrimary.geometry.coordinates[midIdx][1],
      8
    );
    expect(revPrimary.geometry.coordinates[midIdx]).not.toEqual(
      revBypass.geometry.coordinates[midIdx]
    );

    // Coordinate array direction reverses to match actual directed flow endpoints
    expect(revPrimary.geometry.coordinates[0]).toEqual(
      fwdPrimary.geometry.coordinates[fwdPrimary.geometry.coordinates.length - 1]
    );

    // Directional flow arrows exist and flip bearing ~180 degrees when flow reverses
    expect(forwardBundle.flowArrowsGeoJson.features.length).toBeGreaterThan(0);
    expect(reversedBundle.flowArrowsGeoJson.features.length).toBeGreaterThan(0);
    const fwdBearing = forwardBundle.flowArrowsGeoJson.features[0].properties.bearing_deg;
    const revBearing = reversedBundle.flowArrowsGeoJson.features[0].properties.bearing_deg;
    const signedDiff = ((revBearing - fwdBearing + 540) % 360) - 180;
    expect(Math.abs(Math.abs(signedDiff) - 180)).toBeLessThan(20);

    // Programmatic chevron arrow icon produces non-empty RGBA image data
    const icon = createFlowArrowImageData();
    expect(icon.width).toBe(24);
    expect(icon.height).toBe(24);
    expect(icon.data.some((v) => v > 0)).toBe(true);
  });

  it("treats open roads with zero dispatch capacity consistently as blocked across reachability and map overlays", () => {
    const draft = makeZanskarDraft();

    // Open road with 0 kg capacity on the only direct link to Sani (since RD_SANI_KARSHA_WINTER is closed)
    const zeroCapDraft = {
      ...draft,
      roads: draft.roads.map((r) =>
        r.id === "RD_PADUM_SANI"
          ? { ...r, dispatch_open: true, dispatch_capacity_kg: 0 }
          : r
      ),
    };

    const saniRoad = zeroCapDraft.roads.find((r) => r.id === "RD_PADUM_SANI")!;
    expect(isRoadNonTraversablePreDispatch(saniRoad)).toBe(true);

    const reachable = computeReachableNodeIds(
      zeroCapDraft.warehouse_id,
      zeroCapDraft.roads
    );
    expect(reachable.has("COM_SANI")).toBe(false);

    const bundle = buildNetworkGeoJson({
      seed: ZANSKAR_SEED,
      draft: zeroCapDraft,
      activeFlows: [],
      contextScenarioId: null,
      selectedNodeId: null,
      selectedRoadId: null,
      showFlows: false,
    });

    const saniRoadFeature = bundle.roadsGeoJson.features.find(
      (f) => f.properties.id === "RD_PADUM_SANI"
    )!;
    expect(saniRoadFeature.properties.status).toBe("closed_pre");
    expect(saniRoadFeature.properties.zero_capacity).toBe(true);

    const saniNode = bundle.nodes.find((n) => n.id === "COM_SANI")!;
    expect(saniNode.accessState).toBe("unreachable");
  });

  it("resolves screen-space label collisions in tight mobile and compact preview viewports without moving coordinates", () => {
    const placements = resolveLabelPlacements(
      [
        {
          id: "WH_PADUM",
          x: 170,
          y: 160,
          dotRadius: 13,
          pillWidth: 88,
          pillHeight: 20,
          priority: 80,
        },
        {
          id: "COM_KARSHA",
          x: 165,
          y: 140,
          dotRadius: 8,
          pillWidth: 96,
          pillHeight: 20,
          priority: 65,
        },
        {
          id: "COM_STONGDE",
          x: 176,
          y: 142,
          dotRadius: 8,
          pillWidth: 96,
          pillHeight: 20,
          priority: 60,
        },
        {
          id: "JNC_TUNGRI",
          x: 170,
          y: 150,
          dotRadius: 7,
          pillWidth: 110,
          pillHeight: 20,
          priority: 30,
        },
      ],
      {
        width: 340,
        height: 192,
        insetTop: 8,
        insetBottom: 8,
        insetLeft: 8,
        insetRight: 8,
      }
    );

    // Warehouse stays visible; lower-priority crowded junction collapses cleanly instead of overlapping
    expect(placements.get("WH_PADUM")).not.toBe("hidden");
    expect(placements.get("JNC_TUNGRI")).toBe("hidden");
  });

  it("derives cross-fixture synthetic junction positions via midpoint fallback (Defect #5), generates closed-corridor X icon, and uses dynamic community counts in schematic ARIA label (Defect #1)", () => {
    const crossDraft = makeZanskarDraft();
    crossDraft.communities = crossDraft.communities.slice(0, 2);
    crossDraft.junction_ids = ["JNC_FOREIGN_FIXTURE"];
    crossDraft.roads = [
      {
        ...crossDraft.roads[0],
        id: "RD_WH_SYNTH_JNC",
        from_id: crossDraft.warehouse_id,
        to_id: "JNC_FOREIGN_FIXTURE",
      },
      {
        ...crossDraft.roads[0],
        id: "RD_SYNTH_JNC_COM",
        from_id: "JNC_FOREIGN_FIXTURE",
        to_id: crossDraft.communities[0].id,
      },
    ];

    const bundle = buildNetworkGeoJson({
      seed: ZANSKAR_SEED,
      draft: crossDraft,
      activeFlows: [],
      contextScenarioId: null,
      selectedNodeId: null,
      selectedRoadId: null,
      showFlows: false,
    });

    const foreignJunction = bundle.nodes.find(
      (n) => n.id === "JNC_FOREIGN_FIXTURE"
    );
    expect(foreignJunction).toBeDefined();
    expect(foreignJunction!.coordinateSource).toBe("synthetic_fallback");
    expect(
      bundle.nodes.find((n) => n.id === crossDraft.warehouse_id)
        ?.coordinateSource
    ).toBe("seed");
    expect(Number.isFinite(foreignJunction!.latitude)).toBe(true);
    expect(Number.isFinite(foreignJunction!.longitude)).toBe(true);
    expect(bundle.roadsGeoJson.features).toHaveLength(2);

    const closedX = createClosedXImageData();
    expect(closedX.width).toBe(20);
    expect(closedX.height).toBe(20);
    expect(closedX.data.some((v) => v > 0)).toBe(true);

    render(
      <ZanskarSchematicPreview
        seed={ZANSKAR_SEED}
        draft={crossDraft}
        selectedNodeId={null}
        selectedRoadId={null}
        activeFlows={[]}
        contextScenarioId={null}
        onSelectNode={() => undefined}
        onSelectRoad={() => undefined}
      />
    );
    expect(
      screen.getByRole("img", { name: /2 communities, and 2 corridor roads/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: /Inspect JNC_FOREIGN_FIXTURE \(junction, estimated midpoint position\)/i,
      })
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /Synthetic midpoint fallback position\(s\) used for unmatched snapshot node\(s\)/i
      )
    ).toBeInTheDocument();
  });
});
