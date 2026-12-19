import { expect, test } from "@playwright/test";
import {
  navigateToRoute,
  selectDevMockPreset,
  trackRuntimeErrors,
} from "./helpers";

test.describe("WP12-D — In-Flight Race Guard, Stale CSV Lock & Failure States", () => {
  test("marks arriving optimization result stale if user edits draft mid-flight and locks CSV export", async ({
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

    // Select 1.5s delayed fixture pair
    await selectDevMockPreset(page, "slow_1500ms");
    await page.getByRole("button", { name: /Load paired draft/i }).click();

    await navigateToRoute(page, /^Optimize$/i);
    await page
      .getByRole("main")
      .getByRole("button", { name: /^Run Optimization$/i })
      .click();

    // Confirm pending state locks duplicate submit
    await expect(
      page.getByText(/Solver Active · Request #1 · Duplicate Submit Locked/i)
    ).toBeVisible();

    // Edit requestDraft mid-flight BEFORE the 1.5s response arrives
    await navigateToRoute(page, /^Scenario Builder$/i);
    const stockInput = page.getByLabel(/Warehouse Stock \(kg\)/i);
    await stockInput.fill("13500");

    // Wait for delayed response to arrive -> global stale caution banner must trigger automatically
    await expect(
      page.getByText(/Inputs changed since last solve — results are stale/i)
    ).toBeVisible({ timeout: 10_000 });

    // Optimize header CTA switches to Re-Run Optimization (not Compare Strategies)
    await navigateToRoute(page, /^Optimize$/i);
    await expect(
      page.getByRole("button", { name: /^Re-Run Optimization$/i })
    ).toBeVisible();

    // Approved C5: Stale Compare locks active comparison by default with collapsed read-only historical disclosure
    await navigateToRoute(page, /^Compare$/i);
    await expect(
      page.getByRole("heading", { level: 1, name: /^STRATEGY COMPARISON$/i })
    ).toBeVisible();
    await expect(
      page.getByText(/Comparison locked — planning inputs changed since/i)
    ).toBeVisible();
    const histBtn = page.getByRole("button", {
      name: /Inspect outdated prior snapshot/i,
    });
    await expect(histBtn).toHaveAttribute("aria-expanded", "false");
    await histBtn.click();
    await expect(
      page.getByRole("button", { name: /Hide outdated historical snapshot/i })
    ).toHaveAttribute("aria-expanded", "true");
    await expect(
      page.getByText(/OUTDATED HISTORICAL SNAPSHOT \(READ-ONLY\)/i)
    ).toBeVisible();

    // Supply Plan preserves original solved snapshot (8,600 kg) and strictly locks CSV export (single consolidated CTA)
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
    await expect(
      page
        .getByRole("main")
        .getByRole("button", { name: /^CSV export locked \(stale\)$/i })
    ).toBeDisabled();

    errors.assertClean();
  });

  test("locks Compare/Supply Plan on mismatched mock fixture and handles infeasible, timeout, solver error, and HTTP 422 states honestly", async ({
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

    // 1. Mismatched 5-community seed against static 3-community fixture -> locked with honest disclosure
    await navigateToRoute(page, /^Optimize$/i);
    await page
      .getByRole("main")
      .getByRole("button", { name: /^Run Optimization$/i })
      .click();
    await expect(
      page.getByText(
        /Static contract fixture does not correspond to your submitted request/i
      )
    ).toBeVisible();

    await navigateToRoute(page, /^Supply Plan$/i);
    await expect(
      page.getByRole("button", { name: /CSV export locked \(mismatched fixture\)/i })
    ).toBeDisabled();

    // 2. Infeasible (200) -> shows maximum_feasible_minimum_coverage (40.0%) and never relaxes floor
    await selectDevMockPreset(page, "infeasible");
    await page.getByRole("button", { name: /Load paired draft/i }).click();
    await navigateToRoute(page, /^Optimize$/i);
    await page
      .getByRole("button", { name: /Run Optimization|Re-Run Optimization/i })
      .first()
      .click();
    await expect(
      page.getByRole("heading", {
        level: 2,
        name: /No Feasible Allocation Satisfies All Constraints/i,
      })
    ).toBeVisible();
    await expect(page.getByText(/40\.0%/i)).toBeVisible();

    // 3. Solver timeout (200) -> preserves draft, offers manual retry only
    await selectDevMockPreset(page, "timeout");
    await page.getByRole("button", { name: /Load paired draft/i }).click();
    await page
      .getByRole("button", { name: /Run Optimization|Re-Run Optimization/i })
      .first()
      .click();
    await expect(
      page.getByRole("heading", {
        level: 2,
        name: /Optimization Timed Out Before Completion/i,
      })
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /Retry Optimization Manually/i })
    ).toBeVisible();

    // 4. Solver error (200) -> refuses partial/unverified plan
    await selectDevMockPreset(page, "solver_error");
    await page
      .getByRole("button", { name: /Retry Optimization Manually/i })
      .click();
    await expect(
      page.getByRole("heading", {
        level: 2,
        name: /Optimization Verification Failed/i,
      })
    ).toBeVisible();

    // 5. HTTP 422 INVALID_INPUT -> renders field-level path details & request_id
    await selectDevMockPreset(page, "http_422");
    await page
      .getByRole("button", { name: /Retry Optimization Manually/i })
      .click();
    await expect(page.getByText(/API Error \(INVALID_INPUT\)/i)).toBeVisible();
    await expect(page.getByText(/Request ID:/i)).toBeVisible();

    errors.assertClean();
  });
});
