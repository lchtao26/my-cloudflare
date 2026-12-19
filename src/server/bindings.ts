import type { AccessBindings } from "./access.ts";
import type { InstapaperBindings } from "./instapaper.ts";

export type WorkerBindings = AccessBindings &
  InstapaperBindings & {
    HIGHLIGHTS_DB?: D1Database;
    AI302_API_KEY?: string;
    OPENAI_API_KEY?: string;
    NOTION_TOKEN?: string;
    NOTION_DATA_SOURCE_ID?: string;
    NOTION_EXCERPTS_DATA_SOURCE_ID?: string;
    NOTION_EXCERPTS_VIEW_ID?: string;
    NOTION_EXCERPTS_FAVORITES_VIEW_ID?: string;
    COLLECTION_LINK_SECRET?: string;
    COLLECTION_LINK_ALIAS?: string;
    PUBLIC_ORIGIN?: string;
  };

export type NotionSource = {
  NOTION_TOKEN: string;
  NOTION_DATA_SOURCE_ID: string;
};

export function notionSource(env: WorkerBindings, source: "books" | "excerpts"): NotionSource | null {
  const sourceId = source === "books" ? env.NOTION_DATA_SOURCE_ID : env.NOTION_EXCERPTS_DATA_SOURCE_ID;
  return env.NOTION_TOKEN && sourceId ? { NOTION_TOKEN: env.NOTION_TOKEN, NOTION_DATA_SOURCE_ID: sourceId } : null;
}
