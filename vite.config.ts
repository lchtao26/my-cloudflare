import { cloudflare } from "@cloudflare/vite-plugin";
import { sentryTanstackStart } from "@sentry/tanstackstart-react/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode, command }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const uploadSourceMaps = Boolean(env.SENTRY_AUTH_TOKEN && env.SENTRY_ORG && env.SENTRY_PROJECT);
  return {
    plugins: [
      cloudflare({
        viteEnvironment: { name: "ssr" },
        // With secrets.required, Wrangler only loads .dev.vars entries for declared bindings.
        config: command === "serve" ? config => ({ vars: { ...config.vars, PUBLIC_ORIGIN: env.READER_DEV_ORIGIN || "http://127.0.0.1:8787", OPENAI_API_KEY: "" } }) : undefined,
      }),
      tanstackStart({ spa: { enabled: true, maskPath: "/s/000000" } }),
      react(),
      sentryTanstackStart({
        org: env.SENTRY_ORG,
        project: env.SENTRY_PROJECT?.split(",")
          .map(project => project.trim())
          .filter(Boolean),
        authToken: env.SENTRY_AUTH_TOKEN,
        sentryUrl: env.SENTRY_URL || "https://sentry.io/",
        telemetry: false,
        autoInstrumentMiddleware: false,
        sourcemaps: { disable: !uploadSourceMaps },
      }),
    ],
    environments: {
      client: {
        // Chrome 80 still emits ?. and ??. Chromium 76 rejects those tokens, and Silk 80 on the
        // old Kindle Scribe stays blank after a chrome80 build that desktop Chrome 80 can run.
        build: { target: ["chrome73", "edge79", "firefox67", "safari12.1", "ios12.2"] },
      },
    },
    server: { host: "127.0.0.1", port: 8787, strictPort: true, fs: { deny: ["key[0-9]*"] } },
  };
});
