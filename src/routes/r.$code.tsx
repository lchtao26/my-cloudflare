import { createFileRoute } from "@tanstack/react-router";
import { ArticleRoute } from "../reader/article.tsx";
import { useLocation } from "@tanstack/react-router";
import { readCategory } from "../reader/data.ts";
import { validateArticleSearch } from "../reader/queries.ts";

export const Route = createFileRoute("/r/$code")({
  ssr: false,
  validateSearch: validateArticleSearch,
  component: ReadArticle,
});

function ReadArticle() {
  const { code } = Route.useParams();
  const { page = 1, relocate } = Route.useSearch();
  const category = useLocation({ select: location => readCategory(location.state.readerListCategory) });
  return <ArticleRoute key={code} code={code} category={category} page={page} shared={false} relocateId={relocate} />;
}
