/**
 * TypeScript + Ajv Draft 2020-12 contract verification runner for WP03.
 *
 * Verifies:
 *   1. Generated schema artifact matches GEMINI.md 0.1.
 *   2. Every fixture in contracts/fixtures/ validates as expected under Ajv 2020-12.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  CANONICAL_SCHEMA_ID,
  createContractValidators,
  isStrictUtcTimestamp,
  isValidId,
  runValidator,
  type ApiErrorEnvelope,
  type HealthResponse,
  type NetworkSeed,
  type WeatherResource,
} from "../ts/index.js";

interface FixtureManifestEntry {
  id: string;
  file: string;
  kind:
    | "OptimizationRequest"
    | "OptimizationResult"
    | "SimulateRequest"
    | "ApiSuccessEnvelope_Plan"
    | "ApiErrorEnvelope"
    | "NetworkSeed"
    | "WeatherResource"
    | "HealthResponse";
  expected_schema_valid: boolean;
  expected_semantic_valid?: boolean;
  category: string;
  synthetic: boolean;
}

interface FixtureManifest {
  schema_version: string;
  fixtures: FixtureManifestEntry[];
}

function resolveContractsRoot(): string {
  const thisFile = fileURLToPath(import.meta.url);
  return path.resolve(path.dirname(thisFile), "..", "..");
}

function extractGeminiSchema(repoRoot: string): Record<string, unknown> {
  const geminiPath = path.join(repoRoot, "GEMINI.md");
  const text = fs.readFileSync(geminiPath, "utf-8");
  const matches = [...text.matchAll(/```json\s*\r?\n([\s\S]*?)\r?\n```/g)];
  for (const match of matches) {
    const parsed = JSON.parse(match[1]) as Record<string, unknown>;
    if (parsed.$id === CANONICAL_SCHEMA_ID) {
      return parsed;
    }
  }
  throw new Error(`Canonical schema ${CANONICAL_SCHEMA_ID} not found in GEMINI.md`);
}

function main(): void {
  const contractsRoot = resolveContractsRoot();
  const repoRoot = path.resolve(contractsRoot, "..");
  const schemaPath = path.join(
    contractsRoot,
    "schema",
    "wintervault.0.1.schema.json"
  );

  const generatedSchema = JSON.parse(
    fs.readFileSync(schemaPath, "utf-8")
  ) as Record<string, unknown>;
  const geminiSchema = extractGeminiSchema(repoRoot);

  if (JSON.stringify(generatedSchema) !== JSON.stringify(geminiSchema)) {
    throw new Error(
      "Generated schema drift detected relative to GEMINI.md!"
    );
  }

  const validators = createContractValidators(generatedSchema);
  const manifestPath = path.join(contractsRoot, "fixtures", "manifest.json");
  const manifest = JSON.parse(
    fs.readFileSync(manifestPath, "utf-8")
  ) as FixtureManifest;

  const results: Array<{
    id: string;
    kind: string;
    expected_schema_valid: boolean;
    actual_schema_valid: boolean;
    ok: boolean;
  }> = [];

  let failures = 0;
  for (const entry of manifest.fixtures) {
    const fixturePath = path.join(contractsRoot, "fixtures", entry.file);
    const payload = JSON.parse(fs.readFileSync(fixturePath, "utf-8")) as unknown;

    let actualValid = false;
    if (entry.kind === "OptimizationRequest") {
      actualValid =
        runValidator(validators.validateOptimizationRequest, payload).valid &&
        Boolean(validators.validateRoot(payload));
    } else if (entry.kind === "OptimizationResult") {
      actualValid =
        runValidator(validators.validateOptimizationResult, payload).valid &&
        Boolean(validators.validateRoot(payload));
    } else if (entry.kind === "SimulateRequest") {
      const obj = payload as Record<string, unknown>;
      const hasExactKeys =
        obj !== null &&
        typeof obj === "object" &&
        !Array.isArray(obj) &&
        Object.keys(obj).sort().join(",") === "allocations,request";
      actualValid =
        hasExactKeys &&
        runValidator(validators.validateOptimizationRequest, obj.request).valid;
    } else if (entry.kind === "ApiSuccessEnvelope_Plan") {
      const obj = payload as Record<string, unknown>;
      actualValid =
        obj !== null &&
        typeof obj === "object" &&
        typeof obj.request_id === "string" &&
        obj.request_id.length > 0 &&
        runValidator(validators.validatePlan, obj.data).valid;
    } else if (entry.kind === "ApiErrorEnvelope") {
      const env = payload as ApiErrorEnvelope;
      actualValid =
        env !== null &&
        typeof env === "object" &&
        typeof env.request_id === "string" &&
        env.error !== null &&
        typeof env.error === "object" &&
        typeof env.error.code === "string" &&
        typeof env.error.message === "string" &&
        Array.isArray(env.error.details);
    } else if (entry.kind === "NetworkSeed") {
      const seed = payload as NetworkSeed;
      actualValid =
        seed !== null &&
        typeof seed === "object" &&
        isValidId(seed.warehouse?.id ?? "") &&
        Array.isArray(seed.junctions) &&
        Array.isArray(seed.communities) &&
        Array.isArray(seed.roads) &&
        seed.defaults?.warehouse_operational_source !== undefined;
    } else if (entry.kind === "WeatherResource") {
      const w = payload as WeatherResource;
      actualValid =
        w !== null &&
        typeof w === "object" &&
        w.provider === "open-meteo" &&
        (w.id === null || isValidId(w.id)) &&
        (w.retrieved_at === null || isStrictUtcTimestamp(w.retrieved_at)) &&
        Array.isArray(w.locations);
    } else if (entry.kind === "HealthResponse") {
      const h = payload as HealthResponse;
      actualValid =
        h !== null &&
        typeof h === "object" &&
        h.status === "ok" &&
        h.schema_version === "0.1" &&
        typeof h.solver_version === "string";
    } else {
      actualValid = false;
    }

    const ok = actualValid === entry.expected_schema_valid;
    if (!ok) {
      failures += 1;
    }
    results.push({
      id: entry.id,
      kind: entry.kind,
      expected_schema_valid: entry.expected_schema_valid,
      actual_schema_valid: actualValid,
      ok,
    });
  }

  console.log(
    JSON.stringify(
      {
        status: failures === 0 ? "PASS" : "FAIL",
        schema_id: CANONICAL_SCHEMA_ID,
        total_fixtures: results.length,
        failures,
        results,
      },
      null,
      2
    )
  );

  if (failures > 0) {
    process.exitCode = 1;
  }
}

main();
