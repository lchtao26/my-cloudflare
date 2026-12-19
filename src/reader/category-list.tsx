import { useQuery, useInfiniteQuery, useMutation, useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { type ReadCategory, type ReaderHighlight, type ReaderList } from "./data.ts";
import { loginHref } from "./paths.ts";
import { editionPrefix } from "./edition.ts";
import { ReaderDialog } from "./dialog.tsx";
import { ReaderIcon } from "./icons.tsx";
import { PinForm } from "./pin-dialog.tsx";
import { articleQuery, listQuery, readerSearch, readSessionQuery } from "./queries.ts";
import { listKey, reconcileArticleOnError, removeHighlightFromListCaches, revalidateReader } from "./reader-cache.ts";
import { submitReaderAction } from "./submit-action.ts";
import { ReaderError } from "./request.ts";
import { LoadingStatus, Spinner } from "./loading.tsx";
import { usePullToRefresh } from "./pull-to-refresh.ts";
import { localReadingProgress, useReaderScroll } from "./reading.ts";
import { ArticleByline } from "./search-dialog.tsx";

export function CategoryList({ category, page }: { category: ReadCategory; page: number }) {
  const queryClient = useQueryClient();
  const personal = category === "highlights" || category === "favorites";
  const session = useQuery({ ...readSessionQuery(), enabled: personal });
  const canRead = !personal || (session.isSuccess && session.data.authenticated);
  const [expanded, setExpanded] = useState<string | null>(null);
  const query = useInfiniteQuery<ReaderList, Error, InfiniteData<ReaderList, number>, readonly unknown[], number>({
    enabled: canRead,
    queryKey: ["reader", "infinite", category, page],
    initialPageParam: page,
    queryFn: ({ pageParam }) => queryClient.fetchQuery(listQuery(category, pageParam)),
    getNextPageParam: (lastPage, _pages, lastPageParam) => (lastPage.hasMore ? lastPageParam + 1 : undefined),
    staleTime: category === "highlights" || category === "favorites" ? 0 : 60_000,
    // Keep loaded pages available for synchronous scroll restoration after reading.
    gcTime: Infinity,
  });
  const expired = query.error instanceof ReaderError && query.error.status === 401;
  const pages = canRead && !expired ? query.data?.pages : undefined;
  const lastPage = pages?.at(-1);
  const data = lastPage?.kind === "highlights" ? { ...lastPage, items: pages!.flatMap((result, index) => (result.kind === "highlights" ? result.items.map(item => ({ ...item, itemPage: query.data?.pageParams[index] ?? page })) : [])) } : lastPage;
  const currentPage = query.data?.pageParams.at(-1) ?? page;
  const reload = useCallback(async () => {
    revalidateReader(category);
    await queryClient.invalidateQueries({ queryKey: listKey(category), refetchType: "none" });
    const result = await query.refetch();
    if (result.isError) throw result.error;
  }, [category, queryClient, query.refetch]);
  const { surfaceRef, state, label, error: refreshError, refreshing, refresh } = usePullToRefresh(reload);
  const { gutter, mainRef } = useReaderScroll({ enabled: Boolean(data) });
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
    mutationFn: ({ item, pin }: { item: ReaderHighlight; pin?: string }) => submitReaderAction(item.code, { type: "delete", data: { id: item.id } }, { pin }),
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
          reconcileArticleOnError(queryClient, item.code, { type: "delete", data: { id: item.id } }, error);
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
        <div className="pull-refresh" role="status">
          <span className="visually-hidden">{label}</span>
          <span className="pull-refresh-dots" aria-hidden="true">
            <span />
            <span />
            <span />
          </span>
        </div>
        {((canRead && query.isPending) || (personal && session.isPending)) && <LoadingStatus offline={query.isPaused || session.isPaused} />}
        <div className="read-list-content">
          {personal && (session.data?.authenticated === false || expired) && (
            <div className="list-empty">
              <h2>登录后查看{category === "favorites" ? "收藏" : "划线"}</h2>
              <a className="btn" href={loginHref(editionPrefix(), window.location.pathname + window.location.search)}>
                登录
              </a>
            </div>
          )}
          {personal && session.isError && (
            <p role="alert">
              无法确认登录状态。
              <button type="button" className="other-link" onClick={() => void session.refetch()}>
                重试
              </button>
            </p>
          )}
          {refreshError && (
            <p role="alert">
              刷新失败。{" "}
              <button type="button" className="other-link" onClick={() => void refresh()}>
                重试
              </button>
            </p>
          )}
          {!refreshError && canRead && !expired && query.isError && !data && (
            <p role="alert">
              {query.error.message}{" "}
              <button type="button" className="other-link" disabled={refreshing} onClick={() => void refresh()}>
                重试
              </button>
            </p>
          )}
          {data && !data.items.length && (
            <div className="list-empty" role="status">
              <h2>{data.kind === "highlights" ? (data.available ? "还没有划线" : "划线暂不可用") : category === "favorites" ? "还没有收藏" : "暂无文章"}</h2>
              {data.kind === "highlights" && data.available && session.data?.authenticated && <p>{editionPrefix() ? "长按正文段落，点「划线」保存摘录。" : "选中正文，点「划线」保存摘录。"}</p>}
              {category === "favorites" && (
                <p>
                  点文章底部的书签图标 <ReaderIcon name="favorites" size={16} /> 收藏文章。
                </p>
              )}
              {category !== "all" && (
                <Link className="btn" to="/reader" search={readerSearch()}>
                  浏览全部文章
                </Link>
              )}
            </div>
          )}
          {data?.kind === "articles" && data.items.length > 0 && (
            <ul>
              {data.items.map(item => (
                <li key={item.code} lang={item.titleLang}>
                  <Link className="item-link" to="/r/$code" params={{ code: item.code }} search={search} state={{ readerListPage: page, readerListCategory: category }} data-code={item.code}>
                    <span className="item-title">{item.title}</span>
                    <div className="item-info">
                      <ArticleByline item={item} />
                      <ReadingProgress code={item.code} />
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {data?.kind === "highlights" && data.items.length > 0 && (
            <ul className="highlight-list">
              {data.items.map((item, index) => {
                const { itemPage } = item;
                const itemSearch = { page: itemPage === 1 ? undefined : itemPage };
                const article = item.article;
                const first = data.items[index - 1]?.code !== item.code;
                const state = { readerListPage: page, readerListCategory: category };
                const quote = <span className="list-quote">{item.quote}</span>;
                const open = expanded === item.id;
                return (
                  <li key={item.id} className={first ? "highlight-source" : undefined}>
                    {first && (
                      <h2>
                        {article ? (
                          <>
                            {article.title}
                            {article.source && <span>{article.source}</span>}
                          </>
                        ) : (
                          "文章不可用"
                        )}
                      </h2>
                    )}
                    {article && item.located ? (
                      <Link className="item-link quote-row" to="/r/$code" params={{ code: article.code }} search={itemSearch} state={state} hash={`hl-${item.id}`} hashScrollIntoView={{ block: "center", behavior: "instant" }} data-code={article.code} data-page={itemPage}>
                        {quote}
                        <ReaderIcon name="next" size={15} />
                      </Link>
                    ) : (
                      <>
                        <button type="button" className="quote-row" aria-expanded={open} onClick={() => setExpanded(open ? null : item.id)}>
                          {quote}
                          <span className="quote-state">{article ? "待定位" : "不可用"}</span>
                          <ReaderIcon name="next" size={14} />
                        </button>
                        {open && (
                          <div className="highlight-orphan-actions">
                            {article && (
                              <>
                                <p>正文已变动，未能定位这条划线。</p>
                                <Link to="/r/$code" params={{ code: item.code }} search={itemSearch} state={state}>
                                  打开文章
                                </Link>
                                <Link to="/r/$code" params={{ code: item.code }} search={{ ...itemSearch, relocate: item.id }} state={state}>
                                  重新定位
                                </Link>
                              </>
                            )}
                            <button type="button" onClick={() => openDeleteConfirm(item)}>
                              移除划线
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {data && query.hasNextPage && (
            <div className="list-actions" ref={sentinel} aria-live="polite" aria-busy={query.isFetchingNextPage}>
              {query.isPaused ? (
                "当前离线，联网后自动重试。"
              ) : query.isFetchingNextPage ? (
                <Spinner label="正在加载…" />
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
        <ReaderDialog id="highlight-delete-dialog" label="移除划线" dismiss={closeDeleteDialogs}>
          <p className="highlight-delete-title">移除这条划线？</p>
          <p className="highlight-delete-quote" tabIndex={0}>
            {deleteTarget.quote}
          </p>
          {deleteError && <p role="alert">{deleteError}</p>}
          <div className="dialog-actions">
            <button type="button" disabled={deleteMutation.isPending} onClick={closeDeleteDialogs}>
              取消
            </button>
            <button type="button" disabled={deleteMutation.isPending} onClick={() => confirmDelete(deleteTarget)}>
              确认移除划线
            </button>
          </div>
        </ReaderDialog>
      )}
      {pinPrompt && (
        <ReaderDialog id="favorite-dialog" label="移除划线验证" dismiss={closeDeleteDialogs}>
          <PinForm pending={deleteMutation.isPending} error={pinError} submit={pin => confirmDelete(pinPrompt, pin)} cancel={closeDeleteDialogs} />
        </ReaderDialog>
      )}
    </div>
  );
}

function ReadingProgress({ code }: { code: string }) {
  const [ratio] = useState(() => localReadingProgress(code));
  if (!ratio || ratio < 0.01) return null;
  const percent = Math.floor(ratio * 100);
  return (
    <span className="item-progress">
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <circle cx="8" cy="8" r="6" />
        <circle cx="8" cy="8" r="6" transform="rotate(-90 8 8)" strokeDasharray={`${ratio * 12 * Math.PI} 38`} />
      </svg>
      {percent === 100 ? "已读完" : `已读 ${percent}%`}
    </span>
  );
}
