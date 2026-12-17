# WinterVault — Antigravity data-first contract
Status: FROZEN 0.1 | Blueprint Approved 2026-12-17 (Architect implementation locked pending Phase L)

Read `AGENTS.md`, `CLAUDE.md`, and `task_plan.md` first. This file is the canonical JSON Schema for the core solver payload (`0.1`). Field semantics, cross-record constraints and provenance rules are in `architecture/DATA_CONTRACTS.md`. HTTP envelopes are in `architecture/API_CONTRACT.md`. Shared validation artifacts and fixtures in `contracts/` must be generated from this approved source, not independently designed TypeScript/Python shapes. JSON Schema cannot express all cross-record and solver constraints; those must be separately validated in `tools/engine/validation.py`.

## JSON Schema (Draft 2020-12)
The following single schema contains both request and result entrypoints under `$defs`.

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "urn:wintervault:contract:0.1",
  "$defs": {
    "Id": {
      "type": "string",
      "pattern": "^[A-Za-z0-9_-]{1,64}$"
    },
    "Source": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "kind": {
          "enum": [
            "historical",
            "forecast",
            "operator",
            "synthetic",
            "derived"
          ]
        },
        "reference": {
          "type": "string",
          "minLength": 1,
          "maxLength": 500
        },
        "as_of": {
          "type": [
            "string",
            "null"
          ],
          "format": "date-time"
        }
      },
      "required": [
        "kind",
        "reference",
        "as_of"
      ]
    },
    "Community": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "id": {
          "$ref": "#/$defs/Id"
        },
        "name": {
          "type": "string",
          "minLength": 1,
          "maxLength": 120
        },
        "latitude": {
          "type": "number",
          "minimum": -90,
          "maximum": 90
        },
        "longitude": {
          "type": "number",
          "minimum": -180,
          "maximum": 180
        },
        "population": {
          "type": "integer",
          "minimum": 1,
          "maximum": 1000000
        },
        "daily_demand_kg": {
          "type": "number",
          "exclusiveMinimum": 0,
          "maximum": 10000000.0
        },
        "current_stock_kg": {
          "type": "number",
          "minimum": 0,
          "maximum": 1000000000.0
        },
        "storage_capacity_kg": {
          "type": "number",
          "minimum": 0,
          "maximum": 1000000000.0
        },
        "geography_source": {
          "$ref": "#/$defs/Source"
        },
        "population_source": {
          "$ref": "#/$defs/Source"
        },
        "operational_source": {
          "$ref": "#/$defs/Source"
        }
      },
      "required": [
        "id",
        "name",
        "latitude",
        "longitude",
        "population",
        "daily_demand_kg",
        "current_stock_kg",
        "storage_capacity_kg",
        "geography_source",
        "population_source",
        "operational_source"
      ]
    },
    "Road": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "id": {
          "$ref": "#/$defs/Id"
        },
        "from_id": {
          "$ref": "#/$defs/Id"
        },
        "to_id": {
          "$ref": "#/$defs/Id"
        },
        "distance_km": {
          "type": "number",
          "exclusiveMinimum": 0,
          "maximum": 10000
        },
        "dispatch_capacity_kg": {
          "type": "number",
          "minimum": 0,
          "maximum": 1000000000.0
        },
        "dispatch_open": {
          "type": "boolean"
        },
        "geography_source": {
          "$ref": "#/$defs/Source"
        },
        "operational_source": {
          "$ref": "#/$defs/Source"
        }
      },
      "required": [
        "id",
        "from_id",
        "to_id",
        "distance_km",
        "dispatch_capacity_kg",
        "dispatch_open",
        "geography_source",
        "operational_source"
      ]
    },
    "Scenario": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "id": {
          "$ref": "#/$defs/Id"
        },
        "label": {
          "type": "string",
          "minLength": 1,
          "maxLength": 120
        },
        "weight": {
          "type": "number",
          "exclusiveMinimum": 0,
          "maximum": 1
        },
        "isolation_days_by_community": {
          "type": "object",
          "minProperties": 1,
          "maxProperties": 12,
          "propertyNames": {
            "$ref": "#/$defs/Id"
          },
          "additionalProperties": {
            "type": "integer",
            "minimum": 0,
            "maximum": 90
          }
        },
        "post_dispatch_closed_road_ids": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/Id"
          },
          "minItems": 0,
          "maxItems": 80,
          "uniqueItems": true
        },
        "source": {
          "$ref": "#/$defs/Source"
        }
      },
      "required": [
        "id",
        "label",
        "weight",
        "isolation_days_by_community",
        "post_dispatch_closed_road_ids",
        "source"
      ]
    },
    "Allocation": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "community_id": {
          "$ref": "#/$defs/Id"
        },
        "quantity_kg": {
          "type": "number",
          "minimum": 0,
          "maximum": 1000000000.0
        }
      },
      "required": [
        "community_id",
        "quantity_kg"
      ]
    },
    "Flow": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "road_id": {
          "$ref": "#/$defs/Id"
        },
        "from_id": {
          "$ref": "#/$defs/Id"
        },
        "to_id": {
          "$ref": "#/$defs/Id"
        },
        "quantity_kg": {
          "type": "number",
          "minimum": 0,
          "maximum": 1000000000.0
        }
      },
      "required": [
        "road_id",
        "from_id",
        "to_id",
        "quantity_kg"
      ]
    },
    "CommunityOutcome": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "community_id": {
          "$ref": "#/$defs/Id"
        },
        "requirement_kg": {
          "type": "number",
          "minimum": 0,
          "maximum": 1000000000.0
        },
        "unmet_kg": {
          "type": "number",
          "minimum": 0,
          "maximum": 1000000000.0
        },
        "coverage_ratio": {
          "type": [
            "number",
            "null"
          ],
          "minimum": 0,
          "maximum": 1
        }
      },
      "required": [
        "community_id",
        "requirement_kg",
        "unmet_kg",
        "coverage_ratio"
      ]
    },
    "ScenarioOutcome": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "scenario_id": {
          "$ref": "#/$defs/Id"
        },
        "total_unmet_kg": {
          "type": "number",
          "minimum": 0,
          "maximum": 12000000000.0
        },
        "communities": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/CommunityOutcome"
          },
          "minItems": 1,
          "maxItems": 12
        }
      },
      "required": [
        "scenario_id",
        "total_unmet_kg",
        "communities"
      ]
    },
    "Plan": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "strategy": {
          "enum": [
            "optimized",
            "operator",
            "population",
            "equal",
            "gap"
          ]
        },
        "allocations": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/Allocation"
          },
          "minItems": 1,
          "maxItems": 12
        },
        "flows": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/Flow"
          },
          "minItems": 0,
          "maxItems": 160
        },
        "weighted_unmet_kg": {
          "type": "number",
          "minimum": 0,
          "maximum": 12000000000.0
        },
        "worst_unmet_kg": {
          "type": "number",
          "minimum": 0,
          "maximum": 12000000000.0
        },
        "minimum_coverage_ratio": {
          "type": [
            "number",
            "null"
          ],
          "minimum": 0,
          "maximum": 1
        },
        "outcomes": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/ScenarioOutcome"
          },
          "minItems": 1,
          "maxItems": 20
        }
      },
      "required": [
        "strategy",
        "allocations",
        "flows",
        "weighted_unmet_kg",
        "worst_unmet_kg",
        "minimum_coverage_ratio",
        "outcomes"
      ]
    },
    "OptimizationRequest": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "schema_version": {
          "const": "0.1"
        },
        "warehouse_id": {
          "$ref": "#/$defs/Id"
        },
        "warehouse_operational_source": {
          "$ref": "#/$defs/Source"
        },
        "available_stock_kg": {
          "type": "number",
          "minimum": 0,
          "maximum": 1000000000.0
        },
        "dispatch_capacity_kg": {
          "type": "number",
          "minimum": 0,
          "maximum": 1000000000.0
        },
        "dispatch_window_days": {
          "type": "integer",
          "minimum": 1,
          "maximum": 7
        },
        "planning_horizon_days": {
          "type": "integer",
          "minimum": 1,
          "maximum": 90
        },
        "minimum_coverage_target": {
          "type": "number",
          "minimum": 0,
          "maximum": 1
        },
        "communities": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/Community"
          },
          "minItems": 1,
          "maxItems": 12
        },
        "junction_ids": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/Id"
          },
          "minItems": 0,
          "maxItems": 30,
          "uniqueItems": true
        },
        "roads": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/Road"
          },
          "minItems": 0,
          "maxItems": 80
        },
        "scenarios": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/Scenario"
          },
          "minItems": 1,
          "maxItems": 20
        },
        "baseline_allocations": {
          "oneOf": [
            {
              "type": "null"
            },
            {
              "type": "array",
              "items": {
                "$ref": "#/$defs/Allocation"
              },
              "minItems": 1,
              "maxItems": 12
            }
          ]
        },
        "weather_snapshot_id": {
          "oneOf": [
            {
              "type": "null"
            },
            {
              "$ref": "#/$defs/Id"
            }
          ]
        }
      },
      "required": [
        "schema_version",
        "warehouse_id",
        "warehouse_operational_source",
        "available_stock_kg",
        "dispatch_capacity_kg",
        "dispatch_window_days",
        "planning_horizon_days",
        "minimum_coverage_target",
        "communities",
        "junction_ids",
        "roads",
        "scenarios",
        "baseline_allocations",
        "weather_snapshot_id"
      ]
    },
    "OptimizationResult": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "schema_version": {
          "const": "0.1"
        },
        "run_id": {
          "$ref": "#/$defs/Id"
        },
        "input_sha256": {
          "type": "string",
          "pattern": "^[a-f0-9]{64}$"
        },
        "solver_version": {
          "type": "string",
          "minLength": 1
        },
        "status": {
          "enum": [
            "optimal",
            "infeasible",
            "timeout",
            "error"
          ]
        },
        "plan": {
          "oneOf": [
            {
              "type": "null"
            },
            {
              "$ref": "#/$defs/Plan"
            }
          ]
        },
        "baselines": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/Plan"
          },
          "minItems": 0,
          "maxItems": 4
        },
        "maximum_feasible_minimum_coverage": {
          "type": [
            "number",
            "null"
          ],
          "minimum": 0,
          "maximum": 1
        },
        "warnings": {
          "type": "array",
          "items": {
            "type": "string",
            "maxLength": 500
          },
          "minItems": 0,
          "maxItems": 100
        },
        "runtime_ms": {
          "type": "number",
          "minimum": 0,
          "maximum": 1000000000.0
        }
      },
      "required": [
        "schema_version",
        "run_id",
        "input_sha256",
        "solver_version",
        "status",
        "plan",
        "baselines",
        "maximum_feasible_minimum_coverage",
        "warnings",
        "runtime_ms"
      ]
    }
  },
  "oneOf": [
    {
      "$ref": "#/$defs/OptimizationRequest"
    },
    {
      "$ref": "#/$defs/OptimizationResult"
    }
  ]
}
```

## Approved contract gates (0.1)
- Scope: one representative Zanskar region, one warehouse, single grain commodity, 1–12 communities, no later replenishment during each isolation window.
- Physical model: dispatch capacities represent the entire dispatch window, undirected roads, operator-entered isolation durations (`post_dispatch_closed_road_ids` is scenario context only), and hard fairness target over all selected scenarios.
- Output & provenance: `warehouse_operational_source` (`Source`) is required on `OptimizationRequest`; output includes optimal allocations and flows, baseline metrics (iterative water-filling + L1 projection), infeasibility/timeout/error status, and `input_sha256`. No partial plan on failed solve in MVP.
- Judge demo: public read-only seeded data with ephemeral scenario runs and client-side CSV export; no authentication requirement, no actual dispatch, no calibrated road closure predictions, and no mandatory LLM.
- Change governance: do not add fields or change enums silently; raise an ADR and obtain approval before bumping schema version. Generate shared Python/TypeScript validation artifacts and canonical fixtures from this pinned `0.1` schema.
