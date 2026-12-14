import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { ClientOnly, createRootRoute, HeadContent, Outlet, Scripts, useLocation } from "@tanstack/react-router";
import { createIsomorphicFn } from "@tanstack/react-start";
import { getRequestHeader } from "@tanstack/react-start/server";
import { useState, type ReactNode } from "react";
import { readAiProvider, rememberAiProvider, type ReaderAiProvider } from "../reader/ai-provider.ts";
import { readCategory, readPage } from "../reader/data.ts";
import { ReaderDialog } from "../reader/dialog.tsx";
import { isKindleBrowser } from "../reader/kindle.ts";
import { KINDLE_BOOT_SCRIPT } from "../reader/kindle-boot.ts";
import { readSessionQuery } from "../reader/queries.ts";
import { ReaderSearchDialog, SearchIcon } from "../reader/search-dialog.tsx";
import { EINK_STYLE } from "../reader/style.ts";

const readUserAgent = createIsomorphicFn()
  .server(() => getRequestHeader("user-agent") ?? "")
  .client(() => navigator.userAgent);

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { name: "color-scheme", content: isKindleBrowser(readUserAgent()) ? "light" : "light dark" },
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
    <main>
      <p role="alert">页面出错了，请重试。</p>
      <p>
        <button type="button" className="other-link" onClick={reset}>
          重试
        </button>
      </p>
      <p>
        <a href="/reader">返回列表</a>
      </p>
    </main>
  ),
  notFoundComponent: () => (
    <main>
      <p>未找到页面。</p>
    </main>
  ),
});

function ReaderApp() {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
      }),
  );
  return (
    <QueryClientProvider client={client}>
      <Outlet />
      <ClientOnly>
        <ReadBar />
      </ClientOnly>
    </QueryClientProvider>
  );
}

function ReadBar() {
  const pathname = useLocation({ select: location => location.pathname });
  const search = useLocation({ select: location => location.searchStr });
  const active = /^\/reader\/?$/.test(pathname);
  const { data: session } = useQuery({ ...readSessionQuery(), enabled: active });
  if (!active) return null;
  return <ReadBarHeader pathname={pathname} search={search} authenticated={session?.authenticated ?? null} openaiAvailable={session?.openaiAvailable ?? false} />;
}

function ReadBarHeader({ pathname, search, authenticated, openaiAvailable }: { pathname: string; search: string; authenticated: boolean | null; openaiAvailable: boolean }) {
  const [panel, setPanel] = useState<"search" | "account" | null>(null);
  const params = new URLSearchParams(search);
  const category = readCategory(params.get("tab") ?? params.get("category"));
  const listPage = readPage(params.get("page"));
  const next = pathname + search;
  return (
    <>
      <header className="read-bar">
        <div className="read-bar-side">
          <button type="button" className="read-bar-icon" aria-label="搜索" onClick={() => setPanel("search")}>
            <SearchIcon />
          </button>
        </div>
        <p className="read-bar-title">Reader</p>
        <div className="read-bar-side">
          {authenticated === false && <a href={`/auth?next=${encodeURIComponent(next)}`}>登录</a>}
          {authenticated && (
            <button type="button" aria-haspopup="dialog" onClick={() => setPanel("account")}>
              账户
            </button>
          )}
        </div>
      </header>
      {panel === "search" && <ReaderSearchDialog category={category} listPage={listPage} dismiss={() => setPanel(null)} />}
      {panel === "account" && authenticated && <AccountDialog openaiAvailable={openaiAvailable} dismiss={() => setPanel(null)} />}
    </>
  );
}

function AccountDialog({ openaiAvailable, dismiss }: { openaiAvailable: boolean; dismiss: () => void }) {
  const [provider, setProvider] = useState(readAiProvider);

  function choose(next: ReaderAiProvider) {
    rememberAiProvider(next);
    setProvider(next);
  }

  return (
    <ReaderDialog id="account-dialog" label="账户" dismiss={dismiss}>
      <div className="account-heading">
        <h2>账户设置</h2>
        <button type="button" onClick={event => event.currentTarget.closest("dialog")?.close()}>
          完成
        </button>
      </div>
      <fieldset className="account-ai">
        <legend>AI 服务（解释与学习）</legend>
        <label>
          <input type="radio" name="provider" value="ai302" checked={provider === "ai302"} onChange={() => choose("ai302")} />
          302.AI（国内）
        </label>
        <label>
          <input type="radio" name="provider" value="openai" checked={provider === "openai"} disabled={!openaiAvailable} aria-describedby={openaiAvailable ? undefined : "account-openai-status"} onChange={() => choose("openai")} />
          OpenAI 官方
        </label>
        {!openaiAvailable && (
          <p id="account-openai-status" className="account-ai-status">
            OpenAI 官方暂不可用。
          </p>
        )}
      </fieldset>
      <form className="account-session" method="post" action="/logout">
        <span>此设备已登录</span>
        <button type="submit">退出登录</button>
      </form>
    </ReaderDialog>
  );
}

function ReaderDocument({ children }: { children: ReactNode }) {
  const kindle = isKindleBrowser(readUserAgent());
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
