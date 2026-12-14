import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useLocation } from "@tanstack/react-router";
import { useLayoutEffect, useRef, useState } from "react";
import { readAiProvider, rememberAiProvider, type ReaderAiProvider } from "../reader/ai-provider.ts";
import { SparkIcon } from "../reader/icons.tsx";
import { LoadingStatus } from "../reader/loading.tsx";
import { readerSearch, readSessionQuery } from "../reader/queries.ts";

export const Route = createFileRoute("/settings")({
  ssr: false,
  head: () => ({ meta: [{ title: "账户设置 · Reader" }] }),
  component: AccountSettings,
});

function AccountSettings() {
  const { readerListCategory, readerListPage } = useLocation({ select: location => location.state });
  const session = useQuery(readSessionQuery());
  const title = useRef<HTMLHeadingElement>(null);

  useLayoutEffect(() => {
    if (title.current) title.current.focus({ preventScroll: true });
  }, []);

  return (
    <main className="reader-surface settings-page">
      <header className="settings-header">
        <Link
          to="/reader"
          search={readerSearch(readerListCategory, readerListPage)}
          replace
          className="settings-back"
          onClick={event => {
            if (readerListPage == null || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            window.history.back();
          }}
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m10 3-5 5 5 5" />
          </svg>
          首页
        </Link>
        <h1 ref={title} tabIndex={-1}>
          账户设置
        </h1>
      </header>
      {session.isPending ? (
        <LoadingStatus />
      ) : session.isError ? (
        <p className="settings-status" role="alert">
          无法确认登录状态。{" "}
          <button type="button" className="settings-button" onClick={() => void session.refetch()}>
            重试
          </button>
        </p>
      ) : session.data.authenticated ? (
        <>
          <ProviderSettings openaiAvailable={session.data.openaiAvailable} />
          <SessionSettings />
        </>
      ) : (
        <p className="settings-status">
          此设备尚未登录。{" "}
          <a href="/auth?next=%2Fsettings" className="settings-button">
            登录
          </a>
        </p>
      )}
    </main>
  );
}

function ProviderSettings({ openaiAvailable }: { openaiAvailable: boolean }) {
  const [provider, setProvider] = useState(readAiProvider);

  function choose(next: ReaderAiProvider) {
    rememberAiProvider(next);
    setProvider(next);
  }

  return (
    <section className="settings-section" aria-labelledby="settings-provider">
      <h2 id="settings-provider">
        <SparkIcon />
        AI 服务
      </h2>
      <div role="radiogroup" aria-labelledby="settings-provider">
        <label className="settings-option">
          <input type="radio" name="provider" value="ai302" checked={provider === "ai302"} onChange={() => choose("ai302")} />
          <span>302.AI</span>
        </label>
        <label className="settings-option" data-unavailable={openaiAvailable ? undefined : ""}>
          <input type="radio" name="provider" value="openai" checked={provider === "openai"} disabled={!openaiAvailable} aria-describedby={openaiAvailable ? undefined : "settings-provider-unavailable"} onChange={() => choose("openai")} />
          <span>OpenAI</span>
        </label>
      </div>
      {!openaiAvailable && <p id="settings-provider-unavailable">OpenAI 暂不可用。{provider === "openai" && "可改选 302.AI。"}</p>}
    </section>
  );
}

function SessionSettings() {
  const [confirming, setConfirming] = useState(false);
  const cancel = useRef<HTMLButtonElement>(null);

  return (
    <section className="settings-section" aria-labelledby="settings-session">
      <h2 id="settings-session">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="8" r="3.5" />
          <path d="M5 20v-1.5a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4V20" />
        </svg>
        登录状态
      </h2>
      <form
        className="settings-session"
        method="post"
        action="/logout"
        data-confirming={confirming ? "" : undefined}
        onKeyDown={event => {
          if (!confirming || event.key !== "Escape") return;
          event.preventDefault();
          setConfirming(false);
          if (cancel.current) cancel.current.focus();
        }}
      >
        <p role="status">{confirming ? "确定在此设备上退出登录吗？" : "此设备已登录"}</p>
        <div className="settings-session-actions">
          {confirming && (
            <button type="submit" className="settings-button">
              确认退出
            </button>
          )}
          <button
            type="button"
            ref={cancel}
            className={confirming ? "settings-button settings-cancel" : "settings-button"}
            onClick={event => {
              event.currentTarget.focus();
              setConfirming(!confirming);
            }}
          >
            {confirming ? "取消" : "退出登录"}
          </button>
        </div>
      </form>
    </section>
  );
}
