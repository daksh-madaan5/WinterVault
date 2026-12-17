/// <reference types="vite/client" />

declare const __WINTERVAULT_DEV_MOCK_ALLOWED__: boolean;

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string;
  readonly VITE_USE_MOCK_API?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
