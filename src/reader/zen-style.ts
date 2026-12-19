export const ZEN_STYLE = `
#explanation-dialog,
#zen-dialog {
  --zen-ink: #111;
  --zen-paper: #fff;
  --zen-underline: var(--rule);
  border-radius: 0;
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
#explanation-dialog:not([open]),
#zen-dialog:not([open]) { display: none; }
#explanation-dialog[open] {
  display: flex;
  flex-direction: column;
}
.explanation-scroll {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: none;
}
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
  color: var(--accent);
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
  font: 14px/1.4 var(--ui);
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
.explanation-quote button[aria-expanded=true] {
  position: sticky;
  bottom: 0;
  width: 100%;
  background: var(--zen-paper);
}
.explanation-quote button[aria-expanded=true] svg { transform: rotate(180deg); }
.explanation-heading {
  display: flex;
  align-items: center;
  font: 600 15px/1.5 var(--ui);
  border-top: 1px solid var(--zen-underline);
  padding-top: 22px;
  margin-bottom: 14px;
}
.explanation-heading svg { margin-right: 6px; color: var(--accent); }
.explanation-heading > span {
  margin-left: auto;
  font: 14px/1.5 var(--ui);
}
#explanation-text, .explanation-page [role=alert] {
  font-size: 18px;
  line-height: 1.9;
  overflow-wrap: break-word;
}
#explanation-text > :first-child { margin-top: 0; }
#explanation-text table {
  display: block;
  overflow-x: auto;
  border-spacing: 0;
  font: 15px/1.55 var(--ui);
}
#explanation-text th, #explanation-text td {
  min-width: 10em;
  max-width: 16em;
  padding: 10px 12px;
  border-bottom: 1px solid var(--rule);
  text-align: left;
  vertical-align: top;
  word-break: break-word;
}
#explanation-text th:first-child, #explanation-text td:first-child {
  position: sticky;
  left: 0;
  min-width: 4.5em;
  max-width: 7em;
  border-right: 1px solid var(--rule);
}
#explanation-text td:first-child { background: var(--zen-paper); }
#explanation-text th { background: var(--wash); font-weight: 600; }
#explanation-text table::-webkit-scrollbar { height: 6px; }
#explanation-text table::-webkit-scrollbar-thumb { background: var(--muted); border-radius: 3px; }
#explanation-text table::-webkit-scrollbar-track { background: var(--wash); }
#explanation-dialog .ai-failure { display: flex; flex-wrap: wrap; align-items: center; }
.ai-failure p { width: 100%; margin: 12px 0; line-height: 1.65; }
#explanation-dialog .ai-failure button {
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
#explanation-dialog .ai-failure .explanation-retry {
  border-radius: 22px;
  padding: 0 24px;
  background: var(--zen-ink);
  color: var(--zen-paper);
  margin-right: 20px;
  text-decoration: none;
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
#zen-dialog #body-preview-scroll:focus { outline: none; }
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
  background: var(--accent);
  color: var(--on-accent);
  border-bottom-color: var(--accent);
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
  font: 400 14px/1.4 var(--ui);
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
  max-width: 404px;
  margin: 0 auto;
  pointer-events: none;
}
#zen-dialog #body-actions-buttons {
  flex: 1 1 0;
  margin-right: 8px;
}
#body-actions-buttons {
  display: flex;
  align-items: center;
  min-width: 0;
  height: 60px;
  padding: 4px;
  border-radius: 24px;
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
  font: 500 14px/1 var(--ui);
  letter-spacing: 0.04em;
  white-space: nowrap;
  cursor: pointer;
  touch-action: manipulation;
  -webkit-tap-highlight-color: transparent;
}
#body-actions-buttons button {
  position: relative;
  flex: 1 1 0;
  flex-direction: column;
  min-width: 44px;
  height: 52px;
  padding: 0;
  border: 0;
  border-radius: 20px;
  background: transparent;
  color: inherit;
  font-size: 12px;
  letter-spacing: 0;
}
#body-actions-buttons button svg {
  flex: none;
  width: 19px;
  height: 19px;
  margin-bottom: 4px;
}
#body-actions-buttons button:focus { outline: none; }
html:not([data-reader-pointer]) #body-actions-buttons button:focus::after {
  position: absolute;
  right: 0;
  bottom: 3px;
  left: 0;
  width: 12px;
  height: 2px;
  margin: 0 auto;
  border-radius: 1px;
  background: currentColor;
  content: "";
}
#body-actions-buttons button[aria-disabled="true"] {
  opacity: 0.6;
  cursor: default;
}
#body-actions-buttons button:active {
  background: var(--zen-paper);
  color: var(--zen-ink);
}
#zen-dialog #body-actions-buttons .confirm-unhighlight {
  flex: none;
  width: 55%;
  margin-left: 8%;
  color: var(--zen-ink);
  background: var(--zen-paper);
}
#body-actions-buttons .text-action-group {
  display: flex;
  flex: 1 1 auto;
  min-width: 0;
}
#body-actions-buttons.highlight-tools {
  --zen-paper: var(--ink);
  --zen-ink: var(--paper);
  --tool-bg: var(--paper);
  --tool-safe-bottom: env(safe-area-inset-bottom,0px);
  position: fixed;
  z-index: 3;
  width: max-content;
  height: auto;
  padding: 0;
  background: transparent;
  -webkit-user-select: none;
  user-select: none;
}
@media (prefers-color-scheme:dark) {
  html:not(.kindle-scribe) #body-actions-buttons.highlight-tools { --tool-bg: #292929; }
}
#body-actions-buttons.highlight-tools .text-action-group {
  position: relative;
  padding: 5px;
  background: var(--tool-bg);
  border: 1px solid var(--rule);
  border-radius: 20px;
  box-shadow: 0 4px 20px rgba(0,0,0,.12), 0 1px 3px rgba(0,0,0,.06);
}
.highlight-tools:not([data-side=dock]) .text-action-group::before {
  content: "";
  position: absolute;
  left: var(--anchor-x);
  top: -6px;
  width: 11px;
  height: 11px;
  margin-left: -6px;
  transform: rotate(45deg);
  border: solid var(--rule);
  border-width: 1px 0 0 1px;
  background: var(--tool-bg);
}
.highlight-tools[data-side=above] .text-action-group::before {
  top: auto;
  bottom: -6px;
  transform: rotate(225deg);
}
#body-actions-buttons.highlight-tools button {
  flex: 0 1 auto;
  width: 64px;
  border-radius: 15px;
}
#body-actions-buttons.highlight-tools #body-unhighlight { width: 74px; margin-left: 5px; }
#body-actions-buttons.highlight-tools #body-unhighlight::before {
  content: "";
  position: absolute;
  left: -3px;
  top: 12px;
  height: 28px;
  border-left: 1px solid var(--rule);
}
#body-actions-buttons.highlight-tools > button {
  flex-direction: row;
  width: 136px;
  height: 44px;
  font-size: 14px;
  border-radius: 24px;
  background: var(--ink);
  color: var(--paper);
  box-shadow: 0 2px 10px rgba(0,0,0,.12);
}
#body-actions-buttons.highlight-tools > button svg { margin: 0 7px 0 0; width: 17px; height: 17px; }
@media (hover:hover) and (pointer:fine) {
  #body-actions-buttons.highlight-tools .text-action-group button:hover { background: var(--wash); color: var(--ink); }
  #body-actions-buttons.highlight-tools > button:hover { opacity: .85; }
}
.kindle-scribe #body-actions-buttons.highlight-tools .text-action-group,
.kindle-scribe #body-actions-buttons.highlight-tools > button { box-shadow: none; }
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
  font: 500 14px/1.4 var(--ui);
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
  html:not(.kindle-scribe) #explanation-dialog,
  html:not(.kindle-scribe) #zen-dialog {
    --zen-ink: #eee;
    --zen-paper: #111;
  }
}
@media (max-height: 320px) {
  #body-actions-buttons.highlight-tools .text-action-group { padding: 0 4px; }
  #body-actions-buttons.highlight-tools .text-action-group button { height:44px; font-size:14px; }
  #body-actions-buttons.highlight-tools .text-action-group svg { display:none; }
}
@media (max-width: 375px), (max-height: 700px) {
  #zen-dialog #body-preview-scroll { padding-top: 16px; }
  #zen-dialog #body-preview { font-size: 23px; line-height: 1.92; }
}
@media (max-width: 340px), (max-height: 600px) {
  #zen-dialog #body-preview-scroll { padding-top: 14px; }
  #zen-dialog #body-preview { font-size: 22px; line-height: 1.88; }
}
`;
