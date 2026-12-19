import { generateRssFeed, type RssFeed } from "feedsmith";
import { formatText } from "../format-text.ts";
import { BOOK_ASSET_PREFIX, READ_ASSET_PREFIX } from "./assets.ts";
import { notionSource, type WorkerBindings } from "./bindings.ts";
import { bookFromPage, excerptFromPage, externalUrl, HTML_IMG, NOTION_PAGE_ID, type Book, type Excerpt } from "./content.ts";
import { htmlText } from "./html.ts";
import { fetchBookPages, fetchExcerptPages } from "./notion.ts";

const FEED_TITLE = "书籍推荐";
const FEED_DESCRIPTION = "来自 Notion「书籍推荐」的书目 RSS";

const READ_DETAIL_PREFIX = "/r";

function itemDescription(book: Book, feedUrl: string): string {
  const author = [book.author, book.authorIntro].filter(Boolean).map(htmlText).join(" | ");
  const lines = [`作者：${author}`, `简介：${htmlText(book.summary)}`];
  if (book.publisher) lines.push(`出版社：${htmlText(book.publisher)}`);
  if (book.sourceName) {
    const name = htmlText(book.sourceName);
    const source = book.sourceUrl ? `<a href="${htmlText(book.sourceUrl)}">${name}</a>` : name;
    lines.push(`来源：${source}`);
  }
  if (book.hasCover) {
    const src = htmlText(`${new URL(feedUrl).origin}${BOOK_ASSET_PREFIX}/${encodeURIComponent(book.id)}`);
    lines.push(`<img src="${src}" alt="封面" />`);
  }
  return lines.join("<br /><br />\n");
}

export function renderFeed(books: Book[], feedUrl: string): string {
  const items: Array<RssFeed.Item<Date>> = books.map(book => {
    const item: RssFeed.Item<Date> = {
      title: formatText(book.title),
      link: book.link,
      description: itemDescription(book, feedUrl),
      guid: { value: `notion:${book.id}`, isPermaLink: false },
    };
    if (book.pubDate) item.pubDate = book.pubDate;
    return item;
  });

  return generateRssFeed({
    title: FEED_TITLE,
    link: feedUrl,
    description: FEED_DESCRIPTION,
    language: "zh-CN",
    atom: {
      links: [{ href: feedUrl, rel: "self", type: "application/rss+xml" }],
    },
    items,
  });
}

function excerptDetailUrl(feedUrl: string, code: string): string {
  return `${new URL(feedUrl).origin}${READ_DETAIL_PREFIX}/${code}`;
}

// RSS only needs the first source ids; skip matching the rest of the tag or caption body.
const IMAGE_SOURCE = /<image\s+source="notion-file-block:\/\/([0-9a-f-]{36})\/([0-9a-f-]{36})/gi;

function excerptDescription(excerpt: Excerpt, feedUrl: string): string | undefined {
  let earliest: { index: number; html: string } | undefined;

  if (NOTION_PAGE_ID.test(excerpt.id)) {
    for (const match of excerpt.body.matchAll(IMAGE_SOURCE)) {
      const blockId = match[1]!;
      const fileId = match[2]!;
      if (!NOTION_PAGE_ID.test(blockId) || !NOTION_PAGE_ID.test(fileId)) continue;
      const src = htmlText(`${new URL(feedUrl).origin}${READ_ASSET_PREFIX}/${excerpt.id}/${blockId}`);
      earliest = { index: match.index ?? 0, html: `<img src="${src}" alt="正文图片" />` };
      break;
    }
  }

  for (const match of excerpt.body.matchAll(HTML_IMG)) {
    const href = externalUrl(match[1] || match[2]);
    if (!href) continue;
    const index = match.index ?? 0;
    if (earliest && earliest.index <= index) break;
    earliest = { index, html: `<img src="${htmlText(href)}" alt="正文图片" />` };
    break;
  }

  return earliest?.html;
}

export function renderExcerptFeed(excerpts: Excerpt[], feedUrl: string): string {
  return generateRssFeed({
    title: "阅读节选",
    link: feedUrl,
    description: "来自 Notion「阅读节选」的书籍、杂志与网页译文及中文原文 RSS",
    language: "zh-CN",
    atom: { links: [{ href: feedUrl, rel: "self", type: "application/rss+xml" }] },
    items: excerpts.map(excerpt => {
      const item: RssFeed.Item<Date> = {
        title: formatText(excerpt.title),
        link: excerptDetailUrl(feedUrl, excerpt.code),
        guid: { value: `notion:${excerpt.id}`, isPermaLink: false },
      };
      const description = excerptDescription(excerpt, feedUrl);
      if (description) item.description = description;
      if (excerpt.pubDate) item.pubDate = excerpt.pubDate;
      return item;
    }),
  });
}

export async function readFeed(request: Request, url: URL, env: WorkerBindings, source: "books" | "excerpts") {
  const configured = notionSource(env, source);
  if (!configured) return new Response("Feed is not configured", { status: 503 });
  const feedUrl = `${url.origin}${url.pathname}`;
  let feed: string;
  if (source === "excerpts") {
    if (!env.NOTION_EXCERPTS_VIEW_ID) return new Response("Feed is not configured", { status: 503 });
    const pages = await fetchExcerptPages(configured, env.NOTION_EXCERPTS_VIEW_ID);
    feed = renderExcerptFeed(
      pages.map(excerptFromPage).filter(item => item !== null),
      feedUrl,
    );
  } else {
    const pages = await fetchBookPages(configured);
    feed = renderFeed(
      pages.map(bookFromPage).filter(item => item !== null),
      feedUrl,
    );
  }
  return new Response(request.method === "HEAD" ? null : feed, {
    headers: {
      "Content-Type": "application/rss+xml; charset=utf-8",
      // Cache for five minutes, but never serve an expired feed if Notion fails.
      "Cache-Control": "public, max-age=300, must-revalidate",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
