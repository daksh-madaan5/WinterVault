import path from "node:path";
import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, __dirname, "");
  const isProductionBuild = command === "build";
  const allowDevMock =
    !isProductionBuild &&
    (mode === "mock" || env.VITE_USE_MOCK_API === "true");

  return {
    plugins: [react()],
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "src"),
        "@contracts": path.resolve(__dirname, "../contracts"),
        "@datasets": path.resolve(__dirname, "../datasets"),
        ajv: path.resolve(__dirname, "node_modules/ajv"),
        "ajv-formats": path.resolve(__dirname, "node_modules/ajv-formats"),
      },
    },
    define: {
      __WINTERVAULT_DEV_MOCK_ALLOWED__: JSON.stringify(allowDevMock),
    },
    server: {
      port: 5173,
      strictPort: false,
      fs: {
        allow: [path.resolve(__dirname, "..")],
      },
    },
    optimizeDeps: {
      include: ["ajv/dist/2020.js", "ajv-formats", "recharts"],
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes("node_modules/maplibre-gl")) {
              return "vendor-maplibre";
            }
            if (
              id.includes("node_modules/recharts") ||
              id.includes("node_modules/d3-") ||
              id.includes("node_modules/victory-vendor")
            ) {
              return "vendor-recharts";
            }
            if (
              id.includes("node_modules/ajv") ||
              id.includes("node_modules/ajv-formats")
            ) {
              return "vendor-validation";
            }
            if (
              id.includes("node_modules/react/") ||
              id.includes("node_modules/react-dom/") ||
              id.includes("node_modules/scheduler/")
            ) {
              return "vendor-react";
            }
            return undefined;
          },
        },
      },
    },
    test: {
      environment: "jsdom",
      globals: true,
      setupFiles: ["./src/test/setup.ts"],
      include: ["src/**/*.test.{ts,tsx}"],
    },
  };
});
