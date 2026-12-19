import type { ReadCategory } from "./data.ts";
import { ArticleSheet } from "./dialog.tsx";
import { SearchBar, SearchResults, useArticleSearch } from "./search-dialog.tsx";

export function RelatedDialog({ currentCode, keyword, category, listPage, dismiss, select }: { currentCode: string; keyword: string; category: ReadCategory; listPage: number; dismiss: () => void; select: () => void }) {
  const search = useArticleSearch(keyword);
  return (
    <ArticleSheet id="search-dialog" label="相关文章" dismiss={dismiss}>
      <header className="article-sheet-header related-header">
        <h2>相关文章</h2>
      </header>
      <SearchResults search={search} category={category} listPage={listPage} select={select} currentCode={currentCode} />
      <SearchBar search={search} related />
    </ArticleSheet>
  );
}
