import { describe, expect, it } from "vitest";
import optimalResult from "@contracts/fixtures/optimal_result_without_operator.json";
import validMinimalReq from "@contracts/fixtures/valid_minimal_request.json";
import infeasibleResult from "@contracts/fixtures/infeasible_result.json";
import type {
  OptimizationRequest,
  OptimizationResult,
} from "@contracts/ts/index";
import {
  buildSupplyPlanCsv,
  canExportPlanCsv,
  escapeCsvTextCell,
} from "@/services/csvExport";

describe("Client-side deterministic CSV export (FRONTEND_SPEC.md)", () => {
  it("escapes spreadsheet formula prefixes (=, +, -, @, tab, CR) on text cells and applies RFC 4180 quoting", () => {
    expect(escapeCsvTextCell("=SUM(A1:A5)")).toBe("'=SUM(A1:A5)");
    expect(escapeCsvTextCell("+1+2")).toBe("'+1+2");
    expect(escapeCsvTextCell("-cmd")).toBe("'-cmd");
    expect(escapeCsvTextCell("@evil")).toBe("'@evil");
    expect(escapeCsvTextCell("\tleadingTab")).toBe("'\tleadingTab");
    expect(escapeCsvTextCell("=HYPERLINK(\"http://x\",\"click\")")).toBe(
      "\"'=HYPERLINK(\"\"http://x\"\",\"\"click\"\")\""
    );
    expect(escapeCsvTextCell("Karsha, Zanskar")).toBe("\"Karsha, Zanskar\"");
  });

  it("disables CSV export when result is stale, non-optimal, or missing", () => {
    const req = validMinimalReq as OptimizationRequest;
    const opt = optimalResult as OptimizationResult;
    const inf = infeasibleResult as OptimizationResult;

    expect(
      canExportPlanCsv({
        activeResult: opt,
        lastSolvedRequest: req,
        isResultStale: false,
      })
    ).toBe(true);

    expect(
      canExportPlanCsv({
        activeResult: opt,
        lastSolvedRequest: req,
        isResultStale: true,
      })
    ).toBe(false);

    expect(
      canExportPlanCsv({
        activeResult: inf,
        lastSolvedRequest: req,
        isResultStale: false,
      })
    ).toBe(false);

    expect(
      canExportPlanCsv({
        activeResult: opt,
        lastSolvedRequest: req,
        isResultStale: false,
        isResultConsistent: false,
      })
    ).toBe(false);

    expect(
      canExportPlanCsv({
        activeResult: null,
        lastSolvedRequest: req,
        isResultStale: false,
      })
    ).toBe(false);
  });

  it("preserves exact unrounded numbers while escaping dangerous community names", () => {
    const req = structuredClone(validMinimalReq) as OptimizationRequest;
    req.communities[0].name = "=CMD|' /C calc'!A0";

    const res = structuredClone(optimalResult) as OptimizationResult;
    res.plan!.weighted_unmet_kg = 8299.25000829925;

    const csv = buildSupplyPlanCsv(res, req);
    expect(csv).toContain("'=CMD|' /C calc'!A0");
    expect(csv).toContain("metadata,weighted_unmet_kg,8299.25000829925");
    expect(csv).toContain(
      "Advisory simulation only; synthetic/historical inputs labeled"
    );
  });
});
