/**
 * Runtime configuration for WinterVault frontend (WP10).
 *
 * Security & honesty invariants:
 * - Production builds ALWAYS force mock mode off (import.meta.env.PROD === true).
 * - Never silently substitute mock responses when the live API fails.
 */

export const MAX_REQUEST_BODY_BYTES = 128 * 1024; // 128 KiB (API_CONTRACT.md)
export const CLIENT_TIMEOUT_MS = 29_000; // 28-30s client timeout aligned to API GW 29s
export const MAX_TRANSIENT_RETRIES = 2; // At most 2 retries for transient GET/transport errors
export const RETRY_BACKOFF_MS = [500, 1500] as const;

export function isProductionBuild(): boolean {
  return Boolean(import.meta.env.PROD);
}

export function isMockApiEnabled(): boolean {
  // Hard compile-time + runtime guard: production builds never enable mock mode.
  if (isProductionBuild()) {
    return false;
  }
  const viteBuildFlag =
    typeof __WINTERVAULT_DEV_MOCK_ALLOWED__ !== "undefined"
      ? __WINTERVAULT_DEV_MOCK_ALLOWED__
      : false;
  return viteBuildFlag || import.meta.env.VITE_USE_MOCK_API === "true";
}

export function getApiBaseUrl(): string {
  const raw = (import.meta.env.VITE_API_BASE_URL ?? "").trim();
  return raw.replace(/\/+$/, "");
}
