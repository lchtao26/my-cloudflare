import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRootRoute, HeadContent, Outlet, Scripts } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import { editionPrefix } from "../reader/edition.ts";
import { KINDLE_BOOT_SCRIPT } from "../reader/kindle-boot.ts";
import { readerHref } from "../reader/paths.ts";
import { EINK_STYLE } from "../reader/style.ts";

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { name: "color-scheme", content: editionPrefix() ? "light" : "light dark" },
      { name: "application-name", content: "Reader" },
      { name: "apple-mobile-web-app-title", content: "Reader" },
      { title: "Reader" },
    ],
    links: [
      { rel: "icon", type: "image/png", sizes: "32x32", href: "/favicon.png" },
      { rel: "apple-touch-icon", sizes: "180x180", href: "/apple-touch-icon.png" },
      { rel: "manifest", href: "/manifest.webmanifest" },
    ],
  }),
  component: ReaderApp,
  shellComponent: ReaderDocument,
  errorComponent: ({ reset }) => (
    <main className="reader-error">
      <p role="alert">页面出错了，请重试。</p>
      <button type="button" className="btn" onClick={reset}>
        重试
      </button>
      <a className="btn" href={readerHref(editionPrefix())}>
        返回列表
      </a>
    </main>
  ),
  notFoundComponent: () => (
    <main className="reader-error">
      <p>未找到页面。</p>
      <a className="btn" href={readerHref(editionPrefix())}>
        返回列表
      </a>
    </main>
  ),
});

function ReaderApp() {
  // Silk 80 lacks :focus-visible. Track input before dialogs move or restore focus.
  useEffect(() => {
    const root = document.documentElement;
    // A restored document can still hold personal data from before logout.
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) window.location.reload();
    };
    window.addEventListener("pageshow", restore);
    const pointer = (event: PointerEvent | TouchEvent) => root.setAttribute("data-reader-pointer", "pointerType" in event ? event.pointerType : "touch");
    const keyboard = () => root.removeAttribute("data-reader-pointer");
    document.addEventListener("pointerdown", pointer, true);
    document.addEventListener("touchstart", pointer, true);
    document.addEventListener("keydown", keyboard, true);
    return () => {
      window.removeEventListener("pageshow", restore);
      document.removeEventListener("pointerdown", pointer, true);
      document.removeEventListener("touchstart", pointer, true);
      document.removeEventListener("keydown", keyboard, true);
      keyboard();
    };
  }, []);

  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
      }),
  );
  return (
    <QueryClientProvider client={client}>
      <Outlet />
    </QueryClientProvider>
  );
}

function ReaderDocument({ children }: { children: ReactNode }) {
  const kindle = editionPrefix();
  return (
    <html lang="zh-CN" className={kindle ? "kindle-scribe" : undefined}>
      <head>
        <HeadContent />
        <style>{EINK_STYLE}</style>
      </head>
      <body>
        {children}
        <noscript>
          <p>
            启用 JavaScript 可使用完整阅读功能。也可订阅 <a href="/read.xml">阅读节选 RSS</a>。
          </p>
        </noscript>
        <script dangerouslySetInnerHTML={{ __html: KINDLE_BOOT_SCRIPT }} />
        <Scripts />
      </body>
    </html>
  );
}
