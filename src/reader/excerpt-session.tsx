import type { ReaderAiProvider } from "./ai-provider.ts";
import type { ReaderAiAction } from "./explanation-stream.ts";
import type { MarkdownNode } from "./explanation-markdown.ts";
import type { ReaderAction } from "./submit-action.ts";

export type ExcerptAiAction = ReaderAction & { type: ReaderAiAction; quote: string; data: { provider: ReaderAiProvider } };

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
  alternative?: ReaderAiProvider;
  retry: (provider?: ReaderAiProvider) => void;
  dismiss: () => void;
};

export function AiFailure({ error, alternative, retry }: Pick<ExcerptDialogProps, "error" | "alternative" | "retry">) {
  if (!error) return null;
  return (
    <div className="ai-failure">
      <p role="alert">{error}</p>
      {alternative && (
        <button type="button" onClick={() => retry(alternative)}>
          本次用 {alternative === "openai" ? "OpenAI" : "302.AI"} 重试
        </button>
      )}
    </div>
  );
}
