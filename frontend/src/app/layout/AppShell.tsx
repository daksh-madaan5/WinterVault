import React, { useEffect, useMemo } from "react";
import { ArrowRight, Download } from "lucide-react";
import { useWorkspace } from "@/app/state/WorkspaceContext";
import type { WorkspaceTab } from "@/app/state/workspaceTypes";
import {
  getPairedOptimizeRequestForPreset,
  MOCK_PRESET_OPTIONS,
  type MockPreset,
} from "@/services/mockFixtures";
import { canExportPlanCsv, triggerCsvDownload } from "@/services/csvExport";
import { WEIGHT_SUM_TOLERANCE } from "@/services/validation";
import { BrandMark } from "@/app/components/BrandMark";
import { AlertBanner } from "@/app/components/AlertBanner";

interface NavItem {
  id: WorkspaceTab;
  label: string;
  mobileLabel: string;
  pageTitle: string;
}

const NAV_ITEMS: NavItem[] = [
  {
    id: "overview",
    label: "Overview",
    mobileLabel: "Overview",
    pageTitle: "Overview | WinterVault",
  },
  {
    id: "scenarios",
    label: "Scenario Builder",
    mobileLabel: "Scenario",
    pageTitle: "Scenario Builder | WinterVault",
  },
  {
    id: "optimize",
    label: "Optimize",
    mobileLabel: "Optimize",
    pageTitle: "Optimize | WinterVault",
  },
  {
    id: "compare",
    label: "Compare",
    mobileLabel: "Compare",
    pageTitle: "Compare | WinterVault",
  },
  {
    id: "plan",
    label: "Supply Plan",
    mobileLabel: "Plan",
    pageTitle: "Supply Plan | WinterVault",
  },
];

interface AppShellProps {
  children: React.ReactNode;
}

export function AppShell({ children }: AppShellProps) {
  const { state, actions } = useWorkspace();

  const {
    activeTab,
    networkSeed,
    requestDraft,
    activeResult,
    activeResultConsistency,
    lastSolvedRequest,
    activeFixtureLabel,
    isResultStale,
    pendingAction,
    errorState,
    errorRequestId,
    errorRetryable,
    statusAnnouncement,
  } = state;

  const isResultConsistent = activeResultConsistency?.compatible === true;
  const canLoadMatchedPreset =
    actions.isMockMode &&
    !import.meta.env.PROD &&
    getPairedOptimizeRequestForPreset(actions.mockPreset) !== null;

  const exportAllowed = canExportPlanCsv({
    activeResult,
    lastSolvedRequest,
    isResultStale,
    isResultConsistent,
  });

  const weightSumPct = useMemo(() => {
    if (!requestDraft) return null;
    const sum = requestDraft.scenarios.reduce((acc, s) => acc + s.weight, 0);
    const valid = Math.abs(sum - 1.0) <= WEIGHT_SUM_TOLERANCE;
    return { sum, pct: Math.round(sum * 100), valid };
  }, [requestDraft]);

  useEffect(() => {
    const activeItem = NAV_ITEMS.find((item) => item.id === activeTab);
    if (activeItem) {
      document.title = activeItem.pageTitle;
    }
  }, [activeTab]);

  // Status capsule text synchronized with real WorkspaceState
  const statusPill = useMemo(() => {
    if (pendingAction === "optimizing") {
      return { text: "Solving LP...", tone: "bg-pale-lime/70 text-dark-green-ink" };
    }
    if (activeResult && activeResult.status === "optimal") {
      if (!isResultConsistent) {
        return { text: "Fixture Mismatch", tone: "bg-warn-bg text-warn-ink" };
      }
      if (isResultStale) {
        return { text: "Results Stale", tone: "bg-warn-bg text-warn-ink" };
      }
      if (activeTab === "compare") {
        return {
          text: `${activeResult.baselines.length + 1} Strategies`,
          tone: "bg-pale-lime/65 text-dark-green-ink",
        };
      }
      return {
        text: "Optimal Verified",
        tone: "bg-pale-lime/65 text-dark-green-ink",
      };
    }
    if (activeResult && activeResult.status === "infeasible") {
      return {
        text: "Infeasible Target",
        tone: "bg-light-error-container text-light-on-error-container",
      };
    }
    if (requestDraft && weightSumPct) {
      return {
        text: `${requestDraft.scenarios.length} Scenarios · ${weightSumPct.pct}%`,
        tone: weightSumPct.valid
          ? "bg-pale-lime/60 text-dark-green-ink"
          : "bg-light-error-container text-light-on-error-container",
      };
    }
    return {
      text: "Loading seed...",
      tone: "bg-light-surface-container-low text-light-on-surface-variant",
    };
  }, [
    pendingAction,
    activeResult,
    isResultConsistent,
    isResultStale,
    activeTab,
    requestDraft,
    weightSumPct,
  ]);

  function renderPrimaryHeaderCta() {
    switch (activeTab) {
      case "overview":
        return (
          <button
            type="button"
            onClick={() => actions.setActiveTab("scenarios")}
            className="wv-transition inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-full bg-vibrant-lime px-gutter-md py-2 font-label text-label-lg text-dark-green-ink hover:bg-pale-lime"
          >
            <span>Edit Assumptions</span>
            <ArrowRight aria-hidden="true" className="h-4 w-4" />
          </button>
        );
      case "scenarios":
        return (
          <button
            type="button"
            onClick={() => actions.setActiveTab("optimize")}
            className="wv-transition inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-full bg-vibrant-lime px-gutter-md py-2 font-label text-label-lg text-dark-green-ink hover:bg-pale-lime"
          >
            <span>Review &amp; Optimize</span>
            <ArrowRight aria-hidden="true" className="h-4 w-4" />
          </button>
        );
      case "optimize":
        if (
          activeResult?.status === "optimal" &&
          isResultConsistent &&
          !isResultStale
        ) {
          return (
            <button
              type="button"
              onClick={() => actions.setActiveTab("compare")}
              className="wv-transition inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-full bg-vibrant-lime px-gutter-md py-2 font-label text-label-lg text-dark-green-ink hover:bg-pale-lime"
            >
              <span>Compare Strategies</span>
              <ArrowRight aria-hidden="true" className="h-4 w-4" />
            </button>
          );
        }
        return (
          <button
            type="button"
            disabled={!requestDraft || pendingAction === "optimizing"}
            onClick={() => void actions.runOptimize()}
            className="wv-transition inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-full bg-vibrant-lime px-gutter-md py-2 font-label text-label-lg text-dark-green-ink hover:bg-pale-lime disabled:cursor-not-allowed disabled:opacity-60"
          >
            <span>
              {pendingAction === "optimizing"
                ? "Solving..."
                : isResultStale
                  ? "Re-Run Optimization"
                  : "Run Optimization"}
            </span>
            <ArrowRight aria-hidden="true" className="h-4 w-4" />
          </button>
        );
      case "compare":
        if (activeResult?.status === "optimal" && isResultConsistent) {
          return (
            <button
              type="button"
              onClick={() => actions.setActiveTab("plan")}
              className="wv-transition inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-full bg-vibrant-lime px-gutter-md py-2 font-label text-label-lg text-dark-green-ink hover:bg-pale-lime"
            >
              <span>Inspect Supply Plan</span>
              <ArrowRight aria-hidden="true" className="h-4 w-4" />
            </button>
          );
        }
        return (
          <button
            type="button"
            onClick={() => actions.setActiveTab("optimize")}
            className="wv-transition inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-full bg-vibrant-lime px-gutter-md py-2 font-label text-label-lg text-dark-green-ink hover:bg-pale-lime"
          >
            <span>Go to Optimize</span>
            <ArrowRight aria-hidden="true" className="h-4 w-4" />
          </button>
        );
      case "plan":
        return (
          <button
            type="button"
            disabled={!exportAllowed}
            onClick={() => {
              if (exportAllowed && activeResult && lastSolvedRequest) {
                triggerCsvDownload(activeResult, lastSolvedRequest);
              }
            }}
            className="wv-transition inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-full bg-vibrant-lime px-gutter-md py-2 font-label text-label-lg text-dark-green-ink hover:bg-pale-lime disabled:cursor-not-allowed disabled:bg-light-surface-container disabled:text-light-on-surface-variant"
          >
            <Download aria-hidden="true" className="h-4 w-4" />
            <span>
              {!activeResult || activeResult.status !== "optimal"
                ? "Export CSV"
                : !isResultConsistent
                  ? "Export Locked (Mismatch)"
                  : isResultStale
                    ? "Export Locked (Stale)"
                    : "Export Verified CSV"}
            </span>
          </button>
        );
    }
  }

  return (
    <div className="mx-auto flex min-h-dvh max-w-[1440px] flex-col gap-gutter-md p-gutter-md pb-24 lg:p-gutter-lg lg:pb-gutter-lg">
      <a href="#main-content" className="skip-link visually-hidden">
        Skip to main content
      </a>

      {/* Accessible polite live announcer */}
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="visually-hidden"
      >
        {statusAnnouncement}
      </div>

      {/* Synchronized Floating Navigation Capsule */}
      <header className="flex flex-wrap items-center justify-between gap-2 rounded-panel bg-light-surface-container-lowest px-4 py-2 shadow-sm sm:rounded-full lg:flex-nowrap">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={() => actions.setActiveTab("overview")}
            className="flex shrink-0 items-center gap-2 rounded-full text-left"
          >
            <BrandMark />
            <span className="font-display text-headline-sm text-deep-forest">
              WinterVault
            </span>
          </button>
          <span
            title={activeFixtureLabel ?? "Zanskar · Synthetic Ops"}
            className="hidden shrink-0 whitespace-nowrap rounded-full bg-light-surface-container-low px-2.5 py-1 font-label text-label-sm text-light-on-surface-variant xl:inline-flex"
          >
            {activeFixtureLabel
              ? "WP03 Fixture Pair"
              : "Zanskar · Synthetic Ops"}
          </span>
        </div>

        <nav
          aria-label="Primary"
          className="hidden shrink-0 items-center gap-0.5 rounded-full bg-light-surface-container-low p-1 lg:flex"
        >
          {NAV_ITEMS.map((item) => {
            const isCurrent = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={isCurrent ? "page" : undefined}
                onClick={() => actions.setActiveTab(item.id)}
                className={`wv-transition whitespace-nowrap rounded-full px-3 py-1.5 font-label text-label-md xl:px-4 xl:text-label-lg ${
                  isCurrent
                    ? "bg-deep-forest text-vibrant-lime"
                    : "text-light-on-surface-variant hover:text-dark-green-ink"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="flex shrink-0 items-center gap-2">
          <span
            className={`hidden items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 font-label text-label-sm xl:inline-flex ${statusPill.tone}`}
          >
            <span
              aria-hidden="true"
              className="h-2 w-2 rounded-full bg-current opacity-80"
            />
            <span className="tabular-nums">{statusPill.text}</span>
          </span>
          {renderPrimaryHeaderCta()}
        </div>
      </header>

      {/* Compact Development-Only Mock Fixture Strip (Compiled out in production builds) */}
      {actions.isMockMode && !import.meta.env.PROD && (
        <section
          aria-label="Development mock fixture controls"
          className="flex flex-wrap items-center justify-between gap-gutter-sm rounded-panel bg-light-surface-container-low px-gutter-md py-2.5 text-body-sm text-light-on-surface-variant"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-deep-forest px-2.5 py-0.5 font-label text-label-sm text-vibrant-lime">
              Dev Mock Mode
            </span>
            <span>
              Static WP03 fixtures require exact paired requests for verified
              plan/CSV export; unmatched drafts preview honestly with export
              locked.
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label
              htmlFor="dev-mock-preset"
              className="font-label text-label-sm text-dark-green-ink"
            >
              Fixture
            </label>
            <select
              id="dev-mock-preset"
              value={actions.mockPreset}
              onChange={(e) =>
                void actions.changeMockPreset(e.target.value as MockPreset)
              }
              className="min-h-[34px] rounded-full border border-light-outline-variant bg-light-surface-container-lowest px-3 py-1 font-label text-label-sm text-dark-green-ink"
            >
              {MOCK_PRESET_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
            {canLoadMatchedPreset && (
              <button
                type="button"
                onClick={() => actions.loadMatchedFixtureDraft()}
                className="wv-transition min-h-[34px] whitespace-nowrap rounded-full bg-light-surface-container-lowest px-3 py-1 font-label text-label-sm text-dark-green-ink shadow-sm hover:bg-pale-lime/60"
              >
                Load paired draft
              </button>
            )}
            {activeFixtureLabel !== null && (
              <button
                type="button"
                onClick={() => void actions.reloadSeedAndWeather()}
                className="wv-transition min-h-[34px] whitespace-nowrap rounded-full bg-light-surface-container-lowest px-3 py-1 font-label text-label-sm text-dark-green-ink shadow-sm hover:bg-alpine-sage"
              >
                Zanskar 5-comm seed
              </button>
            )}
          </div>
        </section>
      )}

      {/* Global Stale Result Caution Banner */}
      {isResultStale && isResultConsistent && (
        <AlertBanner
          variant="warn"
          title="Inputs changed since last solve — results are stale"
          action={
            <button
              type="button"
              disabled={pendingAction === "optimizing"}
              onClick={() => {
                actions.setActiveTab("optimize");
                void actions.runOptimize();
              }}
              className="wv-transition inline-flex min-h-[36px] items-center rounded-full bg-deep-forest px-gutter-md py-1.5 font-label text-label-sm text-vibrant-lime hover:opacity-95 disabled:opacity-60"
            >
              Re-Run Solver →
            </button>
          }
        >
          Original solved snapshot ({activeResult?.run_id}) is preserved across
          Compare and Supply Plan; CSV export is locked until you re-run
          optimization.
        </AlertBanner>
      )}

      {/* Global API / Validation Error Banner */}
      {errorState && (
        <AlertBanner
          variant="danger"
          title={`API Error (${errorState.code})`}
          onDismiss={actions.clearError}
          action={
            errorRetryable ? (
              <button
                type="button"
                onClick={() => {
                  if (!networkSeed) {
                    void actions.reloadSeedAndWeather();
                  } else {
                    void actions.runOptimize();
                  }
                }}
                className="wv-transition inline-flex min-h-[36px] items-center rounded-full bg-light-error px-gutter-md py-1.5 font-label text-label-sm text-white hover:opacity-95"
              >
                Retry Request
              </button>
            ) : undefined
          }
        >
          <p>{errorState.message}</p>
          {errorState.details.length > 0 && (
            <ul className="mt-1 list-disc space-y-0.5 pl-4">
              {errorState.details.map((d, i) => (
                <li key={`${d.path}-${i}`}>
                  <code className="font-mono text-mono-sm">{d.path}</code>:{" "}
                  {d.reason}
                </li>
              ))}
            </ul>
          )}
          {errorRequestId && (
            <p className="mt-1 font-mono text-mono-sm opacity-80">
              Request ID: {errorRequestId}
            </p>
          )}
        </AlertBanner>
      )}

      {/* Primary Workspace Stage */}
      <main className="flex flex-1 flex-col gap-gutter-md">{children}</main>

      {/* Synchronized Provenance Footer */}
      <footer className="flex flex-wrap items-center justify-between gap-gutter-sm rounded-panel bg-light-surface-container-low px-gutter-md py-gutter-sm font-label text-label-sm text-light-on-surface-variant">
        <span>
          <strong className="text-dark-green-ink">Provenance:</strong>{" "}
          Population (Census 2011 ORGI) · Geography (© OpenStreetMap ODbL 1.0) ·
          Elevation (Mapzen / AWS Open Data) · Weather (Open-Meteo CC-BY 4.0) ·
          Operational defaults (Synthetic unless edited)
        </span>
        <span className="font-mono text-mono-sm">
          Advisory planning only · Weather never predicts closures ·{" "}
          {activeResult?.run_id ?? "DRAFT-0.1"}
        </span>
      </footer>

      {/* Mobile Bottom Navigation Dock (< lg) */}
      <nav
        aria-label="Mobile Primary"
        className="forest-scope fixed bottom-3 left-1/2 z-30 flex w-[calc(100%-24px)] max-w-[460px] -translate-x-1/2 items-center justify-around rounded-full bg-deep-forest p-1.5 text-white shadow-lg lg:hidden"
      >
        {NAV_ITEMS.map((item) => {
          const isCurrent = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={isCurrent ? "page" : undefined}
              onClick={() => actions.setActiveTab(item.id)}
              className={`wv-transition min-h-[34px] rounded-full px-2.5 py-1.5 font-label text-label-sm ${
                isCurrent
                  ? "bg-vibrant-lime font-semibold text-dark-green-ink"
                  : "text-pale-lime hover:text-white"
              }`}
            >
              {item.mobileLabel}
            </button>
          );
        })}
      </nav>
    </div>
  );
}
