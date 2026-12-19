import * as Sentry from "@sentry/tanstackstart-react";
import { sentryDataCollection, tracesSampleRate } from "./sentry-options.ts";
import { createRouter } from "@tanstack/react-router";
import { editionPrefix } from "./reader/edition.ts";
import { readerHref, readerPath } from "./reader/paths.ts";
import { routeTree } from "./routeTree.gen";

export function getRouter() {
  const prefix = editionPrefix();
  const router = createRouter({
    routeTree,
    // Keep one route tree and one set of links for both editions.
    rewrite: prefix
      ? {
          input: ({ url }) => {
            url.pathname = readerPath(url.pathname);
            return url;
          },
          output: ({ url }) => {
            url.pathname = readerHref(prefix, url.pathname);
            return url;
          },
        }
      : undefined,
    scrollRestoration: ({ location }) => /^\/(?:reader|settings)\/?$/.test(location.pathname),
    getScrollRestorationKey: location => (/^\/reader\/?$/.test(location.pathname) ? location.href : location.state.__TSR_key || location.href),
    defaultOnCatch: (error, info) => {
      Sentry.captureException(error, { contexts: { react: { componentStack: info.componentStack } } });
    },
  });
  if (!router.isServer && !Sentry.isInitialized() && import.meta.env.VITE_SENTRY_DSN) {
    Sentry.init({
      dsn: import.meta.env.VITE_SENTRY_DSN,
      tunnel: true,
      environment: import.meta.env.MODE,
      integrations: [Sentry.tanstackRouterBrowserTracingIntegration(router)],
      tracesSampleRate: import.meta.env.DEV ? 1 : tracesSampleRate(import.meta.env.VITE_SENTRY_TRACES_SAMPLE_RATE),
      tracePropagationTargets: [/^\/(?!\/)/],
      dataCollection: sentryDataCollection,
    });
  }
  return router;
}

declare module "@tanstack/react-router" {
  interface HistoryState {
    fromReaderSettings?: boolean;
    readerListPage?: number;
    readerListCategory?: import("./reader/data.ts").ReadCategory;
  }

  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}
