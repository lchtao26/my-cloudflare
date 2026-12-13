import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type RefCallback } from "react";
import { renderMarkdown } from "./markdown-elements.ts";
import { canonicalText } from "./highlight-anchor.ts";
import { type ReadCategory, type ReaderArticle } from "./data.ts";
import { ReadingBody, type ParagraphSelection } from "./body.tsx";
import { ParagraphPanel } from "./body-actions.tsx";
import { clearParagraph, clickParagraphChrome, clickSurfaceChrome, closeChrome, deletedHighlightChrome, enterSplitChrome, savedHighlightChrome, type ReadingChrome } from "./chrome.ts";
import { quoteBetween } from "./quote-slice.ts";
import { ReaderDialog } from "./dialog.tsx";
import { PinForm } from "./pin-dialog.tsx";
import { RelatedDialog } from "./related-dialog.tsx";
import { ArticleDock } from "./article-menu.tsx";
import type { OriginalMatchScope } from "./paragraph-lines.ts";
import type { TokenRange } from "./tokenize.ts";
import { LoadingStatus } from "./loading.tsx";
import { articleQuery, DirectConnectionError, performAction, ReaderError, readerSearch, readSessionQuery, reconcileArticleOnError, updateArticleCache, type ReaderAction } from "./queries.ts";
import { modeForHighlight, readMode, rememberMode, type ReadingMode, type ParagraphSource } from "./reading-mode.ts";
import { useReaderScroll } from "./reading.ts";

export function ArticleRoute({ code, category, page, shared, relocateId }: { code: string; category: ReadCategory; page: number; shared: boolean; relocateId?: string }) {
  const listPage = useLocation({ select: location => location.state.readerListPage ?? page });
  const query = useQuery(articleQuery(code, shared, category, page));
  if (query.isPending)
    return (
      <main>
        <LoadingStatus />
      </main>
    );
  if (!query.data) {
    const error = query.error;
    const missing = error != null && "status" in error && error.status === 404;
    return (
      <main>
        <p role={missing ? undefined : "alert"}>{error?.message ?? "未找到文章。"}</p>
        {!missing && (
          <button type="button" className="other-link" onClick={() => void query.refetch()}>
            重试
          </button>
        )}
        <p>
          <Link to="/reader" search={readerSearch(category, listPage)}>
            返回
          </Link>
        </p>
      </main>
    );
  }
  return <Article data={query.data} category={category} page={page} listPage={listPage} relocateId={relocateId} />;
}

function isModelAction(action: ReaderAction) {
  return action.type === "original" || action.type === "explain";
}

function isAbortError(error: unknown) {
  return typeof error === "object" && error !== null && "name" in error && error.name === "AbortError";
}

function Article({ data, category, page, listPage, relocateId }: { data: ReaderArticle; category: ReadCategory; page: number; listPage: number; relocateId?: string }) {
  const { item, actions } = data;
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const session = useQuery({ ...readSessionQuery(), enabled: Boolean(actions) });
  const signedIn = session.data === true;
  const pathname = useLocation({ select: location => location.pathname });
  const searchStr = useLocation({ select: location => location.searchStr });
  const hash = useLocation({ select: location => location.hash });
  const [relatedOpen, setRelatedOpen] = useState(false);
  const [relocateDeleteOpen, setRelocateDeleteOpen] = useState(false);
  const [chrome, setChrome] = useState<ReadingChrome>({ dockVisible: true, selection: null, depth: "paragraph" });
  const { progress, syncError, remoteProgress, syncToRemote, dismissRemote, gutter, mainRef } = useReaderScroll(actions ? item.code : undefined, true, Boolean(hash), signedIn, () => {
    if (!chrome.dockVisible && !chrome.selection) return false;
    setChrome(closeChrome());
    return true;
  });
  const highlights = actions?.highlights ?? [];
  const unlocatedHighlights = actions?.unlocatedHighlights ?? [];
  const relocating = relocateId ? (unlocatedHighlights.find(mark => mark.id === relocateId) ?? null) : null;
  const anchoredMark = highlights.find(mark => hash === `hl-${mark.id}`);
  const hasOriginal = Boolean(actions && data.field === "translation" && data.body.length && data.original.length);
  const [view, setView] = useState<ReadingMode>(() => (hasOriginal ? readMode(item.code) : "translation"));
  const mode = hasOriginal ? view : "translation";
  const scroller = useRef<HTMLElement | null>(null);
  const pendingPosition = useRef<{ index: number; top: number } | null>(null);
  const [pinPrompt, setPinPrompt] = useState<ReaderAction | null>(null);
  const [resultPanel, setResultPanel] = useState<ReaderAction | null>(null);
  const [failure, setFailure] = useState<{ message: string; retry?: ReaderAction } | null>(null);
  const scrollIntent = useRef(false);
  const [toast, setToast] = useState<{ message: string } | null>(null);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2400);
    return () => window.clearTimeout(timer);
  }, [toast]);
  const syncedTarget = useRef<string | null>(null);
  const scrolledAnchor = useRef<string | null>(null);
  const modelAbort = useRef<AbortController | null>(null);

  const target = relocating || anchoredMark;
  if (hasOriginal && target && syncedTarget.current !== target.id) {
    syncedTarget.current = target.id;
    const visible = modeForHighlight(mode, target.field);
    if (visible !== mode) setView(visible);
  }

  function exitRelocate(targetHash?: string) {
    setChrome(clearParagraph);
    setRelocateDeleteOpen(false);
    void navigate({
      to: "/r/$code",
      params: { code: item.code },
      search: { page: page === 1 ? undefined : page, relocate: undefined },
      state: { readerListPage: listPage, readerListCategory: category },
      hash: targetHash,
      replace: true,
    });
  }

  const setMain = useCallback<RefCallback<HTMLElement>>(
    element => {
      scroller.current = element;
      const cleanup = mainRef(element);
      if (!element || !anchoredMark || scrolledAnchor.current === hash) return cleanup;
      let timer = 0;
      const frame = requestAnimationFrame(() => {
        // The router's hash scroll runs in an effect and aligns to the top unless the link overrides it.
        timer = window.setTimeout(() => {
          const node = document.getElementById(hash);
          if (!node) return;
          node.scrollIntoView({ block: "center", behavior: "instant" });
          scrolledAnchor.current = hash;
        }, 0);
      });
      return () => {
        cancelAnimationFrame(frame);
        window.clearTimeout(timer);
        cleanup?.();
      };
    },
    [anchoredMark, hash, mainRef],
  );

  useEffect(() => () => modelAbort.current?.abort(), [item.code]);

  const mutation = useMutation({
    retry: false,
    mutationFn: ({ action, pin, signal }: { action: ReaderAction; pin?: string; signal?: AbortSignal }) => performAction(item.code, action, pin, signal, data),
    onSuccess: async (result, { action }) => {
      if (action.type === "favorite") {
        await updateArticleCache(queryClient, item.code, "favorites", current => (current.actions ? { ...current, actions: { ...current.actions, favorite: Boolean(result.favorite) } } : current));
      }
      if (action.type === "delete") {
        const deletedId = result.id ?? action.data.id;
        await updateArticleCache(queryClient, item.code, "highlights", current => {
          if (!current.actions) return current;
          return {
            ...current,
            actions: {
              ...current.actions,
              highlights: current.actions.highlights.filter(mark => mark.id !== deletedId),
              unlocatedHighlights: current.actions.unlocatedHighlights.filter(mark => mark.id !== deletedId),
            },
          };
        });
      }
      if (action.type === "relocate" && result.highlight) {
        const updatedMark = result.highlight;
        await updateArticleCache(queryClient, item.code, "highlights", current => {
          if (!current.actions) return current;
          const updated = current.actions.highlights.filter(mark => mark.id !== updatedMark.id);
          updated.push(updatedMark);
          return {
            ...current,
            actions: {
              ...current.actions,
              highlights: updated,
              unlocatedHighlights: current.actions.unlocatedHighlights.filter(mark => mark.id !== updatedMark.id),
            },
          };
        });
      } else if (result.highlights?.length) {
        const savedIds = new Set(result.highlights.map(mark => mark.id));
        await updateArticleCache(queryClient, item.code, "highlights", current => {
          if (!current.actions) return current;
          const updated = current.actions.highlights.filter(mark => !savedIds.has(mark.id));
          updated.push(...result.highlights!);
          return { ...current, actions: { ...current.actions, highlights: updated } };
        });
      }
    },
    onError: (error, { action }) => {
      reconcileArticleOnError(queryClient, item.code, action, error);
    },
  });

  function run(action: ReaderAction, pin?: string) {
    if (mutation.isPending) return;
    setFailure(null);
    const controller = isModelAction(action) ? new AbortController() : null;
    modelAbort.current = controller;
    if (!pin && isModelAction(action)) setResultPanel(action);
    mutation.mutate(
      { action, pin, signal: controller?.signal },
      {
        onError(error) {
          if (isAbortError(error)) return;
          if (error instanceof ReaderError && error.requiresPin) {
            setResultPanel(null);
            setPinPrompt(action);
          } else {
            setPinPrompt(null);
            if (isModelAction(action)) {
              if (pin) setResultPanel(action);
            } else {
              setFailure({ message: error.message || "操作失败，请稍后重试。", retry: action });
            }
          }
        },
        onSuccess(result) {
          setPinPrompt(null);
          if (action.type === "highlight" && result.highlights && result.highlights.length === 1) {
            const mark = result.highlights[0];
            if (mark) setChrome(current => savedHighlightChrome(current, mark));
          }
          if (action.type === "relocate") {
            const targetId = result.highlight?.id ?? action.data.id;
            exitRelocate(targetId ? `hl-${targetId}` : undefined);
            setToast({ message: "已更新划线" });
            return;
          }
          if (action.type === "delete") {
            if (relocateId && action.data.id === relocateId) {
              exitRelocate();
              setToast({ message: "已删除划线" });
              return;
            }
            const deletedId = result.id ?? action.data.id;
            if (deletedId) setChrome(current => deletedHighlightChrome(current, deletedId));
            if (hash === `hl-${action.data.id}`) {
              history.replaceState(history.state, "", location.pathname + location.search);
            }
          }
          if (pin && isModelAction(action)) setResultPanel(action);
        },
      },
    );
  }

  function paragraphAction(type: "highlight" | "relocate" | "delete" | "explain" | "original", ranges?: TokenRange[], scope?: OriginalMatchScope) {
    const selected = chrome.selection;
    if (!selected) return;
    if (ranges) {
      const length = ranges.reduce((total, range) => total + range.end - range.start, 0);
      if (!ranges.length || length > 1500) {
        if (length > 1500) setFailure({ message: "最多选择 1500 字。" });
        return;
      }
      if (type === "relocate") {
        if (!relocating || ranges.length !== 1) return;
        setChrome(closeChrome());
        run({ type: "relocate", data: { action: "relocate", id: relocating.id, field: selected.field, ranges: JSON.stringify(ranges) } });
        return;
      }
      setChrome(clearParagraph);
      const field = selected.field;
      if (type === "highlight") run({ type, data: { field, ranges: JSON.stringify(ranges) } });
      else if (type === "explain")
        run({
          type,
          data: { action: "explain", field, ranges: JSON.stringify(ranges), save: "1", context: "paragraph" },
          quote: ranges.map(range => range.quote).join("\n"),
        });
      else if (type === "original")
        run({
          type,
          data: { action: "original", field, ranges: JSON.stringify(ranges), ...(scope && scope !== "paragraph" ? { scope } : {}) },
          quote: ranges.map(range => range.quote).join("\n"),
        });
      return;
    }
    if (chrome.depth === "split" || relocating) setChrome(clearParagraph);
    if (type === "relocate") {
      if (!relocating) return;
      const { start, end, quote } = selected.paragraph;
      if (end === start) return;
      if (end - start > 1500) {
        setFailure({ message: "段落最多 1500 字。" });
        return;
      }
      run({ type: "relocate", data: { action: "relocate", id: relocating.id, field: selected.field, start: String(start), end: String(end), quote } });
      return;
    }
    if (type === "delete") {
      if (selected.highlightId) run({ type, data: { action: "delete", id: selected.highlightId } });
      return;
    }
    if (type === "explain" && selected.highlightId) {
      const mark = highlights.find(item => item.id === selected.highlightId);
      if (!mark || mark.end <= mark.start) return;
      if (mark.end - mark.start > 1500) {
        setFailure({ message: "最多选择 1500 字。" });
        return;
      }
      const source = selected.field === "original" ? data.original : selected.field === "terms" ? data.terms : data.body;
      const quote = quoteBetween(source, mark.start, mark.end);
      if (canonicalText(quote).length !== mark.end - mark.start) {
        setFailure({ message: "正文已更新，请刷新后重试。" });
        return;
      }
      run({
        type,
        data: { action: "explain", field: selected.field, ranges: JSON.stringify([{ start: mark.start, end: mark.end, quote }]) },
        quote,
      });
      return;
    }
    const { start, end, quote } = selected.paragraph;
    if (end === start) return;
    if (end - start > 1500) {
      setFailure({ message: "段落最多 1500 字。" });
      return;
    }
    const field = selected.field;
    const params: Record<string, string> = type === "highlight" ? { field, start: String(start), end: String(end), quote } : { action: type, field, ranges: JSON.stringify([{ start, end, quote }]), ...(type === "explain" ? { context: "around" } : {}) };
    run({ type, data: params, quote });
  }

  function dismissResult() {
    const action = mutation.isPending ? mutation.variables?.action : undefined;
    if (action && resultPanel?.type === action.type && isModelAction(action)) modelAbort.current?.abort();
    setResultPanel(null);
  }

  useEffect(() => {
    if (!actions) return;
    function keys(event: KeyboardEvent) {
      if (event.defaultPrevented || document.querySelector("dialog[open]")) return;
      if (event.key === "Escape") setChrome(closeChrome());
      if (["ArrowDown", "ArrowUp", "PageDown", "PageUp", "Home", "End", " "].includes(event.key)) scrollIntent.current = true;
    }
    document.addEventListener("keydown", keys);
    return () => document.removeEventListener("keydown", keys);
  }, [actions]);

  function watchScroll() {
    scrollIntent.current = true;
  }

  function hideOnScroll() {
    if (!scrollIntent.current) return;
    scrollIntent.current = false;
    if (actions && (chrome.dockVisible || chrome.selection)) setChrome(closeChrome());
  }

  function chooseMode(next: ReadingMode) {
    rememberMode(item.code, next);
    if (mode === next) return;
    const main = scroller.current;
    if (main && main.scrollTop > 0) {
      const top = main.getBoundingClientRect().top;
      const current = Array.from(main.querySelectorAll<HTMLElement>("article > .excerpt-body:not(#terms-body) > [data-source-index]")).find(row => row.getBoundingClientRect().bottom > top);
      if (current) pendingPosition.current = { index: Number(current.dataset.sourceIndex), top: current.getBoundingClientRect().top };
    }
    setChrome(clearParagraph);
    setView(next);
  }

  useLayoutEffect(() => {
    const main = scroller.current;
    const position = pendingPosition.current;
    pendingPosition.current = null;
    if (!main || !position) return;
    const node = main.querySelector<HTMLElement>(`.excerpt-body:not(#terms-body) > [data-source-index="${position.index}"]`);
    if (node) main.scrollTop += node.getBoundingClientRect().top - position.top;
  }, [mode]);

  function selectParagraph(selection: ParagraphSelection) {
    setChrome(current => clickParagraphChrome(current, selection));
  }

  function holdParagraph(selection: ParagraphSelection) {
    setChrome(current => enterSplitChrome(current, selection));
  }

  function enterSplit() {
    setChrome(current => (current.selection ? enterSplitChrome(current, current.selection) : current));
  }

  function showReadingActions(event: MouseEvent<HTMLElement>) {
    if (event.defaultPrevented) return;
    const target = event.target;
    if (!(target instanceof Element) || target.closest("a,button,.paragraph-tools") || window.getSelection()?.toString()) return;
    event.stopPropagation();
    setChrome(showBottomPanel ? clearParagraph : clickSurfaceChrome);
  }

  const canSelectParagraph = Boolean(actions?.highlightsEnabled && session.isSuccess);
  const selectedParagraph = canSelectParagraph ? chrome.selection : null;
  const paragraphDepth = chrome.depth;
  const panel = selectedParagraph && signedIn && (
    <ParagraphPanel selected={selectedParagraph} mode={paragraphDepth} showOriginalButton={hasOriginal && selectedParagraph.field === "translation"} relocating={Boolean(relocating)} pending={mutation.isPending} enterSplit={enterSplit} dismiss={() => setChrome(clearParagraph)} act={paragraphAction} />
  );
  const showBottomPanel = selectedParagraph && (relocating || paragraphDepth === "split" || !signedIn);
  const bodyProps = {
    highlights,
    selected: selectedParagraph,
    select: canSelectParagraph ? selectParagraph : undefined,
    paragraphDepth,
    paragraphTools: showBottomPanel ? null : panel,
    holdParagraph: canSelectParagraph && signedIn ? holdParagraph : undefined,
    ignoreMarks: Boolean(relocating),
  };
  const modelError = mutation.error && !isAbortError(mutation.error) ? mutation.error.message || "操作失败，请稍后重试。" : undefined;
  const retryByProxy = mutation.error instanceof DirectConnectionError;
  const modelErrorActions = resultPanel && !mutation.isPending && modelError && (
    <div className="dialog-actions">
      <button type="button" onClick={dismissResult}>
        关闭
      </button>
      <button type="button" onClick={() => run(retryByProxy ? { ...resultPanel, viaProxy: true, data: { ...resultPanel.data, save: "0" } } : resultPanel)}>
        {retryByProxy ? "用代理重试" : "重试"}
      </button>
    </div>
  );
  const originalTitle = data.originalTitle || item.title;
  const origTitleLang = data.originalTitle ? data.originalLang : item.titleLang;
  const translated: ParagraphSource = { field: data.field, lang: data.lang, paragraphs: data.body };
  const original: ParagraphSource = { field: "original", lang: data.originalLang, paragraphs: data.original };
  const showOriginalMetadata = Boolean(data.originalUrl || (data.originalTitle && data.originalTitle !== item.title));
  return (
    <div
      className={["reader-surface reader-article", remoteProgress !== null ? "has-progress-sync" : "", toast ? "has-toast" : ""].filter(Boolean).join(" ")}
      {...gutter}
      onClickCapture={() => {
        scrollIntent.current = false;
      }}
    >
      <title>{item.title}</title>
      {relatedOpen && (
        <RelatedDialog
          keyword={[item.source, item.author]
            .map(part => part.trim())
            .filter(Boolean)
            .join(" ")}
          category={category}
          listPage={listPage}
          dismiss={() => setRelatedOpen(false)}
          select={() => {
            setRelatedOpen(false);
            setChrome(closeChrome());
          }}
        />
      )}
      {actions && relocating && (
        <div className="relocate-bar" role="region" aria-label="重新定位划线">
          <div className="relocate-bar-row">
            <div className="relocate-bar-copy">
              <p className="relocate-bar-quote">重新定位：{relocating.quote}</p>
              <p className="relocate-bar-note">{signedIn ? "点选段落或长按选字，然后点击「更新划线」" : session.isSuccess ? "请先登录后再重新定位" : "正在确认登录状态…"}</p>
            </div>
            <div className="relocate-bar-actions">
              {!signedIn && session.isSuccess && <a href={`/auth?next=${encodeURIComponent(pathname + searchStr + hash)}`}>登录</a>}
              <button
                type="button"
                disabled={mutation.isPending}
                onClick={() => {
                  setChrome(closeChrome());
                  setRelocateDeleteOpen(true);
                }}
              >
                删除
              </button>
              <button type="button" disabled={mutation.isPending} onClick={() => exitRelocate()}>
                取消
              </button>
            </div>
          </div>
        </div>
      )}
      <main className="reader-scroll" ref={setMain} onClick={actions ? showReadingActions : undefined} onWheel={watchScroll} onTouchMove={watchScroll} onScroll={hideOnScroll}>
        {syncError && <p role="status">阅读进度暂未同步，请检查网络后继续阅读。</p>}
        <article>
          <h1 lang={mode === "original" ? origTitleLang : item.titleLang}>{mode === "original" ? originalTitle : item.title}</h1>
          {(data.date || item.author) && (
            <p className="article-byline">
              <span className="author-row">
                {data.date && <span>{data.date}</span>}
                {item.author && <span>{item.author}</span>}
              </span>
            </p>
          )}
          <ReadingBody id={mode === "original" ? "original-body" : "body-body"} body={mode === "original" ? original : translated} original={mode === "bilingual" ? original : undefined} {...bodyProps} />
          {(showOriginalMetadata || data.publisher || data.chapter || data.date) && (
            <>
              <hr />
              <p className="detail-metadata">
                {showOriginalMetadata && (
                  <>
                    原文：
                    {data.originalUrl ? (
                      <a className="metadata-link" href={data.originalUrl} lang={origTitleLang}>
                        {originalTitle}
                      </a>
                    ) : (
                      <span lang={origTitleLang}>{originalTitle}</span>
                    )}
                    {(data.publisher || data.chapter || data.date) && <br />}
                  </>
                )}
                {data.publisher && (
                  <>
                    来源：{data.publisher}
                    {(data.chapter || data.date) && <br />}
                  </>
                )}
                {data.chapter && (
                  <>
                    章节：{data.chapter}
                    {data.date && <br />}
                  </>
                )}
                {data.date && <>日期：{data.date}</>}
              </p>
            </>
          )}
          {data.terms.length > 0 && (
            <>
              <hr />
              <p>名词解释</p>
              <ReadingBody id="terms-body" body={{ field: "terms", paragraphs: data.terms }} {...bodyProps} />
            </>
          )}
        </article>
      </main>
      {showBottomPanel &&
        (signedIn ? (
          <div className="reading-actions">{panel}</div>
        ) : (
          <div className="reading-actions" role="region" aria-label="登录">
            <div className="reading-actions-row">
              <span>请登录</span>
              <a href={`/auth?next=${encodeURIComponent(pathname + searchStr + hash)}`}>登录</a>
            </div>
          </div>
        ))}
      {actions && chrome.dockVisible && !showBottomPanel && (
        <ArticleDock
          back={() => {
            if (window.history.state && window.history.state.readerListPage != null) window.history.back();
            else void navigate({ to: "/reader", search: readerSearch(category, listPage), replace: true });
          }}
          related={() => setRelatedOpen(true)}
          favorite={Boolean(actions.favorite)}
          pending={mutation.isPending}
          hasOriginal={hasOriginal}
          item={item}
          mode={mode}
          chooseMode={chooseMode}
          toggleFavorite={() => run({ type: "favorite", data: { favorite: actions.favorite ? "0" : "1" } })}
        />
      )}
      <div className="reader-toast" role="status" aria-live="polite" aria-atomic="true" data-visible={toast ? "" : undefined}>
        {toast?.message}
      </div>
      {remoteProgress !== null && (
        <div className="progress-sync" role="region" aria-label="阅读进度同步">
          <span>远端已读至 {Math.round(remoteProgress * 100)}%</span>
          <div className="progress-sync-actions">
            <button type="button" onClick={syncToRemote}>
              同步
            </button>
            <button type="button" onClick={dismissRemote}>
              忽略
            </button>
          </div>
        </div>
      )}
      <div className="progress" aria-hidden="true">
        <span className="progress-bar" style={{ width: `${progress * 100}%` }} />
      </div>
      {relocating && relocateDeleteOpen && (
        <ReaderDialog id="highlight-delete-dialog" label="删除划线" dismiss={() => setRelocateDeleteOpen(false)}>
          <p className="highlight-delete-title">删除这条划线？</p>
          <p className="highlight-delete-quote">{relocating.quote}</p>
          <div className="dialog-actions">
            <button type="button" disabled={mutation.isPending} onClick={() => setRelocateDeleteOpen(false)}>
              取消
            </button>
            <button
              type="button"
              disabled={mutation.isPending}
              onClick={() => {
                setRelocateDeleteOpen(false);
                run({ type: "delete", data: { action: "delete", id: relocating.id } });
              }}
            >
              确认删除
            </button>
          </div>
        </ReaderDialog>
      )}
      {pinPrompt && (
        <ReaderDialog id="favorite-dialog" label="收藏验证" dismiss={() => setPinPrompt(null)}>
          <PinForm pending={mutation.isPending} error={mutation.isError && mutation.error instanceof ReaderError && mutation.error.requiresPin ? (mutation.error.message === "请输入 6 位密码。" ? "" : mutation.error.message) : undefined} submit={pin => run(pinPrompt, pin)} cancel={() => setPinPrompt(null)} />
        </ReaderDialog>
      )}
      {failure && (
        <ReaderDialog id="highlight-error" label="操作失败" dismiss={() => setFailure(null)}>
          <p role="alert">{failure.message}</p>
          <div>
            <button type="button" onClick={() => setFailure(null)}>
              关闭
            </button>
            {failure.retry && (
              <button type="button" onClick={() => run(failure.retry!)}>
                重试
              </button>
            )}
          </div>
        </ReaderDialog>
      )}
      {resultPanel &&
        (resultPanel.type === "original" ? (
          <ReaderDialog id="original-match-dialog" label="原文匹配" dismiss={dismissResult}>
            <div id="original-match-content">
              <section>
                <h2>译文</h2>
                <p id="original-match-current">{resultPanel.quote}</p>
              </section>
              <section>
                <h2>原文</h2>
                <p id="original-match-text" role={modelError ? "alert" : "status"}>
                  {mutation.isPending ? "正在匹配原文…" : (modelError ?? mutation.data?.paragraph ?? "未找到匹配段落。")}
                </p>
              </section>
            </div>
            {modelErrorActions}
          </ReaderDialog>
        ) : (
          <ReaderDialog id="explanation-dialog" label="段落解释" dismiss={dismissResult}>
            <div id="explanation-text" aria-live="polite" role={modelError ? "alert" : undefined}>
              {mutation.isPending ? "正在解释…" : (modelError ?? (mutation.data?.markdown ? renderMarkdown(mutation.data.markdown) : mutation.data?.explanation))}
            </div>
            {modelErrorActions}
          </ReaderDialog>
        ))}
    </div>
  );
}
