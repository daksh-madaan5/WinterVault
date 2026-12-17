import React, { useEffect, useRef } from "react";
import {
  BarChart3,
  ClipboardCheck,
  CloudSnow,
  Compass,
  Menu,
  Play,
  SlidersHorizontal,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { useWorkspace } from "@/app/state/WorkspaceContext";
import type { WorkspaceTab } from "@/app/state/workspaceTypes";
import { formatKg, formatPct } from "@/app/state/workspaceUtils";
import {
  getPairedOptimizeRequestForPreset,
  MOCK_PRESET_OPTIONS,
  type MockPreset,
} from "@/services/mockFixtures";
import { BrandMark } from "@/app/components/BrandMark";
import { AlertBanner } from "@/app/components/AlertBanner";

interface NavItem {
  id: WorkspaceTab;
  label: string;
  pageTitle: string;
  icon: LucideIcon;
}

const NAV_ITEMS: NavItem[] = [
  {
    id: "overview",
    label: "Overview",
    pageTitle: "Overview | WinterVault",
    icon: Compass,
  },
  {
    id: "scenarios",
    label: "Scenario Builder",
    pageTitle: "Scenario Builder | WinterVault",
    icon: SlidersHorizontal,
  },
  {
    id: "optimize",
    label: "Optimize",
    pageTitle: "Optimize | WinterVault",
    icon: Zap,
  },
  {
    id: "compare",
    label: "Compare",
    pageTitle: "Compare | WinterVault",
    icon: BarChart3,
  },
  {
    id: "plan",
    label: "Supply Plan",
    pageTitle: "Supply Plan | WinterVault",
    icon: ClipboardCheck,
  },
];

interface AppShellProps {
  children: React.ReactNode;
}

export function AppShell({ children }: AppShellProps) {
  const { state, actions } = useWorkspace();
  const mobilePopoverRef = useRef<HTMLDivElement | null>(null);

  const {
    activeTab,
    networkSeed,
    requestDraft,
    weather,
    activeResult,
    activeResultConsistency,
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
    getPairedOptimizeRequestForPreset(actions.mockPreset) !== null;

  // Keep browser tab title synchronized with active workspace view
  useEffect(() => {
    const activeItem = NAV_ITEMS.find((item) => item.id === activeTab);
    if (activeItem) {
      document.title = activeItem.pageTitle;
    }
  }, [activeTab]);

  function handleNavigate(tab: WorkspaceTab) {
    actions.setActiveTab(tab);
    const popoverEl = mobilePopoverRef.current as
      | (HTMLDivElement & { hidePopover?: () => void })
      | null;
    if (popoverEl && typeof popoverEl.hidePopover === "function") {
      try {
        popoverEl.hidePopover();
      } catch {
        // Popover already closed
      }
    }
  }

  const effectiveBudgetKg = requestDraft
    ? Math.min(
        requestDraft.available_stock_kg,
        requestDraft.dispatch_capacity_kg
      )
    : null;

  const weatherShortStatus =
    weather?.status === "fresh"
      ? "Open-Meteo: Fresh"
      : weather?.status === "stale"
        ? "Open-Meteo: Stale"
        : "Open-Meteo: Unavailable";

  function renderNavList(inPopover = false) {
    return (
      <ul className="space-y-1">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isCurrent = activeTab === item.id;
          const showResultDot =
            (item.id === "compare" || item.id === "plan") &&
            activeResult?.status === "optimal";

          return (
            <li key={item.id}>
              <button
                type="button"
                aria-current={isCurrent ? "page" : undefined}
                onClick={() => handleNavigate(item.id)}
                className={`wv-transition group relative flex min-h-[42px] w-full items-center justify-between rounded-md px-3 py-2 text-left text-body font-medium ${
                  isCurrent
                    ? "bg-rail-surface text-rail-ink"
                    : "text-rail-muted hover:bg-rail-surface/60 hover:text-rail-ink"
                } ${inPopover ? "text-body" : ""}`}
              >
                {isCurrent && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-y-1.5 left-0 w-1 rounded-r bg-accent-lime"
                  />
                )}
                <span className="flex items-center gap-2.5 pl-1">
                  <Icon
                    aria-hidden={true}
                    className={`h-4 w-4 shrink-0 ${
                      isCurrent ? "text-accent-lime" : "text-rail-muted"
                    }`}
                  />
                  <span>{item.label}</span>
                </span>
                {showResultDot && (
                  <span
                    className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                      !isResultConsistent || isResultStale
                        ? "bg-[#7C2D12] text-[#FED7AA]"
                        : "bg-[#14532D] text-[#BBF7D0]"
                    }`}
                  >
                    {!isResultConsistent
                      ? "Mismatch"
                      : isResultStale
                        ? "Stale"
                        : "Ready"}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <div className="min-h-dvh bg-canvas text-ink lg:flex">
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

      {/* Desktop Left Alpine Command Rail */}
      <aside
        aria-label="WinterVault workspace navigation and solve dock"
        className="rail-scope hidden lg:flex lg:w-[260px] lg:shrink-0 lg:flex-col lg:justify-between lg:border-r lg:border-rail-border lg:bg-rail-bg lg:text-rail-ink"
      >
        <div className="flex flex-col gap-6 p-4">
          {/* Masthead Brand Lockup */}
          <div className="flex items-center gap-2.5 border-b border-rail-border pb-4">
            <BrandMark className="h-8 w-8 shrink-0" />
            <div className="min-w-0">
              <p className="font-display text-[1.125rem] font-bold leading-tight tracking-[-0.02em] text-rail-ink">
                WinterVault
              </p>
              <p className="truncate text-compact text-rail-muted">
                Zanskar Valley, Ladakh
              </p>
            </div>
          </div>

          {/* Primary Navigation */}
          <nav aria-label="Primary">{renderNavList(false)}</nav>

          {/* Solve Action Dock */}
          <div className="space-y-3 rounded-md border border-rail-border bg-rail-surface/75 p-3.5">
            <div className="space-y-1 text-compact">
              <div className="flex justify-between gap-2">
                <span className="text-rail-muted">Dispatch budget</span>
                <span className="font-semibold text-rail-ink tabular-nums">
                  {effectiveBudgetKg !== null
                    ? formatKg(effectiveBudgetKg, 0)
                    : "Loading"}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-rail-muted">Coverage floor</span>
                <span className="font-semibold text-rail-ink tabular-nums">
                  {requestDraft
                    ? formatPct(requestDraft.minimum_coverage_target, 0)
                    : "Loading"}
                </span>
              </div>
            </div>

            <button
              type="button"
              disabled={!requestDraft || pendingAction === "optimizing"}
              onClick={() => {
                actions.setActiveTab("optimize");
                void actions.runOptimize();
              }}
              className="wv-transition flex min-h-[40px] w-full items-center justify-center gap-2 rounded-md bg-accent-lime px-3 py-2 text-body font-semibold text-accent-ink hover:bg-accent-lime-hover disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Play aria-hidden="true" className="h-4 w-4" />
              <span>
                {pendingAction === "optimizing"
                  ? "Optimizing..."
                  : "Run optimization"}
              </span>
            </button>
          </div>
        </div>

        {/* Bottom Telemetry & Advisory Footer */}
        <div className="space-y-2 border-t border-rail-border px-4 py-3.5 text-compact text-rail-muted">
          <div className="flex items-center gap-2 text-rail-ink">
            <CloudSnow aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-accent-lime" />
            <span>{weatherShortStatus}</span>
          </div>
          <p>
            {actions.isMockMode
              ? "Mode: Development mock fixtures"
              : "Mode: Live HTTP API"}
          </p>
          <p className="text-rail-muted/90">
            Advisory simulation only. No live physical dispatch.
          </p>
        </div>
      </aside>

      {/* Mobile / Tablet Compact Top Header with Native Popover Navigation */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="rail-scope sticky top-0 z-20 flex h-14 items-center justify-between gap-3 border-b border-rail-border bg-rail-bg px-4 text-rail-ink lg:hidden">
          <div className="flex items-center gap-2.5">
            <BrandMark className="h-7 w-7 shrink-0" />
            <span className="font-display text-[1.0625rem] font-bold tracking-[-0.02em] text-rail-ink">
              WinterVault
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!requestDraft || pendingAction === "optimizing"}
              onClick={() => {
                actions.setActiveTab("optimize");
                void actions.runOptimize();
              }}
              className="wv-transition inline-flex min-h-[36px] items-center gap-1.5 rounded bg-accent-lime px-3 py-1 text-compact font-semibold text-accent-ink hover:bg-accent-lime-hover disabled:opacity-60"
            >
              <Play aria-hidden="true" className="h-3.5 w-3.5" />
              <span>Solve</span>
            </button>

            <button
              type="button"
              aria-controls="mobile-nav-menu"
              {...({
                popovertarget: "mobile-nav-menu",
                popovertargetaction: "toggle",
              } as Record<string, string>)}
              className="wv-transition inline-flex min-h-[36px] items-center gap-1.5 rounded border border-rail-border bg-rail-surface px-2.5 py-1 text-compact font-medium text-rail-ink hover:bg-rail-border/50"
            >
              <Menu aria-hidden="true" className="h-4 w-4" />
              <span>Menu</span>
            </button>
          </div>

          <div
            id="mobile-nav-menu"
            ref={mobilePopoverRef}
            {...({ popover: "auto" } as Record<string, string>)}
            className="mobile-nav-popover"
          >
            <nav aria-label="Mobile workspace navigation">
              {renderNavList(true)}
            </nav>
            <div className="mt-3 border-t border-rail-border pt-2.5 text-compact text-rail-muted">
              <p>{weatherShortStatus}</p>
              <p>Advisory simulation only.</p>
            </div>
          </div>
        </header>

        {/* Desktop Sticky Context Strip */}
        <header className="sticky top-0 z-10 hidden h-14 items-center justify-between gap-4 border-b border-line bg-surface/95 px-6 backdrop-blur-sm lg:flex">
          <div className="flex min-w-0 items-center gap-3 text-compact text-ink-secondary">
            <span className="truncate font-semibold text-ink">
              {networkSeed?.warehouse.name ?? "Zanskar Seed"}
            </span>
            <span aria-hidden="true" className="shrink-0 text-line-strong">
              /
            </span>
            <span className="shrink-0 whitespace-nowrap tabular-nums">
              {requestDraft
                ? `${requestDraft.communities.length} communities · ${requestDraft.roads.length} roads · ${requestDraft.scenarios.length} scenarios`
                : "Initializing workspace"}
            </span>
          </div>

          {/* Development-only fixture selector (compiled out in production) */}
          {actions.isMockMode && !import.meta.env.PROD && (
            <div className="flex shrink-0 items-center gap-2 text-compact">
              <label
                htmlFor="dev-mock-preset"
                className="whitespace-nowrap font-medium text-ink-secondary"
              >
                Mock fixture
              </label>
              <select
                id="dev-mock-preset"
                value={actions.mockPreset}
                onChange={(e) =>
                  void actions.changeMockPreset(e.target.value as MockPreset)
                }
                className="min-h-[34px] rounded border border-line-strong bg-surface px-2.5 py-1 text-compact text-ink"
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
                  className="wv-transition min-h-[34px] whitespace-nowrap rounded border border-line-strong bg-surface px-2.5 py-1 text-compact font-medium text-ink hover:bg-surface-subtle"
                >
                  Load paired draft
                </button>
              )}
              {activeFixtureLabel !== null && (
                <button
                  type="button"
                  onClick={() => void actions.reloadSeedAndWeather()}
                  className="wv-transition min-h-[34px] whitespace-nowrap rounded border border-line-strong bg-surface px-2.5 py-1 text-compact font-medium text-ink hover:bg-surface-subtle"
                >
                  Zanskar seed
                </button>
              )}
            </div>
          )}
        </header>

        {/* Main Workspace Stage */}
        <main className="mx-auto w-full max-w-[1440px] flex-1 space-y-5 px-4 py-6 sm:px-6 lg:px-8">
          {/* Development Mock Mode Honesty Banner */}
          {actions.isMockMode && !import.meta.env.PROD && (
            <AlertBanner
              variant="info"
              title={
                activeFixtureLabel
                  ? `Development mock mode — ${activeFixtureLabel}`
                  : "Development mock mode active"
              }
              action={
                <div className="flex flex-wrap items-center gap-2 lg:hidden">
                  <label
                    htmlFor="dev-mock-preset-mobile"
                    className="visually-hidden"
                  >
                    Mock fixture preset
                  </label>
                  <select
                    id="dev-mock-preset-mobile"
                    value={actions.mockPreset}
                    onChange={(e) =>
                      void actions.changeMockPreset(
                        e.target.value as MockPreset
                      )
                    }
                    className="min-h-[34px] rounded border border-current/30 bg-white px-2 py-1 text-compact text-ink"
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
                      className="min-h-[34px] rounded border border-current/30 bg-white px-2.5 py-1 text-compact font-medium text-ink"
                    >
                      Load paired draft
                    </button>
                  )}
                </div>
              }
            >
              Static contract fixtures from <code>contracts/fixtures/</code>{" "}
              only represent verified results when submitted with their exact
              paired request. Solving the 5-community Zanskar seed or edited
              inputs in mock mode is flagged as an illustrative preview with
              verified plan export locked. Production builds forcibly disable
              mock mode.
            </AlertBanner>
          )}

          {/* Global Stale Result Caution Banner (FRONTEND_SPEC.md invariant) */}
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
                  className="wv-transition inline-flex min-h-[34px] items-center rounded border border-[#9A3412] bg-[#9A3412] px-3 py-1 text-compact font-semibold text-white hover:bg-[#7C2D12] disabled:opacity-60"
                >
                  Re-run optimize
                </button>
              }
            >
              Compare and Supply Plan continue displaying metrics from the last
              solved snapshot. CSV export is locked until you re-run
              optimization against the updated draft.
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
                    className="wv-transition inline-flex min-h-[34px] items-center rounded border border-[#991B1B] bg-[#991B1B] px-3 py-1 text-compact font-semibold text-white hover:bg-[#7F1D1D]"
                  >
                    Retry request
                  </button>
                ) : undefined
              }
            >
              <p>{errorState.message}</p>
              {errorState.details.length > 0 && (
                <ul className="mt-1.5 list-disc space-y-0.5 pl-4">
                  {errorState.details.map((d, i) => (
                    <li key={`${d.path}-${i}`}>
                      <code>{d.path}</code>: {d.reason}
                    </li>
                  ))}
                </ul>
              )}
              {errorRequestId && (
                <p className="mt-1 opacity-80 tabular-nums">
                  Request ID: {errorRequestId}
                </p>
              )}
            </AlertBanner>
          )}

          {children}
        </main>

        <footer className="border-t border-line bg-surface px-4 py-4 text-compact text-ink-muted sm:px-6 lg:px-8">
          <div className="mx-auto flex max-w-[1440px] flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
            <span>
              WinterVault 0.1 · Deterministic SciPy HiGHS advisory supply
              planner
            </span>
            <span>
              Population: Census of India 2011 (ORGI) · Geography: ©
              OpenStreetMap contributors (ODbL 1.0) · Weather: Open-Meteo
              (CC-BY 4.0)
            </span>
          </div>
        </footer>
      </div>
    </div>
  );
}
