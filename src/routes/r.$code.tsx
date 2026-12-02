import { createFileRoute } from "@tanstack/react-router";
import { ArticleRoute } from "../reader/article.tsx";
import { readCategory } from "../reader/data.ts";
import { validateArticleSearch } from "../reader/queries.ts";

export const Route = createFileRoute("/r/$code")({
  ssr: false,
  validateSearch: validateArticleSearch,
  component: ReadArticle,
});

function ReadArticle() {
  const { code } = Route.useParams();
  const { tab, page = 1, relocate } = Route.useSearch();
  return <ArticleRoute key={code} code={code} category={readCategory(tab)} page={page} shared={false} relocateId={relocate} />;
}
