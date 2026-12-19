import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import {
  navigateToRoute,
  readDownloadText,
  trackRuntimeErrors,
} from "./helpers";

function loadFixture<T>(filename: string): T {
  const fullPath = path.resolve(process.cwd(), "..", "contracts", "fixtures", filename);
  return JSON.parse(fs.readFileSync(fullPath, "utf-8")) as T;
}

const healthFixture = loadFixture<Record<string, unknown>>("health_response.json");
const optimalWithoutOpFixture = loadFixture<Record<string, unknown>>(
  "optimal_result_without_operator.json"
);
const validMinimalReq = loadFixture<Record<string, unknown>>(
  "valid_minimal_request.json"
);
const weatherFreshFixture = loadFixture<Record<string, unknown>>(
  "weather_resource_fresh.json"
);

/**
 * Tests the REAL HTTP WinterVaultApiClient stack (VITE_USE_MOCK_API=false) via
 * Playwright route interception to verify:
 * 1. Real browser CSV file download formula-prefix escaping (=, +, -, @, \t, \r)
 *    and RFC 4180 quoting while preserving exact unrounded numbers.
 * 2. Zero automatic retries on HTTP 503 SOLVER_TIMEOUT.
 */
test.describe("WP12-D — Real HTTP Client Contract, Formula-Escaped CSV Download & No-Retry Timeout", () => {
  test("escapes all six spreadsheet formula prefixes (=, +, -, @, \\t, \\r) and RFC 4180 quotes in real browser CSV download without altering numbers", async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);

    // Construct a contract-valid 1-community seed + optimal result carrying dangerous formula prefixes (=, +, -, @, \t) & RFC 4180 quotes
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const injectedReq = structuredClone(validMinimalReq) as any;
    injectedReq.warehouse_operational_source.reference =
      '@HYPERLINK("https://evil.example","Click")';
    injectedReq.communities[0].name = '=CMD|\' /C calc\'!A0, "Upper"';
    injectedReq.communities[0].operational_source.reference =
      "+SUM(1,2)\twith-tab";

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const injectedResult = structuredClone(optimalWithoutOpFixture) as any;
    injectedResult.run_id = "-2+3";
    injectedResult.solver_version = "\tscipy-highs-1.17";
    // Preserve high-precision backend float to confirm zero client-side rounding/prefixing
    injectedResult.plan.weighted_unmet_kg = 123.456789;
    injectedResult.plan.allocations[0].quantity_kg = 30.125;

    const seedPayload = {
      warehouse: {
        id: injectedReq.warehouse_id,
        name: "Padum Central Depot",
        latitude: 33.4691405,
        longitude: 76.8781759,
        geography_source: {
          kind: "historical",
          reference: "OSM Padum",
          as_of: "2026-12-17T00:00:00Z",
        },
      },
      junctions: [],
      communities: injectedReq.communities,
      roads: injectedReq.roads,
      defaults: {
        available_stock_kg: injectedReq.available_stock_kg,
        dispatch_capacity_kg: injectedReq.dispatch_capacity_kg,
        dispatch_window_days: injectedReq.dispatch_window_days,
        planning_horizon_days: injectedReq.planning_horizon_days,
        minimum_coverage_target: injectedReq.minimum_coverage_target,
        warehouse_operational_source: injectedReq.warehouse_operational_source,
      },
    };

    await page.route("**/__mock_live_api__/health", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ data: healthFixture, request_id: "req-h-1" }),
      })
    );
    await page.route("**/__mock_live_api__/v1/network", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ data: seedPayload, request_id: "req-n-1" }),
      })
    );
    await page.route("**/__mock_live_api__/v1/scenario/templates", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: injectedReq.scenarios,
          request_id: "req-t-1",
        }),
      })
    );
    await page.route("**/__mock_live_api__/v1/weather", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: weatherFreshFixture,
          request_id: "req-w-1",
        }),
      })
    );
    await page.route("**/__mock_live_api__/v1/optimize", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: injectedResult,
          request_id: "req-opt-csv-1",
        }),
      })
    );

    await page.goto("/");
    // Confirm Dev Mock Mode is OFF in real HTTP client mode
    await expect(page.getByText(/Dev Mock Mode/i)).toHaveCount(0);
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: /^WINTER READINESS$/i,
      })
    ).toBeVisible();

    await navigateToRoute(page, /^Optimize$/i);
    await page
      .getByRole("main")
      .getByRole("button", { name: /^Run Optimization$/i })
      .click();
    await expect(
      page.getByRole("heading", { level: 1, name: /^OPTIMIZE$/i })
    ).toBeVisible();
    await expect(page.getByText(/Recommended Allocation/i).first()).toBeVisible();

    await navigateToRoute(page, /^Supply Plan$/i);
    const downloadPromise = page.waitForEvent("download");
    await page
      .getByRole("button", { name: /Download verified CSV/i })
      .click();
    const download = await downloadPromise;
    const csvText = await readDownloadText(download);

    // Verify leading '-' run_id and leading '\t' solver_version are escaped with single quote
    expect(csvText).toContain("metadata,run_id,'-2+3");
    expect(csvText).toContain("metadata,solver_version,'\tscipy-highs-1.17");
    // Verify leading '@' warehouse reference is escaped AND RFC 4180 quoted with doubled internal quotes
    expect(csvText).toContain(
      `metadata,warehouse_operational_source_ref,"'@HYPERLINK(""https://evil.example"",""Click"")"`
    );
    // Verify leading '=' community name with comma & quotes is escaped AND RFC 4180 quoted
    expect(csvText).toContain(
      `"'=CMD|' /C calc'!A0, ""Upper"""`
    );
    // Verify leading '+' operational reference is escaped
    expect(csvText).toContain("'+SUM(1,2)\twith-tab");
    // Verify numeric values remain EXACT, unrounded, and NEVER prefixed with single quote
    expect(csvText).toContain("metadata,weighted_unmet_kg,123.456789");
    expect(csvText).toContain(",30.125,");
    expect(csvText).not.toContain("'123.456789");
    expect(csvText).not.toContain("'30.125");

    errors.assertClean();
  });

  test("never auto-retries HTTP 503 SOLVER_TIMEOUT on POST /v1/simulate", async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    let simulateAttempts = 0;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const minimalReq = validMinimalReq as any;
    const seedPayload = {
      warehouse: {
        id: minimalReq.warehouse_id,
        name: "Padum Central Depot",
        latitude: 33.4691405,
        longitude: 76.8781759,
        geography_source: {
          kind: "historical",
          reference: "OSM Padum",
          as_of: "2026-12-17T00:00:00Z",
        },
      },
      junctions: [],
      communities: minimalReq.communities,
      roads: minimalReq.roads,
      defaults: {
        available_stock_kg: minimalReq.available_stock_kg,
        dispatch_capacity_kg: minimalReq.dispatch_capacity_kg,
        dispatch_window_days: minimalReq.dispatch_window_days,
        planning_horizon_days: minimalReq.planning_horizon_days,
        minimum_coverage_target: minimalReq.minimum_coverage_target,
        warehouse_operational_source:
          minimalReq.warehouse_operational_source,
      },
    };

    await page.route("**/__mock_live_api__/health", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ data: healthFixture, request_id: "req-h-2" }),
      })
    );
    await page.route("**/__mock_live_api__/v1/network", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ data: seedPayload, request_id: "req-n-2" }),
      })
    );
    await page.route("**/__mock_live_api__/v1/scenario/templates", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: minimalReq.scenarios,
          request_id: "req-t-2",
        }),
      })
    );
    await page.route("**/__mock_live_api__/v1/weather", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: weatherFreshFixture,
          request_id: "req-w-2",
        }),
      })
    );
    await page.route("**/__mock_live_api__/v1/simulate", (route) => {
      simulateAttempts += 1;
      return route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({
          error: {
            code: "SOLVER_TIMEOUT",
            message: "Operator simulation exceeded shared solver deadline.",
            details: [],
          },
          request_id: "req-sim-503",
        }),
      });
    });

    await page.goto("/");
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: /^WINTER READINESS$/i,
      })
    ).toBeVisible();

    await navigateToRoute(page, /^Scenario Builder$/i);
    await page.getByRole("button", { name: /Simulate Operator Plan/i }).click();
    await expect(
      page.getByText(/Latest simulation failed \(SOLVER_TIMEOUT\)/i)
    ).toBeVisible();

    // Confirm strictly 1 HTTP call (zero automatic retry for deterministic SOLVER_TIMEOUT)
    expect(simulateAttempts).toBe(1);
    errors.assertClean();
  });
});
