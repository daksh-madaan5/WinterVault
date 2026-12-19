import fs from "node:fs";
import type { Download, Page } from "@playwright/test";
import { expect } from "@playwright/test";

export interface RuntimeErrorTracker {
  consoleErrors: string[];
  pageErrors: string[];
  assertClean: () => void;
}

/**
 * Attaches listeners to capture uncaught page exceptions and console errors
 * (ignoring external DEM tile abort noise if offline).
 */
export function trackRuntimeErrors(page: Page): RuntimeErrorTracker {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];

  page.on("pageerror", (err) => {
    pageErrors.push(err.message);
  });

  page.on("console", (msg) => {
    if (msg.type() === "error") {
      const text = msg.text();
      // Ignore benign third-party tile fetch failures in offline/sandboxed CI
      if (
        text.includes("elevation-tiles-prod") ||
        text.includes("ERR_INTERNET_DISCONNECTED") ||
        text.includes("Failed to load resource")
      ) {
        return;
      }
      consoleErrors.push(text);
    }
  });

  return {
    consoleErrors,
    pageErrors,
    assertClean: () => {
      expect(pageErrors, `Uncaught page errors: ${pageErrors.join("; ")}`).toEqual([]);
      expect(consoleErrors, `Console errors: ${consoleErrors.join("; ")}`).toEqual([]);
    },
  };
}

/** Clicks a destination in either desktop/tablet Carbon Rail (Primary) or mobile slide-over drawer (Mobile Primary). */
export async function navigateToRoute(
  page: Page,
  desktopName: RegExp,
  mobileName?: RegExp
): Promise<void> {
  const desktopNav = page.getByRole("navigation", { name: /^Primary$/i });
  if (await desktopNav.isVisible()) {
    await desktopNav.getByRole("button", { name: desktopName }).click();
    return;
  }
  const mobileNav = page.getByRole("navigation", { name: /^Mobile Primary$/i });
  if (!(await mobileNav.isVisible())) {
    const openMenuBtn = page.getByRole("button", {
      name: /^Open navigation menu$/i,
    });
    await expect(openMenuBtn).toBeVisible();
    await openMenuBtn.click();
    await expect(mobileNav).toBeVisible();
  }
  const primaryMatch = mobileNav.getByRole("button", { name: desktopName });
  if ((await primaryMatch.count()) > 0) {
    await primaryMatch.first().click();
  } else {
    await mobileNav
      .getByRole("button", { name: mobileName ?? desktopName })
      .first()
      .click();
  }
  await expect(mobileNav).toBeHidden();
}

/** Reads a Playwright Download object into UTF-8 text. */
export async function readDownloadText(download: Download): Promise<string> {
  const filePath = await download.path();
  if (!filePath) {
    throw new Error("Playwright download produced no local file path.");
  }
  return fs.readFileSync(filePath, "utf-8");
}

/** Selects a fixture preset in the development-only mock bar. */
export async function selectDevMockPreset(
  page: Page,
  presetValue: string
): Promise<void> {
  const select = page.getByLabel(/^Fixture$/i);
  await expect(select).toBeVisible();
  await select.selectOption(presetValue);
}

/** Asserts zero horizontal page overflow at the active viewport. */
export async function assertNoHorizontalOverflow(page: Page): Promise<void> {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    metrics.scrollWidth,
    `Horizontal overflow detected: scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`
  ).toBeLessThanOrEqual(metrics.innerWidth);
}
