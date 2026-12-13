import { useState } from "react";
import type { ReadCategory } from "./data.ts";
import { ArticlePanelClose, ReaderDialog } from "./dialog.tsx";
import { SearchIcon, SearchResults, useArticleSearch } from "./search-dialog.tsx";

export function RelatedDialog({ currentCode, keyword, category, listPage, dismiss, select }: { currentCode: string; keyword: string; category: ReadCategory; listPage: number; dismiss: () => void; select: () => void }) {
  const [draft, setDraft] = useState(keyword);
  const search = useArticleSearch(keyword);
  return (
    <ReaderDialog id="search-dialog" className="article-sheet" label="相关文章" dismiss={dismiss}>
      <header className="article-sheet-header related-header">
        <ArticlePanelClose />
        <form
          onSubmit={event => {
            event.preventDefault();
            search.submit(draft);
          }}
        >
          <label className="related-keyword-label" htmlFor="related-keyword">
            <SearchIcon />
            <span className="visually-hidden">相关文章关键词</span>
          </label>
          <input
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
      </header>
      <SearchResults search={search} category={category} listPage={listPage} related={{ currentCode, keyword, select }} />
    </ReaderDialog>
  );
}
