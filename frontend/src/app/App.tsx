import type { WinterVaultApiClient } from "@/services/apiClient";
import { WorkspaceProvider, useWorkspace } from "@/app/state/WorkspaceContext";
import { AppShell } from "@/app/layout/AppShell";
import { OverviewView } from "@/app/views/OverviewView";
import { ScenarioBuilderView } from "@/app/views/ScenarioBuilderView";
import { OptimizeView } from "@/app/views/OptimizeView";
import { CompareView } from "@/app/views/CompareView";
import { SupplyPlanView } from "@/app/views/SupplyPlanView";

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
        <WorkspaceRouter />
      </AppShell>
    </WorkspaceProvider>
  );
}

export default App;
