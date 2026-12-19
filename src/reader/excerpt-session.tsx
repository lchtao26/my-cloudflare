import { useState } from "react";
import { copyText } from "./clipboard.ts";
import type { MarkdownNode } from "./explanation-markdown.ts";
import type { ReaderAction } from "./submit-action.ts";

export type ExcerptAiAction = ReaderAction & { type: "explain"; quote: string };

export function createExcerptSession(action: ExcerptAiAction) {
  let text = "";
  let display: ((text: string) => void) | undefined;
  const controller = new AbortController();
  return {
    action,
    controller,
    onText(next: string) {
      if (controller.signal.aborted) return;
      text = next;
      display?.(text);
    },
    subscribe(update: (text: string) => void) {
      display = update;
      update(text);
      return () => {
        display = undefined;
      };
    },
  };
}

export type ExcerptSession = ReturnType<typeof createExcerptSession>;

export type ExcerptDialogProps = {
  session: ExcerptSession;
  lang?: string;
  result?: { markdown?: MarkdownNode[]; explanation?: string };
  pending: boolean;
  error?: string;
  unavailable: boolean;
  retry: () => void;
  dismiss: () => void;
};

export function AiFailure({ error, quote, unavailable, retry }: Pick<ExcerptDialogProps, "error" | "unavailable" | "retry"> & { quote: string }) {
  const [copy, setCopy] = useState("复制摘录");
  if (!error) return null;
  return (
    <div className="ai-failure">
      <p role="alert">{error}</p>
      <button type="button" className="explanation-retry" onClick={retry}>
        重试
      </button>
      {unavailable && (
        <button type="button" aria-live="polite" onClick={async () => setCopy((await copyText(quote)) ? "已复制" : "复制失败，请重试")}>
          {copy}
        </button>
      )}
    </div>
  );
}
