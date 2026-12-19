import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type RefCallback } from "react";
import { readAiProvider } from "./ai-provider.ts";
import { createExcerptSession, ExplanationDialog, type ExcerptAiAction } from "./explanation-dialog.tsx";
import { StudyDialog } from "./study-dialog.tsx";
import { requestStudy } from "./study-request.ts";
import { readerByline, type ReadCategory, type ReaderArticle } from "./data.ts";
import { ReadingBody, type ParagraphSelection } from "./body.tsx";
import { HighlightTools, ParagraphChooser, SelectionTools, type ParagraphAction } from "./body-actions.tsx";
import { clearSelection, clickHighlightChrome, clickSurfaceChrome, closeChrome, escapeChrome, highlightTarget, holdParagraphChrome, nativeSelection, type ReadingChrome } from "./chrome.ts";
import { ReaderDialog } from "./dialog.tsx";
import { PinForm } from "./pin-dialog.tsx";
import { RelatedDialog } from "./related-dialog.tsx";
import { ArticleDock } from "./article-menu.tsx";
import { copyText } from "./clipboard.ts";
import { LoadingStatus } from "./loading.tsx";
import { articleQuery, performAction, ReaderError, readerSearch, readSessionQuery, reconcileArticleOnError, updateArticleCache, type ReaderAction } from "./queries.ts";
import { modeForHighlight, readMode, rememberMode, type ReadingMode, type ParagraphSource } from "./reading-mode.ts";
import { useReaderScroll } from "./reading.ts";

export function ArticleRoute({ code, category, page, shared, relocateId }: { code: string; category: ReadCategory; page: number; shared: boolean; relocateId?: string }) {
  const listPage = useLocation({ select: location => location.state.readerListPage ?? page });
  const query = useQuery(articleQuery(code, shared, category, page));
  if (query.isPending)
    return (
      <main>
        <LoadingStatus offline={query.isPaused} />
      </main>
    );
  if (!query.data) {
    const error = query.error;
    const missing = error != null && "status" in error && error.status === 404;
    return (
      <main className="reader-error">
        <p role={missing ? undefined : "alert"}>{error?.message ?? "未找到文章。"}</p>
        {!missing && (
          <button type="button" className="btn" onClick={() => void query.refetch()}>
            重试
          </button>
        )}
        <Link
          className="btn"
          to="/reader"
          search={readerSearch(category, listPage)}
          onClick={event => {
            if (window.history.state?.readerListPage == null || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            window.history.back();
          }}
        >
          返回
        </Link>
      </main>
    );
  }
  return <Article data={query.data} category={category} page={page} listPage={listPage} relocateId={relocateId} />;
}

type ArticleAction = ExcerptAiAction | (ReaderAction & { type: Exclude<ReaderAction["type"], ExcerptAiAction["type"]> });

function isAbortError(error: unknown) {
  return typeof error === "object" && error !== null && "name" in error && error.name === "AbortError";
}

function Article({ data, category, page, listPage, relocateId }: { data: ReaderArticle; category: ReadCategory; page: number; listPage: number; relocateId?: string }) {
  const { item, actions } = data;
  const kindle = typeof document !== "undefined" && document.documentElement.classList.contains("kindle-scribe");
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const login = useQuery({ ...readSessionQuery(), enabled: Boolean(actions) });
  const signedIn = login.data?.authenticated === true;
  const hash = useLocation({ select: location => location.hash });
  const [relatedOpen, setRelatedOpen] = useState(false);
  const [relocateDeleteOpen, setRelocateDeleteOpen] = useState(false);
  const [chrome, setChrome] = useState<ReadingChrome>({ dockVisible: true, selection: null });
  const [arrival, setArrival] = useState<string>();
  const dismissSelection = useCallback(() => setChrome(clearSelection), []);
  const { progress, syncError, remoteProgress, syncToRemote, dismissRemote, gutter, mainRef } = useReaderScroll(actions ? item.code : undefined, true, Boolean(hash), signedIn, () => {
    if (!chrome.dockVisible && !chrome.selection) {
      setArrival(undefined);
      return false;
    }
    setChrome(escapeChrome);
    return true;
  });
  const highlights = actions?.highlights ?? [];
  const unlocatedHighlights = actions?.unlocatedHighlights ?? [];
  const relocating = signedIn && relocateId ? (unlocatedHighlights.find(mark => mark.id === relocateId) ?? null) : null;
  const anchoredMark = highlights.find(mark => hash === `hl-${mark.id}`);
  const hasOriginal = Boolean(actions && data.field === "translation" && data.body.length && data.original.length);
  const [view, setView] = useState<ReadingMode>(() => (hasOriginal ? readMode(item.code) : "translation"));
  const mode = hasOriginal ? view : "translation";
  const scroller = useRef<HTMLElement | null>(null);
  const pendingPosition = useRef<{ index: number; top: number } | null>(null);
  const [pinPrompt, setPinPrompt] = useState<ArticleAction | null>(null);
  const [excerptSession, setExcerptSession] = useState<ReturnType<typeof createExcerptSession> | null>(null);
  const [failure, setFailure] = useState<{ message: string; retry?: ArticleAction } | null>(null);
  const scrollIntent = useRef(false);
  const [toast, setToast] = useState<{ message: string } | null>(null);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2400);
    return () => window.clearTimeout(timer);
  }, [toast]);
  const syncedTarget = useRef<string | null>(null);
  const scrolledAnchor = useRef<string | null>(null);

  const target = relocating || anchoredMark;
  if (hasOriginal && target && syncedTarget.current !== target.id) {
    syncedTarget.current = target.id;
    const visible = modeForHighlight(mode, target.field);
    if (visible !== mode) setView(visible);
  }

  function exitRelocate(targetHash?: string) {
    dismissSelection();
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
          setArrival(anchoredMark.id);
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

  useEffect(() => () => excerptSession?.controller.abort(), [item.code, excerptSession]);

  const mutation = useMutation({
    retry: false,
    mutationFn: ({ action, pin, session }: { action: ArticleAction; pin?: string; session: ReturnType<typeof createExcerptSession> | null }) => {
      if (action.type === "study" && session && !pin) return requestStudy(queryClient, data, session);
      return performAction(item.code, action, pin, session?.controller.signal, data, session?.onText);
    },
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

  function run(action: ArticleAction, pin?: string) {
    if (mutation.isPending) return;
    setFailure(null);
    const session = action.type === "explain" || action.type === "study" ? createExcerptSession(action) : null;
    if (session && pin) setPinPrompt(null);
    setExcerptSession(session);
    mutation.mutate(
      { action, pin, session },
      {
        onError(error) {
          if (isAbortError(error)) return;
          if (error instanceof ReaderError && error.requiresPin) {
            setExcerptSession(null);
            setPinPrompt(action);
          } else {
            setPinPrompt(null);
            if (!session) {
              setFailure({ message: error.message || "操作失败，请稍后重试。", retry: action });
            }
          }
        },
        onSuccess(result) {
          setPinPrompt(null);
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
            if (hash === `hl-${action.data.id}`) {
              history.replaceState(history.state, "", location.pathname + location.search);
            }
          }
        },
      },
    );
  }

  async function copySelection(text: string) {
    const copied = await copyText(text);
    setToast({ message: copied ? "已复制" : "复制失败，请检查剪贴板权限" });
  }

  function deleteHighlight(id: string) {
    run({ type: "delete", data: { action: "delete", id } });
  }

  function highlightAction(type: "copy" | "explain" | "study" | "delete") {
    if (!highlight || mutation.isPending) return;
    dismissSelection();
    const { id, field, range } = highlight;
    if (type === "copy") void copySelection(range.quote);
    else if (type === "delete") deleteHighlight(id);
    else run({ type, quote: range.quote, data: { action: type, provider: readAiProvider(), field, ranges: JSON.stringify([range]), context: "paragraph" } });
  }

  function paragraphAction(action: ParagraphAction) {
    if (!selected || mutation.isPending) return;
    if (selected.kind === "native") window.getSelection()?.removeAllRanges();
    const { type } = action;
    if (type === "delete") {
      dismissSelection();
      deleteHighlight(action.id);
      return;
    }
    const { field } = selected;
    const { start, end, quote } = selected.kind === "paragraph" ? selected.paragraph : selected.range;
    const { submit } = action;
    const ranges = submit.kind === "paragraph" ? [{ start, end, quote }] : submit.ranges;
    const text = ranges.map(range => range.quote).join("\n");
    if (type === "copy") {
      void copySelection(text);
      return;
    }
    const length = ranges.reduce((total, range) => total + range.end - range.start, 0);
    if (length > 1500) {
      setFailure({ message: submit.kind === "paragraph" ? "段落最多 1500 字。" : "最多选择 1500 字。" });
      return;
    }
    if (type === "explain" || type === "study") {
      run({
        type,
        quote: text,
        data: { action: type, provider: readAiProvider(), field, ranges: JSON.stringify(ranges), context: submit.kind === "paragraph" ? "around" : "paragraph", ...(type === "explain" && submit.kind === "ranges" && { save: "1" }) },
      });
      return;
    }
    const target: ReaderAction["data"] = submit.kind === "paragraph" ? { field, start: String(start), end: String(end), quote } : { field, ranges: JSON.stringify(ranges) };
    if (type === "relocate") {
      if (!relocating || ranges.length !== 1) return;
      dismissSelection();
      run({ type, data: { ...target, action: type, id: relocating.id } });
    } else {
      dismissSelection();
      run({ type, data: target });
    }
  }

  const canSelect = Boolean(actions?.highlightsEnabled && signedIn);
  useEffect(() => {
    const main = scroller.current;
    if (!main || !canSelect || kindle) return;
    const syncSelection = () => {
      const selection = nativeSelection(main, data);
      setChrome(current => {
        if (selection) return { ...current, selection };
        return current.selection?.kind === "native" ? clearSelection(current) : current;
      });
    };
    syncSelection();
    document.addEventListener("selectionchange", syncSelection);
    return () => document.removeEventListener("selectionchange", syncSelection);
  }, [canSelect, kindle, data, mode]);

  useEffect(() => {
    if (!actions) return;
    function keys(event: KeyboardEvent) {
      if (event.defaultPrevented || document.querySelector("dialog[open]")) return;
      if (event.key === "Escape") {
        if (chrome.selection?.kind === "native") window.getSelection()?.removeAllRanges();
        setChrome(escapeChrome);
      }
      if (["ArrowDown", "ArrowUp", "PageDown", "PageUp", "Home", "End", " "].includes(event.key)) scrollIntent.current = true;
    }
    document.addEventListener("keydown", keys);
    return () => document.removeEventListener("keydown", keys);
  }, [actions, chrome.selection?.kind]);

  function watchScroll() {
    scrollIntent.current = true;
  }

  function hideOnScroll() {
    if (!scrollIntent.current) return;
    scrollIntent.current = false;
    setArrival(undefined);
    if (actions && chrome.selection?.kind === "highlight") setChrome(current => ({ ...current, dockVisible: false }));
    else if (actions && chrome.selection?.kind !== "native" && (chrome.dockVisible || chrome.selection)) setChrome(closeChrome());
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
    dismissSelection();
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

  function holdParagraph(selection: ParagraphSelection) {
    setToast(null);
    setChrome(current => holdParagraphChrome(current, selection));
  }

  function showReadingActions(event: MouseEvent<HTMLElement>) {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const target = event.target;
    if (!(target instanceof Element) || target.closest("a,button") || window.getSelection()?.toString()) return;
    event.stopPropagation();
    const element = canTapHighlight && target.closest<HTMLElement>("mark[data-hl]");
    if (element && element.dataset.hl) {
      const id = element.dataset.hl;
      const anchor = { element, y: event.clientY };
      setChrome(current => clickHighlightChrome(current, id, anchor));
      return;
    }
    setChrome(clickSurfaceChrome);
  }

  const canTapHighlight = canSelect && !relocating;
  const selected = canSelect && chrome.selection?.kind !== "highlight" ? chrome.selection : null;
  const tapped = canTapHighlight && chrome.selection?.kind === "highlight" ? chrome.selection : null;
  const highlight = tapped && highlightTarget(data, tapped.id);
  const chooserOpen = selected?.kind === "paragraph";
  const bodyProps = { kindle, highlights, arrival, holdParagraph: canSelect ? holdParagraph : undefined };
  const modelError = mutation.error && !isAbortError(mutation.error) ? mutation.error.message || "操作失败，请稍后重试。" : undefined;
  const unavailable = mutation.error instanceof ReaderError && mutation.error.status === 503;
  const alternative = excerptSession?.action.data.provider === "openai" ? "ai302" : login.data?.openaiAvailable ? "openai" : undefined;
  const ModelDialog = excerptSession?.action.type === "study" ? StudyDialog : ExplanationDialog;
  const byline = readerByline(item);
  const originalTitle = data.originalTitle || item.title;
  const origTitleLang = data.originalTitle ? data.originalLang : item.titleLang;
  const translated: ParagraphSource = { field: data.field, lang: data.lang, paragraphs: data.body };
  const original: ParagraphSource = { field: "original", lang: data.originalLang, paragraphs: data.original };
  const showOriginalMetadata = Boolean(data.originalUrl || (data.originalTitle && data.originalTitle !== item.title));
  const percent = Math.floor(progress * 100);
  const syncProgress = chrome.dockVisible && !relocating ? remoteProgress : null;
  return (
    <div
      className="reader-surface reader-article"
      {...gutter}
      onClickCapture={() => {
        scrollIntent.current = false;
      }}
    >
      <title>{item.title}</title>
      <div className="reading-progress reader-column" data-sync={syncProgress !== null ? "" : undefined}>
        <div className="progress-line">
          <div className="progress" role="progressbar" aria-label="阅读进度" aria-valuenow={percent} data-start={progress === 0 ? "" : undefined}>
            <span className="progress-track">
              <span className="progress-bar" style={{ transform: `scaleX(${progress})` }} />
            </span>
          </div>
          {syncError && <span role="status">阅读进度暂未同步</span>}
        </div>
        {syncProgress !== null && (
          <div className="progress-sync" role="region" aria-label="阅读进度同步">
            <span>其他设备已读至 {Math.round(syncProgress * 100)}%</span>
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
      </div>
      {relatedOpen && (
        <RelatedDialog
          currentCode={item.code}
          keyword={[byline.source, byline.author].filter(Boolean).join(" ")}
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
        <div className="relocate-bar reader-column" role="region" aria-label="重新定位划线">
          <div className="relocate-bar-row">
            <div className="relocate-bar-copy">
              <p className="relocate-bar-quote">重新定位：{relocating.quote}</p>
              <p className="relocate-bar-note">{kindle ? "长按段落，按需选字后点击「更新划线」" : "选中文字后点击「更新划线」"}</p>
            </div>
            <div className="relocate-bar-actions">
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
      <main className="reader-scroll reader-column" data-dock={actions ? "" : undefined} ref={setMain} onClick={actions ? showReadingActions : undefined} onWheel={watchScroll} onTouchMove={watchScroll} onScroll={hideOnScroll}>
        <article>
          <h1 lang={mode === "original" ? origTitleLang : item.titleLang}>{mode === "original" ? originalTitle : item.title}</h1>
          {(byline.source || byline.author || data.date) && (
            <p className="article-byline">
              {byline.source && <span className="source">{byline.source}</span>}
              {byline.source && byline.author && " · "}
              {byline.author && <span>{byline.author}</span>}
              {data.date && <span className="article-date">{data.date}</span>}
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
              <h2 className="terms-heading">名词解释</h2>
              <ReadingBody id="terms-body" body={{ field: "terms", paragraphs: data.terms }} {...bodyProps} />
            </>
          )}
        </article>
      </main>
      {tapped && highlight && <HighlightTools anchor={tapped.anchor} pending={mutation.isPending} act={highlightAction} dismiss={dismissSelection} />}
      {selected &&
        (selected.kind === "native" ? (
          <SelectionTools selected={selected} submit={{ kind: "ranges", ranges: [selected.range] }} highlights={highlights} relocating={Boolean(relocating)} pending={mutation.isPending} act={paragraphAction} />
        ) : (
          <ParagraphChooser
            selected={selected}
            highlights={highlights}
            toast={toast?.message}
            relocating={Boolean(relocating)}
            pending={mutation.isPending}
            dismiss={() => {
              setToast(null);
              dismissSelection();
            }}
            act={paragraphAction}
          />
        ))}
      {actions && chrome.dockVisible && !selected && (
        <div className="article-dock-wrap">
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
        </div>
      )}
      <div className="reader-toast" role="status" aria-live="polite" aria-atomic="true" data-visible={toast && !chooserOpen ? "" : undefined}>
        {!chooserOpen && toast?.message}
      </div>
      {relocating && relocateDeleteOpen && (
        <ReaderDialog id="highlight-delete-dialog" label="删除划线" dismiss={() => setRelocateDeleteOpen(false)}>
          <p className="highlight-delete-title">删除这条划线？</p>
          <p className="highlight-delete-quote" tabIndex={0}>
            {relocating.quote}
          </p>
          <div className="dialog-actions">
            <button type="button" disabled={mutation.isPending} onClick={() => setRelocateDeleteOpen(false)}>
              取消
            </button>
            <button
              type="button"
              disabled={mutation.isPending}
              onClick={() => {
                setRelocateDeleteOpen(false);
                deleteHighlight(relocating.id);
              }}
            >
              确认删除
            </button>
          </div>
        </ReaderDialog>
      )}
      {pinPrompt && (
        <ReaderDialog id="favorite-dialog" label={pinPrompt.type === "favorite" ? "收藏验证" : "身份验证"} dismiss={() => setPinPrompt(null)}>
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
      {excerptSession && (
        <ModelDialog
          article={data}
          session={excerptSession}
          lang={excerptSession.action.data.field === "original" ? data.originalLang : data.lang}
          pending={mutation.isPending}
          result={mutation.data}
          error={modelError}
          alternative={alternative}
          unavailable={unavailable}
          retry={provider => {
            const { action } = excerptSession;
            const data: ExcerptAiAction["data"] = { ...action.data, provider: provider ?? action.data.provider };
            if (action.type === "explain" && !unavailable) data.save = "0";
            run({ ...action, data });
          }}
          dismiss={() => setExcerptSession(null)}
        />
      )}
    </div>
  );
}
