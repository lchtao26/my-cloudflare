import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { createFileRoute, Link, useLocation } from "@tanstack/react-router";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { READ_CATEGORIES, readCategory, type ReadCategory, type ReaderHighlight, type ReaderList } from "../reader/data.ts";
import { ReaderDialog } from "../reader/dialog.tsx";
import { PinForm } from "../reader/pin-dialog.tsx";
import { articleQuery, listKey, listQuery, performAction, ReaderError, readerSearch, readSessionQuery, reconcileArticleOnError, removeHighlightFromListCaches, revalidateReader, validateReaderSearch } from "../reader/queries.ts";
import { LoadingStatus } from "../reader/loading.tsx";
import { usePullToRefresh } from "../reader/pull-to-refresh.ts";
import { useReaderScroll } from "../reader/reading.ts";
import { ArticleByline, ReaderSearchDialog, SearchIcon } from "../reader/search-dialog.tsx";

export const Route = createFileRoute("/reader")({
  ssr: false,
  validateSearch: validateReaderSearch,
  component: ReadingList,
});

function ReadingList() {
  const { tab, page = 1 } = Route.useSearch();
  const category = readCategory(tab);
  return (
    <>
      <ReadBar category={category} page={page} />
      <CategoryList key={category} category={category} page={page} />
    </>
  );
}

function ReadBar({ category, page }: { category: ReadCategory; page: number }) {
  const [searchOpen, setSearchOpen] = useState(false);
  const next = useLocation({ select: location => location.pathname + location.searchStr });
  const { data: session } = useQuery(readSessionQuery());
  const authenticated = session?.authenticated;

  return (
    <>
      <header className="read-bar">
        <div className="read-bar-side">
          <button type="button" className="read-bar-icon" aria-label="搜索" onClick={() => setSearchOpen(true)}>
            <SearchIcon />
          </button>
        </div>
        <p className="read-bar-title">Reader</p>
        <div className="read-bar-side">
          {authenticated === false && <a href={`/auth?next=${encodeURIComponent(next)}`}>登录</a>}
          {authenticated && (
            <Link to="/settings" state={{ readerListPage: page, readerListCategory: category }}>
              账户
            </Link>
          )}
        </div>
      </header>
      {searchOpen && <ReaderSearchDialog category={category} listPage={page} dismiss={() => setSearchOpen(false)} />}
    </>
  );
}

function CategoryList({ category, page }: { category: ReadCategory; page: number }) {
  const queryClient = useQueryClient();
  const query = useInfiniteQuery<ReaderList, Error, InfiniteData<ReaderList, number>, readonly unknown[], number>({
    queryKey: ["reader", "infinite", category, page],
    initialPageParam: page,
    queryFn: ({ pageParam }) => queryClient.fetchQuery(listQuery(category, pageParam)),
    getNextPageParam: (lastPage, _pages, lastPageParam) => (lastPage.hasMore ? lastPageParam + 1 : undefined),
    staleTime: category === "highlights" || category === "favorites" ? 0 : 60_000,
    // Keep loaded pages available for synchronous scroll restoration after reading.
    gcTime: Infinity,
  });
  const pages = query.data?.pages;
  const lastPage = pages?.at(-1);
  const data = lastPage?.kind === "highlights" ? { ...lastPage, items: pages!.flatMap(result => (result.kind === "highlights" ? result.items : [])) } : lastPage;
  const currentPage = query.data?.pageParams.at(-1) ?? page;
  const reload = useCallback(async () => {
    revalidateReader(category);
    await queryClient.invalidateQueries({ queryKey: listKey(category), refetchType: "none" });
    const result = await query.refetch();
    if (result.isError) throw result.error;
  }, [category, queryClient, query.refetch]);
  const { surfaceRef, state, label, error: refreshError, refreshing, refresh } = usePullToRefresh(reload);
  const { gutter, mainRef } = useReaderScroll(undefined, Boolean(data));
  useLayoutEffect(() => {
    document.documentElement.classList.add("reader-list");
    document.body.classList.add("reader-list");
    return () => {
      document.documentElement.classList.remove("reader-list");
      document.body.classList.remove("reader-list");
    };
  }, []);
  const list = useRef<HTMLElement | null>(null);
  const sentinel = useRef<HTMLDivElement | null>(null);
  const prefetched = useRef(new Set<string>());
  const setMain = useCallback(
    (element: HTMLElement | null) => {
      list.current = element;
      return mainRef(element);
    },
    [mainRef],
  );
  useEffect(() => {
    prefetched.current = new Set();
  }, [category, page]);
  useEffect(() => {
    const root = list.current;
    if (!root || !data || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const code = (entry.target as HTMLElement).dataset.code;
        if (!code || prefetched.current.has(code)) continue;
        prefetched.current.add(code);
        observer.unobserve(entry.target);
        const itemPage = Number((entry.target as HTMLElement).dataset.page) || currentPage;
        void queryClient.prefetchQuery(articleQuery(code, false, category, itemPage, "low")).catch(() => {});
      }
    });
    for (const link of root.querySelectorAll<HTMLElement>("a.item-link[data-code]")) observer.observe(link);
    return () => observer.disconnect();
  }, [category, query.data, currentPage, queryClient]);
  useEffect(() => {
    const target = sentinel.current;
    if (!target || !query.hasNextPage || query.isFetching || query.isFetchNextPageError || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      entries => {
        if (entries.some(entry => entry.isIntersecting)) void query.fetchNextPage({ cancelRefetch: false });
      },
      { rootMargin: "200px 0px" },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [query.hasNextPage, query.isFetching, query.isFetchNextPageError, query.fetchNextPage]);
  const [deleteTarget, setDeleteTarget] = useState<ReaderHighlight | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [pinPrompt, setPinPrompt] = useState<ReaderHighlight | null>(null);
  const [pinError, setPinError] = useState<string | undefined>(undefined);
  const deleteMutation = useMutation({
    mutationFn: ({ item, pin }: { item: ReaderHighlight; pin?: string }) => performAction(item.code, { type: "delete", data: { action: "delete", id: item.id } }, pin),
  });

  function openDeleteConfirm(item: ReaderHighlight) {
    if (deleteMutation.isPending) return;
    setDeleteError(null);
    setPinPrompt(null);
    setPinError(undefined);
    setDeleteTarget(item);
  }

  function closeDeleteDialogs() {
    setDeleteTarget(null);
    setDeleteError(null);
    setPinPrompt(null);
    setPinError(undefined);
  }

  function confirmDelete(item: ReaderHighlight, pin?: string) {
    if (deleteMutation.isPending) return;
    setDeleteError(null);
    deleteMutation.mutate(
      { item, pin },
      {
        async onSuccess() {
          setPinPrompt(null);
          setPinError(undefined);
          setDeleteTarget(null);
          setDeleteError(null);
          await removeHighlightFromListCaches(queryClient, item.id, item.code);
        },
        onError(error) {
          reconcileArticleOnError(queryClient, item.code, { type: "delete", data: { action: "delete", id: item.id } }, error);
          if (error instanceof ReaderError && error.requiresPin) {
            setPinPrompt(item);
            setPinError(error.message === "请输入 6 位密码。" ? "" : error.message);
          } else {
            setPinPrompt(null);
            setPinError(undefined);
            setDeleteTarget(item);
            setDeleteError(error instanceof Error && error.message ? error.message : "操作失败，请稍后重试。");
          }
        },
      },
    );
  }

  const search = { page: currentPage === 1 ? undefined : currentPage };

  return (
    <div className="reader-surface reader-list" ref={surfaceRef} data-pull-state={state} {...gutter}>
      <main className="read-list" ref={setMain}>
        <h1 className="visually-hidden">Reader</h1>
        <div className="pull-refresh" role="status">
          <span className="visually-hidden">{label}</span>
          <span className="pull-refresh-dots" aria-hidden="true">
            <span />
            <span />
            <span />
          </span>
        </div>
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
              {item.label}
            </Link>
          ))}
        </nav>
        {query.isPending && <LoadingStatus />}
        <div className="read-list-content">
          {refreshError && (
            <p role="alert">
              刷新失败，请稍后重试。{" "}
              <button type="button" className="other-link" onClick={() => void refresh()}>
                重试
              </button>
            </p>
          )}
          {query.isError && !data && (
            <p role="alert">
              {query.error.message}{" "}
              <button type="button" className="other-link" disabled={refreshing} onClick={() => void refresh()}>
                重试
              </button>
            </p>
          )}
          {data && !data.items.length && <p>{data.kind === "highlights" && !data.available ? "划线数据库未配置" : "暂无条目"}</p>}
          {data?.kind === "articles" && data.items.length > 0 && (
            <ul>
              {data.items.map(item => (
                <li key={item.code} lang={item.titleLang}>
                  <Link className="item-link" to="/r/$code" params={{ code: item.code }} search={search} state={{ readerListPage: page, readerListCategory: category }} data-code={item.code}>
                    {item.title}
                    <ArticleByline item={item} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {data?.kind === "highlights" && data.items.length > 0 && (
            <ul>
              {data.items.map(item => {
                const itemPageIndex = pages?.findIndex(result => result.kind === "highlights" && result.items.some(entry => entry.id === item.id)) ?? -1;
                const itemPage = query.data?.pageParams[itemPageIndex] ?? page;
                const itemSearch = { page: itemPage === 1 ? undefined : itemPage };
                const article = item.article;
                const meta = <p className="meta">{article ? [article.title, article.source, item.located ? "" : "正文已变动，未能定位"].filter(Boolean).join(" · ") : "文章不可用"}</p>;
                return (
                  <li key={item.id}>
                    {article && item.located ? (
                      <Link
                        className="item-link"
                        to="/r/$code"
                        params={{ code: article.code }}
                        search={itemSearch}
                        state={{ readerListPage: page, readerListCategory: category }}
                        hash={`hl-${item.id}`}
                        hashScrollIntoView={{ block: "center", behavior: "instant" }}
                        data-code={article.code}
                        data-page={query.data?.pageParams[itemPageIndex]}
                      >
                        {item.quote}
                        {meta}
                      </Link>
                    ) : (
                      <>
                        {item.quote}
                        {meta}
                        <div className="highlight-orphan-actions">
                          {article && (
                            <>
                              <Link className="other-link" to="/r/$code" params={{ code: item.code }} search={itemSearch} state={{ readerListPage: page, readerListCategory: category }}>
                                打开文章
                              </Link>
                              <Link className="other-link" to="/r/$code" params={{ code: item.code }} search={{ ...itemSearch, relocate: item.id }} state={{ readerListPage: page, readerListCategory: category }}>
                                重新定位
                              </Link>
                            </>
                          )}
                          <button type="button" className="other-link" onClick={() => openDeleteConfirm(item)}>
                            删除
                          </button>
                        </div>
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {data && query.hasNextPage && (
            <div className="list-actions" ref={sentinel} aria-live="polite" aria-busy={query.isFetchingNextPage}>
              {query.isFetchingNextPage ? (
                "加载中"
              ) : query.isFetchNextPageError ? (
                <button className="btn" type="button" onClick={() => void query.fetchNextPage()}>
                  加载失败，重试
                </button>
              ) : typeof IntersectionObserver === "undefined" ? (
                <button className="btn" type="button" onClick={() => void query.fetchNextPage()}>
                  加载更多
                </button>
              ) : null}
            </div>
          )}
        </div>
      </main>
      {deleteTarget && !pinPrompt && (
        <ReaderDialog id="highlight-delete-dialog" label="删除划线" dismiss={closeDeleteDialogs}>
          <p className="highlight-delete-title">删除这条划线？</p>
          <p className="highlight-delete-quote">{deleteTarget.quote}</p>
          {deleteError && <p role="alert">{deleteError}</p>}
          <div className="dialog-actions">
            <button type="button" disabled={deleteMutation.isPending} onClick={closeDeleteDialogs}>
              取消
            </button>
            <button type="button" disabled={deleteMutation.isPending} onClick={() => confirmDelete(deleteTarget)}>
              确认删除
            </button>
          </div>
        </ReaderDialog>
      )}
      {pinPrompt && (
        <ReaderDialog id="favorite-dialog" label="删除验证" dismiss={closeDeleteDialogs}>
          <PinForm pending={deleteMutation.isPending} error={pinError} submit={pin => confirmDelete(pinPrompt, pin)} cancel={closeDeleteDialogs} />
        </ReaderDialog>
      )}
    </div>
  );
}
