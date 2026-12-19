import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useLocation } from "@tanstack/react-router";
import { useLayoutEffect, useRef, useState } from "react";
import { readAiProvider, rememberAiProvider, type ReaderAiProvider } from "../reader/ai-provider.ts";
import { LoadingStatus } from "../reader/loading.tsx";
import { CategoryList } from "../reader/category-list.tsx";
import { readPage } from "../reader/data.ts";
import { ReaderIcon } from "../reader/icons.tsx";
import { listQuery, readerSearch, readSessionQuery } from "../reader/queries.ts";
import { WordbookDialog } from "../reader/wordbook-dialog.tsx";

export const Route = createFileRoute("/settings")({
  ssr: false,
  validateSearch: (search: Record<string, unknown>): { view?: "highlights"; page?: number } => {
    const page = readPage(search.page);
    return search.view === "highlights" ? { view: "highlights", page: page === 1 ? undefined : page } : {};
  },
  head: ({ match }) => ({ meta: [{ title: match.search.view === "highlights" ? "划线 · Reader" : "账户设置 · Reader" }] }),
  component: AccountSettings,
});

function AccountSettings() {
  const { view, page = 1 } = Route.useSearch();
  const { readerListCategory, readerListPage, fromReaderSettings } = useLocation({ select: location => location.state });
  const title = useRef<HTMLHeadingElement>(null);
  const [wordbookOpen, setWordbookOpen] = useState(false);
  const inHighlights = view === "highlights";
  useLayoutEffect(() => {
    if (title.current) title.current.focus({ preventScroll: true });
  }, [view]);
  const header = (
    <header className={inHighlights ? "read-bar settings-header" : "settings-header"}>
      <Link
        to={inHighlights ? "/settings" : "/reader"}
        search={inHighlights ? {} : readerSearch(readerListCategory, readerListPage)}
        replace
        className="settings-back"
        aria-label={inHighlights ? "返回设置" : "首页"}
        onClick={event => {
          if (!(inHighlights ? fromReaderSettings : readerListPage != null) || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          window.history.back();
        }}
      >
        <ReaderIcon name="back" />
      </Link>
      <h1 ref={title} tabIndex={-1}>
        {inHighlights ? "划线" : "账户设置"}
      </h1>
    </header>
  );
  if (inHighlights)
    return (
      <>
        {header}
        <CategoryList category="highlights" page={page} />
      </>
    );
  return (
    <>
      <main className="reader-surface settings-page">
        {header}
        <AccountOptions openWordbook={() => setWordbookOpen(true)} />
      </main>
      {wordbookOpen && <WordbookDialog dismiss={() => setWordbookOpen(false)} />}
    </>
  );
}

function AccountOptions({ openWordbook }: { openWordbook: () => void }) {
  const session = useQuery(readSessionQuery());
  const { data } = useQuery(listQuery("highlights", 1));
  const latest = data?.kind === "highlights" ? data.items[0] : undefined;
  return (
    <>
      {session.isPending ? (
        <LoadingStatus offline={session.isPaused} />
      ) : session.isError ? (
        <div className="settings-status">
          <p role="alert">无法确认登录状态。</p>
          <button type="button" className="settings-button" onClick={() => void session.refetch()}>
            重试
          </button>
        </div>
      ) : (
        <SessionSettings signedIn={session.data.authenticated} />
      )}
      <Link to="/settings" search={{ view: "highlights" }} state={{ fromReaderSettings: true }} aria-label="划线" className="settings-row settings-highlights">
        <span className="settings-label">
          划线
          <span className="settings-detail">{latest ? latest.quote : data?.kind === "highlights" && data.available ? "还没有划线" : "浏览文章摘录"}</span>
        </span>
        <ReaderIcon name="next" size={16} />
      </Link>
      <button type="button" className="settings-row settings-section" aria-label="单词本" aria-haspopup="dialog" onClick={openWordbook}>
        <span className="settings-label">
          单词本
          <span className="settings-detail">浏览和搜索公开词条</span>
        </span>
        <ReaderIcon name="next" size={16} />
      </button>
      {session.data?.authenticated && <ProviderSettings openaiAvailable={session.data.openaiAvailable} />}
    </>
  );
}

function ProviderSettings({ openaiAvailable }: { openaiAvailable: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const [provider, setProvider] = useState(readAiProvider);
  const unavailable = provider === "openai" && !openaiAvailable;
  const toggle = useRef<HTMLButtonElement>(null);

  function choose(next: ReaderAiProvider) {
    rememberAiProvider(next);
    setProvider(next);
  }

  return (
    <section
      className="settings-section"
      onKeyDown={event => {
        if (!expanded || event.key !== "Escape") return;
        setExpanded(false);
        toggle.current?.focus();
      }}
    >
      <button ref={toggle} className="settings-row" type="button" aria-label="AI 服务" aria-describedby="provider-value provider-detail" aria-expanded={expanded} aria-controls="provider-options" onClick={() => setExpanded(!expanded)}>
        <span className="settings-label">
          AI 服务
          <span id="provider-detail" className="settings-detail">
            {unavailable && !expanded ? "当前服务暂不可用" : "解释与学习"}
          </span>
        </span>
        <span id="provider-value" className="settings-value">
          {provider === "ai302" ? "302.AI" : "OpenAI"}
          <ReaderIcon name="next" size={14} />
        </span>
      </button>
      <div id="provider-options" hidden={!expanded}>
        <div role="radiogroup" aria-label="AI 服务">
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
      </div>
    </section>
  );
}

function SessionSettings({ signedIn }: { signedIn: boolean }) {
  const [confirming, setConfirming] = useState(false);
  const cancel = useRef<HTMLButtonElement>(null);

  return (
    <form
      className="settings-session"
      method="post"
      action="/logout"
      data-confirming={confirming ? "" : undefined}
      onKeyDown={event => {
        if (!confirming || event.key !== "Escape") return;
        event.preventDefault();
        setConfirming(false);
        cancel.current?.focus();
      }}
    >
      <div className="settings-profile">
        <svg className="settings-avatar" viewBox="0 0 56 56" width="56" height="56" aria-hidden="true">
          <circle cx="28" cy="28" r="28" fill="#e6e6e6" />
          <circle cx="36" cy="17" r="8" fill="#fff" />
          <path d="m0 31 10-9 8 4 8-6 13 8 10-5 7 4v29H0Z" fill="#aaa" />
          <path d="m0 26 11 3 6-1 12 6 18-3 9-3v28H0Z" fill="#686868" />
          <path d="M0 33q14-1 28 7 8-4 28-8v24H0Z" fill="#181818" />
          <path d="M29 39q11-3 21-4-12 3-19 6l-5 1q-6 2-7 7-1 4-8 6h-1q6-3 7-7 1-5 10-7l6-1Z" fill="#f7f7f7" />
        </svg>
        <div className="settings-identity">
          <strong>{signedIn ? "已登录" : "访客"}</strong>
          <span>{signedIn ? "跨设备同步进度" : "登录后可同步进度"}</span>
        </div>
      </div>
      {confirming && <p role="status">确定在此设备上退出登录吗？</p>}
      {signedIn ? (
        <div className="settings-session-actions">
          {confirming && (
            <button type="submit" className="settings-button settings-primary">
              确认退出
            </button>
          )}
          <button
            type="button"
            ref={cancel}
            className="settings-button"
            onClick={event => {
              event.currentTarget.focus();
              setConfirming(!confirming);
            }}
          >
            {confirming ? "取消" : "退出登录"}
          </button>
        </div>
      ) : (
        <a href="/auth?next=%2Fsettings" className="settings-button settings-primary settings-login">
          登录
        </a>
      )}
    </form>
  );
}
