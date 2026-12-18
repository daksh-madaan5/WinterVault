import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import {
  assertNoHorizontalOverflow,
  navigateToRoute,
  selectDevMockPreset,
  trackRuntimeErrors,
} from "./helpers";

async function expectZeroSevereAxeViolations(
  page: Parameters<typeof assertNoHorizontalOverflow>[0],
  routeLabel: string
) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    // Exclude MapLibre internal WebGL canvas & third-party scale control markup
    .exclude(".maplibregl-map")
    .analyze();

  const severe = results.violations.filter(
    (v) => v.impact === "critical" || v.impact === "serious"
  );

  expect(
    severe,
    `Axe critical/serious WCAG violations on ${routeLabel}:\n${severe
      .map(
        (v) =>
          `[${v.impact}] ${v.id}: ${v.help} (${v.nodes
            .map((n) => n.html)
            .join(" | ")})`
      )
      .join("\n")}`
  ).toEqual([]);
}

test.describe("WP12-D — Accessibility (WCAG 2.2 AA / axe-core), Keyboard & Responsive Layout", () => {
  test("passes axe-core WCAG audits, keyboard tablist navigation, skip-link, and zero-overflow checks across all 5 routes", async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await page.goto("/");

    // 1. Overview
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: /Zanskar Winter Pre-Positioning Overview/i,
      })
    ).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await expectZeroSevereAxeViolations(page, "Overview");

    // Keyboard: Skip link is first Tab stop and points to #main-content
    await page.keyboard.press("Tab");
    const skipLink = page.getByRole("link", { name: /Skip to main content/i });
    await expect(skipLink).toBeFocused();
    await expect(skipLink).toHaveAttribute("href", "#main-content");

    // Keyboard: WAI-ARIA APG ArrowRight/End/Home navigation on Overview inspector tablist
    const communityTab = page.getByRole("tab", { name: /^Community$/i });
    await communityTab.focus();
    await page.keyboard.press("ArrowRight");
    const corridorTab = page.getByRole("tab", { name: /^Corridor$/i });
    await expect(corridorTab).toBeFocused();
    await expect(corridorTab).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("tabpanel")).toHaveAttribute(
      "aria-labelledby",
      "overview-tab-corridor"
    );

    await page.keyboard.press("End");
    const weatherTab = page.getByRole("tab", { name: /^Weather$/i });
    await expect(weatherTab).toBeFocused();
    await expect(weatherTab).toHaveAttribute("aria-selected", "true");

    await page.keyboard.press("Home");
    await expect(communityTab).toBeFocused();
    await expect(communityTab).toHaveAttribute("aria-selected", "true");

    // 2. Scenario Builder
    await navigateToRoute(page, /^Scenario Builder$/i, /^Scenario$/i);
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: /Winter Isolation Scenarios & Planning Weights/i,
      })
    ).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await expectZeroSevereAxeViolations(page, "Scenario Builder");

    // Keyboard arrow navigation on ParameterTabs
    const warehouseTab = page.getByRole("tab", {
      name: /Warehouse & Fairness/i,
    });
    await warehouseTab.focus();
    await page.keyboard.press("ArrowRight");
    const communitiesTab = page.getByRole("tab", {
      name: /Communities \(5\)/i,
    });
    await expect(communitiesTab).toBeFocused();
    await expect(communitiesTab).toHaveAttribute("aria-selected", "true");

    // Load matched paired draft to audit populated Optimize, Compare & Supply Plan states
    await selectDevMockPreset(page, "rep_with_operator");
    await page.getByRole("button", { name: /Load paired draft/i }).click();

    // 3. Optimize (Solved state)
    await navigateToRoute(page, /^Optimize$/i);
    await page
      .getByRole("main")
      .getByRole("button", { name: /^Run Optimization$/i })
      .click();
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: /8,600 kg Recommended Allocation/i,
      })
    ).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await expectZeroSevereAxeViolations(page, "Optimize");

    // 4. Compare
    await navigateToRoute(page, /^Compare$/i);
    await expect(
      page.getByRole("heading", {
        level: 2,
        name: /Weighted Unmet Demand by Strategy/i,
      })
    ).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await expectZeroSevereAxeViolations(page, "Compare");

    // Keyboard arrow navigation on Compare shortage metric tabs
    const weightedTab = page.getByRole("tab", { name: /^Weighted$/i });
    await weightedTab.focus();
    await page.keyboard.press("ArrowRight");
    const worstTab = page.getByRole("tab", { name: /^Worst$/i });
    await expect(worstTab).toBeFocused();
    await expect(worstTab).toHaveAttribute("aria-selected", "true");

    // 5. Supply Plan
    await navigateToRoute(page, /^Supply Plan$/i, /^Plan$/i);
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: /8,600 kg Recommended Allocation/i,
      })
    ).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await expectZeroSevereAxeViolations(page, "Supply Plan");

    errors.assertClean();
  });
});
