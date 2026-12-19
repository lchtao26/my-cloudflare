import { useInfiniteQuery, type InfiniteData } from "@tanstack/react-query";
import { Spinner } from "./loading.tsx";
import { Link } from "@tanstack/react-router";
import { useLayoutEffect, useRef, useState, type ChangeEvent, type CompositionEvent, type FormEvent, type KeyboardEvent } from "react";
import { readerByline, type ReadCategory, type ReaderItem, type ReaderSearchResult } from "./data.ts";
import { ReaderDialog } from "./dialog.tsx";
import { searchArticles } from "./queries.ts";

export function SearchIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="m21 21-4.34-4.34" />
      <circle cx="11" cy="11" r="8" />
    </svg>
  );
}

export function ArticleByline({ item }: { item: ReaderItem }) {
  const { source, author } = readerByline(item);
  if (!source && !author) return null;
  return (
    <p className="meta" lang="zh-CN">
      {source && <span className="source">{source}</span>}
      {source && author && " · "}
      {author}
    </p>
  );
}

type SearchData = InfiniteData<ReaderSearchResult, string | undefined>;
type SearchRestoration = {
  entryKey: string;
  draft: string;
  submitted: string;
  code: string;
  scrollTop: number;
  data: SearchData;
  dataUpdatedAt: number;
};

// Keep the last search-result visit in memory against its existing list history entry.
let savedSearch: SearchRestoration | undefined;

export function hasReaderSearchRestoration(entryKey: string | undefined) {
  return entryKey !== undefined && savedSearch?.entryKey === entryKey;
}

export function ReaderSearchDialog({ category, listPage, entryKey, dismiss }: { category: ReadCategory; listPage: number; entryKey?: string; dismiss: () => void }) {
  const [restoration] = useState(() => (hasReaderSearchRestoration(entryKey) ? savedSearch : undefined));
  const search = useArticleSearch("", restoration);
  const { inputRef, resultsRef } = search;

  useLayoutEffect(() => {
    if (!restoration) {
      inputRef.current?.focus({ preventScroll: true });
      return;
    }
    const results = resultsRef.current;
    if (!results) return;
    const link = Array.from(results.querySelectorAll<HTMLAnchorElement>("a[data-code]")).find(node => node.dataset.code === restoration.code);
    (link || results).focus({ preventScroll: true });
    results.scrollTop = restoration.scrollTop;
  }, [restoration, resultsRef, inputRef]);

  function select(code: string) {
    if (!entryKey || !search.query.data || !resultsRef.current) return;
    savedSearch = {
      entryKey,
      draft: search.input.value,
      submitted: search.submitted,
      code,
      scrollTop: resultsRef.current.scrollTop,
      data: search.query.data,
      dataUpdatedAt: search.query.dataUpdatedAt,
    };
  }

  return (
    <ReaderDialog
      id="search-dialog"
      label="搜索文章"
      dismissOutside={false}
      dismiss={() => {
        if (hasReaderSearchRestoration(entryKey)) savedSearch = undefined;
        dismiss();
      }}
    >
      <SearchResults search={search} category={category} listPage={listPage} select={select} />
      <SearchBar search={search} />
    </ReaderDialog>
  );
}

export function SearchBar({ search, related = false }: { search: ReturnType<typeof useArticleSearch>; related?: boolean }) {
  return (
    <div className="search-bar">
      {search.submitted && search.input.value.trim() !== search.submitted && (
        <p className="search-draft" role="status">
          当前结果来自「{search.submitted}」
        </p>
      )}
      <div className="search-bar-row">
        <form className="search-form" role="search" onSubmit={search.submit}>
          <button type="submit">搜索</button>
          <input ref={search.inputRef} id={related ? "related-keyword" : "reader-search-input"} aria-label={related ? "相关文章关键词" : "搜索全局文章"} name="q" type="search" enterKeyHint="search" autoComplete="off" placeholder={related ? "搜索相关文章" : "搜索文章"} {...search.input} />
          {search.input.value && (
            <button
              type="button"
              className="search-clear"
              aria-label="清除搜索词"
              onClick={() => {
                search.clear();
                search.inputRef.current?.focus({ preventScroll: true });
              }}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true" focusable="false">
                <path d="m6 6 12 12M18 6 6 18" />
              </svg>
            </button>
          )}
        </form>
        <button type="button" className="search-cancel" aria-label={related ? "关闭" : "取消搜索"} onClick={event => event.currentTarget.closest("dialog")?.close()}>
          {related ? "关闭" : "取消"}
        </button>
      </div>
    </div>
  );
}

export function useArticleSearch(initial: string, restoration?: SearchRestoration) {
  const inputRef = useRef<HTMLInputElement>(null);

  useLayoutEffect(() => {
    const dialog = inputRef.current?.closest("dialog");
    if (!dialog) return;
    const viewport = window.visualViewport;
    const resize = () => {
      const height = viewport?.height ?? window.innerHeight;
      dialog.style.setProperty("--search-viewport-top", `${viewport?.offsetTop ?? 0}px`);
      dialog.style.setProperty("--search-viewport-height", `${height}px`);
    };
    resize();
    window.addEventListener("resize", resize);
    viewport?.addEventListener("resize", resize);
    viewport?.addEventListener("scroll", resize);
    return () => {
      window.removeEventListener("resize", resize);
      viewport?.removeEventListener("resize", resize);
      viewport?.removeEventListener("scroll", resize);
    };
  }, []);
  const [draft, setDraft] = useState(restoration?.draft ?? initial);
  const [submitted, setSubmitted] = useState(restoration?.submitted ?? initial);
  const composing = useRef(false);
  const resultsRef = useRef<HTMLDivElement>(null);
  const restoredQuery = restoration?.submitted === submitted ? restoration : undefined;
  const query = useInfiniteQuery<ReaderSearchResult, Error, SearchData, readonly unknown[], string | undefined>({
    queryKey: ["reader", "search", submitted],
    initialPageParam: undefined,
    initialData: restoredQuery?.data,
    initialDataUpdatedAt: restoredQuery?.dataUpdatedAt,
    queryFn: ({ pageParam, signal }) => searchArticles(submitted, pageParam, signal),
    getNextPageParam: lastPage => (lastPage.hasMore && lastPage.nextCursor ? lastPage.nextCursor : undefined),
    enabled: submitted.length > 0,
    staleTime: 60_000,
  });

  function resetScroll() {
    if (resultsRef.current) resultsRef.current.scrollTop = 0;
  }

  function updateDraft(value: string) {
    setDraft(value);
    if (!composing.current && !value.trim() && submitted) {
      resetScroll();
      setSubmitted("");
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (composing.current) return;
    const next = draft.trim();
    if (!next) {
      event.currentTarget.querySelector("input")?.focus();
      return;
    }
    resetScroll();
    if (next === submitted) {
      void query.refetch();
    } else {
      setSubmitted(next);
    }
    resultsRef.current?.focus({ preventScroll: true });
  }

  const input = {
    value: draft,
    onChange(event: ChangeEvent<HTMLInputElement>) {
      updateDraft(event.currentTarget.value);
    },
    onCompositionStart() {
      composing.current = true;
    },
    onCompositionEnd(event: CompositionEvent<HTMLInputElement>) {
      composing.current = false;
      updateDraft(event.currentTarget.value);
    },
    onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
      if (event.key === "Enter" && (composing.current || event.nativeEvent.isComposing || event.keyCode === 229)) event.preventDefault();
    },
  };

  function clear() {
    composing.current = false;
    updateDraft("");
  }

  return { input, inputRef, query, resultsRef, submitted, submit, clear };
}

type SearchResultProps = {
  search: ReturnType<typeof useArticleSearch>;
  category: ReadCategory;
  listPage: number;
  select: (code: string) => void;
  currentCode?: string;
};

export function SearchResults({ search: { input, query, resultsRef, submitted }, category, listPage, select, currentCode }: SearchResultProps) {
  const items = new Map<string, ReaderSearchResult["items"][number]>();
  for (const page of query.data?.pages ?? []) {
    for (const item of page.items) {
      if (item.code === currentCode) continue;
      items.set(item.code, item);
    }
  }

  return (
    <div className="search-body" ref={resultsRef} role="region" aria-label="搜索结果" tabIndex={-1} aria-busy={query.isFetching}>
      {!submitted && <p className="search-state">{currentCode || input.value.trim() ? "按回车或点「搜索」" : "可搜标题、作者或正文"}</p>}
      {submitted && query.isLoading && (
        <p className="search-state" role="status">
          <Spinner label="正在搜索…" />
        </p>
      )}
      {submitted && query.isSuccess && !query.isPaused && !items.size && !query.hasNextPage && (
        <p className="search-state" role="status">
          {currentCode ? "未找到其他相关文章。" : `未找到与「${submitted}」相关的文章。`}
        </p>
      )}
      {items.size > 0 && (
        <>
          {!currentCode && (
            <span className="visually-hidden" role="status">
              找到 {items.size}
              {query.hasNextPage ? "+" : ""} 篇文章
            </span>
          )}
          <ul className="search-results" role="list">
            {[...items.values()].map(item => (
              <li key={item.code} lang={item.titleLang}>
                <Link
                  className="item-link"
                  to="/r/$code"
                  params={{ code: item.code }}
                  search={{ page: listPage === 1 ? undefined : listPage }}
                  state={{ readerListPage: listPage, readerListCategory: category }}
                  data-code={item.code}
                  onClick={event => {
                    if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) select(item.code);
                  }}
                >
                  <span className="item-title">{item.title}</span>
                  {item.snippet && <span className="search-snippet">{item.snippet}</span>}
                  <ArticleByline item={item} />
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
      {submitted && (query.isPaused || (query.isError && !query.isFetchNextPageError)) ? (
        <div className={items.size ? "search-more" : "search-state"} role="alert">
          <span>{query.isPaused ? "当前离线，联网后自动重试。" : query.error?.message || "搜索失败，请稍后重试。"}</span>
          <button type="button" className="btn" onClick={() => void query.refetch({ cancelRefetch: false })}>
            重试
          </button>
        </div>
      ) : (
        query.hasNextPage && (
          <div className="search-more" aria-live="polite" aria-busy={query.isFetchingNextPage}>
            {query.isFetchingNextPage ? (
              <p className="search-state">
                <Spinner label="加载中…" />
              </p>
            ) : (
              <button type="button" className="btn" onClick={() => void query.fetchNextPage()}>
                {query.isFetchNextPageError ? "加载失败，重试" : "加载更多"}
              </button>
            )}
          </div>
        )
      )}
    </div>
  );
}
