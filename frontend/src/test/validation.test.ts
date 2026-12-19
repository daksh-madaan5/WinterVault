import { describe, expect, it } from "vitest";
import zanskarNetwork from "@datasets/zanskar_network.json";
import zanskarScenarios from "@datasets/zanskar_scenarios.json";
import validRepReq from "@contracts/fixtures/valid_representative_request.json";
import invalidWeightSum from "@contracts/fixtures/invalid_semantic_weight_sum.json";
import invalidStockExceedsStorage from "@contracts/fixtures/invalid_semantic_stock_exceeds_storage.json";
import invalidAllZeroDemand from "@contracts/fixtures/invalid_semantic_all_zero_demand.json";
import invalidMissingWarehouseSource from "@contracts/fixtures/invalid_missing_warehouse_operational_source.json";
import invalidNonUtcTimestamp from "@contracts/fixtures/invalid_semantic_non_utc_timestamp.json";
import type {
  NetworkSeed,
  OptimizationRequest,
  Scenario,
} from "@contracts/ts/index";
import { buildRequestDraftFromSeed } from "@/app/state/workspaceUtils";
import { validateOptimizationRequestClient } from "@/services/validation";

describe("Frontend WP03 contract & semantic validation", () => {
  it("validates the real Zanskar seed + scenario templates draft cleanly", () => {
    const draft = buildRequestDraftFromSeed(
      zanskarNetwork as NetworkSeed,
      zanskarScenarios as Scenario[],
      null
    );
    const report = validateOptimizationRequestClient(draft);
    expect(report.valid).toBe(true);
    expect(report.errors).toHaveLength(0);
    expect(report.weightSum).toBeCloseTo(1.0, 8);
  });

  it("validates canonical valid_representative_request.json fixture", () => {
    const report = validateOptimizationRequestClient(
      validRepReq as OptimizationRequest
    );
    expect(report.valid).toBe(true);
    expect(report.errors).toHaveLength(0);
  });

  it("rejects scenario weights not summing to 1.0 within 1e-8", () => {
    const report = validateOptimizationRequestClient(
      invalidWeightSum as OptimizationRequest
    );
    expect(report.valid).toBe(false);
    expect(report.errors.some((e) => e.path === "/scenarios")).toBe(true);
  });

  it("rejects current_stock_kg exceeding storage_capacity_kg", () => {
    const report = validateOptimizationRequestClient(
      invalidStockExceedsStorage as OptimizationRequest
    );
    expect(report.valid).toBe(false);
    expect(
      report.errors.some((e) => e.path.includes("current_stock_kg"))
    ).toBe(true);
  });

  it("rejects all-zero-demand scenario requests", () => {
    const report = validateOptimizationRequestClient(
      invalidAllZeroDemand as OptimizationRequest
    );
    expect(report.valid).toBe(false);
    expect(report.errors.some((e) => e.reason.includes("all-zero"))).toBe(true);
  });

  it("rejects missing warehouse_operational_source (ADR 011)", () => {
    const report = validateOptimizationRequestClient(
      invalidMissingWarehouseSource as unknown as OptimizationRequest
    );
    expect(report.valid).toBe(false);
  });

  it("rejects non-UTC timestamp offsets", () => {
    const report = validateOptimizationRequestClient(
      invalidNonUtcTimestamp as OptimizationRequest
    );
    expect(report.valid).toBe(false);
    expect(report.errors.some((e) => e.path.includes("as_of"))).toBe(true);
  });

  it("rejects all-zero daily_demand_kg even when isolation days are positive (Defect #6 parity with backend)", () => {
    const zeroDailyDemandReq = structuredClone(
      validRepReq as OptimizationRequest
    );
    zeroDailyDemandReq.communities = zeroDailyDemandReq.communities.map(
      (c) => ({
        ...c,
        daily_demand_kg: 0,
      })
    );
    const report = validateOptimizationRequestClient(zeroDailyDemandReq);
    expect(report.valid).toBe(false);
    expect(
      report.errors.some((e) => e.reason.toLowerCase().includes("all-zero"))
    ).toBe(true);
  });
});
