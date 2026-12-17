import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const UA = "WinterVault-PhaseL-Check/0.1 (hackathon verification)";

async function probeCensus() {
  const endpoints = [
    "https://censusindia.mha.gov.in/nada/index.php/catalog/6195",
    "https://censusindia.mha.gov.in/nada/index.php/catalog/6195/data-dictionary",
    "https://censusindia.mha.gov.in/nada/index.php/catalog/6195/get-microdata",
    "https://censusindia.mha.gov.in/nada/index.php/catalog/6195/related-materials",
    "https://censusindia.mha.gov.in/nada/index.php/api/catalog/6195",
  ];
  const results = [];
  for (const url of endpoints) {
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": UA },
        signal: AbortSignal.timeout(15000),
        redirect: "manual",
      });
      const contentType = res.headers.get("content-type") ?? "";
      const location = res.headers.get("location");
      const text = await res.text();
      const titleMatch = text.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      const links = [
        ...text.matchAll(
          /href=["']([^"']*(?:download|xlsx|xls|csv|zip|get-microdata|related-materials|ddi)[^"']*)["']/gi
        ),
      ].map((m) => m[1]);
      results.push({
        url,
        status: res.status,
        location,
        content_type: contentType,
        body_len: text.length,
        title: titleMatch ? titleMatch[1].trim() : null,
        has_captcha_marker: /captcha|recaptcha|turnstile/i.test(text),
        has_login_marker: /login|sign in|password/i.test(text),
        candidate_links: [...new Set(links)].slice(0, 20),
      });
    } catch (err) {
      results.push({
        url,
        error: `${err.name}: ${err.message}`,
      });
    }
  }
  return results;
}

async function probeGeofabrik() {
  const candidates = [
    "https://download.geofabrik.de/asia/india.html",
    "https://download.geofabrik.de/asia/india-latest.osm.pbf",
    "https://download.geofabrik.de/asia/india/jammu-and-kashmir-latest.osm.pbf",
    "https://download.geofabrik.de/asia/india/northern-zone-latest.osm.pbf",
  ];
  const results = [];
  for (const url of candidates) {
    try {
      const res = await fetch(url, {
        method: "HEAD",
        headers: { "User-Agent": UA },
        signal: AbortSignal.timeout(10000),
      });
      results.push({
        url,
        status: res.status,
        content_length_bytes: res.headers.get("content-length"),
        last_modified: res.headers.get("last-modified"),
      });
    } catch (err) {
      results.push({ url, error: `${err.name}: ${err.message}` });
    }
  }
  return results;
}

async function probeOverpass() {
  // Small Zanskar bbox covering Padum, Karsha, Stongde, Zangla
  const bbox = "33.35,76.70,33.65,77.10";
  const query = `[out:json][timeout:25];(node["place"~"town|village|hamlet"](${bbox});way["highway"~"trunk|primary|secondary|tertiary|unclassified|residential|track|road"](${bbox}););out body;>;out skel qt;`;
  const started = performance.now();
  const res = await fetch("https://overpass-api.de/api/interpreter", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "User-Agent": UA,
    },
    body: "data=" + encodeURIComponent(query),
    signal: AbortSignal.timeout(30000),
  });
  const elapsedMs = Math.round((performance.now() - started) * 100) / 100;
  if (!res.ok) {
    return { status: res.status, elapsed_ms: elapsedMs, error: res.statusText };
  }
  const data = await res.json();
  const elements = Array.isArray(data.elements) ? data.elements : [];
  const places = elements
    .filter((e) => e.type === "node" && e.tags && e.tags.place)
    .map((p) => ({
      osm_id: p.id,
      name: p.tags.name ?? null,
      place: p.tags.place,
      lat: p.lat,
      lon: p.lon,
    }));
  const ways = elements
    .filter((e) => e.type === "way" && e.tags && e.tags.highway)
    .map((w) => ({
      osm_id: w.id,
      name: w.tags.name ?? null,
      highway: w.tags.highway,
      surface: w.tags.surface ?? null,
      node_count: Array.isArray(w.nodes) ? w.nodes.length : 0,
    }));

  return {
    status: res.status,
    elapsed_ms: elapsedMs,
    bbox,
    osm_timestamp_base: data.osm3s?.timestamp_osm_base ?? null,
    copyright: data.osm3s?.copyright ?? null,
    total_elements: elements.length,
    place_count: places.length,
    highway_way_count: ways.length,
    places,
    sample_ways: ways.slice(0, 20),
  };
}

async function main() {
  const [census, geofabrik, overpass] = await Promise.all([
    probeCensus(),
    probeGeofabrik(),
    probeOverpass(),
  ]);

  const out = { census, geofabrik, overpass };
  const outPath = ".tmp/census_osm_probe.json";
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, JSON.stringify(out, null, 2) + "\n", "utf8");
  console.log(JSON.stringify(out, null, 2));
}

main().catch((err) => {
  console.error("PROBE_ERROR:", err);
  process.exit(1);
});
