import { useRef, useState } from "react";
import { Spinner } from "./loading.tsx";
import { ReaderIcon } from "./icons.tsx";
import { copyText } from "./clipboard.ts";
import type { ReaderArticle } from "./data.ts";
import { ArticleSheet, ReaderDialog } from "./dialog.tsx";
import type { ReadingMode } from "./reading-mode.ts";

type ArticleDockProps = {
  favorite: boolean;
  favoritePending: boolean;
  hasOriginal: boolean;
  item: ReaderArticle["item"];
  mode: ReadingMode;
  back: () => void;
  related: () => void;
  chooseMode: (mode: ReadingMode) => void;
  toggleFavorite: () => void;
};

const readingModes: { mode: ReadingMode; label: string }[] = [
  { mode: "translation", label: "译文" },
  { mode: "original", label: "原文" },
  { mode: "bilingual", label: "双语对照" },
];

function ShareDialog({ code, dismiss }: { code: string; dismiss: () => void }) {
  const url = new URL(`/s/${code}`, location.origin);
  const urlRef = useRef<HTMLDivElement>(null);
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "manual">("idle");

  async function copyLink() {
    if (urlRef.current) setCopyStatus((await copyText(url.href, urlRef.current)) ? "copied" : "manual");
  }

  return (
    <ArticleSheet id="share-dialog" label="分享文章" dismiss={dismiss}>
      <div className="article-sheet-scroll">
        <div className="share-link-row">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
            <path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" />
          </svg>
          <div ref={urlRef} className="share-dialog-url" role="group" aria-label="分享链接" tabIndex={0}>
            {url.origin}
            <wbr />
            <span>{url.pathname}</span>
          </div>
        </div>
        <p className="share-dialog-status" role="status">
          {copyStatus === "manual" ? "请手动复制链接" : ""}
        </p>
      </div>
      <footer className="article-sheet-actions">
        <button className="article-panel-close" type="button" onClick={event => event.currentTarget.closest("dialog")?.close()}>
          关闭
        </button>
        <button className="share-dialog-copy" type="button" onClick={() => void copyLink()}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="8" y="8" width="13" height="13" rx="2" />
            <path d="M16 5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2" />
          </svg>
          <span aria-live="polite">{copyStatus === "copied" ? "已复制" : "复制链接"}</span>
        </button>
      </footer>
    </ArticleSheet>
  );
}

export function ArticleDock({ favorite, favoritePending, hasOriginal, item, mode, back, related, chooseMode, toggleFavorite }: ArticleDockProps) {
  const [panel, setPanel] = useState<"mode" | "share" | null>(null);
  const modeLabel = readingModes.find(option => option.mode === mode)?.label;
  const favoriteLabel = favoritePending ? (favorite ? "取消中" : "收藏中") : favorite ? "取消收藏" : "收藏";

  return (
    <>
      <nav className="article-dock" aria-label="文章导航">
        <button className="article-dock-back" type="button" aria-label="返回" title="返回" onClick={back}>
          <ReaderIcon name="back" />
        </button>
        <button className="article-dock-related" type="button" aria-label="相关文章" aria-haspopup="dialog" title="相关文章" onClick={related}>
          <ReaderIcon name="related" />
        </button>
        {hasOriginal && (
          <button type="button" aria-label="阅读模式" title={`阅读模式 · ${modeLabel}`} aria-haspopup="dialog" aria-expanded={panel === "mode"} aria-controls="reading-mode-dialog" onClick={() => setPanel("mode")}>
            <ReaderIcon name="languages" />
          </button>
        )}
        <button className="article-dock-favorite" type="button" aria-label={favoriteLabel} title={favoritePending ? undefined : favoriteLabel} aria-pressed={favorite} aria-busy={favoritePending} disabled={favoritePending} onClick={toggleFavorite}>
          {favoritePending ? <Spinner /> : <ReaderIcon name="favorites" />}
        </button>
        <button type="button" aria-label="分享" title="分享" aria-haspopup="dialog" aria-expanded={panel === "share"} aria-controls="share-dialog" onClick={() => setPanel("share")}>
          <ReaderIcon name="share" />
        </button>
      </nav>
      {panel === "mode" && (
        <ReaderDialog id="reading-mode-dialog" label="阅读模式" dismiss={() => setPanel(null)}>
          <header className="article-sheet-header">
            <h2>阅读模式</h2>
            <button type="button" aria-label="关闭" className="reading-mode-close" onClick={event => event.currentTarget.closest("dialog")?.close()}>
              <ReaderIcon name="close" size={21} />
            </button>
          </header>
          <div className="article-sheet-scroll">
            <div className="reading-mode-options" role="group" aria-label="正文显示方式">
              {readingModes.map(option => (
                <button
                  key={option.mode}
                  type="button"
                  aria-pressed={mode === option.mode}
                  onClick={event => {
                    event.currentTarget.closest("dialog")?.close();
                    chooseMode(option.mode);
                  }}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
        </ReaderDialog>
      )}
      {panel === "share" && <ShareDialog key={item.code} code={item.code} dismiss={() => setPanel(null)} />}
    </>
  );
}
