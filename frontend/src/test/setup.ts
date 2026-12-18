import "@testing-library/jest-dom/vitest";

// MapLibre GL initializes a worker Blob URL at module load; jsdom omits URL.createObjectURL.
if (typeof window !== "undefined" && typeof window.URL !== "undefined") {
  if (typeof window.URL.createObjectURL !== "function") {
    window.URL.createObjectURL = () => "blob:wintervault-test-worker";
  }
  if (typeof window.URL.revokeObjectURL !== "function") {
    window.URL.revokeObjectURL = () => {};
  }
}
