import { useInfiniteQuery, type InfiniteData } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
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

export function ReaderSearchDialog({ category, listPage, dismiss }: { category: ReadCategory; listPage: number; dismiss: () => void }) {
  const [draft, setDraft] = useState("");
  const search = useArticleSearch("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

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
            search.submit(draft);
            if (!draft.trim()) inputRef.current?.focus();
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
            placeholder="关键词"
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
      <SearchResults search={search} category={category} listPage={listPage} />
    </ReaderDialog>
  );
}

export function useArticleSearch(initial: string) {
  const [submitted, setSubmitted] = useState(initial);
  const query = useInfiniteQuery<ReaderSearchResult, Error, InfiniteData<ReaderSearchResult, string | undefined>, readonly unknown[], string | undefined>({
    queryKey: ["reader", "search", submitted],
    initialPageParam: undefined,
    queryFn: ({ pageParam, signal }) => searchArticles(submitted, pageParam, signal),
    getNextPageParam: lastPage => (lastPage.hasMore && lastPage.nextCursor ? lastPage.nextCursor : undefined),
    enabled: submitted.length > 0,
    staleTime: 60_000,
  });

  function submit(value: string) {
    const next = value.trim();
    if (next && next === submitted) {
      void query.refetch();
    } else {
      setSubmitted(next);
    }
  }

  return { query, submitted, submit };
}

type SearchResultProps = {
  search: ReturnType<typeof useArticleSearch>;
  category: ReadCategory;
  listPage: number;
  related?: { currentCode: string; keyword: string; select: () => void };
};

export function SearchResults({ search: { query, submitted }, category, listPage, related }: SearchResultProps) {
  const items = new Map<string, ReaderItem>();
  for (const page of query.data?.pages ?? []) {
    for (const item of page.items) {
      if (related && related.currentCode === item.code && related.keyword === submitted) continue;
      items.set(item.code, item);
    }
  }

  return (
    <div className="search-body" aria-busy={query.isFetching}>
      {!submitted && <p className="search-state">{related ? "输入关键词后按回车搜索。" : "可搜标题、作者或正文"}</p>}
      {submitted && query.isLoading && (
        <p className="search-state" role="status">
          正在搜索…
        </p>
      )}
      {submitted && query.isSuccess && !query.isPaused && !items.size && !query.hasNextPage && (
        <p className="search-state" role="status">
          {related ? "未找到相关文章。" : `未找到与「${submitted}」相关的文章。`}
        </p>
      )}
      {items.size > 0 && (
        <>
          {!related && (
            <p className="search-summary" role="status">
              找到 {items.size}
              {query.hasNextPage ? "+" : ""} 篇文章
            </p>
          )}
          <ul className="search-results" role="list">
            {[...items.values()].map(item => (
              <li key={item.code} lang={item.titleLang}>
                {item.code === related?.currentCode ? (
                  <div aria-current="page">
                    {item.title}
                    <p className="meta" lang="zh-CN">
                      正在阅读
                    </p>
                  </div>
                ) : (
                  <Link className="item-link" to="/r/$code" params={{ code: item.code }} search={{ page: listPage === 1 ? undefined : listPage }} state={{ readerListPage: listPage, readerListCategory: category }} data-code={item.code} onClick={related?.select}>
                    {item.title}
                    <ArticleByline item={item} />
                  </Link>
                )}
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
              <p className="search-state">加载中…</p>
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
