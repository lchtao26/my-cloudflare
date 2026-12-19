export const ZEN_STYLE = `
#study-dialog,
#explanation-dialog,
#zen-dialog {
  --zen-ink: #111;
  --zen-paper: #fff;
  --zen-underline: #c8c8c8;
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  width: 100%;
  height: 100%;
  max-width: none;
  max-height: none;
  margin: 0;
  padding: 0;
  border: 0;
  overflow: hidden;
  overscroll-behavior: contain;
  background: var(--zen-paper);
  color: var(--zen-ink);
  -webkit-font-smoothing: antialiased;
}
#study-dialog:not([open]),
#explanation-dialog:not([open]),
#zen-dialog:not([open]) { display: none; }
#study-dialog[open],
#explanation-dialog[open] {
  display: flex;
  flex-direction: column;
}
.study-scroll,
.explanation-scroll {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: none;
}
.study-scroll::-webkit-scrollbar,
.explanation-scroll::-webkit-scrollbar { display: none; }
.explanation-page {
  padding-top: 40px;
  padding-top: calc(40px + env(safe-area-inset-top,0px));
  padding-bottom: 24px;
  overflow-wrap: break-word;
}
.explanation-quote {
  margin: 0 0 36px;
  padding: 0;
  border: 0;
}
.zen-quote-mark::before {
  content: "“";
  display: block;
  height: 28px;
  margin: 0 0 8px -2px;
  font: bold 58px/1 Georgia, serif;
}
.explanation-quote p {
  margin: 0;
  font-size: 21px;
  line-height: 1.75;
  white-space: pre-wrap;
}
.explanation-quote .collapsed {
  display: -webkit-box;
  -webkit-line-clamp: 4;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
#explanation-dialog button {
  display: flex;
  align-items: center;
  justify-content: center;
  font: 14px/1.4 sans-serif;
  cursor: pointer;
  touch-action: manipulation;
}
.explanation-quote button {
  min-height: 44px;
  padding: 0;
  margin: 2px 0 -12px;
  background: none;
  border: 0;
  color: inherit;
}
.explanation-quote button svg { margin-left: 4px; }
.explanation-quote button[aria-expanded=true] svg { transform: rotate(180deg); }
.explanation-heading {
  display: flex;
  align-items: center;
  font: 600 15px/1.5 sans-serif;
  border-top: 1px solid var(--zen-underline);
  padding-top: 22px;
  margin-bottom: 14px;
}
.explanation-heading svg { margin-right: 6px; }
.explanation-heading span {
  margin-left: auto;
  font: 14px/1.5 sans-serif;
}
#explanation-text, .explanation-page [role=alert] {
  font-size: 18px;
  line-height: 1.9;
  overflow-wrap: break-word;
}
#explanation-text > :first-child { margin-top: 0; }
#explanation-text table { display: block; overflow-x: auto; }
.ai-failure p { margin: 12px 0 0; line-height: 1.65; }
#study-dialog .ai-failure button, #explanation-dialog .ai-failure button {
  min-height: 44px;
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  text-decoration: underline;
  cursor: pointer;
}
.explanation-controls {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 12px 0 20px;
  padding-bottom: calc(20px + env(safe-area-inset-bottom,0px));
}
.explanation-controls button:not(.zen-exit) {
  border: 0;
  border-radius: 26px;
  padding: 0 28px;
  height: 52px;
  background: var(--zen-ink);
  color: var(--zen-paper);
  margin-right: 12px;
}
@media (max-height: 680px), (max-width: 340px) {
  .explanation-page { padding-top: 28px; padding-bottom: 12px; }
  .explanation-quote { margin-bottom: 24px; }
  .explanation-quote p { font-size: 19px; }
  .explanation-quote .collapsed { -webkit-line-clamp: 3; }
  .explanation-heading { padding-top: 16px; }
  #explanation-text { font-size: 17px; }
}
#zen-dialog #body-actions {
  position: relative;
  display: flex;
  flex-direction: column;
  height: 100%;
}
#zen-dialog #body-preview-scroll {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  align-self: center;
  width: 100%;
  min-height: 0;
  margin-top: 54px;
  margin-top: calc(54px + env(safe-area-inset-top, 0px));
  margin-bottom: 108px;
  margin-bottom: calc(108px + env(safe-area-inset-bottom, 0px));
  padding-top: 20px;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: none;
  -webkit-overflow-scrolling: touch;
}
#zen-dialog #body-preview-scroll::-webkit-scrollbar { display: none; }
#zen-dialog #body-preview-scroll::before,
#zen-dialog #body-preview-scroll::after {
  content: "";
  display: block;
}
#zen-dialog #body-preview-scroll::before { flex: 1 0 10px; }
#zen-dialog #body-preview-scroll::after { flex: 1.65 0 14px; }
#zen-dialog .zen-page { flex: none; }
#zen-dialog #body-preview {
  font-size: 24px;
  line-height: 1.95;
  white-space: pre-wrap;
  overflow-wrap: break-word;
  -webkit-user-select: none;
  user-select: none;
  -webkit-touch-callout: none;
}
#zen-dialog .line-row { position: relative; }
#zen-dialog [data-mode="lines"] .line-row { display: block; }
#zen-dialog [data-mode="lines"] .line-row + .line-row { margin-top: 0.25em; }
#zen-dialog .line-item,
#zen-dialog button.token {
  padding: 3px;
  border-bottom: 1px dashed var(--zen-underline);
  border-radius: 2px;
  cursor: pointer;
  touch-action: manipulation;
  -webkit-tap-highlight-color: transparent;
  -webkit-box-decoration-break: clone;
  box-decoration-break: clone;
}
#zen-dialog .line-item[aria-pressed="true"],
#zen-dialog button.token[aria-pressed="true"] {
  background: var(--zen-ink);
  color: var(--zen-paper);
  border-bottom-color: var(--zen-ink);
  border-bottom-style: solid;
}
#zen-dialog .line-item:focus,
#zen-dialog .token:focus,
#zen-dialog .zen-exit:focus {
  outline-color: var(--zen-ink);
  outline-offset: 2px;
}
#zen-dialog button.line-refine {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  margin: 0 4px;
  padding: 0 8px;
  border: 1px solid currentColor;
  border-radius: 4px;
  background: var(--zen-paper);
  color: var(--zen-ink);
  font: 400 14px/1.4 sans-serif;
  white-space: nowrap;
  cursor: pointer;
}
#zen-dialog [data-mode="chars"] #body-preview {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  white-space: normal;
}
#zen-dialog .token-break { flex: 0 0 100%; }
#zen-dialog .token-space { flex: 0 0 0.4em; align-self: stretch; }
#zen-dialog .token-group { display: flex; flex: none; flex-wrap: wrap; max-width: 100%; }
#zen-dialog button.token {
  flex: none;
  touch-action: none;
  min-width: 38px;
  min-height: 42px;
  margin: 0 2px 5px 0;
  border-top: 0;
  border-right: 0;
  border-left: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  line-height: 1.2;
}
#zen-dialog #zen-tools {
  position: absolute;
  right: 0;
  bottom: 20px;
  bottom: calc(20px + env(safe-area-inset-bottom, 0px));
  left: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  width: calc(100% - 32px);
  max-width: 344px;
  margin: 0 auto;
  pointer-events: none;
}
#zen-dialog #body-actions-buttons {
  flex: 1 1 0;
  margin-right: 12px;
}
.highlight-tools {
  --zen-ink: var(--article-ink);
  --zen-paper: var(--article-paper);
  position: fixed;
  z-index: 3;
  transform: translateX(-50%);
  width: 280px;
  max-width: calc(100% - 24px);
  box-shadow: 0 0 0 2px var(--article-paper);
}
.native-tools {
  left: 50%;
  bottom: 16px;
  bottom: calc(16px + env(safe-area-inset-bottom,0px));
  -webkit-user-select: none;
  user-select: none;
}
#body-actions-buttons {
  display: flex;
  align-items: center;
  min-width: 0;
  height: 52px;
  padding: 4px;
  border-radius: 26px;
  background: var(--zen-ink);
  color: var(--zen-paper);
  pointer-events: auto;
}
#zen-tools button,
.highlight-tools button {
  display: flex;
  align-items: center;
  justify-content: center;
  margin: 0;
  font: 500 14px/1 "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
  letter-spacing: 0.04em;
  white-space: nowrap;
  cursor: pointer;
  touch-action: manipulation;
  -webkit-tap-highlight-color: transparent;
}
#body-actions-buttons button {
  flex: 1 1 auto;
  min-width: 44px;
  height: 44px;
  padding: 0 3px;
  border: 0;
  border-radius: 22px;
  background: transparent;
  color: inherit;
}
#body-actions-buttons button + button { margin-left: 4px; }
#body-actions-buttons button svg {
  flex: none;
  width: 16px;
  height: 16px;
  margin-right: 5px;
}
#body-actions-buttons button:focus {
  outline-color: currentColor;
  outline-offset: -3px;
}
#body-actions-buttons button[aria-disabled="true"] {
  opacity: 0.6;
  cursor: default;
}
#body-actions-buttons button:active {
  background: var(--zen-paper);
  color: var(--zen-ink);
}
#explanation-dialog .zen-exit,
#zen-dialog .zen-exit {
  flex: none;
  width: 52px;
  height: 52px;
  padding: 0;
  border: 1px solid var(--zen-ink);
  border-radius: 50%;
  background: var(--zen-paper);
  color: var(--zen-ink);
  pointer-events: auto;
}
#explanation-dialog .zen-exit:active,
#zen-dialog .zen-exit:active {
  background: var(--zen-ink);
  color: var(--zen-paper);
}
#zen-dialog #body-back {
  position: fixed;
  top: 10px;
  top: calc(10px + env(safe-area-inset-top, 0px));
  left: 16px;
  width: 44px;
  height: 44px;
  border: 0;
}
#zen-dialog .zen-toast,
#zen-dialog .zen-hint {
  position: absolute;
  right: 0;
  left: 0;
  display: flex;
  justify-content: center;
  color: var(--zen-ink);
  font: 500 14px/1.4 sans-serif;
  text-align: center;
  pointer-events: none;
}
#zen-dialog .zen-toast {
  top: 20px;
  top: calc(20px + env(safe-area-inset-top, 0px));
}
#zen-dialog .zen-toast span {
  padding: 5px 14px;
  border: 1px solid var(--zen-ink);
  border-radius: 16px;
  background: var(--zen-paper);
}
#zen-dialog .zen-hint {
  bottom: 82px;
  bottom: calc(82px + env(safe-area-inset-bottom, 0px));
}
@media (prefers-color-scheme: dark) {
  html:not(.kindle-scribe) #study-dialog,
  html:not(.kindle-scribe) #explanation-dialog,
  html:not(.kindle-scribe) #zen-dialog {
    --zen-ink: #eee;
    --zen-paper: #111;
    --zen-underline: #767676;
  }
}
@media (max-width: 375px), (max-height: 700px) {
  #zen-dialog #body-preview-scroll { padding-top: 16px; }
  #zen-dialog #body-preview { font-size: 23px; line-height: 1.92; }
}
@media (max-width: 340px), (max-height: 600px) {
  #zen-dialog #body-preview-scroll { padding-top: 14px; }
  #zen-dialog #body-preview { font-size: 22px; line-height: 1.88; }
}
@media (max-width: 390px), (max-height: 600px) {
  #zen-tools button,
  .highlight-tools button { font-size: 13px; letter-spacing: 0; }
  #body-actions-buttons button { padding: 0 1px; }
  #body-actions-buttons button svg { width: 14px; height: 14px; margin-right: 3px; }
  #body-actions-buttons button + button { margin-left: 2px; }
}
`;
