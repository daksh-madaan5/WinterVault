/**
 * TypeScript contract interfaces and types for WinterVault 0.1.
 *
 * Canonical structural JSON Schema source: GEMINI.md (urn:wintervault:contract:0.1).
 * Semantic dictionary, HTTP resource/envelope types, and engine boundary types:
 *   - architecture/DATA_CONTRACTS.md
 *   - architecture/API_CONTRACT.md
 *   - architecture/OPTIMIZATION_ENGINE.md
 */

export const SCHEMA_VERSION_0_1 = "0.1" as const;
export type SchemaVersion = typeof SCHEMA_VERSION_0_1;

/** Pattern: ^[A-Za-z0-9_-]{1,64}$ */
export type Id = string;

/** Pattern: ^[a-f0-9]{64}$ */
export type Sha256Hex = string;

/** Strict ISO 8601 UTC date-time string ending in Z or +00:00. */
export type UtcDateTimeString = string;

export type SourceKind =
  | "historical"
  | "forecast"
  | "operator"
  | "synthetic"
  | "derived";

export type Strategy =
  | "optimized"
  | "operator"
  | "population"
  | "equal"
  | "gap";

export type BaselineStrategy = Exclude<Strategy, "optimized">;

export type SolverStatus = "optimal" | "infeasible" | "timeout" | "error";

export type WeatherStatus = "fresh" | "stale" | "unavailable";

export type ErrorCode =
  | "MALFORMED_JSON"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "PAYLOAD_TOO_LARGE"
  | "INVALID_INPUT"
  | "RATE_LIMITED"
  | "INTERNAL_ERROR"
  | "SOLVER_TIMEOUT"
  | "SERVICE_UNAVAILABLE"
  | "GATEWAY_TIMEOUT";

export interface Source {
  kind: SourceKind;
  reference: string;
  as_of: UtcDateTimeString | null;
}

export interface Community {
  id: Id;
  name: string;
  latitude: number;
  longitude: number;
  population: number;
  daily_demand_kg: number;
  current_stock_kg: number;
  storage_capacity_kg: number;
  geography_source: Source;
  population_source: Source;
  operational_source: Source;
}

export interface Road {
  id: Id;
  from_id: Id;
  to_id: Id;
  distance_km: number;
  dispatch_capacity_kg: number;
  dispatch_open: boolean;
  geography_source: Source;
  operational_source: Source;
}

export interface Scenario {
  id: Id;
  label: string;
  weight: number;
  isolation_days_by_community: Record<Id, number>;
  post_dispatch_closed_road_ids: Id[];
  source: Source;
}

export interface Allocation {
  community_id: Id;
  quantity_kg: number;
}

export interface Flow {
  road_id: Id;
  from_id: Id;
  to_id: Id;
  quantity_kg: number;
}

export interface CommunityOutcome {
  community_id: Id;
  requirement_kg: number;
  unmet_kg: number;
  coverage_ratio: number | null;
}

export interface ScenarioOutcome {
  scenario_id: Id;
  total_unmet_kg: number;
  communities: CommunityOutcome[];
}

export interface Plan {
  strategy: Strategy;
  allocations: Allocation[];
  flows: Flow[];
  weighted_unmet_kg: number;
  worst_unmet_kg: number;
  minimum_coverage_ratio: number | null;
  outcomes: ScenarioOutcome[];
}

export interface OptimizationRequest {
  schema_version: SchemaVersion;
  warehouse_id: Id;
  warehouse_operational_source: Source;
  available_stock_kg: number;
  dispatch_capacity_kg: number;
  dispatch_window_days: number;
  planning_horizon_days: number;
  minimum_coverage_target: number;
  communities: Community[];
  junction_ids: Id[];
  roads: Road[];
  scenarios: Scenario[];
  baseline_allocations: Allocation[] | null;
  weather_snapshot_id: Id | null;
}

export interface OptimizationResult {
  schema_version: SchemaVersion;
  run_id: Id;
  input_sha256: Sha256Hex;
  solver_version: string;
  status: SolverStatus;
  plan: Plan | null;
  baselines: Plan[];
  maximum_feasible_minimum_coverage: number | null;
  warnings: string[];
  runtime_ms: number;
}

// --- HTTP Resource & Envelope Shapes (DATA_CONTRACTS.md & API_CONTRACT.md) ---

export interface NetworkWarehouse {
  id: Id;
  name: string;
  latitude: number;
  longitude: number;
  geography_source: Source;
}

export interface NetworkJunction {
  id: Id;
  name: string;
  latitude: number;
  longitude: number;
  geography_source: Source;
}

export interface NetworkDefaults {
  available_stock_kg: number;
  dispatch_capacity_kg: number;
  dispatch_window_days: number;
  planning_horizon_days: number;
  minimum_coverage_target: number;
  warehouse_operational_source: Source;
}

export interface NetworkSeed {
  warehouse: NetworkWarehouse;
  junctions: NetworkJunction[];
  communities: Community[];
  roads: Road[];
  defaults: NetworkDefaults;
}

export interface WeatherHourlyPoint {
  timestamp_utc: UtcDateTimeString;
  temperature_c: number | null;
  snowfall_cm: number | null;
}

export interface WeatherLocation {
  location_id: Id;
  name: string;
  latitude: number;
  longitude: number;
  hourly: WeatherHourlyPoint[];
}

export interface WeatherResource {
  id: Id | null;
  provider: "open-meteo";
  retrieved_at: UtcDateTimeString | null;
  valid_from: UtcDateTimeString | null;
  valid_to: UtcDateTimeString | null;
  status: WeatherStatus;
  locations: WeatherLocation[];
  source_reference: string;
  advisory_note: string;
}

export interface HealthResponse {
  status: "ok";
  schema_version: SchemaVersion;
  solver_version: string;
}

export interface SimulateRequest {
  request: OptimizationRequest;
  allocations: Allocation[];
}

export interface ErrorDetail {
  path: string;
  reason: string;
}

export interface ApiError {
  code: ErrorCode;
  message: string;
  details: ErrorDetail[];
}

export interface ApiSuccessEnvelope<T> {
  data: T;
  request_id: string;
}

export interface ApiErrorEnvelope {
  error: ApiError;
  request_id: string;
}

export type ApiEnvelope<T> = ApiSuccessEnvelope<T> | ApiErrorEnvelope;

// --- Shared Internal Engine Boundary Types (OPTIMIZATION_ENGINE.md) ---

export interface RawSolution {
  strategy: Strategy;
  allocations_by_id: Record<Id, number>;
  raw_edge_flows: Record<Id, [Id, Id, number, number]>;
  solver_status: SolverStatus;
  objective_values: Record<string, number>;
  warnings: string[];
  runtime_ms: number;
}

export interface RawSolveOutcome {
  status: SolverStatus;
  raw_solution: RawSolution | null;
  max_feasible_alpha: number | null;
  warnings: string[];
}
