import { expect, test } from "@playwright/test";
import {
  assertNoHorizontalOverflow,
  navigateToRoute,
  readDownloadText,
  trackRuntimeErrors,
} from "./helpers";

interface LiveAllocation {
  community_id: string;
  quantity_kg: number;
}

interface LiveFlow {
  road_id: string;
  from_id: string;
  to_id: string;
  quantity_kg: number;
}

interface LivePlan {
  strategy: string;
  allocations: LiveAllocation[];
  flows: LiveFlow[];
  weighted_unmet_kg: number;
  worst_unmet_kg: number;
  minimum_coverage_ratio: number | null;
  outcomes: Array<{
    scenario_id: string;
    total_unmet_kg: number;
    communities: Array<{
      community_id: string;
      requirement_kg: number;
      unmet_kg: number;
      coverage_ratio: number | null;
    }>;
  }>;
}

interface LiveOptimizationResult {
  schema_version: string;
  run_id: string;
  input_sha256: string;
  solver_version: string;
  status: string;
  plan: LivePlan | null;
  baselines: LivePlan[];
  maximum_feasible_minimum_coverage: number | null;
  warnings: string[];
  runtime_ms: number;
}

interface LiveSuccessEnvelope<T> {
  data: T;
  request_id: string;
}

/**
 * Opt-in live full-stack integration suite (runs ONLY when WINTERVAULT_LIVE_URL is set,
 * e.g. against a locally hosted frontend connected to the real WP07 backend, or the
 * deployed WP11 AWS Amplify URL connected to API Gateway + Lambda).
 *
 * Strict honesty rule:
 * - Zero `page.route` interception and zero fixture substitution.
 * - Passively observes real HTTP responses via `page.waitForResponse` / `page.on("response")`
 *   and cross-checks rendered UI values and downloaded CSV files directly against the
 *   actual backend JSON payloads.
 */
test.describe("WP12-D — Live Real-Backend / AWS Full-Stack Verification", () => {
  test("verifies live Zanskar load, all 5 distinct routes, operator simulate, real HiGHS optimize, honest Compare, real CSV download validation, stale lock, infeasible diagnostic, and modified re-optimization", async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    const seenApiStatuses = new Map<string, number>();
    const failedApiRequests: string[] = [];

    page.on("response", (response) => {
      const url = response.url();
      const match = url.match(/(\/health|\/v1\/[a-z/]+)(?:\?|$)/);
      if (match) {
        seenApiStatuses.set(match[1], response.status());
        if (response.status() >= 400) {
          failedApiRequests.push(`${response.status()} ${match[1]}`);
        }
      }
    });

    // 1. Fresh signed-out load against canonical 5-community Zanskar seed
    await page.goto("/");
    await expect(page.getByText(/Dev Mock Mode/i)).toHaveCount(0);
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: /^WINTER READINESS$/i,
      })
    ).toBeVisible({ timeout: 20_000 });
    await expect(
      page.getByText(/Zanskar Valley advance food-grain prepositioning network/i)
    ).toBeVisible();

    // Confirm real backend seed endpoints succeeded
    expect(seenApiStatuses.get("/v1/network")).toBe(200);
    expect(seenApiStatuses.get("/v1/scenario/templates")).toBe(200);
    expect(seenApiStatuses.get("/v1/weather")).toBe(200);

    // Canonical Zanskar seed assertions (42,000 kg stock, 38,000 kg max dispatch budget, 5 communities)
    await expect(page.locator("[data-route-view]")).toHaveCount(1);
    await expect(page.locator('[data-route-view="overview"]')).toBeVisible();
    await expect(page.getByText("42,000 kg").first()).toBeVisible();
    await expect(page.getByText("38,000 kg").first()).toBeVisible();
    for (const comm of [
      "Karsha",
      "Sani",
      "Stongde–Kumik",
      "Upti–Pibiting",
      "Zangla",
    ]) {
      await expect(
        page.getByRole("button", { name: comm }).first()
      ).toBeVisible();
    }
    await assertNoHorizontalOverflow(page);

    // Verify Weather tab renders real backend status (Fresh, Stale, or Unavailable)
    await page.getByRole("tab", { name: /^Weather$/i }).click();
    await expect(
      page.getByText(/Fresh|Stale|Unavailable/i).first()
    ).toBeVisible();

    // 2. Verify distinct pre-optimization routes (no Scenario Builder leakage)
    await navigateToRoute(page, /^Compare$/i);
    await expect(page.locator("[data-route-view]")).toHaveCount(1);
    await expect(page.locator('[data-route-view="compare"]')).toBeVisible();
    await expect(
      page.getByRole("heading", { level: 1, name: /^STRATEGY COMPARISON$/i })
    ).toBeVisible();

    await navigateToRoute(page, /^Supply Plan$/i);
    await expect(page.locator("[data-route-view]")).toHaveCount(1);
    await expect(page.locator('[data-route-view="plan"]')).toBeVisible();
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: /^ADVISORY SUPPLY PLAN$/i,
      })
    ).toBeVisible();

    // 3. Scenario Builder: live POST /v1/simulate operator preview
    await navigateToRoute(page, /^Scenario Builder$/i);
    await expect(page.locator("[data-route-view]")).toHaveCount(1);
    await expect(page.locator('[data-route-view="scenarios"]')).toBeVisible();

    await page.getByRole("button", { name: /^Equal split$/i }).click();
    const simulateResponsePromise = page.waitForResponse(
      (res) =>
        res.url().includes("/v1/simulate") && res.request().method() === "POST"
    );
    await page.getByRole("button", { name: /Simulate Operator Plan/i }).click();
    const simulateResponse = await simulateResponsePromise;
    expect(simulateResponse.status()).toBe(200);
    const simulateEnvelope =
      (await simulateResponse.json()) as LiveSuccessEnvelope<LivePlan>;
    expect(simulateEnvelope.data.strategy).toBe("operator");
    expect(simulateEnvelope.data.allocations).toHaveLength(5);
    await expect(page.getByText(/Verified live simulation/i)).toBeVisible();

    // 4. Optimize: execute real HiGHS optimization (POST /v1/optimize)
    await navigateToRoute(page, /^Optimize$/i);
    await expect(page.locator("[data-route-view]")).toHaveCount(1);
    await expect(page.locator('[data-route-view="optimize"]')).toBeVisible();

    const optimizeResponsePromise = page.waitForResponse(
      (res) =>
        res.url().includes("/v1/optimize") && res.request().method() === "POST"
    );
    await page
      .getByRole("main")
      .getByRole("button", { name: /^Run Optimization$/i })
      .click();
    const optimizeResponse = await optimizeResponsePromise;
    expect(optimizeResponse.status()).toBe(200);

    const optEnvelope =
      (await optimizeResponse.json()) as LiveSuccessEnvelope<LiveOptimizationResult>;
    const firstResult = optEnvelope.data;
    expect(firstResult.status).toBe("optimal");
    expect(firstResult.plan).not.toBeNull();
    expect(firstResult.solver_version.toLowerCase()).toContain("highs");
    expect(firstResult.input_sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(firstResult.plan!.allocations).toHaveLength(5);
    expect(firstResult.baselines.map((b) => b.strategy)).toEqual([
      "population",
      "equal",
      "gap",
    ]);

    await expect(
      page.getByRole("heading", { level: 1, name: /^OPTIMIZE$/i })
    ).toBeVisible({ timeout: 25_000 });
    await expect(
      page.getByText(/Recommended Allocation/i).first()
    ).toBeVisible({ timeout: 25_000 });
    await expect(page.getByText(firstResult.run_id).first()).toBeVisible();
    await assertNoHorizontalOverflow(page);

    // 5. Compare: verify all strategies, honest ties, and zero "-0 kg" artifacts
    await navigateToRoute(page, /^Compare$/i);
    await expect(page.locator("[data-route-view]")).toHaveCount(1);
    await expect(page.locator('[data-route-view="compare"]')).toBeVisible();
    await expect(
      page.getByRole("heading", {
        level: 2,
        name: /Weighted Unmet Demand by Strategy/i,
      })
    ).toBeVisible();

    const ledgerTable = page.locator("table").last();
    await expect(ledgerTable.getByText("WinterVault Optimized")).toBeVisible();
    await expect(
      ledgerTable.getByText("Population Proportional")
    ).toBeVisible();
    await expect(ledgerTable.getByText("Equal Share")).toBeVisible();
    await expect(ledgerTable.getByText("Demand-Gap Heuristic")).toBeVisible();
    // Never show negative zero "-0 kg" or falsely claim a solver-tolerance tie is lower
    await expect(page.getByText(/-0(\.0+)?\s*kg/i)).toHaveCount(0);
    await expect(
      ledgerTable
        .locator("tr", { hasText: "Demand-Gap Heuristic" })
        .getByText(/Tied \(0 kg diff\)/i)
    ).toBeVisible();
    await assertNoHorizontalOverflow(page);

    // 6. Supply Plan: audit metadata + ACTUAL CSV download & full content validation
    await navigateToRoute(page, /^Supply Plan$/i);
    await expect(page.locator("[data-route-view]")).toHaveCount(1);
    await expect(page.locator('[data-route-view="plan"]')).toBeVisible();

    await page
      .getByText(/Technical Audit & Provenance Metadata/i)
      .click();
    await expect(
      page.getByRole("main").getByText(firstResult.input_sha256)
    ).toBeVisible();
    await expect(
      page.getByRole("main").getByText(firstResult.solver_version)
    ).toBeVisible();

    const downloadBtn = page.getByRole("button", {
      name: /Download verified CSV/i,
    });
    await expect(downloadBtn).toBeEnabled();

    const downloadPromise = page.waitForEvent("download");
    await downloadBtn.click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe(
      `wintervault-plan-${firstResult.run_id}.csv`
    );

    const csvText = await readDownloadText(download);
    const plan = firstResult.plan!;
    expect(csvText).toContain(`metadata,run_id,${firstResult.run_id}`);
    expect(csvText).toContain(`metadata,input_sha256,${firstResult.input_sha256}`);
    expect(csvText).toContain(
      `metadata,solver_version,${firstResult.solver_version}`
    );
    expect(csvText).toContain(
      `metadata,weighted_unmet_kg,${plan.weighted_unmet_kg}`
    );
    expect(csvText).toContain(`metadata,worst_unmet_kg,${plan.worst_unmet_kg}`);
    expect(csvText).toContain(
      `metadata,minimum_coverage_ratio,${plan.minimum_coverage_ratio}`
    );

    for (const alloc of plan.allocations) {
      expect(csvText).toContain(
        `allocation,${alloc.community_id},`
      );
      expect(csvText).toContain(`,${alloc.quantity_kg},`);
    }
    for (const flow of plan.flows) {
      expect(csvText).toContain(
        `flow,${flow.road_id},${flow.from_id},${flow.to_id},${flow.quantity_kg}`
      );
    }
    const outcomeLines = csvText
      .split(/\r?\n/)
      .filter((line) => line.startsWith("outcome,"));
    expect(outcomeLines).toHaveLength(
      plan.outcomes.reduce((acc, sc) => acc + sc.communities.length, 0)
    );
    await assertNoHorizontalOverflow(page);

    // 7. Stale-result protection & infeasible fairness diagnostic (real backend)
    await navigateToRoute(page, /^Scenario Builder$/i);
    const floorInput = page.getByLabel(/Minimum Coverage Fairness Floor/i);
    await floorInput.fill("0.95");

    // Global stale banner appears and Supply Plan CSV export is locked
    await expect(
      page.getByText(/Inputs changed since last solve — results are stale/i)
    ).toBeVisible();

    // Approved C5: Stale Compare is locked by default on live backend too
    await navigateToRoute(page, /^Compare$/i);
    await expect(
      page.getByText(/Comparison locked — planning inputs changed since/i)
    ).toBeVisible();

    await navigateToRoute(page, /^Supply Plan$/i);
    await expect(
      page.getByRole("button", { name: /CSV export locked \(stale\)/i })
    ).toBeDisabled();

    // Re-run Optimize with impossible 95% floor -> real 200 infeasible + diagnostic bound
    await navigateToRoute(page, /^Optimize$/i);
    const infeasiblePromise = page.waitForResponse(
      (res) =>
        res.url().includes("/v1/optimize") && res.request().method() === "POST"
    );
    await page
      .getByRole("button", { name: /Re-Run Optimization|Re-run/i })
      .first()
      .click();
    const infeasibleResp = await infeasiblePromise;
    expect(infeasibleResp.status()).toBe(200);
    const infeasibleData = (
      (await infeasibleResp.json()) as LiveSuccessEnvelope<LiveOptimizationResult>
    ).data;
    expect(infeasibleData.status).toBe("infeasible");
    expect(infeasibleData.plan).toBeNull();
    expect(infeasibleData.baselines).toEqual([]);
    expect(infeasibleData.maximum_feasible_minimum_coverage).not.toBeNull();
    expect(infeasibleData.maximum_feasible_minimum_coverage!).toBeGreaterThan(
      0.5
    );
    expect(infeasibleData.maximum_feasible_minimum_coverage!).toBeLessThan(
      0.95
    );
    await expect(
      page.getByRole("heading", {
        level: 2,
        name: /No Feasible Allocation Satisfies All Constraints/i,
      })
    ).toBeVisible();
    await expect(
      page.getByText(/Maximum physically achievable minimum coverage:/i)
    ).toBeVisible();

    // 8. Modified feasible scenario re-optimization -> new SHA, higher unmet, fresh CSV
    await navigateToRoute(page, /^Scenario Builder$/i);
    await page
      .getByLabel(/Minimum Coverage Fairness Floor/i)
      .fill("0.35");
    await page.getByLabel(/Warehouse Stock \(kg\)/i).fill("25000");

    await navigateToRoute(page, /^Optimize$/i);
    const reoptPromise = page.waitForResponse(
      (res) =>
        res.url().includes("/v1/optimize") && res.request().method() === "POST"
    );
    await page
      .getByRole("button", { name: /Re-Run Optimization|Run Optimization/i })
      .first()
      .click();
    const reoptResp = await reoptPromise;
    expect(reoptResp.status()).toBe(200);
    const secondResult = (
      (await reoptResp.json()) as LiveSuccessEnvelope<LiveOptimizationResult>
    ).data;
    expect(secondResult.status).toBe("optimal");
    expect(secondResult.run_id).not.toBe(firstResult.run_id);
    expect(secondResult.input_sha256).not.toBe(firstResult.input_sha256);
    expect(secondResult.plan!.weighted_unmet_kg).toBeGreaterThan(
      firstResult.plan!.weighted_unmet_kg
    );

    await expect(
      page.getByRole("heading", { level: 1, name: /^OPTIMIZE$/i })
    ).toBeVisible();
    await expect(
      page.getByText(/25,000 kg Recommended Allocation/i)
    ).toBeVisible();
    await expect(
      page.getByText(/Inputs changed since last solve — results are stale/i)
    ).toHaveCount(0);

    await navigateToRoute(page, /^Supply Plan$/i);
    await expect(
      page.getByRole("button", { name: /Download verified CSV/i })
    ).toBeEnabled();

    expect(failedApiRequests).toEqual([]);
    errors.assertClean();
  });
});
