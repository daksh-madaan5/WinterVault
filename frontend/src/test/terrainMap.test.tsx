import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import zanskarNetwork from "@datasets/zanskar_network.json";
import zanskarScenarios from "@datasets/zanskar_scenarios.json";
import type { NetworkSeed, Scenario } from "@contracts/ts/index";
import { buildRequestDraftFromSeed } from "@/app/state/workspaceUtils";
import {
  buildNetworkGeoJson,
  computeReachableNodeIds,
} from "@/features/maps/networkGeoJson";
import {
  AWS_TERRARIUM_TILE_URL,
  createZanskarTerrainStyle,
} from "@/features/maps/terrainConfig";
import { ZanskarTerrainMap } from "@/features/maps/ZanskarTerrainMap";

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

    const zanglaBtn = screen.getByRole("button", { name: /Zangla/i });
    fireEvent.click(zanglaBtn);
    expect(onSelectNode).toHaveBeenCalledWith("COM_ZANGLA");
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
});
