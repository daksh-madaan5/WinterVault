import { beforeEach, describe, expect, it } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { App } from "@/app/App";
import { WinterVaultApiClient } from "@/services/apiClient";
import { setMockPreset } from "@/services/mockFixtures";

function renderMockApp() {
  const client = new WinterVaultApiClient({ useMock: true });
  return render(<App apiClient={client} />);
}

function clickPrimaryNav(label: RegExp) {
  const buttons = screen.getAllByRole("button", { name: label });
  fireEvent.click(buttons[0]);
}

describe("WP08 Scenario Builder, navigation, provenance, and weather verification", () => {
  beforeEach(() => {
    setMockPreset("rep_with_operator");
  });

  it("navigates across all five approved routes and persists edited draft assumptions", async () => {
    renderMockApp();

    // Wait for Zanskar seed to load on Overview
    expect(await screen.findByText(/42,000 kg/i)).toBeInTheDocument();

    // Switch to Scenario Builder
    clickPrimaryNav(/^Scenario Builder$/i);

    const stockInput = await screen.findByLabelText(/Warehouse Stock \(kg\)/i);
    fireEvent.change(stockInput, { target: { value: "45000" } });

    // Navigate back to Overview -> edited warehouse stock persists
    clickPrimaryNav(/^Overview$/i);
    expect(await screen.findByText(/45,000 kg/i)).toBeInTheDocument();

    // Verify Optimize, Compare, Supply Plan routes render cleanly with approved C6 headings + subtitles
    clickPrimaryNav(/^Optimize$/i);
    expect(
      await screen.findByRole("heading", { level: 1, name: /^OPTIMIZE$/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: /Review Planning Assumptions Before Solving/i,
      })
    ).toBeInTheDocument();

    clickPrimaryNav(/^Compare$/i);
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: /^STRATEGY COMPARISON$/i,
      })
    ).toBeInTheDocument();

    clickPrimaryNav(/^Supply Plan$/i);
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: /^ADVISORY SUPPLY PLAN$/i,
      })
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Verified community deliveries, aggregate corridor flows/i)
    ).toBeInTheDocument();
  });

  it("supports adding and removing scenarios and flags unbalanced weights without silent normalization", async () => {
    renderMockApp();
    await screen.findByText(/42,000 kg/i);

    clickPrimaryNav(/^Scenario Builder$/i);

    // Initial Zanskar seed has 3 scenarios summing to 100.0%
    expect(
      await screen.findByText(/Weight Sum: 100\.0% \(Valid\)/i)
    ).toBeInTheDocument();

    // Add a 4th scenario -> adds 0.10 weight -> sum becomes 110.0% (never auto-normalized)
    fireEvent.click(screen.getByRole("button", { name: /Add Scenario/i }));
    expect(
      await screen.findByText(/Weight Sum: 110\.0% \(Must equal 100%\)/i)
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Weights are never normalized silently/i)
    ).toBeInTheDocument();

    // Remove the newly added custom scenario -> returns to valid 100.0%
    const removeBtn = screen.getByRole("button", {
      name: /Remove scenario Custom Scenario 4/i,
    });
    fireEvent.click(removeBtn);
    expect(
      await screen.findByText(/Weight Sum: 100\.0% \(Valid\)/i)
    ).toBeInTheDocument();

    // Reset button restores seed cleanly
    fireEvent.click(screen.getByRole("button", { name: /Reset to seed/i }));
    expect(
      screen.getByText(/Weight Sum: 100\.0% \(Valid\)/i)
    ).toBeInTheDocument();
  });

  it("edits community operational fields with ADR 011 mixed provenance and enforces stock <= storage validation", async () => {
    renderMockApp();
    await screen.findByText(/42,000 kg/i);

    clickPrimaryNav(/^Scenario Builder$/i);

    fireEvent.click(
      await screen.findByRole("tab", { name: /Communities \(5\)/i })
    );

    const demandInput = screen.getByLabelText(/Daily demand for Karsha/i);
    fireEvent.change(demandInput, { target: { value: "610" } });

    // ADR 011 mixed provenance preserves untouched synthetic defaults while marking edited field
    expect(
      await screen.findByText(
        /Mixed provenance: operator-edited daily_demand_kg; preserved synthetic defaults for current_stock_kg, storage_capacity_kg/i
      )
    ).toBeInTheDocument();

    // Exceeding storage capacity surfaces immediate field & draft validation error
    const stockInput = screen.getByLabelText(/Current stock for Karsha/i);
    fireEvent.change(stockInput, { target: { value: "99999" } });
    expect(
      await screen.findByText(/Current stock \(99,999 kg\) exceeds storage capacity/i)
    ).toBeInTheDocument();
    expect(screen.getByText(/Needs Fix/i)).toBeInTheDocument();
  });

  it("edits road pre-dispatch availability, individual capacities, and contextual post-dispatch closures", async () => {
    renderMockApp();
    await screen.findByText(/42,000 kg/i);

    clickPrimaryNav(/^Scenario Builder$/i);

    // Open disclosure and toggle contextual post-dispatch road closure on first scenario
    const summaries = await screen.findAllByText(
      /Post-dispatch context closures/i
    );
    const firstDetails = summaries[0].closest("details");
    if (firstDetails) firstDetails.open = true;

    const postClosureToggle = await screen.findByRole("button", {
      name: /Toggle post-dispatch closure RD_PADUM_SANI in Moderate early-winter isolation/i,
    });
    expect(postClosureToggle).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(postClosureToggle);
    expect(postClosureToggle).toHaveAttribute("aria-pressed", "true");

    // Switch to Roads tab and verify parallel badge, capacity edit, and pre-dispatch toggle
    fireEvent.click(screen.getByRole("tab", { name: /Roads \(9\)/i }));
    expect(screen.getAllByText(/^Parallel$/i).length).toBeGreaterThanOrEqual(2);

    const capInput = screen.getByLabelText(
      /Dispatch capacity for RD_RINAM_ZANGLA_PRIMARY/i
    );
    fireEvent.change(capInput, { target: { value: "7500" } });

    expect(
      await screen.findByText(
        /Mixed provenance: operator-edited dispatch_capacity_kg; preserved synthetic defaults for dispatch_open/i
      )
    ).toBeInTheDocument();

    const toggleRoadBtn = screen.getByRole("button", {
      name: /Toggle pre-dispatch availability for RD_RINAM_ZANGLA_PRIMARY/i,
    });
    expect(toggleRoadBtn).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(toggleRoadBtn);
    expect(toggleRoadBtn).toHaveAttribute("aria-pressed", "false");
  });

  it("supports manual operator allocation editing, baseline attachment, and weather unavailable states", async () => {
    setMockPreset("weather_unavailable");
    renderMockApp();

    await screen.findByText(/42,000 kg/i);

    // Verify weather unavailable state on Overview weather tab
    fireEvent.click(screen.getByRole("tab", { name: /^Weather$/i }));
    expect(
      await screen.findByRole("heading", { name: /Forecast unavailable/i })
    ).toBeInTheDocument();
    expect(screen.getByText(/^Unavailable$/i)).toBeInTheDocument();

    // Switch to Scenario Builder and test manual operator allocation sandbox
    clickPrimaryNav(/^Scenario Builder$/i);

    const zanglaAlloc = await screen.findByLabelText(
      /Operator allocation kg for Zangla/i
    );
    fireEvent.change(zanglaAlloc, { target: { value: "6000" } });

    const attachBtn = screen.getByRole("button", {
      name: /Attach as Baseline/i,
    });
    fireEvent.click(attachBtn);
    expect(
      await screen.findByText(/^Attached \(Unverified\)$/i)
    ).toBeInTheDocument();

    const clearBtn = screen.getByRole("button", { name: /Clear Baseline/i });
    fireEvent.click(clearBtn);
    await waitFor(() => {
      expect(
        screen.queryByText(/^Attached \(Unverified\)$/i)
      ).not.toBeInTheDocument();
    });
  });
});
