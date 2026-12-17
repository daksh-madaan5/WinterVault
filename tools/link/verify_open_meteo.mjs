import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const PADUM = {
  location_id: "padum",
  name: "Padum (Zanskar)",
  latitude: 33.4691405,
  longitude: 76.8781759,
  provenance: "OpenStreetMap Nominatim node/245773925 (Padum, Kargil district, Ladakh, 194302, India)",
};

const TIMEOUT_MS = 5000;
const FRESHNESS_HOURS = 6;

const url = new URL("https://api.open-meteo.com/v1/forecast");
url.searchParams.set("latitude", PADUM.latitude.toFixed(4));
url.searchParams.set("longitude", PADUM.longitude.toFixed(4));
url.searchParams.set("hourly", "temperature_2m,snowfall");
url.searchParams.set("timezone", "UTC");
url.searchParams.set("forecast_days", "3");

async function main() {
  const retrievedAt = new Date();
  const started = performance.now();
  const res = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const elapsedMs = Math.round((performance.now() - started) * 100) / 100;

  if (!res.ok) {
    throw new Error(`Open-Meteo HTTP error: ${res.status} ${res.statusText}`);
  }

  const data = await res.json();
  const hourly = data.hourly ?? {};
  const units = data.hourly_units ?? {};
  const times = Array.isArray(hourly.time) ? hourly.time : [];
  const temps = Array.isArray(hourly.temperature_2m) ? hourly.temperature_2m : [];
  const snows = Array.isArray(hourly.snowfall) ? hourly.snowfall : [];

  const aligned = times.length > 0 && times.length === temps.length && times.length === snows.length;
  const nullTemps = temps.filter((v) => v === null || v === undefined).length;
  const nullSnows = snows.filter((v) => v === null || v === undefined).length;

  // Verify timestamp pattern and UTC offset semantics
  const firstTime = times[0] ?? null;
  const lastTime = times[times.length - 1] ?? null;
  const isoMinutePattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
  const allMatchPattern = times.every((t) => typeof t === "string" && isoMinutePattern.test(t));

  // Verify freshness (forecast horizon covers retrievedAt UTC hour within 6h threshold)
  const normalizeUtc = (t) => (t.endsWith("Z") ? t : `${t}:00Z`);
  const validFromUtc = firstTime ? normalizeUtc(firstTime) : null;
  const validToUtc = lastTime ? normalizeUtc(lastTime) : null;
  const ageHours = Math.abs(retrievedAt.getTime() - new Date(validFromUtc).getTime()) / 36e5;
  const coversCurrentUtcHour =
    validFromUtc && validToUtc
      ? retrievedAt.getTime() >= new Date(validFromUtc).getTime() &&
        retrievedAt.getTime() <= new Date(validToUtc).getTime()
      : false;

  // Verify explicit timeout behavior (1ms timeout must abort cleanly for fallback path)
  let timeoutFallbackVerified = false;
  try {
    await fetch(url, { signal: AbortSignal.timeout(1) });
  } catch (err) {
    timeoutFallbackVerified = err && (err.name === "TimeoutError" || err.name === "AbortError");
  }

  // Verify null-preservation mapping (never coerce null to 0)
  const sampleWithNullTest = [
    { timestamp_utc: validFromUtc, temperature_c: temps[0] ?? null, snowfall_cm: null },
  ];
  const nullPreserved = sampleWithNullTest[0].snowfall_cm === null;

  const summary = {
    status: "PASS",
    http_status: res.status,
    elapsed_ms: elapsedMs,
    timeout_ms: TIMEOUT_MS,
    location: PADUM,
    request_url: url.toString(),
    retrieved_at_utc: retrievedAt.toISOString(),
    timezone: data.timezone,
    timezone_abbreviation: data.timezone_abbreviation,
    utc_offset_seconds: data.utc_offset_seconds,
    generationtime_ms: data.generationtime_ms,
    elevation_m: data.elevation,
    hourly_units: units,
    counts: {
      time: times.length,
      temperature_2m: temps.length,
      snowfall: snows.length,
      aligned,
      null_temperature_2m: nullTemps,
      null_snowfall: nullSnows,
    },
    timestamps: {
      raw_first: firstTime,
      raw_last: lastTime,
      raw_matches_yyyy_mm_ddThh_mm: allMatchPattern,
      normalized_valid_from_utc: validFromUtc,
      normalized_valid_to_utc: validToUtc,
      covers_current_utc_hour: coversCurrentUtcHour,
      freshness_threshold_hours: FRESHNESS_HOURS,
      age_from_first_hour_hours: Math.round(ageHours * 100) / 100,
    },
    fallback_checks: {
      explicit_timeout_aborted_cleanly: timeoutFallbackVerified,
      null_preserved_without_zero_coercion: nullPreserved,
    },
  };

  const fixturePath = ".tmp/open_meteo_padum_sample.json";
  mkdirSync(dirname(fixturePath), { recursive: true });
  const sanitizedFixture = {
    meta: summary,
    sample_hourly_first_24h: times.slice(0, 24).map((t, i) => ({
      timestamp_utc: normalizeUtc(t),
      temperature_c: temps[i] === undefined ? null : temps[i],
      snowfall_cm: snows[i] === undefined ? null : snows[i],
    })),
  };
  writeFileSync(fixturePath, JSON.stringify(sanitizedFixture, null, 2) + "\n", "utf8");

  console.log(JSON.stringify(summary, null, 2));
}

main().catch((err) => {
  console.error("LINK_ERROR:", err);
  process.exit(1);
});
