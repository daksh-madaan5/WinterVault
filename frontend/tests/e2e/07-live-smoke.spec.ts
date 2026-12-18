import { expect, test } from "@playwright/test";
import { navigateToRoute, trackRuntimeErrors } from "./helpers";

/**
 * Opt-in live integration smoke suite (runs ONLY when WINTERVAULT_LIVE_URL is set,
 * e.g. against local WP07 backend or deployed WP11 AWS Amplify URL).
 */
test.describe("WP12-D — Live Backend / Amplify Integration Smoke", () => {
  test("loads live network, runs live HiGHS optimization, compares strategies, and downloads CSV without Dev Mock Mode", async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await page.goto("/");

    // Live production/backend integration must NEVER show Dev Mock Mode
    await expect(page.getByText(/Dev Mock Mode/i)).toHaveCount(0);
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: /Zanskar Winter Pre-Positioning Overview/i,
      })
    ).toBeVisible();

    await navigateToRoute(page, /^Optimize$/i);
    await page
      .getByRole("main")
      .getByRole("button", { name: /^Run Optimization$/i })
      .click();
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: /Recommended Allocation/i,
      })
    ).toBeVisible({ timeout: 25_000 });

    await navigateToRoute(page, /^Compare$/i);
    await expect(
      page.getByRole("heading", {
        level: 2,
        name: /Weighted Unmet Demand by Strategy/i,
      })
    ).toBeVisible();

    await navigateToRoute(page, /^Supply Plan$/i);
    await expect(
      page.getByRole("button", { name: /Download verified CSV/i })
    ).toBeEnabled();

    errors.assertClean();
  });
});
