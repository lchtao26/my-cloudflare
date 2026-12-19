import type { QueryClient } from "@tanstack/react-query";
import type { ReaderArticle } from "./data.ts";
import type { ExcerptDialogProps } from "./explanation-dialog.tsx";
import { performAction, ReaderError } from "./queries.ts";
import { parseStudyDetail } from "./study-detail.ts";
import { completeStudy } from "./study.ts";

const reuseTime = 30 * 60_000;
type Session = ExcerptDialogProps["session"];

function studyQuery<T>(client: QueryClient, article: ReaderArticle, session: Session, decode: (text: string) => T | undefined, target?: { sentence: string; focus: string }) {
  const data = { ...session.action.data, ...target };
  return client.fetchQuery({
    queryKey: ["reader", "study", article.item.code, article.item.title, data],
    staleTime: reuseTime,
    gcTime: reuseTime,
    retry: false,
    queryFn: async () => {
      const response = await performAction(article.item.code, { type: "study", data }, undefined, session.controller.signal, article, target ? undefined : session.onText);
      const result = response.explanation ? decode(response.explanation) : undefined;
      if (result === undefined) throw new ReaderError("未能生成完整学习内容，请重试。", 502);
      return result;
    },
  });
}

export function requestStudy(client: QueryClient, article: ReaderArticle, session: Session): ReturnType<typeof performAction> {
  return studyQuery(client, article, session, explanation => (completeStudy(session.action.quote, explanation) ? { explanation } : undefined));
}

export function requestStudyDetail(client: QueryClient, article: ReaderArticle, session: Session, index: number, word: string) {
  return studyQuery(client, article, session, parseStudyDetail, { sentence: String(index), focus: word });
}
