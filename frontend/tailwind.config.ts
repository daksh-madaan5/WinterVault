import type { Config } from "tailwindcss";

export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        display: ['"Plus Jakarta Sans"', "system-ui", "-apple-system", "sans-serif"],
        sans: ['"IBM Plex Sans"', "system-ui", "-apple-system", "sans-serif"],
      },
      colors: {
        rail: {
          bg: "var(--color-rail-bg)",
          surface: "var(--color-rail-surface)",
          border: "var(--color-rail-border)",
          ink: "var(--color-rail-ink)",
          muted: "var(--color-rail-muted)",
        },
        accent: {
          lime: "var(--color-accent-lime)",
          "lime-hover": "var(--color-accent-lime-hover)",
          ink: "var(--color-accent-ink)",
        },
        canvas: "var(--color-canvas)",
        surface: {
          DEFAULT: "var(--color-surface)",
          subtle: "var(--color-surface-subtle)",
        },
        line: {
          DEFAULT: "var(--color-border)",
          strong: "var(--color-border-strong)",
        },
        ink: {
          DEFAULT: "var(--color-ink)",
          secondary: "var(--color-ink-secondary)",
          muted: "var(--color-ink-muted)",
        },
      },
      fontSize: {
        display: ["1.625rem", { lineHeight: "1.2", letterSpacing: "-0.025em" }],
        heading: ["1.0625rem", { lineHeight: "1.35", letterSpacing: "-0.015em" }],
        body: ["0.9375rem", { lineHeight: "1.5" }],
        compact: ["0.8125rem", { lineHeight: "1.4" }],
      },
    },
  },
  plugins: [],
} satisfies Config;
