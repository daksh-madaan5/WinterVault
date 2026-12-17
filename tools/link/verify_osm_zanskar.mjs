import { writeFileSync } from "node:fs";

const UA = "WinterVault-PhaseL-Check/0.1 (hackathon verification)";

async function nominatimLookup(q) {
  const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=jsonv2&limit=3`;
  const res = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(10000) });
  if (!res.ok) return { query: q, status: res.status };
  const data = await res.json();
  return {
    query: q,
    status: res.status,
    matches: data.map((d) => ({
      osm_type: d.osm_type,
      osm_id: d.osm_id,
      display_name: d.display_name,
      lat: Number(d.lat),
      lon: Number(d.lon),
      type: d.type,
    })),
  };
}

async function osmMapBox(name, bbox) {
  const url = `https://api.openstreetmap.org/api/0.6/map.json?bbox=${bbox}`;
  const started = performance.now();
  const res = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(20000) });
  const ms = Math.round(performance.now() - started);
  if (!res.ok) return { name, bbox, status: res.status, elapsed_ms: ms };
  const data = await res.json();
  const els = data.elements ?? [];
  const places = els
    .filter((e) => e.type === "node" && e.tags?.place)
    .map((p) => ({ osm_id: p.id, name: p.tags.name ?? null, place: p.tags.place, lat: p.lat, lon: p.lon }));
  const ways = els
    .filter((e) => e.type === "way" && e.tags?.highway)
    .map((w) => ({
      osm_id: w.id,
      name: w.tags.name ?? null,
      highway: w.tags.highway,
      surface: w.tags.surface ?? null,
      node_count: w.nodes?.length ?? 0,
    }));
  return {
    name,
    bbox,
    status: res.status,
    elapsed_ms: ms,
    copyright: data.copyright ?? null,
    attribution: data.attribution ?? null,
    license: data.license ?? null,
    total_elements: els.length,
    place_count: places.length,
    highway_way_count: ways.length,
    places,
    sample_ways: ways.slice(0, 10),
  };
}

async function main() {
  const queries = [
    "Padum, Zanskar, Ladakh, India",
    "Karsha, Zanskar, Ladakh, India",
    "Stongde, Zanskar, Ladakh, India",
    "Zangla, Zanskar, Ladakh, India",
    "Sani, Zanskar, Ladakh, India",
  ];
  const nominatim = [];
  for (const q of queries) {
    nominatim.push(await nominatimLookup(q));
    await new Promise((r) => setTimeout(r, 1100)); // Nominatim 1 req/s usage policy
  }

  // Two small regional OSM API 0.6 boxes covering Padum-Karsha-Stongde and Zangla corridor
  const boxes = [
    await osmMapBox("padum_karsha_stongde", "76.84,33.44,76.98,33.54"),
    await osmMapBox("zangla_corridor", "76.94,33.54,77.04,33.70"),
  ];

  const out = { nominatim, osm_api_06_boxes: boxes };
  writeFileSync(".tmp/osm_zanskar_sample.json", JSON.stringify(out, null, 2) + "\n", "utf8");
  console.log(JSON.stringify(out, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
