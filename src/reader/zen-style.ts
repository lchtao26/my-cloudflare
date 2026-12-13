export const ZEN_STYLE = `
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
#zen-dialog:not([open]) { display: none; }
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
  max-width: 540px;
  min-height: 0;
  margin-top: 54px;
  margin-bottom: 92px;
  margin-bottom: calc(92px + env(safe-area-inset-bottom, 0px));
  padding: 20px 28px 0;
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
#zen-dialog .zen-rule {
  width: 28px;
  height: 3px;
  margin: 0 0 22px 3px;
  background: currentColor;
}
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
#zen-dialog .token-space { flex: 0 0 0.4em; }
#zen-dialog button.token {
  flex: none;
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
  display: flex;
  flex: 1 1 0;
  align-items: center;
  min-width: 0;
  height: 52px;
  margin-right: 12px;
  padding: 4px;
  border-radius: 26px;
  background: var(--zen-ink);
  color: var(--zen-paper);
  pointer-events: auto;
}
#zen-dialog #zen-tools button {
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
#zen-dialog #body-actions-buttons button {
  flex: 1 1 0;
  min-width: 44px;
  height: 44px;
  padding: 0 4px;
  border: 0;
  border-radius: 22px;
  background: transparent;
  color: inherit;
}
#zen-dialog #body-actions-buttons button + button { margin-left: 4px; }
#zen-dialog #body-actions-buttons button svg {
  flex: none;
  width: 16px;
  height: 16px;
  margin-right: 6px;
}
#zen-dialog #body-actions-buttons button:focus {
  outline-color: currentColor;
  outline-offset: -3px;
}
#zen-dialog #body-actions-buttons button[aria-disabled="true"] {
  opacity: 0.6;
  cursor: default;
}
#zen-dialog #body-actions-buttons button:active {
  background: var(--zen-paper);
  color: var(--zen-ink);
}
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
#zen-dialog .zen-exit:active {
  background: var(--zen-ink);
  color: var(--zen-paper);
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
  html:not(.kindle-scribe) #zen-dialog {
    --zen-ink: #eee;
    --zen-paper: #111;
    --zen-underline: #767676;
  }
}
@media (max-width: 375px), (max-height: 700px) {
  #zen-dialog #body-preview-scroll { padding: 16px 24px 0; }
  #zen-dialog .zen-rule { margin-bottom: 18px; }
  #zen-dialog #body-preview { font-size: 23px; line-height: 1.92; }
}
@media (max-height: 680px) {
  #zen-dialog #body-preview-scroll { margin-top: 30px; }
}
@media (max-width: 340px), (max-height: 600px) {
  #zen-dialog #body-preview-scroll { padding: 14px 22px 0; }
  #zen-dialog .zen-rule { width: 24px; margin-bottom: 16px; }
  #zen-dialog #body-preview { font-size: 22px; line-height: 1.88; }
  #zen-dialog #zen-tools button { font-size: 13px; }
  #zen-dialog #body-actions-buttons button svg { width: 15px; height: 15px; margin-right: 5px; }
  #zen-dialog #body-actions-buttons button + button { margin-left: 2px; }
}
`;
