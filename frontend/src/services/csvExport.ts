/**
 * Deterministic client-side CSV export (FRONTEND_SPEC.md P0).
 *
 * Rules:
 * - Enabled ONLY when activeResult != null, status === "optimal",
 *   lastSolvedRequest != null, and isResultStale === false.
 * - Formula-prefix escaping ('= / '+ / '- / '@ / '\t / '\r) applied to
 *   user-controlled TEXT cells only prior to RFC 4180 quoting.
 * - Numeric fields are preserved verbatim without rounding or prefixing.
 */

import type {
  OptimizationRequest,
  OptimizationResult,
} from "@contracts/ts/index";

const FORMULA_PREFIX_REGEX = /^[=+\-@\t\r]/;

export function escapeCsvTextCell(value: string): string {
  const neutralized = FORMULA_PREFIX_REGEX.test(value) ? `'${value}` : value;
  return quoteRfc4180(neutralized);
}

export function formatCsvNumberCell(value: number | null): string {
  if (value === null) {
    return "";
  }
  return String(value);
}

function quoteRfc4180(raw: string): string {
  if (/[",\r\n]/.test(raw)) {
    return `"${raw.replace(/"/g, '""')}"`;
  }
  return raw;
}

function csvRow(cells: string[]): string {
  return cells.join(",");
}

export function canExportPlanCsv(params: {
  activeResult: OptimizationResult | null;
  lastSolvedRequest: OptimizationRequest | null;
  isResultStale: boolean;
  isResultConsistent?: boolean;
}): boolean {
  const {
    activeResult,
    lastSolvedRequest,
    isResultStale,
    isResultConsistent = true,
  } = params;
  return (
    activeResult !== null &&
    activeResult.status === "optimal" &&
    activeResult.plan !== null &&
    lastSolvedRequest !== null &&
    !isResultStale &&
    isResultConsistent
  );
}

export function buildSupplyPlanCsv(
  result: OptimizationResult,
  solvedRequest: OptimizationRequest
): string {
  if (result.status !== "optimal" || !result.plan) {
    throw new Error("CSV export requires an optimal OptimizationResult with a non-null plan.");
  }

  const plan = result.plan;
  const communityById = new Map(
    solvedRequest.communities.map((community) => [community.id, community])
  );

  const lines: string[] = [];

  // 1. Metadata header block
  lines.push(csvRow(["section", "field", "value"]));
  const metadataRows: Array<[string, string]> = [
    ["run_id", escapeCsvTextCell(result.run_id)],
    ["input_sha256", escapeCsvTextCell(result.input_sha256)],
    ["schema_version", escapeCsvTextCell(result.schema_version)],
    ["solver_version", escapeCsvTextCell(result.solver_version)],
    ["status", escapeCsvTextCell(result.status)],
    ["minimum_coverage_target", formatCsvNumberCell(solvedRequest.minimum_coverage_target)],
    [
      "warehouse_operational_source_kind",
      escapeCsvTextCell(solvedRequest.warehouse_operational_source.kind),
    ],
    [
      "warehouse_operational_source_ref",
      escapeCsvTextCell(solvedRequest.warehouse_operational_source.reference),
    ],
    ["weighted_unmet_kg", formatCsvNumberCell(plan.weighted_unmet_kg)],
    ["worst_unmet_kg", formatCsvNumberCell(plan.worst_unmet_kg)],
    ["minimum_coverage_ratio", formatCsvNumberCell(plan.minimum_coverage_ratio)],
    [
      "disclaimer",
      escapeCsvTextCell("Advisory simulation only; synthetic/historical inputs labeled"),
    ],
  ];

  for (const [field, value] of metadataRows) {
    lines.push(csvRow(["metadata", escapeCsvTextCell(field), value]));
  }

  lines.push("");

  // 2. Allocations section
  lines.push(
    csvRow([
      "record_type",
      "community_id",
      "community_name",
      "quantity_kg",
      "operational_source_kind",
      "operational_source_ref",
    ])
  );
  for (const allocation of plan.allocations) {
    const community = communityById.get(allocation.community_id);
    lines.push(
      csvRow([
        "allocation",
        escapeCsvTextCell(allocation.community_id),
        escapeCsvTextCell(community?.name ?? allocation.community_id),
        formatCsvNumberCell(allocation.quantity_kg),
        escapeCsvTextCell(community?.operational_source.kind ?? "synthetic"),
        escapeCsvTextCell(
          community?.operational_source.reference ?? "Unknown community source"
        ),
      ])
    );
  }

  lines.push("");

  // 3. Flows section
  lines.push(csvRow(["record_type", "road_id", "from_id", "to_id", "quantity_kg"]));
  for (const flow of plan.flows) {
    lines.push(
      csvRow([
        "flow",
        escapeCsvTextCell(flow.road_id),
        escapeCsvTextCell(flow.from_id),
        escapeCsvTextCell(flow.to_id),
        formatCsvNumberCell(flow.quantity_kg),
      ])
    );
  }

  lines.push("");

  // 4. Outcomes section
  lines.push(
    csvRow([
      "record_type",
      "scenario_id",
      "community_id",
      "requirement_kg",
      "unmet_kg",
      "coverage_ratio",
    ])
  );
  for (const scenarioOutcome of plan.outcomes) {
    for (const commOutcome of scenarioOutcome.communities) {
      lines.push(
        csvRow([
          "outcome",
          escapeCsvTextCell(scenarioOutcome.scenario_id),
          escapeCsvTextCell(commOutcome.community_id),
          formatCsvNumberCell(commOutcome.requirement_kg),
          formatCsvNumberCell(commOutcome.unmet_kg),
          formatCsvNumberCell(commOutcome.coverage_ratio),
        ])
      );
    }
  }

  return `${lines.join("\r\n")}\r\n`;
}

export function triggerCsvDownload(
  result: OptimizationResult,
  solvedRequest: OptimizationRequest
): void {
  const csvContent = buildSupplyPlanCsv(result, solvedRequest);
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `wintervault-plan-${result.run_id}.csv`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
