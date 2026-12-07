import { useInfiniteQuery, type InfiniteData } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import type { ReadCategory, ReaderItem, ReaderSearchResult } from "./data.ts";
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

export function ReaderSearchDialog({ category, listPage, dismiss }: { category: ReadCategory; listPage: number; dismiss: () => void }) {
  const [draft, setDraft] = useState("");
  const [submitted, setSubmitted] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const query = useInfiniteQuery<ReaderSearchResult, Error, InfiniteData<ReaderSearchResult, string | undefined>, readonly unknown[], string | undefined>({
    queryKey: ["reader", "search", submitted],
    initialPageParam: undefined,
    queryFn: ({ pageParam, signal }) => searchArticles(submitted, pageParam, signal),
    getNextPageParam: lastPage => (lastPage.hasMore && lastPage.nextCursor ? lastPage.nextCursor : undefined),
    enabled: submitted.length > 0,
    staleTime: 60_000,
  });

  const items: ReaderItem[] = [];
  const seen = new Set<string>();
  for (const page of query.data?.pages ?? []) {
    for (const item of page.items) {
      if (seen.has(item.code)) continue;
      seen.add(item.code);
      items.push(item);
    }
  }

  function submitSearch() {
    const trimmed = draft.trim();
    if (!trimmed) {
      setSubmitted("");
      inputRef.current?.focus();
      return;
    }
    if (trimmed === submitted) {
      void query.refetch();
      return;
    }
    setSubmitted(trimmed);
  }

  const returnSearch = { page: listPage === 1 ? undefined : listPage };
  const searching = submitted.length > 0 && query.isPending;

  function closeDialog(target: HTMLElement) {
    const dialog = target.closest("dialog");
    if (dialog?.open) dialog.close();
    else dismiss();
  }

  return (
    <ReaderDialog id="search-dialog" label="搜索文章" dismiss={dismiss}>
      <search className="search-bar">
        <form
          className="search-form"
          onSubmit={event => {
            event.preventDefault();
            submitSearch();
          }}
        >
          <label htmlFor="reader-search-input" className="visually-hidden">
            搜索全局文章
          </label>
          <input
            ref={inputRef}
            id="reader-search-input"
            name="q"
            type="search"
            enterKeyHint="search"
            autoComplete="off"
            placeholder="搜索标题、作者或正文"
            value={draft}
            onChange={event => setDraft(event.currentTarget.value)}
            onKeyDown={event => {
              if (event.key === "Enter" && (event.nativeEvent.isComposing || event.keyCode === 229)) {
                event.preventDefault();
              }
            }}
          />
          <button type="submit">搜索</button>
          <button type="button" onClick={event => closeDialog(event.currentTarget)}>
            关闭
          </button>
        </form>
      </search>
      <div className="search-body" aria-busy={query.isFetching}>
        {!submitted && <p className="search-state">输入关键词搜索全部文章。</p>}
        {searching && <p className="search-state">正在搜索…</p>}
        {submitted && query.isError && items.length === 0 && (
          <div className="search-state" role="alert">
            <p>{query.error.message || "搜索失败，请稍后重试。"}</p>
            <button type="button" className="btn" onClick={() => void query.refetch()}>
              重试
            </button>
          </div>
        )}
        {submitted && !searching && !query.isError && items.length === 0 && (
          <p className="search-state" role="status">
            未找到与「{submitted}」相关的文章。
          </p>
        )}
        {items.length > 0 && (
          <>
            <p className="search-summary" role="status">
              找到 {items.length}
              {query.hasNextPage ? "+" : ""} 篇文章
            </p>
            <ul className="search-results" role="list">
              {items.map(item => (
                <li key={item.code} lang={item.titleLang}>
                  <Link className="item-link" to="/r/$code" params={{ code: item.code }} search={returnSearch} state={{ readerListPage: listPage, readerListCategory: category }} data-code={item.code}>
                    {item.title}
                    {(item.source || item.author) && (
                      <p className="meta" lang="zh-CN">
                        {item.source && <span className="source">{item.source}</span>}
                        {item.source && item.author && " · "}
                        {item.author}
                      </p>
                    )}
                  </Link>
                </li>
              ))}
            </ul>
            {query.hasNextPage && (
              <div className="search-more" aria-live="polite" aria-busy={query.isFetchingNextPage}>
                {query.isFetchingNextPage ? (
                  <p className="search-state">加载中…</p>
                ) : query.isFetchNextPageError ? (
                  <button type="button" className="btn" onClick={() => void query.fetchNextPage()}>
                    加载失败，重试
                  </button>
                ) : (
                  <button type="button" className="btn" onClick={() => void query.fetchNextPage()}>
                    加载更多
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </ReaderDialog>
  );
}
