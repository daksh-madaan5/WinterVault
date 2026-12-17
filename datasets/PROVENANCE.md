# Zanskar Representative Dataset — Provenance & Limitations

## 1. Attribution & Licensing

- **Census PCA 2011 (`historical`):**
  - Source: Office of the Registrar General & Census Commissioner, India. *Population Census 2011, Table PCA TV: Primary Census Abstract at town, village and ward level, Jammu and Kashmir - District Kargil - 2011* (`Subdistt = 00015`, Zanskar).
  - Catalogue: `https://censusindia.mha.gov.in/nada/index.php/catalog/6195`
  - Raw scratch workbook (retained locally in `.tmp/DDW_PCA0104_2011_MDDS.xlsx`, **not redistributed**): SHA-256 `ef56998fd63ca6e7f66e86301fdae1ab04eccdd11f831a3cd037eed4bf3763b2`.
  - Notice: `© ORGI Digital Library, All Rights Reserved.`
  - Limitation: 2011 Census population is a historical baseline, **not** current population and **not** directly multiplied into total nutritional demand.

- **OpenStreetMap (`historical` / `derived`):**
  - Attribution: `© OpenStreetMap contributors` (`https://www.openstreetmap.org/copyright`).
  - License: Open Database License (ODbL 1.0, `http://opendatacommons.org/licenses/odbl/1-0/`).
  - Identifiers verified via Nominatim and OSM API v0.6 regional queries (`management/LINK_REPORT.md`).

- **Open-Meteo (`forecast`):**
  - Attribution: `Weather data by Open-Meteo.com` (CC-BY 4.0 non-commercial).
  - Invariant: Contextual forecast only; never predicts road closures or calculates `isolation_days_by_community`.

## 2. Census / OSM Settlement Matching Decisions

| Network ID | Role | OSM Identifier & Coords | Census MDDS Code & Name | Census `TOT_P` (`No_HH`) | Join Decision |
|---|---|---|---|---|---|
| `WH_PADUM` | Warehouse | `node/245773925` (`33.4691405, 76.8781759`) | `001075` `Padam` | `1538` (`261`) | Spelling variant (`Padam`/`Padum`); depot node only |
| `COM_KARSHA` | Community | `way/397515762` / `node/11679041661` (`33.5314433, 76.9050168`) | `001079` `Karshah` | `964` (`189`) | Spelling variant (`Karshah`/`Karsha`), 1-to-1 |
| `COM_SANI` | Community | `node/342118366` (`33.5085355, 76.8094126`) | `001073` `Seni` | `614` (`99`) | Spelling variant (`Seni`/`Sani`), 1-to-1 |
| `COM_STONGDE_KUMIK` | Community | `node/2071207351` (`33.5177873, 76.9734891`) + Kumik `node/3860512734` | `001081` `Tangday Kumi` | `914` (`138`) | Compound MDDS join; `TOT_P` kept unsplit (`914`); `geography_source.kind = "derived"` |
| `COM_UPTI_PIBITING` | Community | `node/6660551945` (`33.4897155, 76.88921`) + Pibiting `node/5928726365` | `001076` `Upti Pipiting` | `941` (`168`) | Compound MDDS join; `TOT_P` kept unsplit (`941`); `geography_source.kind = "derived"` |
| `COM_ZANGLA` | Community | `node/3010032563` (`33.6585872, 76.9914578`) | `001080` `Zangla` | `954` (`182`) | Exact 1-to-1 match |
| `JNC_RINAM` | Junction | `node/5928725849` (`33.5487897, 76.9873381`) | Unresolved | — | OSM hamlet without standalone Census row; zero-demand transit junction only |

- **Unresolved / excluded settlements:**
  - OSM hamlets without standalone Census 2011 rows (`Pishu`, `Tsazar`, `Chilingkit`, `Yulang`, `Kishrak`, `Gyapag`, `Hongchat`, `Tanang`) are not invented as separate communities.
  - Census villages outside the verified Link OSM bounding boxes (`Abran`, `Kargyak`, `Chah`, `Testa`, `Icher`, `Akshow`, `Phey`, `Ating`) are omitted rather than fabricating coordinates.

## 3. Road & Operational Simplifications (`synthetic` / `derived`)

- Corridor links anchored to verified OSM highway ways (`way/79357446` *Padum Pibiting Road*, `way/27306632` & `way/196826618` *Nimmu-Padum-Darcha Highway*) or verified endpoints are tagged `geography_source.kind = "derived"` with simplified aggregate corridor distances.
- Parallel gravel bypass (`RD_RINAM_ZANGLA_BYPASS`), alternate west-bank connector (`RD_KARSHA_ZANGLA_WEST`), and seasonal closed link (`RD_SANI_KARSHA_WINTER`) are tagged `geography_source.kind = "synthetic"`.
- **All** operational quantities (warehouse `42,000 kg` stock and `38,000 kg` 4-day dispatch capacity, community `daily_demand_kg`, `current_stock_kg`, `storage_capacity_kg`, road `dispatch_capacity_kg`, `dispatch_open`, `minimum_coverage_target = 0.60`, and the 3 scenario templates) are explicitly `synthetic` planning assumptions—not actual government inventory or calibrated closure forecasts.
