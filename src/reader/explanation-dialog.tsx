import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReaderAiProvider } from "./ai-provider.ts";
import { copyText } from "./clipboard.ts";
import { ReaderDialog } from "./dialog.tsx";
import type { explanationMarkdown, MarkdownNode } from "./explanation-markdown.ts";
import type { ReaderAiAction } from "./explanation-stream.ts";
import { renderMarkdown } from "./markdown-elements.ts";
import type { ReaderAction } from "./queries.ts";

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

function Excerpt({ quote, lang }: { quote: string; lang?: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [long, setLong] = useState(false);

  useEffect(() => {
    const node = ref.current;
    if (!node || expanded) return;
    const measure = () => setLong(node.scrollHeight > node.clientHeight + 1);
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [quote, expanded]);

  return (
    <blockquote className="explanation-quote">
      <div className="zen-quote-mark" aria-hidden="true" />
      <p id="explanation-quote" ref={ref} lang={lang} className={expanded ? undefined : "collapsed"}>
        {quote}
      </p>
      {long && (
        <button type="button" aria-expanded={expanded} aria-controls="explanation-quote" onClick={() => setExpanded(!expanded)}>
          {expanded ? "收起" : "展开摘录"}
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
            <path d="m3 6 5 5 5-5" />
          </svg>
        </button>
      )}
    </blockquote>
  );
}

export type ExcerptDialogProps = {
  session: ReturnType<typeof createExcerptSession>;
  lang?: string;
  result?: { markdown?: MarkdownNode[]; explanation?: string };
  pending: boolean;
  error?: string;
  unavailable: boolean;
  retryByProxy: boolean;
  retry: () => void;
  dismiss: () => void;
};

export function ExplanationDialog({ session, lang, result, pending, error, unavailable, retryByProxy, retry, dismiss }: ExcerptDialogProps) {
  const [partial, setPartial] = useState("");
  const [parse, setParse] = useState<typeof explanationMarkdown>();
  const page = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (page.current) page.current.scrollTop = 0;
    return session.subscribe(setPartial);
  }, [session]);
  useEffect(() => {
    void import("./explanation-markdown.ts").then(module => setParse(() => module.explanationMarkdown)).catch(() => {});
  }, []);
  const text = result?.explanation || partial;
  const nodes = result?.markdown || (parse && text ? parse(text) : null);

  return (
    <ReaderDialog id="explanation-dialog" label="段落解释" dismiss={dismiss} dismissOutside={false}>
      <div className="explanation-scroll" ref={page}>
        <div className="explanation-page reader-column">
          <Excerpt quote={session.action.quote} lang={lang} />
          <div className="explanation-heading">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 3.5l1.6 4.9L18.5 10l-4.9 1.6L12 16.5l-1.6-4.9L5.5 10l4.9-1.6L12 3.5zM18.5 16.5l.7 2.1 2.1.7-2.1.7-.7 2.1-.7-2.1-2.1-.7 2.1-.7.7-2.1z" />
            </svg>
            解释
            <span role="status">{pending ? (partial ? "生成中…" : "正在生成…") : ""}</span>
          </div>
          <div id="explanation-text" aria-busy={pending}>
            {nodes ? renderMarkdown(nodes) : text}
          </div>
          {error && <p role="alert">{unavailable ? "解释暂不可用。" : error}</p>}
        </div>
      </div>
      <div className="explanation-controls">
        {unavailable ? (
          <CopyExcerpt quote={session.action.quote} />
        ) : (
          error && (
            <button type="button" onClick={retry}>
              {retryByProxy ? "用代理重试" : "重试"}
            </button>
          )
        )}
        <button className="zen-exit" type="button" aria-label="关闭解释" onClick={event => event.currentTarget.closest("dialog")?.close()}>
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>
    </ReaderDialog>
  );
}

function CopyExcerpt({ quote }: { quote: string }) {
  const [label, setLabel] = useState("复制摘录");
  return (
    <button type="button" aria-live="polite" onClick={async () => setLabel((await copyText(quote)) ? "已复制" : "复制失败，请重试")}>
      {label}
    </button>
  );
}
