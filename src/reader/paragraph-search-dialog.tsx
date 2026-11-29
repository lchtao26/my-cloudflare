import { useState } from "react";
import type { ReaderArticle } from "./data.ts";
import { ReaderDialog } from "./dialog.tsx";
import { searchParagraphs, type ParagraphMatch } from "./paragraph-search.ts";

export function ParagraphSearchDialog({ data, dismiss, select }: { data: ReaderArticle; dismiss: () => void; select: (match: ParagraphMatch) => void }) {
  const [query, setQuery] = useState("");
  const matches = searchParagraphs(data, query);
  return (
    <ReaderDialog id="search-dialog" label="搜索文章内容" dismiss={dismiss}>
      <div className="search-bar search-form">
        <label className="visually-hidden" htmlFor="paragraph-search-input">搜索文章内容</label>
        <input id="paragraph-search-input" type="search" autoFocus value={query} onChange={event => setQuery(event.currentTarget.value)} placeholder="搜索文章内容" />
      </div>
      <div className="search-body">
        {!query.trim() ? <p className="search-state">输入关键词搜索段落。</p> : matches.length === 0 ? <p className="search-state" role="status">未找到匹配的段落。</p> : (
          <ul className="search-results paragraph-results">
            {matches.map(match => (
              <li key={`${match.section}:${match.index}`}>
                <button type="button" onClick={() => select(match)}>
                  <span className="meta">{match.field === "terms" ? "名词解释" : match.field === "original" ? "原文" : "译文"}</span>
                  {match.text}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="dialog-actions">
        <button type="button" onClick={dismiss}>关闭</button>
      </div>
    </ReaderDialog>
  );
}
