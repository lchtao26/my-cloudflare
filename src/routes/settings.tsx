import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useLocation } from "@tanstack/react-router";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { editionPrefix } from "../reader/edition.ts";
import { loginHref } from "../reader/paths.ts";
import { LoadingStatus, Spinner } from "../reader/loading.tsx";
import { CategoryList } from "../reader/category-list.tsx";
import { readPage } from "../reader/data.ts";
import { ReaderIcon } from "../reader/icons.tsx";
import { requestJson, ReaderError } from "../reader/request.ts";
import { readerSearch, readSessionQuery } from "../reader/queries.ts";
import { copyText } from "../reader/clipboard.ts";
import { collections } from "../reader/collections.ts";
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
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    const close = () => setExpanded(false);
    const hide = () => {
      if (document.hidden) close();
    };
    window.addEventListener("pagehide", close);
    document.addEventListener("visibilitychange", hide);
    return () => {
      window.removeEventListener("pagehide", close);
      document.removeEventListener("visibilitychange", hide);
    };
  }, []);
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
      {session.isSuccess && session.data.authenticated && (
        <>
          <section className="settings-library" aria-label="阅读记录">
            <button type="button" className="settings-tile" aria-label="生词本" aria-haspopup="dialog" onClick={openWordbook}>
              <ReaderIcon name="reading" size={23} />
              <span className="settings-label">生词本</span>
              <span className="settings-detail">查看生词与原句</span>
              <ReaderIcon name="next" size={15} />
            </button>
            <Link to="/settings" search={{ view: "highlights" }} state={{ fromReaderSettings: true }} aria-label="划线" className="settings-tile settings-highlights">
              <ReaderIcon name="highlight" size={23} />
              <span className="settings-label">划线</span>
              <span className="settings-detail">查看划线与出处</span>
              <ReaderIcon name="next" size={15} />
            </Link>
          </section>
          <section className="settings-api">
            <h2>
              <button type="button" className="settings-disclosure" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
                只读链接
                <ReaderIcon name="next" size={16} />
              </button>
            </h2>
            {expanded && <CollectionLinks />}
          </section>
        </>
      )}
    </>
  );
}

type Links = Record<(typeof collections)[number]["scope"], string>;
type LinkState = { kind: "loading" } | { kind: "error"; expired: boolean } | { kind: "ready"; links: Links };

function CollectionLinks() {
  const [state, setState] = useState<LinkState>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState<{ scope: keyof Links; ok: boolean }>();
  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    setState({ kind: "loading" });
    requestJson<{ links: Links }>("/api/collection-links", { method: "POST", cache: "no-store", redirect: "error", signal })
      .then(({ links }) => {
        if (!signal.aborted) setState({ kind: "ready", links });
      })
      .catch(error => {
        if (!signal.aborted) setState({ kind: "error", expired: error instanceof ReaderError && error.status === 401 });
      });
    return () => controller.abort();
  }, [attempt]);
  useEffect(() => {
    if (!status?.ok) return;
    const timer = window.setTimeout(() => setStatus(undefined), 2200);
    return () => window.clearTimeout(timer);
  }, [status]);
  if (state.kind === "loading")
    return (
      <p className="loading" role="status">
        <Spinner label="正在获取链接…" />
      </p>
    );
  if (state.kind === "error")
    return state.expired ? (
      <a className="settings-button" href={loginHref(editionPrefix(), editionPrefix() + "/settings")}>
        重新登录
      </a>
    ) : (
      <div className="settings-status">
        <p role="alert">只读链接暂不可用。</p>
        <button type="button" className="settings-button" onClick={() => setAttempt(attempt + 1)}>
          重试
        </button>
      </div>
    );
  return (
    <>
      <p>拿到链接的人可以读取对应的全部记录，请妥善保管。</p>
      <ul>
        {collections.map(({ label, scope }) => {
          const feedback = status?.scope === scope ? status : undefined;
          return (
            <li key={scope}>
              <button
                type="button"
                className="settings-copy"
                aria-label={"复制" + label + "接口地址"}
                onClick={async () => {
                  const ok = await copyText(state.links[scope]);
                  setStatus({ scope, ok });
                }}
              >
                <span>{label}</span>
                <span aria-live="polite">{feedback ? (feedback.ok ? "已复制" : "未复制，重试") : "复制链接"}</span>
                <ReaderIcon name={feedback?.ok ? "check" : "copy"} size={17} />
              </button>
              {feedback && !feedback.ok && (
                <label>
                  也可手动复制链接
                  <input readOnly value={state.links[scope]} onFocus={event => event.currentTarget.select()} />
                </label>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}

function SessionSettings({ signedIn }: { signedIn: boolean }) {
  const prefix = editionPrefix();
  const [confirming, setConfirming] = useState(false);
  const cancel = useRef<HTMLButtonElement>(null);

  return (
    <form
      className="settings-session"
      method="post"
      action={prefix + "/logout"}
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
          <span>{signedIn ? "阅读进度跨设备同步" : "登录后可同步进度"}</span>
        </div>
      </div>
      {confirming && <p role="status">确定在此设备上退出登录吗？</p>}
      {signedIn ? (
        <div className="settings-session-actions">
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
          {confirming && (
            <button type="submit" className="settings-button settings-primary">
              确认退出
            </button>
          )}
        </div>
      ) : (
        <a href={loginHref(prefix, prefix + "/settings")} className="settings-button settings-primary settings-login">
          登录
        </a>
      )}
    </form>
  );
}
