import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import validRepWithOpReq from "@contracts/fixtures/valid_representative_with_operator_request.json";
import optimalWithOpFixture from "@contracts/fixtures/optimal_result_with_operator.json";
import validMinimalReq from "@contracts/fixtures/valid_minimal_request.json";
import optimalWithoutOpFixture from "@contracts/fixtures/optimal_result_without_operator.json";
import bottleneckReq from "@contracts/fixtures/known_answer_bottleneck_request.json";
import bottleneckResultFixture from "@contracts/fixtures/known_answer_bottleneck_result.json";
import type {
  OptimizationRequest,
  OptimizationResult,
} from "@contracts/ts/index";
import { App } from "@/app/App";
import { WinterVaultApiClient } from "@/services/apiClient";
import { buildSupplyPlanCsv, canExportPlanCsv } from "@/services/csvExport";
import { setMockPreset } from "@/services/mockFixtures";
import {
  AGGREGATE_SCENARIO_KEY,
  buildCommunityCoverageSeries,
  buildCommunityStrategyMatrix,
  buildCorridorUtilizationRows,
  buildHonestComparisonNarrative,
  buildScenarioShortageSeries,
  buildStrategyComparisonRows,
  classifyFairnessFloor,
  computeLexicographicToleranceKg,
  computeResourceBudgetBreakdown,
  computeWeightedUnmetTieToleranceKg,
  niceAxisMax,
  resolveValidScenarioSelection,
  STRATEGY_META,
} from "@/features/results/analytics";
import { formatKg } from "@/app/state/workspaceUtils";
import { OptimizeAnalytics } from "@/features/results/OptimizeAnalytics";
import { CompareAnalytics } from "@/features/results/CompareAnalytics";

afterEach(() => {
  setMockPreset("rep_with_operator");
});

describe("WP09 pure analytical derivations, ties, zero denominators, and honesty", () => {
  const repReq = validRepWithOpReq as unknown as OptimizationRequest;
  const repRes = optimalWithOpFixture as unknown as OptimizationResult;
  const botReq = bottleneckReq as unknown as OptimizationRequest;
  const botRes = bottleneckResultFixture as unknown as OptimizationResult;
  const minReq = validMinimalReq as unknown as OptimizationRequest;
  const minRes = optimalWithoutOpFixture as unknown as OptimizationResult;

  it("derives exact strategy comparison metrics, resource budgets, scenario shortages, and corridor utilization", () => {
    const budget = computeResourceBudgetBreakdown(repRes.plan!, repReq);
    expect(budget.totalAllocatedKg).toBe(8600);
    expect(budget.effectiveDispatchBudgetKg).toBe(10000);
    expect(budget.unusedDispatchCapKg).toBe(1400);
    expect(budget.remainingDepotStockKg).toBe(3400);

    const rows = buildStrategyComparisonRows(repRes, repReq);
    expect(rows.map((r) => r.strategy)).toEqual([
      "optimized",
      "operator",
      "population",
      "equal",
      "gap",
    ]);

    const optRow = rows.find((r) => r.strategy === "optimized")!;
    const popRow = rows.find((r) => r.strategy === "population")!;
    const gapRow = rows.find((r) => r.strategy === "gap")!;

    expect(optRow.comparisonOutcome).toBe("reference");
    expect(popRow.comparisonOutcome).toBe("tied");
    expect(popRow.deltaWeightedUnmetKg).toBe(0);
    expect(gapRow.comparisonOutcome).toBe("optimized_better");
    expect(gapRow.deltaWeightedUnmetKg).toBe(860);
    expect(gapRow.relativeWeightedReductionPct).toBeCloseTo(89.583, 2);

    // Non-danger neutral colors for baseline strategies (no red #B91C1C or terracotta #C2410C)
    for (const key of ["operator", "population", "equal", "gap"] as const) {
      expect(STRATEGY_META[key].color).not.toBe("#B91C1C");
      expect(STRATEGY_META[key].color).not.toBe("#C2410C");
    }

    const scenarioSeries = buildScenarioShortageSeries(repRes.plan!, repReq);
    expect(scenarioSeries).toHaveLength(2);
    expect(scenarioSeries[0].totalUnmetKg).toBe(0);
    expect(scenarioSeries[1].totalUnmetKg).toBe(250);
    expect(scenarioSeries[1].weightedContributionKg).toBe(100);

    const communityCov = buildCommunityCoverageSeries(
      repRes.plan!,
      repReq,
      "SCN_SEVERE_BLIZZARD"
    );
    const karsha = communityCov.find((c) => c.communityId === "COM_KARSHA")!;
    expect(karsha.unmetKg).toBe(150);
    expect(karsha.coveragePct).toBe(97.0);
    expect(karsha.meetsFloor).toBe(true);

    const corridors = buildCorridorUtilizationRows(repRes.plan!, repReq);
    const mainTrunk = corridors.find(
      (c) => c.roadId === "RD_PADUM_TUNGRI_MAIN"
    )!;
    expect(mainTrunk.utilizationPct).toBe(100);
    expect(mainTrunk.isAtCapacity).toBe(true);
    expect(mainTrunk.isNearCapacity).toBe(false);
    expect(mainTrunk.isParallel).toBe(true);
  });

  it("handles strategy ties, zero-denominator unmet demand, and floor-violating baselines honestly", () => {
    // 1. Bottleneck fixture: all 4 strategies tie identically
    const botRows = buildStrategyComparisonRows(botRes, botReq);
    expect(botRows).toHaveLength(4);
    expect(
      botRows
        .filter((r) => r.strategy !== "optimized")
        .every((r) => r.comparisonOutcome === "tied")
    ).toBe(true);
    const botNarrative = buildHonestComparisonNarrative(
      botRows,
      botReq.minimum_coverage_target
    );
    expect(botNarrative.headline).toMatch(/tie at 20 kg/i);

    // 2. Zero-denominator protection: baseline with 0 kg weighted unmet NEVER divides by 0
    const zeroResult = structuredClone(minRes);
    zeroResult.plan!.weighted_unmet_kg = 0;
    zeroResult.plan!.worst_unmet_kg = 0;
    zeroResult.baselines = zeroResult.baselines.map((b) => ({
      ...b,
      weighted_unmet_kg: 0,
      worst_unmet_kg: 0,
    }));
    const zeroRows = buildStrategyComparisonRows(zeroResult, minReq);
    for (const row of zeroRows) {
      expect(row.relativeWeightedReductionPct).toBeNull();
    }
    const zeroNarrative = buildHonestComparisonNarrative(
      zeroRows,
      minReq.minimum_coverage_target
    );
    expect(zeroNarrative.headline).toMatch(/0 kg weighted unmet demand/i);

    // 3. Baseline with lower unmet demand that violates the hard fairness floor
    const tradeOffResult = structuredClone(repRes);
    const highFloorReq = { ...repReq, minimum_coverage_target: 0.9 };
    tradeOffResult.baselines[0].weighted_unmet_kg = 50; // lower than optimized 100 kg
    tradeOffResult.baselines[0].minimum_coverage_ratio = 0.8; // violates 90% floor
    const tradeRows = buildStrategyComparisonRows(tradeOffResult, highFloorReq);
    const opRow = tradeRows.find((r) => r.strategy === "operator")!;
    expect(opRow.comparisonOutcome).toBe("baseline_better");
    expect(opRow.meetsFairnessFloor).toBe(false);
    const tradeNarrative = buildHonestComparisonNarrative(
      tradeRows,
      highFloorReq.minimum_coverage_target
    );
    expect(tradeNarrative.detail).toMatch(/lower weighted unmet/i);
    expect(tradeNarrative.detail).toMatch(/do not enforce/i);
  });

  it("computes community-by-strategy matrices accurately across scenarios and metrics", () => {
    const plans = [repRes.plan!, ...repRes.baselines];
    const covMin = buildCommunityStrategyMatrix(
      plans,
      repReq,
      AGGREGATE_SCENARIO_KEY,
      "coverage"
    );
    const zanglaMin = covMin.find((r) => r.communityId === "COM_ZANGLA")!;
    expect(zanglaMin.values.optimized).toBe(97.3);
    expect(zanglaMin.values.operator).toBe(80.0);
    expect(zanglaMin.values.gap).toBe(76.0);

    const unmetSevere = buildCommunityStrategyMatrix(
      plans,
      repReq,
      "SCN_SEVERE_BLIZZARD",
      "unmet"
    );
    const karshaSevere = unmetSevere.find(
      (r) => r.communityId === "COM_KARSHA"
    )!;
    expect(karshaSevere.values.optimized).toBe(150);
    expect(karshaSevere.values.gap).toBe(1200);
  });

  it("enforces CSV export eligibility and spreadsheet formula-injection neutralization", () => {
    expect(
      canExportPlanCsv({
        activeResult: repRes,
        lastSolvedRequest: repReq,
        isResultStale: false,
        isResultConsistent: true,
      })
    ).toBe(true);

    // Locked on stale, mismatched, or non-optimal status
    expect(
      canExportPlanCsv({
        activeResult: repRes,
        lastSolvedRequest: repReq,
        isResultStale: true,
        isResultConsistent: true,
      })
    ).toBe(false);
    expect(
      canExportPlanCsv({
        activeResult: repRes,
        lastSolvedRequest: repReq,
        isResultStale: false,
        isResultConsistent: false,
      })
    ).toBe(false);
    expect(
      canExportPlanCsv({
        activeResult: { ...repRes, status: "infeasible", plan: null },
        lastSolvedRequest: repReq,
        isResultStale: false,
        isResultConsistent: true,
      })
    ).toBe(false);

    // Formula injection neutralization on user-controlled text fields
    const hostileReq = structuredClone(repReq);
    hostileReq.communities[0].name = '=HYPERLINK("http://evil.test","Karsha")';
    const csv = buildSupplyPlanCsv(repRes, hostileReq);
    expect(csv).toContain(`"'=HYPERLINK(""http://evil.test"",""Karsha"")"`);
    // Numeric allocation remains unprefixed
    expect(csv).toContain(",3850,");
  });

  it("hardens resource bar percentages (including 0 kg stock), unrounded fairness floor checks, non-colliding scenario sentinel, missing outcomes, and honest tie narratives", () => {
    // 1. Resource budget mutually exclusive shares add to 100%, and 0 kg stock stays 0%
    const repBudget = computeResourceBudgetBreakdown(repRes.plan!, repReq);
    expect(repBudget.dispatchCappedReserveKg).toBe(2000);
    expect(
      repBudget.deliveredStockPct +
        repBudget.unusedBudgetStockPct +
        repBudget.aboveBudgetStockPct
    ).toBeCloseTo(100, 6);

    const zeroStockReq = { ...minReq, available_stock_kg: 0, dispatch_capacity_kg: 0 };
    const zeroStockPlan = structuredClone(minRes.plan!);
    zeroStockPlan.allocations = zeroStockPlan.allocations.map((a) => ({
      ...a,
      quantity_kg: 0,
    }));
    const zeroBudget = computeResourceBudgetBreakdown(zeroStockPlan, zeroStockReq);
    expect(zeroBudget.deliveredStockPct).toBe(0);
    expect(zeroBudget.unusedBudgetStockPct).toBe(0);
    expect(zeroBudget.aboveBudgetStockPct).toBe(0);

    // 2. Non-colliding aggregate sentinel allows a legitimate scenario literally named "min"
    const minIdReq = structuredClone(minReq);
    minIdReq.scenarios[0].id = "min";
    const minIdPlan = structuredClone(minRes.plan!);
    minIdPlan.outcomes[0].scenario_id = "min";
    expect(AGGREGATE_SCENARIO_KEY).not.toBe("min");
    expect(resolveValidScenarioSelection("min", minIdReq, minIdPlan)).toBe("min");
    expect(
      resolveValidScenarioSelection("SCN_NON_EXISTENT", minIdReq, minIdPlan)
    ).toBe(AGGREGATE_SCENARIO_KEY);

    // 3. Missing scenario IDs never fabricate 0 kg unmet demand
    const missingSeries = buildCommunityCoverageSeries(
      repRes.plan!,
      repReq,
      "SCN_DOES_NOT_EXIST"
    );
    expect(missingSeries.every((c) => c.unmetKg === null && c.coverageRatio === null && c.floorStatus === "na")).toBe(true);

    const missingMatrix = buildCommunityStrategyMatrix(
      [repRes.plan!],
      repReq,
      "SCN_DOES_NOT_EXIST",
      "unmet"
    );
    expect(missingMatrix.every((r) => r.values.optimized === null)).toBe(true);

    // 4. Unrounded fairness-floor precision (0.5996 displays as 60.0% but is strictly BELOW 0.60!)
    expect(classifyFairnessFloor(0.5996, 0.6)).toBe("below");
    expect(classifyFairnessFloor(0.6 - 5e-9, 0.6)).toBe("pass");
    expect(classifyFairnessFloor(null, 0.6)).toBe("na");

    const roundingPlan = structuredClone(minRes.plan!);
    roundingPlan.outcomes[0].communities[0].coverage_ratio = 0.5996;
    const roundingReq = { ...minReq, minimum_coverage_target: 0.6 };
    const roundingMatrix = buildCommunityStrategyMatrix(
      [roundingPlan],
      roundingReq,
      AGGREGATE_SCENARIO_KEY,
      "coverage"
    );
    // Display rounds to 60.0, yet unrounded ratio 0.5996 is strictly classified "below"
    expect(roundingMatrix[0].cells.optimized?.value).toBe(60.0);
    expect(roundingMatrix[0].cells.optimized?.rawCoverageRatio).toBe(0.5996);
    expect(roundingMatrix[0].cells.optimized?.floorStatus).toBe("below");

    // 5. Tied strategy narrative avoids unsupported causal claims about bottlenecks/storage
    const botRows = buildStrategyComparisonRows(botRes, botReq);
    const botNarrative = buildHonestComparisonNarrative(
      botRows,
      botReq.minimum_coverage_target
    );
    expect(botNarrative.detail).not.toMatch(/bottleneck|storage limits bind/i);

    // 6. Real HiGHS ADR 012 eps_lex tie protection (canonical Zanskar: opt 8299.2500083 vs gap 8299.25000005)
    expect(computeLexicographicToleranceKg(8299.25)).toBeCloseTo(8.29925e-6, 12);
    expect(computeWeightedUnmetTieToleranceKg(8299.25000829925, 8299.25000005)).toBeGreaterThan(8.25e-6);
    expect(formatKg(-8.249e-6)).toBe("0 kg");
    expect(formatKg(-0.04, 1)).toBe("0 kg");

    const highsTieResult = structuredClone(minRes);
    highsTieResult.plan!.weighted_unmet_kg = 8299.25000829925;
    highsTieResult.plan!.minimum_coverage_ratio = 0.6;
    highsTieResult.baselines = highsTieResult.baselines.map((b) => {
      if (b.strategy === "population") {
        return { ...b, weighted_unmet_kg: 8692.497, minimum_coverage_ratio: 0.5086 };
      }
      if (b.strategy === "equal") {
        return { ...b, weighted_unmet_kg: 9554.25, minimum_coverage_ratio: 0.475 };
      }
      return { ...b, weighted_unmet_kg: 8299.25000005, minimum_coverage_ratio: 0.6325227600669545 };
    });
    const highsTieRows = buildStrategyComparisonRows(highsTieResult, {
      ...minReq,
      minimum_coverage_target: 0.6,
    });
    const gapTieRow = highsTieRows.find((r) => r.strategy === "gap")!;
    expect(gapTieRow.comparisonOutcome).toBe("tied");
    const highsTieNarrative = buildHonestComparisonNarrative(highsTieRows, 0.6);
    expect(highsTieNarrative.detail).toMatch(/Ties Demand-Gap \(63\.3% min coverage\) on weighted unmet/i);
    expect(highsTieNarrative.detail).toMatch(/2 baseline strategies fall below the hard 60% fairness floor/i);
    expect(highsTieNarrative.detail).not.toMatch(/-0 kg/i);
  });

  it("resets stale scenario selection across consecutive solves with different scenario IDs and shows accurate 3-stage explanation & zero-demand N/A", async () => {
    const { rerender } = render(
      <>
        <OptimizeAnalytics result={repRes} solvedRequest={repReq} />
        <CompareAnalytics
          result={repRes}
          solvedRequest={repReq}
          isFixturePair={true}
          isResultStale={false}
        />
      </>
    );

    // Accurate 3-stage lexicographic explanation (Stage 2 = minimize total allocated grain, never worst-scenario shortage)
    expect(
      screen.getByText(/\(2\) minimize total allocated grain/i)
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/minimized worst-scenario shortage/i)
    ).not.toBeInTheDocument();

    // Mutually exclusive warehouse breakdown legend + separate Total Remaining Depot Stock
    expect(screen.getByText(/Stock Above Dispatch Cap: 2,000 kg/i)).toBeInTheDocument();
    expect(screen.getByText(/Total Remaining Depot Stock:/i)).toBeInTheDocument();

    // Select Severe 25-day isolation on Solve #1 in both Optimize & Compare
    const severeTabs = screen.getAllByRole("tab", {
      name: /Severe 25-day isolation/i,
    });
    fireEvent.click(severeTabs[0]);
    fireEvent.click(severeTabs[1]);
    expect(severeTabs[0]).toHaveAttribute("aria-selected", "true");
    expect(severeTabs[1]).toHaveAttribute("aria-selected", "true");

    // Consecutive Solve #2 has completely different scenario ID (SCN_BOTTLENECK) and a zero-demand community
    const botResWithZeroDemand = structuredClone(botRes);
    botResWithZeroDemand.plan!.outcomes[0].communities[1].requirement_kg = 0;
    botResWithZeroDemand.plan!.outcomes[0].communities[1].unmet_kg = 0;
    botResWithZeroDemand.plan!.outcomes[0].communities[1].coverage_ratio = null;

    rerender(
      <>
        <OptimizeAnalytics result={botResWithZeroDemand} solvedRequest={botReq} />
        <CompareAnalytics
          result={botResWithZeroDemand}
          solvedRequest={botReq}
          isFixturePair={true}
          isResultStale={false}
        />
      </>
    );

    // Previous SCN_SEVERE_BLIZZARD selection resets cleanly to aggregate mode on both views
    await waitFor(() => {
      expect(
        screen.getByRole("tab", { name: /^Worst-Case Floor$/i })
      ).toHaveAttribute("aria-selected", "true");
      expect(
        screen.getByRole("tab", { name: /^Min Across Scenarios$/i })
      ).toHaveAttribute("aria-selected", "true");
    });

    // Zero-demand community reports N/A (not 0% or a fairness violation)
    expect(screen.getAllByText(/^N\/A$/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/not a floor violation/i)).toBeInTheDocument();
  });
});

describe("WP09 end-to-end Optimize, Compare, and Supply Plan UI interactions", () => {
  function clickNav(label: RegExp) {
    fireEvent.click(screen.getAllByRole("button", { name: label })[0]);
  }

  it("renders verified Optimize analytics, Compare scenario/metric drill-downs, Supply Plan corridor utilization, and locks CSV on stale edits", async () => {
    setMockPreset("rep_with_operator");
    const mockClient = new WinterVaultApiClient({ useMock: true });
    render(<App apiClient={mockClient} />);

    await screen.findByText(/42,000 kg/i);

    // Load exact paired 3-community + operator fixture draft
    fireEvent.click(screen.getByRole("button", { name: /Load paired draft/i }));
    clickNav(/^Optimize$/i);

    fireEvent.click(
      (await screen.findAllByRole("button", { name: /^Run Optimization$/i }))[0]
    );

    // Optimize analytics render verified results & scenario tabs
    expect(
      await screen.findByText(/Unmet Demand by Scenario \(kg\)/i)
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Warehouse Stock vs Dispatch Budget Separation/i)
    ).toBeInTheDocument();

    // Switch to Compare and test interactive metric & scenario tabs
    clickNav(/^Compare$/i);
    expect(
      await screen.findByText(/Strategy Metric Ledger/i)
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Weighted Unmet Demand by Strategy \(kg\)/i)
    ).toBeInTheDocument();

    // Toggle shortage metric -> Worst
    fireEvent.click(screen.getByRole("tab", { name: /^Worst$/i }));
    expect(
      screen.getByText(/Worst-Scenario Unmet Demand \(kg\)/i)
    ).toBeInTheDocument();

    // Toggle community matrix metric -> Unmet (kg) and select Severe 25-day isolation scenario
    fireEvent.click(screen.getByRole("tab", { name: /^Unmet \(kg\)$/i }));
    fireEvent.click(
      screen.getByRole("tab", { name: /Severe 25-day isolation/i })
    );
    expect(screen.getByText(/1,200 kg/i)).toBeInTheDocument();

    // Switch to Supply Plan -> verify corridor utilization, At Cap badge (100% cap), and unlocked CSV
    clickNav(/^Supply Plan$/i);
    expect(
      await screen.findByText(/Recommended Community Deliveries/i)
    ).toBeInTheDocument();
    expect(screen.getAllByText(/At Cap/i).length).toBeGreaterThan(0);

    const downloadBtn = screen.getByRole("button", {
      name: /Download verified CSV/i,
    });
    expect(downloadBtn).toBeEnabled();

    // Edit input in Scenario Builder -> Supply Plan CSV export becomes locked (stale)
    clickNav(/^Scenario Builder$/i);
    const stockInput = await screen.findByLabelText(/Warehouse Stock \(kg\)/i);
    fireEvent.change(stockInput, { target: { value: "11000" } });

    clickNav(/^Supply Plan$/i);
    const lockedBtn = await screen.findByRole("button", {
      name: /CSV export locked \(stale\)/i,
    });
    expect(lockedBtn).toBeDisabled();
  });

  it("handles optional operator baseline absence, infeasible bound diagnostics, timeout, and solver error states cleanly", async () => {
    setMockPreset("minimal_optimal");
    const mockClient = new WinterVaultApiClient({ useMock: true });
    render(<App apiClient={mockClient} />);

    await screen.findByText(/42,000 kg/i);

    // 1. Optimal without operator baseline
    fireEvent.click(screen.getByRole("button", { name: /Load paired draft/i }));
    clickNav(/^Optimize$/i);
    fireEvent.click(
      (await screen.findAllByRole("button", { name: /^Run Optimization$/i }))[0]
    );
    await screen.findByText(/Unmet Demand by Scenario \(kg\)/i);

    clickNav(/^Compare$/i);
    expect(
      await screen.findByText(/No Operator Baseline Supplied/i)
    ).toBeInTheDocument();

    // 2. Infeasible fixture shows backend maximum feasible coverage bound and disables Compare/Plan
    setMockPreset("infeasible");
    clickNav(/^Optimize$/i);
    fireEvent.click(screen.getByRole("button", { name: /Load paired draft/i }));
    fireEvent.click(
      await screen.findByRole("button", { name: /Re-run/i })
    );
    expect(
      await screen.findByText(/No Feasible Allocation Satisfies All Constraints/i)
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Maximum physically achievable minimum coverage:/i)
    ).toBeInTheDocument();

    clickNav(/^Compare$/i);
    expect(
      await screen.findByText(/Comparison is disabled because the latest solver status is 'infeasible'/i)
    ).toBeInTheDocument();

    // 3. Timeout state preserves draft and offers manual retry
    setMockPreset("timeout");
    clickNav(/^Optimize$/i);
    fireEvent.click(
      await screen.findByRole("button", { name: /Re-Run Optimization/i })
    );
    expect(
      await screen.findByText(/Optimization Timed Out Before Completion/i)
    ).toBeInTheDocument();

    // 4. Error state refuses partial unverified plans
    setMockPreset("solver_error");
    fireEvent.click(
      screen.getByRole("button", { name: /Retry Optimization Manually/i })
    );
    await waitFor(() => {
      expect(
        screen.getByText(/Optimization Verification Failed/i)
      ).toBeInTheDocument();
    });
  });

  it("Phase A product alignment: clean niceAxisMax bounds, At Cap vs Near Cap distinction, scenario-reactive Overview exposure, keyboard tablist navigation, and stale Optimize CTA", async () => {
    // 1. Clean rounded chart axis bounds
    expect(niceAxisMax(288)).toBe(400);
    expect(niceAxisMax(250)).toBe(300);
    expect(niceAxisMax(1076)).toBe(1500);
    expect(niceAxisMax(2689)).toBe(4000);
    expect(niceAxisMax(0)).toBe(10);

    // 2. Distinguish At Cap (>= 99.5%) vs Near Cap (85%-99.4%)
    const baseReq = structuredClone(validRepWithOpReq) as OptimizationRequest;
    const basePlan = structuredClone(
      (optimalWithOpFixture as OptimizationResult).plan!
    );
    basePlan.flows = [
      {
        ...basePlan.flows[0],
        road_id: baseReq.roads[0].id,
        quantity_kg: baseReq.roads[0].dispatch_capacity_kg,
      },
      {
        ...basePlan.flows[1],
        road_id: baseReq.roads[1].id,
        quantity_kg: baseReq.roads[1].dispatch_capacity_kg * 0.9,
      },
    ];
    const capRows = buildCorridorUtilizationRows(basePlan, baseReq);
    expect(capRows[0].isAtCapacity).toBe(true);
    expect(capRows[0].isNearCapacity).toBe(false);
    expect(capRows[1].isAtCapacity).toBe(false);
    expect(capRows[1].isNearCapacity).toBe(true);

    // 3. Overview C6 H1 + descriptive subtitle, scenario-reactive pre-delivery exposure, human corridor labels, and keyboard tablist navigation
    setMockPreset("rep_with_operator");
    const mockClient = new WinterVaultApiClient({ useMock: true });
    render(<App apiClient={mockClient} />);

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: /^WINTER READINESS$/i,
      })
    ).toBeInTheDocument();

    // Wait for Zanskar network seed to load before asserting loaded Overview metrics & subtitle
    expect(await screen.findByText(/Max Dispatch Budget:/i)).toBeInTheDocument();
    expect(
      screen.getByText(/Zanskar Valley advance food-grain prepositioning network/i)
    ).toBeInTheDocument();
    expect(screen.getByText(/Above Dispatch Cap:/i)).toBeInTheDocument();
    expect(screen.queryByText(/Retained Stock:/i)).toBeNull();

    // Pre-result routes render distinct prerequisite states (never Scenario Builder)
    clickNav(/^Compare$/i);
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: /^STRATEGY COMPARISON$/i,
      })
    ).toBeInTheDocument();
    clickNav(/^Supply Plan$/i);
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: /^ADVISORY SUPPLY PLAN$/i,
      })
    ).toBeInTheDocument();
    clickNav(/^Overview$/i);

    // Switch Overview scenario pill to Severe and verify Community Inspector updates to 34d (Karsha default selected)
    fireEvent.click(
      screen.getByRole("button", { name: /Severe gorge & valley cutoff/i })
    );
    expect(screen.getByText(/pre-delivery shortfall/i)).toBeInTheDocument();
    expect(screen.getByText(/\(34d\):/i)).toBeInTheDocument();

    // Keyboard ArrowRight on Community tab switches to Corridor tabPanel with human corridor names
    const communityTab = screen.getByRole("tab", { name: /^Community$/i });
    communityTab.focus();
    fireEvent.keyDown(communityTab, { key: "ArrowRight" });
    const corridorTab = screen.getByRole("tab", { name: /^Corridor$/i });
    expect(corridorTab).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel")).toHaveAttribute(
      "aria-labelledby",
      "overview-tab-corridor"
    );
    expect(
      screen.getByRole("heading", { name: /Padum Central Depot ↔ Sani/i })
    ).toBeInTheDocument();

    // 4. Stale Optimize header CTA switches from Compare Strategies -> Re-Run Optimization
    fireEvent.click(screen.getByRole("button", { name: /Load paired draft/i }));
    clickNav(/^Optimize$/i);
    const runButtons = await screen.findAllByRole("button", {
      name: /^Run Optimization$/i,
    });
    fireEvent.click(runButtons[0]);
    expect(
      await screen.findByText(/8,600 kg Recommended Allocation/i)
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: /^OPTIMIZE$/i,
      })
    ).toBeInTheDocument();
    expect(screen.getByText(/97\.0% Min Coverage/i)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Compare Strategies/i })
    ).toBeInTheDocument();

    // Verify Defect #4 fix: Optimize tabs wire aria-controls to a role="tabpanel"
    const optScenarioTab = screen.getByRole("tab", {
      name: /^Worst-Case Floor$/i,
    });
    expect(optScenarioTab).toHaveAttribute(
      "aria-controls",
      "opt-coverage-tabpanel"
    );
    expect(document.getElementById("opt-coverage-tabpanel")).toHaveAttribute(
      "role",
      "tabpanel"
    );

    // Edit draft in Scenario Builder -> returning to Optimize switches header CTA to Re-Run Optimization
    clickNav(/^Scenario Builder$/i);
    const stockInput = await screen.findByLabelText(/Warehouse Stock \(kg\)/i);
    fireEvent.change(stockInput, { target: { value: "12500" } });
    clickNav(/^Optimize$/i);
    expect(
      await screen.findByRole("button", { name: /^Re-Run Optimization$/i })
    ).toBeInTheDocument();

    // Verify Approved C5: Stale Compare is locked by default with collapsed read-only historical disclosure
    clickNav(/^Compare$/i);
    expect(
      await screen.findByText(/Comparison locked — planning inputs changed since/i)
    ).toBeInTheDocument();
    const disclosureBtn = screen.getByRole("button", {
      name: /Inspect outdated prior snapshot/i,
    });
    expect(disclosureBtn).toHaveAttribute("aria-expanded", "false");
    expect(document.getElementById("stale-historical-comparison")).toBeNull();
    fireEvent.click(disclosureBtn);
    expect(disclosureBtn).toHaveAttribute("aria-expanded", "true");
    expect(
      screen.getByText(/OUTDATED HISTORICAL SNAPSHOT \(READ-ONLY\)/i)
    ).toBeInTheDocument();

    // Restoring paired draft while Compare stays mounted resets stale lock & collapses historical snapshot
    fireEvent.click(screen.getByRole("button", { name: /Load paired draft/i }));
    expect(
      screen.queryByText(/OUTDATED HISTORICAL SNAPSHOT \(READ-ONLY\)/i)
    ).toBeNull();
    // Switching to another seed while Compare stays mounted re-locks with historical disclosure collapsed again
    fireEvent.click(screen.getByRole("button", { name: /Zanskar 5-comm seed/i }));
    const reLockedBtn = await screen.findByRole("button", {
      name: /Inspect outdated prior snapshot/i,
    });
    expect(reLockedBtn).toHaveAttribute("aria-expanded", "false");
    expect(document.getElementById("stale-historical-comparison")).toBeNull();
  });
});
