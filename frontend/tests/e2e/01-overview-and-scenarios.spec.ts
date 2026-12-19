import { expect, test } from "@playwright/test";
import {
  assertNoHorizontalOverflow,
  navigateToRoute,
  selectDevMockPreset,
  trackRuntimeErrors,
} from "./helpers";

test.describe("WP12-D — Signed-out Overview, Provenance & Scenario Builder", () => {
  test("loads Zanskar 5-community seed signed-out with provenance, scenario-reactive shortfall, and human corridor labels", async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await page.goto("/");

    // Signed-out load: approved C6 H1 + descriptive subtitle and canonical Padum seed values (no login gate)
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: /^WINTER READINESS$/i,
      })
    ).toBeVisible();
    await expect(
      page.getByText(/Zanskar Valley advance food-grain prepositioning network/i)
    ).toBeVisible();
    await expect(page.getByText(/42,000 kg/i).first()).toBeVisible();
    await expect(page.getByText(/Max Dispatch Budget:/i)).toBeVisible();
    await expect(page.getByText(/38,000 kg/i).first()).toBeVisible();
    await expect(page.getByText(/Above Dispatch Cap:/i)).toBeVisible();
    await expect(page.getByText(/4,000 kg/i).first()).toBeVisible();
    await expect(page.getByText(/Retained Stock:/i)).toHaveCount(0);
    await expect(
      page.getByText(/Actual delivery may be lower due to road, storage, or demand constraints/i)
    ).toBeVisible();
    await expect(page.getByText(/4-Day Window/i)).toBeVisible();
    await expect(page.getByText(/Padum Central Depot · Available Stock \(synthetic\)/i)).toBeVisible();

    // Persistent provenance & synthetic disclaimer in footer
    const footer = page.locator("footer");
    await expect(footer).toContainText(/Census 2011 ORGI/i);
    await expect(footer).toContainText(/OpenStreetMap/i);
    await expect(footer).toContainText(/Mapzen \/ AWS Open Data/i);
    await expect(footer).toContainText(/Open-Meteo/i);
    await expect(footer).toContainText(/Operational defaults \(Synthetic unless edited\)/i);
    await expect(footer).toContainText(/Weather never predicts closures/i);

    // Scenario pills above map reactively update Karsha's pre-delivery exposure
    await page
      .getByRole("button", { name: /Severe gorge & valley cutoff/i })
      .click();
    await expect(page.getByText(/\(34d\):/i)).toBeVisible();
    await expect(page.getByText(/pre-delivery shortfall/i)).toBeVisible();

    // Corridor tab displays human settlement names & parallel corridor metadata
    await page.getByRole("tab", { name: /^Corridor$/i }).click();
    await expect(
      page.getByRole("heading", { name: /Padum Central Depot ↔ Sani/i })
    ).toBeVisible();
    await page
      .getByRole("tabpanel", { name: /^Corridor$/i })
      .getByRole("button", { name: /Rinam–Zangla \(Bypass\)/i })
      .click();
    await expect(page.getByText(/Parallel Corridor \(2 edges\)/i)).toBeVisible();
    await expect(
      page.getByText(/Contextual closure \(Severe gorge & valley cutoff\):/i)
    ).toBeVisible();

    // Weather tab explicitly states forecasts are contextual only
    await page.getByRole("tab", { name: /^Weather$/i }).click();
    await expect(
      page
        .getByRole("tabpanel")
        .getByText(/does not predict road closures|never predict/i)
    ).toBeVisible();

    // Pre-result distinct route check on default 5-community seed (no solved plan yet)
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
    await navigateToRoute(page, /^Compare$/i);
    await expect(
      page.getByRole("heading", { level: 1, name: /^STRATEGY COMPARISON$/i })
    ).toBeVisible();
    await expect(
      page.getByRole("main").getByRole("button", { name: /Go to Optimize/i })
    ).toBeVisible();
    await navigateToRoute(page, /^Supply Plan$/i);
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: /^ADVISORY SUPPLY PLAN$/i,
      })
    ).toBeVisible();
    await expect(
      page.getByRole("main").getByRole("button", { name: /^Export CSV$/i })
    ).toBeDisabled();

    await assertNoHorizontalOverflow(page);
    errors.assertClean();
  });

  test("preserves ADR 011 mixed provenance on edits, enforces weight-sum & stock<=storage validation, and tracks operator simulation staleness", async ({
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

    await navigateToRoute(page, /^Scenario Builder$/i);
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: /^SCENARIO BUILDER$/i,
      })
    ).toBeVisible();
    await expect(
      page.getByText(/Configure depot stock, pre-dispatch road availability/i)
    ).toBeVisible();

    // 1. Add scenario -> unbalanced weight sum (110.0%) with explicit delta, never auto-normalized
    await expect(page.getByText(/Weight Sum: 100\.0% \(Valid\)/i)).toBeVisible();
    await page.getByRole("button", { name: /Add Scenario/i }).click();
    await expect(
      page.getByText(/Weight Sum: 110\.0% \(Must equal 100%\)/i)
    ).toBeVisible();
    await expect(page.getByText(/\+10\.0% over/i)).toBeVisible();
    await expect(
      page.getByText(/Weights are never normalized silently/i)
    ).toBeVisible();

    // Remove custom scenario -> returns to valid 100.0%
    await page
      .getByRole("button", { name: /Remove scenario Custom Scenario 4/i })
      .click();
    await expect(page.getByText(/Weight Sum: 100\.0% \(Valid\)/i)).toBeVisible();

    // 2. Partial warehouse edit preserves unchanged synthetic dispatch capacity in provenance (ADR 011)
    const stockInput = page.getByLabel(/Warehouse Stock \(kg\)/i);
    await stockInput.fill("45000");
    await expect(
      page.getByText(
        /Warehouse provenance:.*Mixed provenance: operator-edited available_stock_kg; preserved synthetic defaults for dispatch_capacity_kg/i
      )
    ).toBeVisible();

    // 3. Community stock > storage triggers validation alert
    await page.getByRole("tab", { name: /Communities \(5\)/i }).click();
    const karshaStock = page.getByLabel(/Current stock for Karsha/i);
    await karshaStock.fill("25000");
    await expect(
      page.getByText(/Current stock \(25,000 kg\) exceeds storage capacity \(18,000 kg\)/i)
    ).toBeVisible();
    await expect(page.getByText(/Needs Fix/i)).toBeVisible();

    // 4. Roads tab renders human names and toggles pre-dispatch availability separately
    await page.getByRole("tab", { name: /Roads \(9\)/i }).click();
    await expect(page.getByText(/Padum Central Depot ↔ Sani/i)).toBeVisible();
    const toggleBtn = page.getByRole("button", {
      name: /Toggle pre-dispatch availability for RD_PADUM_SANI/i,
    });
    await expect(toggleBtn).toHaveAttribute("aria-pressed", "true");
    await toggleBtn.click();
    await expect(toggleBtn).toHaveAttribute("aria-pressed", "false");

    // Reset to seed restores clean valid draft
    await page.getByRole("button", { name: /Reset to seed/i }).click();
    await expect(page.getByText(/Ready to Solve/i)).toBeVisible();

    // 5. Operator simulation preview + staleness on manual edit
    await page
      .getByRole("button", { name: /Load & preview matched simulate fixture/i })
      .click();
    await expect(
      page.getByText(/Verified WP03 simulate fixture pair/i)
    ).toBeVisible();

    // Edit manual allocation (simulate_request_valid.json uses 10 kg -> change to 15 kg) -> marks preview stale
    const opInput = page
      .getByLabel(/Operator allocation kg for/i)
      .first();
    await opInput.fill("15");
    await expect(
      page.getByText(/Stale simulation preview \(inputs changed\)/i)
    ).toBeVisible();

    // 6. Simulate 503 SOLVER_TIMEOUT surfaces explicit error without silent retry
    await selectDevMockPreset(page, "simulate_timeout");
    await page.getByRole("button", { name: /Simulate Operator Plan/i }).click();
    await expect(
      page.getByText(/Latest simulation failed \(SOLVER_TIMEOUT\)/i)
    ).toBeVisible();

    // Pre-result distinct route check on default 5-community seed (no solved plan yet)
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
    await navigateToRoute(page, /^Compare$/i);
    await expect(
      page.getByRole("heading", { level: 1, name: /^STRATEGY COMPARISON$/i })
    ).toBeVisible();
    await expect(
      page.getByRole("main").getByRole("button", { name: /Go to Optimize/i })
    ).toBeVisible();
    await navigateToRoute(page, /^Supply Plan$/i);
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: /^ADVISORY SUPPLY PLAN$/i,
      })
    ).toBeVisible();
    await expect(
      page.getByRole("main").getByRole("button", { name: /^Export CSV$/i })
    ).toBeDisabled();

    await assertNoHorizontalOverflow(page);
    errors.assertClean();
  });
});
