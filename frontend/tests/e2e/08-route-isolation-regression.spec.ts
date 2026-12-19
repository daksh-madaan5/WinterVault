import { expect, test } from "@playwright/test";
import {
  navigateToRoute,
  selectDevMockPreset,
  trackRuntimeErrors,
} from "./helpers";

const ROUTES = [
  {
    tab: "overview",
    nav: /^Overview$/i,
    preHeading: /^WINTER READINESS$/i,
  },
  {
    tab: "scenarios",
    nav: /^Scenario Builder$/i,
    preHeading: /^SCENARIO BUILDER$/i,
  },
  {
    tab: "optimize",
    nav: /^Optimize$/i,
    preHeading: /^OPTIMIZE$/i,
  },
  {
    tab: "compare",
    nav: /^Compare$/i,
    preHeading: /^STRATEGY COMPARISON$/i,
  },
  {
    tab: "plan",
    nav: /^Supply Plan$/i,
    preHeading: /^ADVISORY SUPPLY PLAN$/i,
  },
] as const;

test.describe("P0 Route Isolation Regression — Keyed Suspense, Distinct Views, Rapid Nav & Chunk Failure Recovery", () => {
  test("every tab mounts strictly one unique data-route-view root, Scenario Builder never leaks onto other tabs, and shared state persists across rapid navigation", async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await page.goto("/");

    // 1. Pre-optimization check across all 5 routes
    for (const route of ROUTES) {
      await navigateToRoute(page, route.nav);

      // Strictly ONE primary route root is mounted in DOM
      await expect(page.locator("[data-route-view]")).toHaveCount(1);
      await expect(
        page.locator(`[data-route-view="${route.tab}"]`)
      ).toBeVisible();
      await expect(
        page.getByRole("heading", { level: 1, name: route.preHeading })
      ).toBeVisible();

      if (route.tab !== "scenarios") {
        // Scenario Builder content must be completely absent from DOM (not merely hidden)
        await expect(
          page.locator('[data-route-view="scenarios"]')
        ).toHaveCount(0);
        await expect(
          page.getByText(/Configure depot stock, pre-dispatch road availability/i)
        ).toHaveCount(0);
        await expect(
          page.getByRole("button", { name: /^Add Scenario$/i })
        ).toHaveCount(0);
      }
    }

    // 2. Edit shared scenario draft -> rapid navigation across all tabs -> state persists without stale DOM
    await navigateToRoute(page, /^Scenario Builder$/i);
    const stockInput = page.getByLabel(/Warehouse Stock \(kg\)/i);
    await stockInput.fill("47500");

    // Rapid back-to-back clicks
    const nav = page.getByRole("navigation", { name: /^Primary$/i });
    await nav.getByRole("button", { name: /^Optimize$/i }).click();
    await nav.getByRole("button", { name: /^Compare$/i }).click();
    await nav.getByRole("button", { name: /^Supply Plan$/i }).click();
    await nav.getByRole("button", { name: /^Overview$/i }).click();

    await expect(page.locator("[data-route-view]")).toHaveCount(1);
    await expect(page.locator('[data-route-view="overview"]')).toBeVisible();
    await expect(page.getByText(/47,500 kg/i).first()).toBeVisible();

    // Confirm edit survived in Scenario Builder as well
    await navigateToRoute(page, /^Scenario Builder$/i);
    await expect(page.getByLabel(/Warehouse Stock \(kg\)/i)).toHaveValue(
      "47500"
    );

    // 3. Successful optimization populates Optimize, Compare & Supply Plan distinctly
    await selectDevMockPreset(page, "rep_with_operator");
    await page.getByRole("button", { name: /Load paired draft/i }).click();
    await navigateToRoute(page, /^Optimize$/i);
    await page
      .getByRole("main")
      .getByRole("button", { name: /^Run Optimization$/i })
      .click();
    await expect(page.locator('[data-route-view="optimize"]')).toBeVisible();
    await expect(
      page.getByRole("heading", { level: 1, name: /^OPTIMIZE$/i })
    ).toBeVisible();
    await expect(
      page.getByText(/8,600 kg Recommended Allocation/i)
    ).toBeVisible();

    await navigateToRoute(page, /^Compare$/i);
    await expect(page.locator("[data-route-view]")).toHaveCount(1);
    await expect(page.locator('[data-route-view="compare"]')).toBeVisible();
    await expect(
      page.getByRole("heading", {
        level: 2,
        name: /Weighted Unmet Demand by Strategy/i,
      })
    ).toBeVisible();
    await expect(page.locator('[data-route-view="scenarios"]')).toHaveCount(0);

    await navigateToRoute(page, /^Supply Plan$/i);
    await expect(page.locator("[data-route-view]")).toHaveCount(1);
    await expect(page.locator('[data-route-view="plan"]')).toBeVisible();
    await expect(
      page.getByRole("heading", {
        level: 2,
        name: /Recommended Community Deliveries/i,
      })
    ).toBeVisible();
    await expect(page.locator('[data-route-view="scenarios"]')).toHaveCount(0);

    errors.assertClean();
  });

  test("delayed lazy import immediately unmounts Scenario Builder and shows route-specific loading fallback instead of prior page", async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);

    // Delay OptimizeView lazy module fetch by 750ms in a cold browser context
    await page.route("**/src/app/views/OptimizeView.tsx*", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 750));
      await route.continue();
    });

    await page.goto("/");
    await expect(page.locator('[data-route-view="overview"]')).toBeVisible();

    await navigateToRoute(page, /^Scenario Builder$/i);
    await expect(page.locator('[data-route-view="scenarios"]')).toBeVisible();

    // Switch to Optimize -> keyed Suspense MUST immediately unmount Scenario Builder and show Loading Optimize
    await navigateToRoute(page, /^Optimize$/i);
    await expect(
      page.locator('[data-route-loading="optimize"]')
    ).toBeVisible();
    await expect(page.locator('[data-route-view="scenarios"]')).toHaveCount(0);
    await expect(
      page.getByText(/Winter Isolation Scenarios & Planning Weights/i)
    ).toHaveCount(0);

    // Once lazy module resolves, OptimizeView renders cleanly
    await expect(page.locator('[data-route-view="optimize"]')).toBeVisible({
      timeout: 10_000,
    });
    await expect(
      page.getByRole("heading", { level: 1, name: /^OPTIMIZE$/i })
    ).toBeVisible();
    await expect(
      page.getByRole("heading", {
        level: 2,
        name: /Review Planning Assumptions Before Solving/i,
      })
    ).toBeVisible();

    errors.assertClean();
  });

  test("failed lazy chunk load shows route-scoped ErrorBoundary and recovers cleanly when switching to another tab", async ({
    page,
  }) => {
    // Abort CompareView lazy chunk load in a cold browser context
    await page.route("**/src/app/views/CompareView.tsx*", (route) =>
      route.abort("failed")
    );

    await page.goto("/");
    await expect(page.locator('[data-route-view="overview"]')).toBeVisible();

    await navigateToRoute(page, /^Scenario Builder$/i);
    await expect(page.locator('[data-route-view="scenarios"]')).toBeVisible();

    // Switch to Compare -> chunk failure must show RouteErrorBoundary for Compare (NOT Scenario Builder)
    await navigateToRoute(page, /^Compare$/i);
    await expect(page.locator('[data-route-error="compare"]')).toBeVisible();
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: /Unable to load Compare view/i,
      })
    ).toBeVisible();
    await expect(page.locator('[data-route-view="scenarios"]')).toHaveCount(0);

    // Switching away to Supply Plan or Overview immediately recovers because RouteErrorBoundary is keyed by activeTab
    await navigateToRoute(page, /^Supply Plan$/i);
    await expect(page.locator('[data-route-view="plan"]')).toBeVisible();
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: /^ADVISORY SUPPLY PLAN$/i,
      })
    ).toBeVisible();

    await navigateToRoute(page, /^Overview$/i);
    await expect(page.locator('[data-route-view="overview"]')).toBeVisible();
  });
});
