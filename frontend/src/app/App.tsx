import { Component, Suspense, lazy, type ReactNode } from "react";
import type { WinterVaultApiClient } from "@/services/apiClient";
import { WorkspaceProvider, useWorkspace } from "@/app/state/WorkspaceContext";
import type { WorkspaceTab } from "@/app/state/workspaceTypes";
import { AppShell } from "@/app/layout/AppShell";
import { OverviewView } from "@/app/views/OverviewView";
import { ScenarioBuilderView } from "@/app/views/ScenarioBuilderView";

const ROUTE_TITLES: Record<WorkspaceTab, string> = {
  overview: "Overview",
  scenarios: "Scenario Builder",
  optimize: "Optimize",
  compare: "Compare",
  plan: "Supply Plan",
};

interface RouteErrorBoundaryProps {
  routeTab: WorkspaceTab;
  children: ReactNode;
}

interface RouteErrorBoundaryState {
  hasError: boolean;
}

class RouteErrorBoundary extends Component<
  RouteErrorBoundaryProps,
  RouteErrorBoundaryState
> {
  state: RouteErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): RouteErrorBoundaryState {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <section
          role="alert"
          data-route-error={this.props.routeTab}
          className="flex flex-col items-start gap-gutter-md rounded-canvas bg-light-error-container p-gutter-xl text-light-on-error-container"
        >
          <h1
            id="main-content"
            tabIndex={-1}
            className="font-display text-headline-lg"
          >
            Unable to load {ROUTE_TITLES[this.props.routeTab]} view
          </h1>
          <p className="max-w-[65ch] font-body text-body-md">
            This view&apos;s module bundle could not be loaded (for example,
            after a dev-server restart or transient network interruption).
            Switch to another tab or reload the workspace to recover cleanly.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="wv-transition inline-flex min-h-[40px] items-center rounded-full bg-light-error px-gutter-lg py-2 font-label text-label-md text-white hover:opacity-95"
          >
            Reload Workspace
          </button>
        </section>
      );
    }
    return this.props.children;
  }
}

// Route-level lazy loading keeps Recharts and analytical views out of the
// initial Overview entry bundle while WorkspaceProvider preserves all state.
const OptimizeView = lazy(() =>
  import("@/app/views/OptimizeView").then((m) => ({
    default: m.OptimizeView,
  }))
);
const CompareView = lazy(() =>
  import("@/app/views/CompareView").then((m) => ({
    default: m.CompareView,
  }))
);
const SupplyPlanView = lazy(() =>
  import("@/app/views/SupplyPlanView").then((m) => ({
    default: m.SupplyPlanView,
  }))
);

function RouteLoadingFallback({ activeTab }: { activeTab: WorkspaceTab }) {
  return (
    <section
      aria-busy="true"
      aria-label={`Loading ${ROUTE_TITLES[activeTab]} view`}
      data-route-loading={activeTab}
      className="flex min-h-[420px] flex-1 flex-col gap-gutter-md rounded-canvas bg-light-surface-container-lowest p-gutter-lg shadow-sm"
    >
      <div className="flex items-center gap-gutter-sm">
        <span className="font-label text-label-md text-light-on-surface-variant">
          Loading {ROUTE_TITLES[activeTab]}…
        </span>
      </div>
      <div className="grid flex-1 grid-cols-1 gap-gutter-md lg:grid-cols-12">
        <div className="min-h-[300px] animate-pulse rounded-panel bg-light-surface-container-low lg:col-span-7" />
        <div className="min-h-[300px] animate-pulse rounded-panel bg-light-surface-container-low lg:col-span-5" />
      </div>
    </section>
  );
}

function WorkspaceRouter({ activeTab }: { activeTab: WorkspaceTab }) {
  switch (activeTab) {
    case "overview":
      return <OverviewView />;
    case "scenarios":
      return <ScenarioBuilderView />;
    case "optimize":
      return <OptimizeView />;
    case "compare":
      return <CompareView />;
    case "plan":
      return <SupplyPlanView />;
  }
}

/**
 * Keying both RouteErrorBoundary and Suspense by `state.activeTab` guarantees:
 * 1. Switching tabs immediately unmounts the previous tab's DOM instead of
 *    retaining prior content inside a shared Suspense boundary.
 * 2. A failed lazy chunk import on one route never traps other routes in the
 *    error boundary.
 * 3. WorkspaceProvider remains outside so all scenario inputs and results persist.
 */
function RoutedWorkspace() {
  const { state } = useWorkspace();

  return (
    <RouteErrorBoundary key={state.activeTab} routeTab={state.activeTab}>
      <Suspense
        key={state.activeTab}
        fallback={<RouteLoadingFallback activeTab={state.activeTab} />}
      >
        <WorkspaceRouter activeTab={state.activeTab} />
      </Suspense>
    </RouteErrorBoundary>
  );
}

export interface AppProps {
  apiClient?: WinterVaultApiClient;
}

export function App({ apiClient }: AppProps = {}) {
  return (
    <WorkspaceProvider apiClient={apiClient}>
      <AppShell>
        <RoutedWorkspace />
      </AppShell>
    </WorkspaceProvider>
  );
}

export default App;
