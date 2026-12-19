import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  BarChart3,
  ClipboardCheck,
  CloudSnow,
  Compass,
  Menu,
  PanelLeftOpen,
  Play,
  SlidersHorizontal,
  X,
  type LucideIcon,
} from "lucide-react";
import { useWorkspace } from "@/app/state/WorkspaceContext";
import type { WorkspaceTab } from "@/app/state/workspaceTypes";
import {
  getPairedOptimizeRequestForPreset,
  MOCK_PRESET_OPTIONS,
  type MockPreset,
} from "@/services/mockFixtures";
import { WEIGHT_SUM_TOLERANCE } from "@/services/validation";
import { BrandMark } from "@/app/components/BrandMark";
import { AlertBanner } from "@/app/components/AlertBanner";

interface NavItem {
  id: WorkspaceTab;
  step: string;
  label: string;
  mobileLabel: string;
  pageTitle: string;
  Icon: LucideIcon;
}

const NAV_ITEMS: NavItem[] = [
  {
    id: "overview",
    step: "01",
    label: "Overview",
    mobileLabel: "Overview",
    pageTitle: "Overview | WinterVault",
    Icon: Compass,
  },
  {
    id: "scenarios",
    step: "02",
    label: "Scenario Builder",
    mobileLabel: "Scenario Builder",
    pageTitle: "Scenario Builder | WinterVault",
    Icon: SlidersHorizontal,
  },
  {
    id: "optimize",
    step: "03",
    label: "Optimize",
    mobileLabel: "Optimize",
    pageTitle: "Optimize | WinterVault",
    Icon: Play,
  },
  {
    id: "compare",
    step: "04",
    label: "Compare",
    mobileLabel: "Compare",
    pageTitle: "Compare | WinterVault",
    Icon: BarChart3,
  },
  {
    id: "plan",
    step: "05",
    label: "Supply Plan",
    mobileLabel: "Supply Plan",
    pageTitle: "Supply Plan | WinterVault",
    Icon: ClipboardCheck,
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
    weather,
    health,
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

  const [drawerOpen, setDrawerOpen] = useState(false);
  const drawerRef = useRef<HTMLDialogElement | null>(null);
  const menuTriggerRef = useRef<HTMLButtonElement | null>(null);
  const tabletTriggerRef = useRef<HTMLButtonElement | null>(null);
  const lastTriggerRef = useRef<HTMLButtonElement | null>(null);
  const prevTabRef = useRef<WorkspaceTab>(activeTab);

  const isResultConsistent = activeResultConsistency?.compatible === true;
  const canLoadMatchedPreset =
    actions.isMockMode &&
    !import.meta.env.PROD &&
    getPairedOptimizeRequestForPreset(actions.mockPreset) !== null;

  const weightSumPct = useMemo(() => {
    if (!requestDraft) return null;
    const sum = requestDraft.scenarios.reduce((acc, s) => acc + s.weight, 0);
    const valid = Math.abs(sum - 1.0) <= WEIGHT_SUM_TOLERANCE;
    return { sum, pct: Math.round(sum * 100), valid };
  }, [requestDraft]);

  // Synchronize document title and move focus to #main-content only on user route transitions
  useEffect(() => {
    const activeItem = NAV_ITEMS.find((item) => item.id === activeTab);
    if (activeItem) {
      document.title = activeItem.pageTitle;
    }
    if (prevTabRef.current !== activeTab) {
      prevTabRef.current = activeTab;
      const raf =
        typeof requestAnimationFrame === "function"
          ? requestAnimationFrame(() => {
              const heading = document.getElementById("main-content");
              if (heading) {
                heading.focus({ preventScroll: true });
              }
            })
          : null;
      return () => {
        if (raf !== null && typeof cancelAnimationFrame === "function") {
          cancelAnimationFrame(raf);
        }
      };
    }
    return undefined;
  }, [activeTab]);

  // Manage native modal <dialog> drawer lifecycle (Escape, inert background, focus restore)
  useEffect(() => {
    const dialog = drawerRef.current;
    if (!dialog) return;

    if (drawerOpen) {
      if (!dialog.open) {
        if (typeof dialog.showModal === "function") {
          dialog.showModal();
        } else {
          dialog.setAttribute("open", "");
        }
      }
    } else if (dialog.open) {
      if (typeof dialog.close === "function") {
        dialog.close();
      } else {
        dialog.removeAttribute("open");
      }
      lastTriggerRef.current?.focus();
    }
  }, [drawerOpen]);

  function openDrawer(triggerEl: HTMLButtonElement | null) {
    lastTriggerRef.current = triggerEl;
    setDrawerOpen(true);
  }

  function closeDrawer() {
    setDrawerOpen(false);
  }

  function handleSelectTab(tab: WorkspaceTab) {
    actions.setActiveTab(tab);
    if (drawerOpen) {
      setDrawerOpen(false);
    }
  }

  // Genuine workspace/service telemetry badge (never a fabricated "Connected" dot)
  const statusPill = useMemo(() => {
    if (pendingAction === "optimizing") {
      return {
        text: "Solving LP…",
        classes: "border-action-strong/40 bg-action-soft text-deep-teal",
      };
    }
    if (activeResult && activeResult.status === "optimal") {
      if (!isResultConsistent) {
        return {
          text: "Fixture Mismatch",
          classes: "border-warning/40 bg-warning-soft text-warning",
        };
      }
      if (isResultStale) {
        return {
          text: "Results Stale",
          classes: "border-warning/40 bg-warning-soft text-warning",
        };
      }
      if (activeTab === "compare") {
        return {
          text: `${activeResult.baselines.length + 1} Strategies`,
          classes: "border-success/40 bg-success-soft text-success",
        };
      }
      return {
        text: "Optimal Verified",
        classes: "border-success/40 bg-success-soft text-success",
      };
    }
    if (activeResult && activeResult.status === "infeasible") {
      return {
        text: "Infeasible Target",
        classes: "border-error/40 bg-error-soft text-error",
      };
    }
    if (errorState && !networkSeed) {
      return {
        text: "Service Unavailable",
        classes: "border-error/40 bg-error-soft text-error",
      };
    }
    if (requestDraft && weightSumPct) {
      return {
        text: `${requestDraft.scenarios.length} Scenarios · ${weightSumPct.pct}%`,
        classes: weightSumPct.valid
          ? "border-border-strong/45 bg-surface-soft text-ink"
          : "border-error/40 bg-error-soft text-error",
      };
    }
    return {
      text: "Loading seed…",
      classes: "border-border bg-surface-soft text-muted",
    };
  }, [
    pendingAction,
    activeResult,
    isResultConsistent,
    isResultStale,
    activeTab,
    errorState,
    networkSeed,
    requestDraft,
    weightSumPct,
  ]);

  const weatherFreshnessText = useMemo(() => {
    if (!weather) return "Weather: Pending";
    if (weather.status === "fresh") return "Weather: Fresh";
    if (weather.status === "stale") return "Weather: Stale cache";
    return "Weather: Unavailable";
  }, [weather]);

  const activeNavItem =
    NAV_ITEMS.find((item) => item.id === activeTab) ?? NAV_ITEMS[0];

  function getStepDotClass(tabId: WorkspaceTab): string | null {
    if (tabId === "optimize" || tabId === "compare" || tabId === "plan") {
      if (activeResult?.status === "optimal" && isResultConsistent) {
        return isResultStale ? "bg-ochre" : "bg-action";
      }
      if (activeResult?.status === "infeasible" || activeResult?.status === "error") {
        return "bg-error";
      }
    }
    return null;
  }

  return (
    <div className="flex min-h-dvh w-full bg-canvas text-ink">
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

      {/* Persistent Carbon Rail — Desktop >=1200px (224px) & Tablet 768–1199px (68px icon rail) */}
      <aside
        aria-label="Workspace navigation"
        className="dark-surface wv-rail-contour hidden shrink-0 border-r border-ink text-on-rail md:block md:w-[68px] desktop:w-[224px]"
      >
        <div className="sticky top-0 flex h-dvh flex-col justify-between">
          <div className="flex flex-col">
          {/* Rail Brand Header */}
          <div className="flex items-center justify-between border-b border-white/12 px-sm py-md desktop:px-md desktop:py-lg">
            <button
              type="button"
              onClick={() => handleSelectTab("overview")}
              className="wv-transition flex min-h-[40px] items-center gap-sm rounded-sm text-left hover:opacity-90"
            >
              <BrandMark className="h-9 w-9" />
              <div className="min-w-0">
                <span className="sr-only desktop:not-sr-only desktop:block font-display text-[22px] leading-none tracking-[0.04em] text-on-rail">
                  WINTERVAULT
                </span>
                <span className="sr-only"> Overview</span>
                <span
                  aria-hidden="true"
                  className="mt-0.5 hidden font-mono text-[11px] uppercase tracking-[0.06em] text-action desktop:block"
                >
                  Zanskar · Ladakh
                </span>
              </div>
            </button>
          </div>

          {/* Tablet-only rail expand button */}
          <div className="flex justify-center border-b border-white/12 py-xs desktop:hidden">
            <button
              ref={tabletTriggerRef}
              type="button"
              onClick={() => openDrawer(tabletTriggerRef.current)}
              aria-label="Expand navigation menu"
              aria-expanded={drawerOpen}
              aria-controls="mobile-nav-drawer"
              className="wv-transition inline-flex h-10 w-10 items-center justify-center rounded-md text-on-rail/80 hover:bg-white/10 hover:text-on-rail"
              title="Expand navigation"
            >
              <PanelLeftOpen aria-hidden="true" className="h-5 w-5" />
            </button>
          </div>

          {/* Primary Navigation (Numbered 01–05 Sequence) */}
          <nav
            aria-label="Primary"
            className="flex flex-col gap-1 px-xs py-md desktop:px-sm"
          >
            {NAV_ITEMS.map((item) => {
              const isCurrent = activeTab === item.id;
              const StepIcon = item.Icon;
              const statusDot = getStepDotClass(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={isCurrent ? "page" : undefined}
                  title={`${item.step} · ${item.label}`}
                  onClick={() => handleSelectTab(item.id)}
                  className={`wv-transition group relative flex min-h-[44px] w-full items-center justify-center gap-sm rounded-md px-xs py-2 text-left font-ui text-ui desktop:justify-between desktop:px-sm ${
                    isCurrent
                      ? "bg-action font-semibold text-on-action"
                      : "text-on-rail/90 hover:bg-white/10 hover:text-on-rail"
                  }`}
                >
                  <span className="flex items-center gap-sm">
                    <span
                      aria-hidden="true"
                      className={`hidden font-mono text-technical desktop:inline ${
                        isCurrent ? "text-on-action/80" : "text-on-rail/55"
                      }`}
                    >
                      {item.step}
                    </span>
                    <StepIcon
                      aria-hidden={true}
                      className="h-[18px] w-[18px] shrink-0 desktop:hidden"
                    />
                    <span className="sr-only desktop:not-sr-only desktop:inline">
                      {item.label}
                    </span>
                  </span>
                  {statusDot && !isCurrent && (
                    <span
                      aria-hidden="true"
                      className={`hidden h-2 w-2 rounded-full desktop:inline-block ${statusDot}`}
                    />
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom Provenance & Run Footprint inside Carbon Rail */}
        <div className="hidden flex-col gap-xs border-t border-white/12 px-md py-md font-mono text-technical text-on-rail/70 desktop:flex">
          <div className="flex items-center justify-between gap-xs">
            <span className="text-on-rail/55">SCHEMA</span>
            <span className="text-on-rail">v0.1</span>
          </div>
          <div className="flex items-center justify-between gap-xs">
            <span className="text-on-rail/55">RUN</span>
            <span
              className="max-w-[128px] truncate text-action"
              title={activeResult?.run_id ?? "DRAFT-0.1"}
            >
              {activeResult?.run_id ?? "DRAFT-0.1"}
            </span>
          </div>
          {health?.solver_version && (
            <div className="flex items-center justify-between gap-xs">
              <span className="text-on-rail/55">ENGINE</span>
              <span
                className="max-w-[120px] truncate text-on-rail/85"
                title={health.solver_version}
              >
                {health.solver_version}
              </span>
            </div>
          )}
          <p className="mt-1 border-t border-white/10 pt-xs font-body text-[12px] leading-snug text-on-rail/65">
            Advisory simulation · Synthetic ops unless edited
          </p>
        </div>
        </div>
      </aside>

      {/* Accessible Native Modal Navigation Drawer (< 768px & tablet expand) */}
      <dialog
        ref={drawerRef}
        id="mobile-nav-drawer"
        aria-label="Workspace navigation menu"
        className="dark-surface wv-mobile-drawer wv-rail-contour"
        onCancel={(e) => {
          e.preventDefault();
          closeDrawer();
        }}
        onClick={(e) => {
          if (e.target === drawerRef.current) {
            closeDrawer();
          }
        }}
      >
        <div className="flex min-h-full flex-col justify-between">
          <div>
            <div className="flex items-center justify-between border-b border-white/12 px-md py-md">
              <div className="flex items-center gap-sm">
                <BrandMark className="h-8 w-8" />
                <div>
                  <span className="block font-display text-[22px] leading-none tracking-[0.04em] text-on-rail">
                    WINTERVAULT
                  </span>
                  <span className="block font-mono text-[11px] uppercase tracking-[0.06em] text-action">
                    Zanskar · Ladakh
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={closeDrawer}
                aria-label="Close navigation menu"
                className="wv-transition inline-flex h-11 w-11 items-center justify-center rounded-md border border-white/20 text-on-rail hover:bg-white/10"
              >
                <X aria-hidden="true" className="h-5 w-5" />
              </button>
            </div>

            <nav
              aria-label="Mobile Primary"
              className="flex flex-col gap-1 px-sm py-md"
            >
              {NAV_ITEMS.map((item) => {
                const isCurrent = activeTab === item.id;
                const StepIcon = item.Icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-current={isCurrent ? "page" : undefined}
                    onClick={() => handleSelectTab(item.id)}
                    className={`wv-transition flex min-h-[44px] w-full items-center gap-sm rounded-md px-sm py-2.5 text-left font-ui text-ui ${
                      isCurrent
                        ? "bg-action font-semibold text-on-action"
                        : "text-on-rail/90 hover:bg-white/10"
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`font-mono text-technical ${
                        isCurrent ? "text-on-action/80" : "text-on-rail/55"
                      }`}
                    >
                      {item.step}
                    </span>
                    <StepIcon
                      aria-hidden={true}
                      className="h-[18px] w-[18px] shrink-0"
                    />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="border-t border-white/12 px-md py-md font-mono text-technical text-on-rail/70">
            <div>Schema v0.1 · {activeResult?.run_id ?? "DRAFT-0.1"}</div>
            <p className="mt-1 font-body text-caption text-on-rail/65">
              Advisory simulation only. Weather never predicts closures.
            </p>
          </div>
        </div>
      </dialog>

      {/* Main Content Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Compact Mobile Carbon Bar (< 768px) */}
        <div
          data-shell-mobile-bar="true"
          className="dark-surface flex h-14 items-center justify-between gap-sm border-b border-ink bg-rail px-md text-on-rail md:hidden"
        >
          <div className="flex min-w-0 items-center gap-sm">
            <button
              ref={menuTriggerRef}
              type="button"
              onClick={() => openDrawer(menuTriggerRef.current)}
              aria-label="Open navigation menu"
              aria-expanded={drawerOpen}
              aria-controls="mobile-nav-drawer"
              className="wv-transition inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-white/20 text-on-rail hover:bg-white/10"
            >
              <Menu aria-hidden="true" className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => handleSelectTab("overview")}
              className="flex min-w-0 items-center gap-xs text-left"
            >
              <BrandMark className="h-7 w-7" />
              <span className="truncate font-display text-[20px] tracking-[0.04em] text-on-rail">
                WINTERVAULT
              </span>
            </button>
          </div>

          <span className="shrink-0 rounded-xs border border-white/20 bg-white/10 px-xs py-1 font-mono text-technical text-action">
            {activeNavItem.step} / 05
          </span>
        </div>

        {/* Top Utility Strip (Genuine Case Study, Freshness & Measured Service Status — No Duplicate CTAs) */}
        <header
          data-shell-topbar="true"
          aria-label="Workspace telemetry and provenance status"
          className="border-b border-border bg-surface/85 px-md py-2.5 md:px-lg desktop:px-xl"
        >
          <div className="mx-auto flex w-full max-w-[1600px] flex-wrap items-center justify-between gap-xs">
            <div className="flex flex-wrap items-center gap-x-md gap-y-xs">
              <span
                title={activeFixtureLabel ?? "Zanskar · Synthetic Ops"}
                className="font-mono text-technical font-medium text-ink"
              >
                {activeFixtureLabel
                  ? "WP03 Fixture Pair"
                  : "Zanskar · Synthetic Ops"}
              </span>
              <span
                aria-hidden="true"
                className="hidden h-3.5 w-px bg-border sm:inline-block"
              />
              <span className="inline-flex items-center gap-1.5 font-mono text-technical text-muted">
                <CloudSnow aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                <span>{weatherFreshnessText}</span>
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-xs">
              <span
                className={`inline-flex items-center gap-1.5 rounded-xs border px-xs py-0.5 font-mono text-technical font-medium tabular-nums ${statusPill.classes}`}
              >
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 rounded-full bg-current"
                />
                <span>{statusPill.text}</span>
              </span>
            </div>
          </div>
        </header>

        {/* Workspace Inner Container */}
        <div className="mx-auto flex w-full max-w-[1600px] flex-1 flex-col gap-md px-md py-md md:px-lg md:py-lg desktop:px-xl">
          {/* Development-Only Mock Fixture Strip (Compiled out in production builds) */}
          {actions.isMockMode && !import.meta.env.PROD && (
            <section
              aria-label="Development mock fixture controls"
              className="flex flex-wrap items-center justify-between gap-sm rounded-md border border-dashed border-border-strong bg-surface-soft px-md py-sm text-caption text-body"
            >
              <div className="flex flex-wrap items-center gap-xs">
                <span className="rounded-xs bg-ink px-xs py-0.5 font-mono text-technical font-medium text-action">
                  Dev Mock Mode
                </span>
                <span>
                  Static WP03 fixtures require exact paired requests for
                  verified plan/CSV export; unmatched drafts lock export
                  honestly.
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-xs">
                <label
                  htmlFor="dev-mock-preset"
                  className="font-ui text-caption font-medium text-ink"
                >
                  Fixture
                </label>
                <select
                  id="dev-mock-preset"
                  value={actions.mockPreset}
                  onChange={(e) =>
                    void actions.changeMockPreset(e.target.value as MockPreset)
                  }
                  className="min-h-[36px] rounded-sm border border-border-strong bg-surface px-sm py-1 font-mono text-technical text-ink"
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
                    className="wv-transition min-h-[36px] whitespace-nowrap rounded-sm border border-border-strong bg-surface px-sm py-1 font-ui text-caption font-medium text-ink hover:bg-action-soft"
                  >
                    Load paired draft
                  </button>
                )}
                {activeFixtureLabel !== null && (
                  <button
                    type="button"
                    onClick={() => void actions.reloadSeedAndWeather()}
                    className="wv-transition min-h-[36px] whitespace-nowrap rounded-sm border border-border-strong bg-surface px-sm py-1 font-ui text-caption font-medium text-ink hover:bg-surface-soft"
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
                activeTab !== "optimize" && activeTab !== "compare" ? (
                  <button
                    type="button"
                    disabled={pendingAction === "optimizing"}
                    onClick={() => {
                      actions.setActiveTab("optimize");
                      void actions.runOptimize();
                    }}
                    className="wv-transition inline-flex min-h-[38px] items-center rounded-md border border-ink/20 bg-action px-md py-1.5 font-ui text-ui font-semibold text-on-action hover:bg-action-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-on-disabled"
                  >
                    Re-Run Solver →
                  </button>
                ) : undefined
              }
            >
              Original solved snapshot ({activeResult?.run_id}) is frozen as
              historical context; active Compare and CSV export are locked until
              you re-run optimization.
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
                    className="wv-transition inline-flex min-h-[38px] items-center rounded-md border border-error bg-error px-md py-1.5 font-ui text-ui text-on-rail hover:opacity-95"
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
                      <code className="font-mono text-technical">{d.path}</code>
                      : {d.reason}
                    </li>
                  ))}
                </ul>
              )}
              {errorRequestId && (
                <p className="mt-1 font-mono text-technical text-ink/80">
                  Request ID: {errorRequestId}
                </p>
              )}
            </AlertBanner>
          )}

          {/* Primary Route Stage */}
          <main className="flex flex-1 flex-col gap-lg">{children}</main>
        </div>

        {/* Permanent Provenance & Attribution Footer */}
        <footer className="mt-auto border-t border-border bg-surface-soft px-md py-md md:px-lg desktop:px-xl">
          <div className="mx-auto flex w-full max-w-[1600px] flex-wrap items-center justify-between gap-sm text-caption text-muted">
            <span>
              <strong className="font-semibold text-ink">Provenance:</strong>{" "}
              Population (Census 2011 ORGI) · Geography (© OpenStreetMap ODbL
              1.0) · Elevation (Mapzen / AWS Open Data) · Weather (Open-Meteo
              CC-BY 4.0) · Operational defaults (Synthetic unless edited)
            </span>
            <span className="font-mono text-technical text-body">
              Advisory planning only · Weather never predicts closures ·{" "}
              {activeResult?.run_id ?? "DRAFT-0.1"}
            </span>
          </div>
        </footer>
      </div>
    </div>
  );
}
