import { useRef, useState } from "react";
import type { ReaderArticle } from "./data.ts";
import { ReaderDialog } from "./dialog.tsx";
import type { ReadingMode } from "./reading-mode.ts";

type ArticleDockProps = {
  favorite: boolean;
  pending: boolean;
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

function closePanel(button: HTMLButtonElement) {
  const dialog = button.closest("dialog");
  if (dialog) dialog.close();
}

function PanelClose() {
  return (
    <button className="article-panel-close" type="button" aria-label="关闭" onClick={event => closePanel(event.currentTarget)}>
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
        <path d="M5 5l14 14M19 5L5 19" />
      </svg>
    </button>
  );
}

function ShareDialog({ item, dismiss }: { item: ReaderArticle["item"]; dismiss: () => void }) {
  const url = new URL(`/s/${item.code}`, location.origin).href;
  const urlRef = useRef<HTMLInputElement>(null);
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "manual">("idle");

  async function copyLink(button: HTMLButtonElement) {
    try {
      await navigator.clipboard.writeText(url);
      setCopyStatus("copied");
      return;
    } catch {
      const field = urlRef.current;
      if (!field) return;
      field.focus();
      field.select();
      try {
        if (document.execCommand("copy")) {
          button.focus();
          setCopyStatus("copied");
          return;
        }
      } catch {}
      setCopyStatus("manual");
    }
  }

  return (
    <ReaderDialog id="share-dialog" label="分享文章" dismiss={dismiss}>
      <header className="share-dialog-header">
        <h2>分享文章</h2>
        <PanelClose />
      </header>
      <h3 lang={item.titleLang}>{item.title}</h3>
      {item.author && <p className="share-dialog-author">{item.author}</p>}
      <input ref={urlRef} className="share-dialog-url" type="text" aria-label="分享链接" readOnly value={url} />
      <button className="share-dialog-copy" type="button" onClick={event => void copyLink(event.currentTarget)}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="8" y="8" width="13" height="13" rx="2" />
          <path d="M16 5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2" />
        </svg>
        <span aria-live="polite">{copyStatus === "copied" ? "已复制" : "复制链接"}</span>
      </button>
      <p className="share-dialog-status" role="status">
        {copyStatus === "manual" ? "请手动复制链接" : ""}
      </p>
    </ReaderDialog>
  );
}

export function ArticleDock({ favorite, pending, hasOriginal, item, mode, back, related, chooseMode, toggleFavorite }: ArticleDockProps) {
  const [panel, setPanel] = useState<"mode" | "share" | null>(null);
  const favoriteLabel = favorite ? "取消收藏" : "收藏";

  return (
    <>
      <nav className="article-dock" aria-label="文章导航">
        <button className="article-dock-back" type="button" aria-label="返回" title="返回" onClick={back}>
          <svg width="29" height="29" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M19 12H6" />
            <path d="M11.5 6.5L6 12l5.5 5.5" />
          </svg>
        </button>
        <button className="article-dock-related" type="button" aria-label="相关文章" aria-haspopup="dialog" title="相关文章" onClick={related}>
          <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="5.5" cy="7" r="1" fill="currentColor" stroke="none" />
            <path d="M9.5 7h9.5" />
            <circle cx="5.5" cy="12" r="1" fill="currentColor" stroke="none" />
            <path d="M9.5 12h9.5" />
            <circle cx="5.5" cy="17" r="1" fill="currentColor" stroke="none" />
            <path d="M9.5 17h6.5" />
          </svg>
        </button>
        {hasOriginal && (
          <button className="article-dock-original" type="button" aria-label="阅读模式" title="阅读模式" aria-haspopup="dialog" aria-expanded={panel === "mode"} aria-controls="reading-mode-dialog" aria-pressed={mode !== "translation"} onClick={() => setPanel("mode")}>
            <span>
              <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M4 6.5h9" />
                <path d="M8.5 4.5v2" />
                <path d="M11.2 6.5c-.7 3.2-2.7 5.7-6.2 7.2" />
                <path d="M6.4 9.2c1 1.8 2.6 3.3 4.6 4.3" />
                <path d="M13.8 19.5l3.2-8.5 3.2 8.5" />
                <path d="M14.9 16.8h4.2" />
              </svg>
            </span>
          </button>
        )}
        <button className="article-dock-favorite" type="button" aria-label={favoriteLabel} title={favoriteLabel} aria-pressed={favorite} disabled={pending} onClick={toggleFavorite}>
          <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M6.5 4.5h11a1 1 0 0 1 1 1v14.5l-6.5-4.3-6.5 4.3V5.5a1 1 0 0 1 1-1z" />
          </svg>
        </button>
        <button type="button" aria-label="分享" title="分享" aria-haspopup="dialog" aria-expanded={panel === "share"} aria-controls="share-dialog" onClick={() => setPanel("share")}>
          <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 14.5V4.5" />
            <path d="M8.5 8L12 4.5 15.5 8" />
            <path d="M5.5 12.5v5.5a1.5 1.5 0 0 0 1.5 1.5h10a1.5 1.5 0 0 0 1.5-1.5v-5.5" />
          </svg>
        </button>
      </nav>
      {panel === "mode" && (
        <ReaderDialog id="reading-mode-dialog" label="阅读模式" dismiss={() => setPanel(null)}>
          <header className="reading-mode-header">
            <h2>阅读模式</h2>
            <PanelClose />
          </header>
          <div className="reading-mode-options" role="group" aria-label="正文显示方式">
            {readingModes.map(option => (
              <button
                key={option.mode}
                type="button"
                aria-pressed={mode === option.mode}
                onClick={event => {
                  closePanel(event.currentTarget);
                  chooseMode(option.mode);
                }}
              >
                {option.label}
              </button>
            ))}
          </div>
          <svg className="reading-mode-caret" width="16" height="9" viewBox="0 0 16 9" aria-hidden="true">
            <path d="M0 0h16L8 8z" />
            <path d="M.5.5 8 8 15.5.5" />
          </svg>
        </ReaderDialog>
      )}
      {panel === "share" && <ShareDialog key={item.code} item={item} dismiss={() => setPanel(null)} />}
    </>
  );
}
