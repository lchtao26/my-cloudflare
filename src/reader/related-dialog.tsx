import { useInfiniteQuery, type InfiniteData } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useLayoutEffect, useRef, useState } from "react";
import type { ReadCategory, ReaderItem, ReaderSearchResult } from "./data.ts";
import { ReaderDialog } from "./dialog.tsx";
import { searchArticles } from "./queries.ts";

export function RelatedDialog({ keyword, category, listPage, dismiss, select }: { keyword: string; category: ReadCategory; listPage: number; dismiss: () => void; select: () => void }) {
  const [draft, setDraft] = useState(keyword);
  const [submitted, setSubmitted] = useState(keyword);
  const inputRef = useRef<HTMLInputElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const query = useInfiniteQuery<ReaderSearchResult, Error, InfiniteData<ReaderSearchResult, string | undefined>, readonly unknown[], string | undefined>({
    queryKey: ["reader", "search", submitted],
    initialPageParam: undefined,
    queryFn: ({ pageParam, signal }) => searchArticles(submitted, pageParam, signal),
    getNextPageParam: lastPage => (lastPage.hasMore && lastPage.nextCursor ? lastPage.nextCursor : undefined),
    enabled: Boolean(submitted),
    staleTime: 60_000,
  });
  const items = new Map<string, ReaderItem>();
  for (const page of query.data?.pages ?? []) for (const item of page.items) items.set(item.code, item);

  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    // showModal follows this effect and, here, focuses the keyword field even when 关闭 has autofocus.
    input.tabIndex = -1;
    queueMicrotask(() => {
      input.tabIndex = 0;
      if (document.activeElement === input) closeRef.current?.focus();
    });
  }, []);

  function updateDraft(value: string) {
    setDraft(value);
    if (!value.trim()) setSubmitted("");
  }

  function commitSearch() {
    const next = draft.trim();
    if (!next) {
      setSubmitted("");
      return;
    }
    if (next === submitted) {
      void query.refetch();
      return;
    }
    setSubmitted(next);
  }

  return (
    <ReaderDialog id="search-dialog" label="相关文章" dismiss={dismiss}>
      <div className="search-bar related-header">
        <form
          onSubmit={event => {
            event.preventDefault();
            commitSearch();
          }}
        >
          <label className="visually-hidden" htmlFor="related-keyword">
            相关文章关键词
          </label>
          <input
            ref={inputRef}
            id="related-keyword"
            name="q"
            type="text"
            enterKeyHint="search"
            autoComplete="off"
            placeholder="相关文章"
            value={draft}
            onChange={event => updateDraft(event.currentTarget.value)}
            onKeyDown={event => {
              if (event.key === "Enter" && (event.nativeEvent.isComposing || event.keyCode === 229)) event.preventDefault();
            }}
          />
        </form>
        <button ref={closeRef} type="button" className="btn" onClick={dismiss}>
          关闭
        </button>
      </div>
      <div className="search-body" aria-busy={query.isFetching}>
        {!submitted && <p className="search-state">输入关键词后按回车搜索。</p>}
        {submitted && query.isPending && (
          <p className="search-state" role="status">
            正在搜索…
          </p>
        )}
        {submitted && query.isError && !items.size && (
          <div className="search-state" role="alert">
            <p>{query.error.message || "搜索失败，请稍后重试。"}</p>
            <button type="button" className="btn" onClick={() => void query.refetch()}>
              重试
            </button>
          </div>
        )}
        {submitted && !query.isPending && !query.isError && !items.size && (
          <p className="search-state" role="status">
            未找到相关文章。
          </p>
        )}
        {items.size > 0 && (
          <>
            <ul className="search-results" role="list">
              {[...items.values()].map(item => (
                <li key={item.code} lang={item.titleLang}>
                  <Link className="item-link" to="/r/$code" params={{ code: item.code }} search={{ page: listPage === 1 ? undefined : listPage }} state={{ readerListPage: listPage, readerListCategory: category }} data-code={item.code} onClick={select}>
                    {item.title}
                    {(item.source || item.author) && (
                      <p className="meta" lang="zh-CN">
                        {[item.source, item.author].filter(Boolean).join(" · ")}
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
                ) : (
                  <button type="button" className="btn" onClick={() => void query.fetchNextPage()}>
                    {query.isFetchNextPageError ? "加载失败，重试" : "加载更多"}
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
