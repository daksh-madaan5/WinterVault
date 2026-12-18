import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { navigateToRoute, trackRuntimeErrors } from "./helpers";

test.describe("WP12-D — Production Build & Preview Verification", () => {
  test("strips development mock controls, refuses silent mock fallback when VITE_API_BASE_URL is unset, defers Recharts, and contains zero secrets", async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    const loadedScriptUrls: string[] = [];

    page.on("response", (res) => {
      const url = res.url();
      if (url.endsWith(".js")) {
        loadedScriptUrls.push(url);
      }
    });

    await page.goto("/");

    // 1. Intentional production safeguard: explicit SERVICE_UNAVAILABLE error, zero silent mock fallback
    await expect(
      page.getByRole("alert").getByText(/API Error \(SERVICE_UNAVAILABLE\)/i)
    ).toBeVisible();
    await expect(
      page.getByRole("alert").getByText(/VITE_API_BASE_URL is not configured/i)
    ).toBeVisible();
    await expect(page.getByText(/Dev Mock Mode/i)).toHaveCount(0);

    // 2. Initial Overview load defers vendor-recharts analytical bundle
    expect(
      loadedScriptUrls.some((u) => u.includes("vendor-recharts")),
      `vendor-recharts should not load on initial Overview: ${loadedScriptUrls.join(", ")}`
    ).toBe(false);

    // 3. Lazy routes render distinct data-route-view roots cleanly without crashing or leaking Scenario Builder
    await expect(page.locator('[data-route-view="overview"]')).toBeVisible();
    const expectedRoutes = [
      { nav: /^Scenario Builder$/i, view: "scenarios" },
      { nav: /^Optimize$/i, view: "optimize" },
      { nav: /^Compare$/i, view: "compare" },
      { nav: /^Supply Plan$/i, view: "plan" },
    ] as const;
    for (const r of expectedRoutes) {
      await navigateToRoute(page, r.nav);
      await expect(page.locator("[data-route-view]")).toHaveCount(1);
      await expect(page.locator(`[data-route-view="${r.view}"]`)).toBeVisible();
      if (r.view !== "scenarios") {
        await expect(
          page.locator('[data-route-view="scenarios"]')
        ).toHaveCount(0);
      }
    }

    // 4. Static bundle scan: verify zero secrets and zero dev-mock banners in dist/assets/*.js
    const assetsDir = path.resolve(process.cwd(), "dist", "assets");
    if (fs.existsSync(assetsDir)) {
      const jsFiles = fs
        .readdirSync(assetsDir)
        .filter((f) => f.endsWith(".js"));
      expect(jsFiles.length).toBeGreaterThan(0);
      for (const file of jsFiles) {
        const content = fs.readFileSync(path.join(assetsDir, file), "utf-8");
        expect(content).not.toContain("Dev Mock Mode");
        expect(content).not.toMatch(/AKIA[0-9A-Z]{16}/);
        expect(content).not.toContain("AWS_SECRET_ACCESS_KEY");
      }
    }

    errors.assertClean();
  });
});
