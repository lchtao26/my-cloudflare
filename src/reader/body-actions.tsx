import { useMemo, useState } from "react";
import type { ParagraphSelection } from "./body.tsx";
import { canChooseTokens, type ParagraphMode } from "./chrome.ts";
import { tokenRanges, tokenize, type TokenRange } from "./tokenize.ts";

type ParagraphAction = (type: "highlight" | "delete" | "explain" | "original", ranges?: TokenRange[]) => void;

function TokenChooser({ selected, pending, exitTokenMode, act }: { selected: ParagraphSelection; pending: boolean; exitTokenMode: () => void; act: ParagraphAction }) {
  const [chosen, setChosen] = useState<Set<number>>(() => new Set());
  const tokens = useMemo(() => tokenize(selected.paragraph.quote, selected.paragraph.start), [selected.paragraph.quote, selected.paragraph.start]);

  let tokenIndex = 0;
  const empty = chosen.size === 0;
  return (
    <>
      <div id="body-preview-scroll">
        <p id="body-preview" role="group" aria-label="选择文字">
          {tokens.map((token, index) => {
            if (token.kind === "space") return token.text.includes("\n") ? <span key={index} className="token-break" /> : null;
            if (token.kind === "mark")
              return (
                <span key={index} className="token-mark">
                  {token.text}
                </span>
              );
            const ordinal = tokenIndex++;
            return (
              <button
                key={index}
                type="button"
                className={token.text.length > 24 ? "token token-long" : "token"}
                aria-pressed={chosen.has(ordinal)}
                onClick={() => {
                  setChosen(current => {
                    const next = new Set(current);
                    if (next.has(ordinal)) next.delete(ordinal);
                    else next.add(ordinal);
                    return next;
                  });
                }}
              >
                {token.text}
              </button>
            );
          })}
        </p>
      </div>
      <div id="body-actions-buttons" className="reading-actions-row" role="toolbar" aria-label="段落">
        <button
          id="body-back"
          type="button"
          onClick={event => {
            exitTokenMode();
            if (event.detail === 0) requestAnimationFrame(() => document.getElementById("body-tokens")?.focus({ preventScroll: true }));
          }}
        >
          返回
        </button>
        <button
          id="body-explain"
          type="button"
          aria-disabled={pending || empty || undefined}
          onClick={() => {
            if (pending || empty) return;
            act("explain", tokenRanges(selected.paragraph.quote, tokens, chosen));
          }}
        >
          解释
        </button>
        <button
          id="body-highlight"
          type="button"
          aria-disabled={pending || empty || undefined}
          onClick={() => {
            if (pending || empty) return;
            act("highlight", tokenRanges(selected.paragraph.quote, tokens, chosen));
          }}
        >
          划线
        </button>
      </div>
    </>
  );
}

export function ParagraphPanel({ selected, mode, showOriginalButton, pending, enterTokenMode, exitTokenMode, act }: { selected: ParagraphSelection; mode: ParagraphMode; showOriginalButton: boolean; pending: boolean; enterTokenMode: () => void; exitTokenMode: () => void; act: ParagraphAction }) {
  const marking = selected.highlightId !== null;
  const tokenMode = !marking && mode === "token";
  const allowTokenMode = canChooseTokens(selected);

  return (
    <div id="body-actions" data-mode={marking ? "mark" : tokenMode ? "token" : "body"}>
      {tokenMode ? (
        <TokenChooser selected={selected} pending={pending} exitTokenMode={exitTokenMode} act={act} />
      ) : (
        <div id="body-actions-buttons" className="reading-actions-row" role="toolbar" aria-label="段落">
          {marking ? (
            <>
              <button
                id="body-explain"
                type="button"
                aria-disabled={pending || undefined}
                onClick={() => {
                  if (pending) return;
                  act("explain");
                }}
              >
                解释
              </button>
              <button
                id="body-unhighlight"
                type="button"
                aria-disabled={pending || undefined}
                onClick={() => {
                  if (pending) return;
                  act("delete");
                }}
              >
                取消划线
              </button>
            </>
          ) : (
            <>
              {showOriginalButton && (
                <button
                  id="body-toggle"
                  type="button"
                  aria-disabled={pending || undefined}
                  onClick={() => {
                    if (pending) return;
                    act("original");
                  }}
                >
                  显示原文
                </button>
              )}
              {allowTokenMode && (
                <button
                  id="body-tokens"
                  className="keyboard-only"
                  type="button"
                  onClick={event => {
                    enterTokenMode();
                    if (event.detail === 0) requestAnimationFrame(() => document.querySelector<HTMLElement>("#body-actions button.token, #body-back")?.focus({ preventScroll: true }));
                  }}
                >
                  选择文字
                </button>
              )}
              <button
                id="body-explain"
                type="button"
                aria-disabled={pending || undefined}
                onClick={() => {
                  if (pending) return;
                  act("explain");
                }}
              >
                解释
              </button>
              <button
                id="body-highlight"
                type="button"
                aria-disabled={pending || undefined}
                onClick={() => {
                  if (pending) return;
                  act("highlight");
                }}
              >
                划线
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
