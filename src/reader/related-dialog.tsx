import { useInfiniteQuery, type InfiniteData } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { ReadCategory, ReaderItem, ReaderSearchResult } from "./data.ts";
import { ReaderDialog } from "./dialog.tsx";
import { readerSearch, searchArticles } from "./queries.ts";

export function RelatedDialog({ keyword, category, listPage, dismiss, select }: { keyword: string; category: ReadCategory; listPage: number; dismiss: () => void; select: () => void }) {
  const query = useInfiniteQuery<ReaderSearchResult, Error, InfiniteData<ReaderSearchResult, string | undefined>, readonly unknown[], string | undefined>({
    queryKey: ["reader", "search", keyword],
    initialPageParam: undefined,
    queryFn: ({ pageParam, signal }) => searchArticles(keyword, pageParam, signal),
    getNextPageParam: lastPage => (lastPage.hasMore && lastPage.nextCursor ? lastPage.nextCursor : undefined),
    enabled: Boolean(keyword),
    staleTime: 60_000,
  });
  const items = new Map<string, ReaderItem>();
  for (const page of query.data?.pages ?? []) for (const item of page.items) items.set(item.code, item);

  return (
    <ReaderDialog id="search-dialog" label="相关文章" dismiss={dismiss}>
      <div className="search-bar related-header">
        <strong>{keyword || "相关文章"}</strong>
        <button type="button" className="btn" onClick={dismiss}>
          关闭
        </button>
      </div>
      <div className="search-body" aria-busy={query.isFetching}>
        {!keyword && <p className="search-state">没有可用于搜索的出处或作者。</p>}
        {keyword && query.isPending && (
          <p className="search-state" role="status">
            正在搜索…
          </p>
        )}
        {keyword && query.isError && !items.size && (
          <div className="search-state" role="alert">
            <p>{query.error.message || "搜索失败，请稍后重试。"}</p>
            <button type="button" className="btn" onClick={() => void query.refetch()}>
              重试
            </button>
          </div>
        )}
        {keyword && !query.isPending && !query.isError && !items.size && (
          <p className="search-state" role="status">
            未找到相关文章。
          </p>
        )}
        {items.size > 0 && (
          <>
            <ul className="search-results" role="list">
              {[...items.values()].map(item => (
                <li key={item.code} lang={item.titleLang}>
                  <Link className="item-link" to="/r/$code" params={{ code: item.code }} search={readerSearch(category, listPage)} state={{ readerListPage: listPage }} data-code={item.code} onClick={select}>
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
