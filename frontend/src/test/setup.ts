import "@testing-library/jest-dom/vitest";
import { configure } from "@testing-library/react";

// Allow lazy-loaded analytical chunks (Recharts/MapLibre) to resolve cleanly under cold jsdom transforms
configure({ asyncUtilTimeout: 5000 });

// Recharts ResponsiveContainer relies on ResizeObserver, which jsdom omits by default.
if (typeof window !== "undefined" && typeof window.ResizeObserver === "undefined") {
  window.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

// MapLibre GL initializes a worker Blob URL at module load; jsdom omits URL.createObjectURL.
if (typeof window !== "undefined" && typeof window.URL !== "undefined") {
  if (typeof window.URL.createObjectURL !== "function") {
    window.URL.createObjectURL = () => "blob:wintervault-test-worker";
  }
  if (typeof window.URL.revokeObjectURL !== "function") {
    window.URL.revokeObjectURL = () => {};
  }
}
