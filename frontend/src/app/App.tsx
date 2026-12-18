import { Suspense, lazy } from "react";
import type { WinterVaultApiClient } from "@/services/apiClient";
import { WorkspaceProvider, useWorkspace } from "@/app/state/WorkspaceContext";
import { AppShell } from "@/app/layout/AppShell";
import { OverviewView } from "@/app/views/OverviewView";
import { ScenarioBuilderView } from "@/app/views/ScenarioBuilderView";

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

function RouteLoadingFallback() {
  return (
    <section
      aria-busy="true"
      aria-label="Loading workspace view"
      className="flex min-h-[420px] flex-1 flex-col gap-gutter-md rounded-canvas bg-light-surface-container-lowest p-gutter-lg shadow-sm"
    >
      <div className="h-8 w-64 animate-pulse rounded-full bg-light-surface-container-low" />
      <div className="grid flex-1 grid-cols-1 gap-gutter-md lg:grid-cols-12">
        <div className="min-h-[300px] animate-pulse rounded-panel bg-light-surface-container-low lg:col-span-7" />
        <div className="min-h-[300px] animate-pulse rounded-panel bg-light-surface-container-low lg:col-span-5" />
      </div>
    </section>
  );
}

function WorkspaceRouter() {
  const { state } = useWorkspace();

  switch (state.activeTab) {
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

export interface AppProps {
  apiClient?: WinterVaultApiClient;
}

export function App({ apiClient }: AppProps = {}) {
  return (
    <WorkspaceProvider apiClient={apiClient}>
      <AppShell>
        <Suspense fallback={<RouteLoadingFallback />}>
          <WorkspaceRouter />
        </Suspense>
      </AppShell>
    </WorkspaceProvider>
  );
}

export default App;
