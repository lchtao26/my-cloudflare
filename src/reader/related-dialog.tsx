import { useLayoutEffect, useRef, useState } from "react";
import type { ReadCategory } from "./data.ts";
import { ReaderDialog } from "./dialog.tsx";
import { SearchResults, useArticleSearch } from "./search-dialog.tsx";

export function RelatedDialog({ currentCode, keyword, category, listPage, dismiss, select }: { currentCode: string; keyword: string; category: ReadCategory; listPage: number; dismiss: () => void; select: () => void }) {
  const [draft, setDraft] = useState(keyword);
  const search = useArticleSearch(keyword);
  const inputRef = useRef<HTMLInputElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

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

  return (
    <ReaderDialog id="search-dialog" label="相关文章" dismiss={dismiss}>
      <div className="search-bar related-header">
        <form
          onSubmit={event => {
            event.preventDefault();
            search.submit(draft);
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
            onChange={event => {
              const value = event.currentTarget.value;
              setDraft(value);
              if (!value.trim()) search.submit("");
            }}
            onKeyDown={event => {
              if (event.key === "Enter" && (event.nativeEvent.isComposing || event.keyCode === 229)) event.preventDefault();
            }}
          />
        </form>
        <button ref={closeRef} type="button" className="btn" onClick={dismiss}>
          关闭
        </button>
      </div>
      <SearchResults search={search} category={category} listPage={listPage} related={{ currentCode, keyword, select }} />
    </ReaderDialog>
  );
}
