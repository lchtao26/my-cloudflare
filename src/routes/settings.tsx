import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useLocation } from "@tanstack/react-router";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { editionPrefix } from "../reader/edition.ts";
import { E_READER_PREFIX, loginHref } from "../reader/paths.ts";
import { LoadingStatus } from "../reader/loading.tsx";
import { CategoryList } from "../reader/category-list.tsx";
import { readPage } from "../reader/data.ts";
import { ReaderIcon } from "../reader/icons.tsx";
import { listQuery, readerSearch, readSessionQuery } from "../reader/queries.ts";
import { copyText } from "../reader/clipboard.ts";
import { publicCollections } from "../reader/public-collections.ts";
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
  const kindle = Boolean(editionPrefix());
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
          <span className="settings-detail">{latest?.quote || "浏览文章摘录"}</span>
          <ReaderIcon name="next" size={15} />
        </Link>
      </section>
      <PublicInterfaces />
      <a className="settings-edition" href={kindle ? "/reader" : E_READER_PREFIX}>
        <span className="settings-label">
          {kindle ? "切换到标准版" : "切换到 Kindle 版"}
          <span className="settings-detail">{kindle ? "使用系统选字，外观跟随系统" : "长按段落摘录，固定白底黑字"}</span>
        </span>
        <ReaderIcon name="next" size={16} />
      </a>
    </>
  );
}

function PublicInterfaces() {
  const [status, setStatus] = useState<{ path: string; ok: boolean }>();
  useEffect(() => {
    if (!status) return;
    const timer = window.setTimeout(() => setStatus(undefined), 2200);
    return () => window.clearTimeout(timer);
  }, [status]);
  return (
    <section className="settings-api" aria-labelledby="public-api-heading">
      <h2 id="public-api-heading">公开接口</h2>
      <ul>
        {publicCollections.map(({ label, path, scope }) => {
          const feedback = status?.path === path ? status : undefined;
          return (
            <li key={path}>
              <a href={path} target="_blank" rel="noopener noreferrer" aria-label={label + "公开 JSON" + (scope === "wordbook" ? "，含上下文" : "")} title={scope === "wordbook" ? "打开生词与上下文" : "打开" + label}>
                {label}
                <code>{path}</code>
              </a>
              <button
                type="button"
                className="settings-copy"
                aria-label={"复制" + label + "接口地址"}
                title="复制完整地址"
                onClick={async () => {
                  const ok = await copyText(new URL(path, window.location.origin).href);
                  setStatus({ path, ok });
                }}
              >
                <span aria-live="polite">{feedback ? (feedback.ok ? "已复制" : "重试") : ""}</span>
                <ReaderIcon name={feedback?.ok ? "check" : "copy"} size={18} />
              </button>
            </li>
          );
        })}
      </ul>
    </section>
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
        <a href={loginHref(prefix, prefix + "/settings")} className="settings-button settings-primary settings-login">
          登录
        </a>
      )}
    </form>
  );
}
