import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";

const UA = "WinterVault-PhaseL-Check/0.1 (hackathon verification)";

async function downloadCensusXlsx() {
  const url =
    "https://censusindia.mha.gov.in/nada/index.php/catalog/6195/download/9272/DDW_PCA0104_2011_MDDS%20with%20UI.xlsx";
  const res = await fetch(url, {
    headers: { "User-Agent": UA },
    signal: AbortSignal.timeout(30000),
  });
  const buf = Buffer.from(await res.arrayBuffer());
  const sha256 = createHash("sha256").update(buf).digest("hex");
  mkdirSync(".tmp", { recursive: true });
  writeFileSync(".tmp/DDW_PCA0104_2011_MDDS.xlsx", buf);
  return {
    url,
    status: res.status,
    content_type: res.headers.get("content-type"),
    content_length_bytes: buf.length,
    sha256,
    magic_pk: buf.subarray(0, 2).toString("ascii") === "PK",
  };
}

async function fetchCensusMetadata() {
  const res = await fetch("https://censusindia.mha.gov.in/nada/index.php/catalog/6195", {
    headers: { "User-Agent": UA },
    signal: AbortSignal.timeout(15000),
  });
  const html = await res.text();
  // Strip tags cleanly to extract licensing/access/version/citation text snippets
  const text = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ");
  const extractSnippet = (kw) => {
    const idx = text.toLowerCase().indexOf(kw.toLowerCase());
    return idx >= 0 ? text.slice(Math.max(0, idx - 60), Math.min(text.length, idx + 300)) : null;
  };
  return {
    status: res.status,
    version_snippet: extractSnippet("Version"),
    access_policy_snippet: extractSnippet("Access Policy"),
    citation_snippet: extractSnippet("Citation"),
    copyright_snippet: extractSnippet("Copyright"),
    terms_snippet: extractSnippet("Terms"),
  };
}

async function fetchOverpassWithRetry() {
  const endpoints = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
  ];
  // Small Zanskar bbox covering Padum, Karsha, Stongde, Zangla
  const bbox = "33.35,76.70,33.65,77.10";
  const query = `[out:json][timeout:25];(node["place"~"town|village|hamlet"](${bbox});way["highway"~"trunk|primary|secondary|tertiary|unclassified|residential|track|road"](${bbox}););out tags center;`;

  const attempts = [];
  for (let attempt = 1; attempt <= 2; attempt++) {
    const endpoint = endpoints[(attempt - 1) % endpoints.length];
    try {
      const started = performance.now();
      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "User-Agent": UA,
        },
        body: "data=" + encodeURIComponent(query),
        signal: AbortSignal.timeout(25000),
      });
      const elapsedMs = Math.round((performance.now() - started) * 100) / 100;
      if (!res.ok) {
        attempts.push({ attempt, endpoint, status: res.status, elapsed_ms: elapsedMs });
        await new Promise((r) => setTimeout(r, 1500));
        continue;
      }
      const data = await res.json();
      const elements = Array.isArray(data.elements) ? data.elements : [];
      const places = elements
        .filter((e) => e.type === "node" && e.tags?.place)
        .map((p) => ({
          osm_id: p.id,
          name: p.tags.name ?? null,
          place: p.tags.place,
          lat: p.lat,
          lon: p.lon,
        }));
      const ways = elements
        .filter((e) => e.type === "way" && e.tags?.highway)
        .map((w) => ({
          osm_id: w.id,
          name: w.tags.name ?? null,
          highway: w.tags.highway,
          surface: w.tags.surface ?? null,
          center: w.center ?? null,
        }));
      const result = {
        status: res.status,
        endpoint,
        attempt,
        elapsed_ms: elapsedMs,
        bbox,
        osm_timestamp_base: data.osm3s?.timestamp_osm_base ?? null,
        copyright: data.osm3s?.copyright ?? null,
        place_count: places.length,
        highway_way_count: ways.length,
        places,
        sample_ways: ways.slice(0, 15),
        attempts,
      };
      writeFileSync(".tmp/osm_zanskar_sample.json", JSON.stringify(result, null, 2) + "\n", "utf8");
      return result;
    } catch (err) {
      attempts.push({ attempt, endpoint, error: `${err.name}: ${err.message}` });
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
  return { status: "FAILED_AFTER_RETRIES", attempts };
}

async function checkGeofabrikLadakh() {
  const res = await fetch("https://download.geofabrik.de/asia/india.html", {
    headers: { "User-Agent": UA },
    signal: AbortSignal.timeout(10000),
  });
  const html = await res.text();
  const pbfLinks = [...html.matchAll(/href=["']([^"']*\.osm\.pbf)["']/gi)].map((m) => m[1]);
  return [...new Set(pbfLinks)];
}

async function main() {
  const [xlsx, meta, overpass, geofabrikPbfs] = await Promise.all([
    downloadCensusXlsx(),
    fetchCensusMetadata(),
    fetchOverpassWithRetry(),
    checkGeofabrikLadakh(),
  ]);
  console.log(JSON.stringify({ xlsx, meta, geofabrikPbfs, overpass }, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
