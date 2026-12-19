import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, redirect, useLocation } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { editionPrefix } from "../reader/edition.ts";
import { loginHref } from "../reader/paths.ts";
import { CategoryList } from "../reader/category-list.tsx";
import { READ_CATEGORIES, readCategory, type ReadCategory } from "../reader/data.ts";
import { readerSearch, readSessionQuery, validateReaderSearch } from "../reader/queries.ts";
import { ReaderIcon } from "../reader/icons.tsx";
import { hasReaderSearchRestoration, ReaderSearchDialog, SearchIcon } from "../reader/search-dialog.tsx";

export const Route = createFileRoute("/reader")({
  ssr: false,
  validateSearch: validateReaderSearch,
  beforeLoad: ({ search }) => {
    if (search.tab === "highlights") throw redirect({ to: "/settings", search: { view: "highlights", page: search.page }, replace: true });
  },
  component: ReadingList,
});

function ReadingList() {
  const { tab, page = 1 } = Route.useSearch();
  const category = readCategory(tab);
  const entryKey = useLocation({ select: location => location.state.__TSR_key });
  const next = useLocation({ select: location => location.publicHref });
  const { data: session } = useQuery(readSessionQuery());

  return (
    <>
      <header className="read-bar">
        <h1>{category === "all" ? "全部文章" : READ_CATEGORIES.find(item => item.id === category)?.label}</h1>
        <div className="account-actions">
          {session?.authenticated === false && <a href={loginHref(editionPrefix(), next)}>登录</a>}
          <Link to="/settings" aria-label="账户" title="账户设置" state={{ readerListPage: page, readerListCategory: category }}>
            <ReaderIcon name="user" size={23} />
          </Link>
        </div>
      </header>
      <div className="list-dock">
        <nav className="categories" aria-label="阅读分类">
          {READ_CATEGORIES.map(item => (
            <Link
              key={item.id}
              to="/reader"
              search={readerSearch(item.id)}
              activeOptions={{ exact: true }}
              aria-current={item.id === category ? "page" : undefined}
              onClick={event => {
                if (item.id !== category || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                event.preventDefault();
                window.scrollTo(0, 0);
              }}
            >
              <ReaderIcon name={item.id} size={20} />
              {item.label}
            </Link>
          ))}
          <span className="category-lens" aria-hidden="true" />
        </nav>
        <ListSearch key={entryKey} entryKey={entryKey} category={category} page={page} />
      </div>
      <CategoryList key={category} category={category} page={page} />
    </>
  );
}

function ListSearch({ category, page, entryKey }: { entryKey: string | undefined; category: ReadCategory; page: number }) {
  const [searchOpen, setSearchOpen] = useState(() => hasReaderSearchRestoration(entryKey));
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (event.key !== "/" || event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey || document.querySelector("dialog[open]")) return;
      if (event.target instanceof HTMLElement && (event.target.isContentEditable || event.target.closest("input,textarea,select"))) return;
      event.preventDefault();
      trigger.current?.click();
    }
    document.addEventListener("keydown", shortcut);
    return () => document.removeEventListener("keydown", shortcut);
  }, []);
  return (
    <>
      <button type="button" ref={trigger} className="search-trigger" aria-label="搜索文章" aria-keyshortcuts="/" title="搜索 (/)" aria-haspopup="dialog" onClick={() => setSearchOpen(true)}>
        <SearchIcon />
      </button>
      {searchOpen && (
        <ReaderSearchDialog
          entryKey={entryKey}
          category={category}
          listPage={page}
          dismiss={() => {
            setSearchOpen(false);
            trigger.current?.focus({ preventScroll: true });
          }}
        />
      )}
    </>
  );
}
