import { notionSource, type NotionSource, type WorkerBindings } from "./bindings.ts";
import { coverFileUrl, externalUrl, IMAGE_TAG, NOTION_PAGE_ID, textProperty, usesOriginalContent, type NotionPage } from "./content.ts";
import { notionHeaders } from "./notion.ts";

export const BOOK_ASSET_PREFIX = "/book/p";

export const READ_ASSET_PREFIX = "/read/p";

async function fetchCover(env: NotionSource, pageId: string): Promise<Response | null> {
  const response = await fetch(`https://api.notion.com/v1/pages/${pageId}`, {
    headers: notionHeaders(env),
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Notion API returned ${response.status}`);

  const imageUrl = coverFileUrl((await response.json()) as NotionPage);
  if (!imageUrl) return null;
  return fetchImage(imageUrl);
}

// Raster formats only: SVG can run scripts on this origin when a proxy URL is opened directly.
const PROXIED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/gif", "image/webp", "image/avif"]);

async function fetchImage(imageUrl: string): Promise<Response> {
  const image = await fetch(imageUrl);
  if (!image.ok) throw new Error(`Cover image returned ${image.status}`);
  const contentType = image.headers.get("Content-Type") ?? "";
  const mediaType = contentType.split(";")[0]!.trim().toLowerCase();
  if (!PROXIED_IMAGE_TYPES.has(mediaType)) throw new Error("Cover image has an unexpected content type");
  return new Response(image.body, {
    headers: {
      "Content-Type": contentType,
      "Cache-Control": "public, max-age=300",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

async function fetchExcerptImage(env: NotionSource, pageId: string, blockId: string): Promise<Response | null> {
  const headers = notionHeaders(env);
  const pageResponse = await fetch(`https://api.notion.com/v1/pages/${pageId}`, { headers });
  if (pageResponse.status === 404) return null;
  if (!pageResponse.ok) throw new Error(`Notion API returned ${pageResponse.status}`);
  const page = (await pageResponse.json()) as NotionPage;
  if (page.parent?.type !== "data_source_id" || page.parent.data_source_id !== env.NOTION_DATA_SOURCE_ID) return null;
  const original = textProperty(page.properties, "正文");
  const translation = textProperty(page.properties, "正文翻译");
  const bodies = usesOriginalContent(page.properties) ? [original] : translation ? [translation, original] : [];
  const referenced = bodies.some(body => Array.from(body.matchAll(IMAGE_TAG)).some(match => match[1]?.toLowerCase() === blockId.toLowerCase() && NOTION_PAGE_ID.test(match[2] ?? "")));
  if (!referenced) return null;
  const blockResponse = await fetch(`https://api.notion.com/v1/blocks/${blockId}`, { headers });
  if (blockResponse.status === 404) return null;
  if (!blockResponse.ok) throw new Error(`Notion API returned ${blockResponse.status}`);
  const block = (await blockResponse.json()) as {
    type?: string;
    parent?: { type?: string; page_id?: string };
    image?: { type?: string; file?: { url?: string } };
  };
  if (block.type !== "image" || block.parent?.type !== "page_id" || block.parent.page_id !== pageId || block.image?.type !== "file") return null;
  const imageUrl = externalUrl(block.image.file?.url);
  return imageUrl ? fetchImage(imageUrl) : null;
}

export type AssetRoute = { kind: "cover"; pageId: string } | { kind: "image"; pageId: string; blockId: string };

export async function readAsset(request: Request, env: WorkerBindings, route: AssetRoute) {
  const configured = notionSource(env, route.kind === "cover" ? "books" : "excerpts");
  if (!configured) return new Response("Feed is not configured", { status: 503 });
  const image = route.kind === "cover" ? await fetchCover(configured, route.pageId) : await fetchExcerptImage(configured, route.pageId, route.blockId);
  if (!image) return new Response("Not found", { status: 404 });
  return request.method === "HEAD" ? new Response(null, { status: image.status, headers: image.headers }) : image;
}
