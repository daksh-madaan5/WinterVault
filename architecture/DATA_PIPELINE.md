# Data pipeline and Link SOP
Status: FROZEN 0.1 | Blueprint Approved 2026-12-17; package-specific readiness gates active (`PROC-001`: Open-Meteo/Census/OSM Link checks PASS; `WP02` local adapter implementation awaits `WP03` `contracts/` types).

## Source acquisition and credibility rules
1. **Census population (`historical`):** Download Kargil Census PCA 2011 from the official catalogue; retain source URL, retrieval date, village codes/record IDs, column definitions, and file checksum. Match village names carefully; unresolved joins remain unresolved (`null`/omitted), never invented. **Invariant:** 2011 census population is a historical baseline, NOT a current population count, and is not multiplied directly into nutritional demand.
2. **Geography & road network (`historical` / `derived` / `synthetic`):** Acquire licensed OSM geometry for the small Zanskar/Kargil case region; match verified community/warehouse/junction coordinates, create representative dispatch graph with unique edge IDs, and explicitly tag simplified or synthetic edges (`geography_source.kind = "synthetic"` or `"derived"`). Preserve `© OpenStreetMap contributors` attribution and ODbL obligations. **Map tiles:** Do NOT bulk-scrape `tile.openstreetmap.org`. Use an approved MapLibre-compatible basemap provider with compliant attribution/terms OR a self-contained static GeoJSON + schematic canvas layer using verified node coordinates (zero external tile dependency).
3. **Operational defaults (`synthetic` / `operator`):** Populate operator-editable synthetic warehouse stock, dispatch capacity (`NetworkSeed.defaults.warehouse_operational_source`), community stock, storage capacity, and daily grain demand (`daily_demand_kg`). **Invariants:** Synthetic stock levels are NOT actual government inventories; ration entitlement is NOT total nutritional demand; simulated shortage reductions are NOT observed real-world outcomes. Preserve source provenance when values are edited—never relabel unchanged synthetic or historical values as verified real operational data, and explicitly describe constituent sources when grouped fields have mixed provenance.
4. **Weather (`forecast`):** Query Open-Meteo Forecast API (`hourly=temperature_2m,snowfall&timezone=UTC`) for verified Zanskar coordinates. Verify actual `hourly_units` (`°C`, `cm`), ISO 8601 UTC timestamps, and array lengths at Link. Missing values remain `null` (never coerced to `0`). Freshness threshold: `6 hours` (`status = "fresh"` within 6h of `retrieved_at`, `"stale"` if older cached snapshot used when refresh fails, `"unavailable"` if no snapshot exists). Cache last valid snapshot in S3 (`weather/latest.json`) with graceful fallback; weather failure must NEVER block manual optimization runs. **Invariant:** Weather forecasts and post-dispatch road statuses are contextual evidence only, never verified road-closure predictions, and never calculate `isolation_days_by_community`.
5. **Storage:** Store small sanitized prepared datasets and provenance manifests under `datasets/`; keep raw downloads and scratch files under `.tmp/` (gitignored). No credentials in raw data or logs.

## Frozen module interfaces (`tools/data/`)
- **`tools/data/weather.py` (`WP02`):**
  - `fetch_open_meteo_weather(locations: list[GeoPoint], timeout_s: float = 5.0, max_retries: int = 2) -> WeatherResource` (bounded retries on transient network/5xx only; validates UTC timestamps and nulls).
  - `get_weather_snapshot(cache_adapter: WeatherCache | None = None) -> WeatherResource` (returns `fresh`, falls back to `stale` cache on error, else returns `status="unavailable", locations=[]`; never raises unhandled exceptions to `/v1/optimize`).
  - Tests: `tests/unit/test_weather.py` (mocked HTTP 200, malformed JSON, null values, timeout -> stale/unavailable fallback).
- **`tools/data/seed.py` (`WP02`):**
  - `load_seed_network(seed_path: Path | None = None) -> NetworkSeed`
  - `load_scenario_templates(seed_path: Path | None = None) -> list[Scenario]`
  - Errors: raises `SeedLoadError` on missing/invalid local seed; pure read-only over packaged `datasets/` (with optional S3 override). Tests: `tests/unit/test_seed.py`.

## Link acceptance (not yet executed)
- One actual Open-Meteo request for verified Zanskar coordinate(s); record HTTP status, `hourly_units`, timestamps, and sanitized sample; verify terms/rate limits.
- One Census PCA 2011 extract with >= 3 verified village records and source IDs; zero fabricated populations.
- One graph fixture with verified/labeled coordinates, known accessible/disconnected case, and OSM/synthetic attribution.
- Verified fallback test when Open-Meteo times out or returns malformed data (`status="unavailable"` or `"stale"`, manual optimization still succeeds).
