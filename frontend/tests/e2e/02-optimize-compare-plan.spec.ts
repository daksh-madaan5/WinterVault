import { expect, test } from "@playwright/test";
import {
  assertNoHorizontalOverflow,
  navigateToRoute,
  readDownloadText,
  selectDevMockPreset,
  trackRuntimeErrors,
} from "./helpers";

test.describe("WP12-D — Matched Optimize, Compare, Supply Plan & CSV Download", () => {
  test("executes full matched fixture workflow with exact metrics, strategy comparisons, CSV download, and consecutive solve scenario reset", async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await page.goto("/");
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: /^WINTER READINESS$/i,
      })
    ).toBeVisible();

    // Load exact paired WP03 3-community + operator fixture
    await selectDevMockPreset(page, "rep_with_operator");
    await page.getByRole("button", { name: /Load paired draft/i }).click();
    await expect(
      page.locator("header").getByText("WP03 Fixture Pair", { exact: true })
    ).toBeVisible();

    // Navigate to Optimize -> verify pre-run review -> run optimization
    await navigateToRoute(page, /^Optimize$/i);
    await expect(
      page.getByRole("heading", { level: 1, name: /^OPTIMIZE$/i })
    ).toBeVisible();
    await expect(
      page.getByRole("heading", {
        level: 2,
        name: /Review Planning Assumptions Before Solving/i,
      })
    ).toBeVisible();
    await page
      .getByRole("main")
      .getByRole("button", { name: /^Run Optimization$/i })
      .click();

    // Verify exact backend fixture metrics & accurate 3-stage explanation
    await expect(
      page.getByText(/8,600 kg Recommended Allocation/i)
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { level: 1, name: /^OPTIMIZE$/i })
    ).toBeVisible();
    await expect(page.getByText(/97\.0% Min Coverage/i)).toBeVisible();
    await expect(page.getByText(/100 kg/i).first()).toBeVisible();
    await expect(page.getByText(/250 kg/i).first()).toBeVisible();
    await expect(
      page.getByText(
        /\(1\) minimize scenario-weighted unmet demand, \(2\) minimize total allocated grain/i
      )
    ).toBeVisible();

    // Verify mutually exclusive warehouse stock accounting
    await expect(
      page.getByText(/Recommended Allocation: 8,600 kg/i)
    ).toBeVisible();
    await expect(
      page.getByText(/Unused Effective Budget: 1,400 kg/i)
    ).toBeVisible();
    await expect(
      page.getByText(/Stock Above Dispatch Cap: 2,000 kg/i)
    ).toBeVisible();
    await expect(
      page.getByText(/Total Remaining Depot Stock:/i)
    ).toBeVisible();

    // Select Severe scenario in OptimizeAnalytics before switching to bottleneck fixture later
    await page
      .getByRole("tab", { name: /Severe 25-day isolation/i })
      .click();
    await expect(
      page.getByRole("tab", { name: /Severe 25-day isolation/i })
    ).toHaveAttribute("aria-selected", "true");

    // Navigate to Compare -> verify all 5 strategies, metric/scenario toggles & ledger
    await navigateToRoute(page, /^Compare$/i);
    await expect(
      page.getByText(/5 Strategies · Verified WP03 Fixture Pair/i)
    ).toBeVisible();
    await expect(
      page.getByRole("columnheader", { name: /Unused Budget/i })
    ).toBeVisible();
    await expect(
      page.getByText(/lower with Optimized/i).first()
    ).toBeVisible();

    // Switch chart metric and community drill-down tabs
    await page.getByRole("tab", { name: /^Worst$/i }).click();
    await page.getByRole("tab", { name: /^Both$/i }).click();
    await page.getByRole("tab", { name: /^Unmet \(kg\)$/i }).click();
    await page
      .getByRole("tab", { name: /Severe 25-day isolation/i })
      .click();
    await expect(page.getByText(/1,200 kg/i)).toBeVisible();

    // Navigate to Supply Plan -> verify deliveries, At Cap badge, Technical Audit, zero dispatch controls, and CSV download
    await navigateToRoute(page, /^Supply Plan$/i);
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: /^ADVISORY SUPPLY PLAN$/i,
      })
    ).toBeVisible();
    await expect(
      page.getByText(/8,600 kg Recommended Allocation/i)
    ).toBeVisible();
    await expect(page.getByText(/At Cap/i).first()).toBeVisible();
    await expect(
      page.getByText(/never triggers physical dispatch/i)
    ).toBeVisible();

    // Expand full-width Technical Audit & Provenance Metadata
    await page
      .getByText(/Technical Audit & Provenance Metadata/i)
      .click();
    await expect(page.getByText(/Input SHA-256:/i)).toBeVisible();
    await expect(page.getByText(/Solver:/i)).toBeVisible();

    // Trigger real browser CSV download & inspect exact file content
    const downloadPromise = page.waitForEvent("download");
    await page
      .getByRole("button", { name: /Download verified CSV/i })
      .click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(
      /^wintervault-plan-.*\.csv$/
    );

    const csvText = await readDownloadText(download);
    expect(csvText).toContain("section,field,value");
    expect(csvText).toContain("metadata,schema_version,0.1");
    expect(csvText).toContain("metadata,weighted_unmet_kg,100");
    expect(csvText).toContain("metadata,worst_unmet_kg,250");
    expect(csvText).toContain("record_type,community_id,community_name,quantity_kg");
    expect(csvText).toContain("record_type,road_id,from_id,to_id,quantity_kg");
    expect(csvText).toContain("record_type,scenario_id,community_id,requirement_kg,unmet_kg,coverage_ratio");

    // Consecutive solve with different scenario IDs (40 kg bottleneck fixture) resets stale scenario tab cleanly
    await selectDevMockPreset(page, "bottleneck_optimal");
    await page.getByRole("button", { name: /Load paired draft/i }).click();
    await navigateToRoute(page, /^Optimize$/i);
    await page
      .getByRole("button", { name: /Re-Run Optimization|Run Optimization/i })
      .first()
      .click();
    await expect(
      page.getByText(/40 kg Recommended Allocation/i)
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { level: 1, name: /^OPTIMIZE$/i })
    ).toBeVisible();
    await expect(
      page.getByRole("tab", { name: /^Worst-Case Floor$/i })
    ).toHaveAttribute("aria-selected", "true");

    // Compare bottleneck tied strategies: honest non-speculative narrative
    await navigateToRoute(page, /^Compare$/i);
    await expect(
      page.getByText(/All 4 evaluated strategies tie at 20 kg weighted unmet demand/i)
    ).toBeVisible();
    await expect(page.getByText(/identical physical bottlenecks/i)).toHaveCount(0);

    await assertNoHorizontalOverflow(page);
    errors.assertClean();
  });
});
