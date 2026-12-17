import fs from "node:fs";
import path from "node:path";
import Ajv2020, { ErrorObject } from "ajv/dist/2020";
import addFormats from "ajv-formats";

interface TestCase {
  name: string;
  expected_valid: boolean;
  category: string;
  description: string;
  payload: unknown;
}

interface TestCasesFile {
  description: string;
  cases: TestCase[];
}

interface CaseOutcome {
  name: string;
  category: string;
  expected_valid: boolean;
  root_valid: boolean;
  request_valid: boolean;
  errors: Array<{
    instancePath: string;
    schemaPath: string;
    keyword: string;
    message: string;
  }>;
}

function findProbeRoot(startDir: string): string {
  let current = startDir;
  for (let i = 0; i < 6; i += 1) {
    if (fs.existsSync(path.join(current, "package.json")) && fs.existsSync(path.join(current, "test_cases.json"))) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      break;
    }
    current = parent;
  }
  throw new Error(`Could not locate contract-probe root from ${startDir}`);
}

function findRepoRoot(probeRoot: string): string {
  const repoRoot = path.resolve(probeRoot, "..", "..", "..");
  if (!fs.existsSync(path.join(repoRoot, "GEMINI.md"))) {
    throw new Error(`GEMINI.md not found at expected repo root: ${repoRoot}`);
  }
  return repoRoot;
}

function extractCanonicalSchema(geminiPath: string): Record<string, unknown> {
  const markdown = fs.readFileSync(geminiPath, "utf-8");
  const matches = [...markdown.matchAll(/```json\s*\r?\n([\s\S]*?)\r?\n```/g)];
  if (matches.length === 0) {
    throw new Error(`No json fenced block found in ${geminiPath}`);
  }

  for (const match of matches) {
    const parsed = JSON.parse(match[1]) as Record<string, unknown>;
    if (parsed && parsed.$id === "urn:wintervault:contract:0.1") {
      return parsed;
    }
  }

  throw new Error(`Canonical schema urn:wintervault:contract:0.1 not found in ${geminiPath}`);
}

function formatErrors(errors: ErrorObject[] | null | undefined): CaseOutcome["errors"] {
  if (!errors) {
    return [];
  }
  return errors.slice(0, 5).map((err) => ({
    instancePath: err.instancePath || "/",
    schemaPath: err.schemaPath,
    keyword: err.keyword,
    message: err.message ?? "",
  }));
}

function main(): void {
  const probeRoot = findProbeRoot(__dirname);
  const repoRoot = findRepoRoot(probeRoot);
  const geminiPath = path.join(repoRoot, "GEMINI.md");
  const casesPath = path.join(probeRoot, "test_cases.json");

  const schema = extractCanonicalSchema(geminiPath);
  const testCasesData = JSON.parse(fs.readFileSync(casesPath, "utf-8")) as TestCasesFile;

  const ajv = new Ajv2020({
    strict: true,
    allErrors: true,
    validateFormats: true,
  });
  addFormats(ajv, { mode: "full", formats: ["date-time"] });

  const validateRoot = ajv.compile(schema);
  const validateRequest = ajv.getSchema("urn:wintervault:contract:0.1#/$defs/OptimizationRequest");
  if (!validateRequest) {
    throw new Error("Failed to resolve #/$defs/OptimizationRequest from compiled schema");
  }

  const ajvPkg = JSON.parse(
    fs.readFileSync(path.join(probeRoot, "node_modules", "ajv", "package.json"), "utf-8")
  ) as { version: string };
  const ajvFormatsPkg = JSON.parse(
    fs.readFileSync(path.join(probeRoot, "node_modules", "ajv-formats", "package.json"), "utf-8")
  ) as { version: string };

  const results: CaseOutcome[] = [];
  let failures = 0;

  for (const testCase of testCasesData.cases) {
    const rootValid = Boolean(validateRoot(testCase.payload));
    const requestValid = Boolean(validateRequest(testCase.payload));

    if (rootValid !== requestValid || rootValid !== testCase.expected_valid) {
      failures += 1;
    }

    results.push({
      name: testCase.name,
      category: testCase.category,
      expected_valid: testCase.expected_valid,
      root_valid: rootValid,
      request_valid: requestValid,
      errors: requestValid ? [] : formatErrors(validateRequest.errors),
    });
  }

  const output = {
    validator: "ajv-2020-typescript",
    versions: {
      node: process.version,
      ajv: ajvPkg.version,
      "ajv-formats": ajvFormatsPkg.version,
    },
    schema: {
      source: "GEMINI.md",
      id: schema.$id,
      meta_schema: schema.$schema,
      defs_count: Object.keys((schema.$defs as Record<string, unknown>) ?? {}).length,
      format_validation: "ajv-formats full mode (date-time)",
    },
    total_cases: results.length,
    mismatches: failures,
    status: failures === 0 ? "PASS" : "FAIL",
    results,
  };

  console.log(JSON.stringify(output, null, 2));
  if (failures > 0) {
    process.exitCode = 1;
  }
}

main();
