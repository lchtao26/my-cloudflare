export const wordbookStyle = `
#wordbook-dialog { position: fixed; top: 0; right: 0; bottom: 0; left: 0; width: 100%; height: 100%; max-width: none; max-height: none; margin: 0; padding: 0; border: 0; border-radius: 0; overflow-y: auto; }
.wordbook-shell { padding-bottom: 60px; font: 16px/1.7 var(--ui); overflow-wrap: break-word; }
.wordbook-header {
  position: sticky;
  top: 0;
  z-index: 1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  background: var(--paper);
  border-bottom: 1px solid var(--rule);
  padding: 6px 0;
  padding-top: calc(6px + env(safe-area-inset-top, 0px));
}
.wordbook-header h1 { margin: 0; font: 600 18px/1.35 var(--ui); }
.wordbook-actions { display: flex; align-items: center; justify-content: space-between; }
#wordbook-dialog a { color: var(--ink); text-decoration: underline; display: inline-block; font: 14px/44px var(--ui); }
#wordbook-dialog button { min-height: 44px; min-width: 44px; padding: 0; border: 0; border-radius: var(--radius); background: transparent; color: var(--ink); font: 600 15px/1.5 var(--ui); white-space: nowrap; }
#wordbook-dialog a:focus, #wordbook-dialog button:focus, .study-heading-tools button:focus { position: relative; outline: none; }
html:not([data-reader-pointer]) #wordbook-dialog a:focus::after,
html:not([data-reader-pointer]) #wordbook-dialog button:focus::after,
html:not([data-reader-pointer]) .study-heading-tools button:focus::after {
  content: "";
  position: absolute;
  left: 50%;
  bottom: 4px;
  width: 16px;
  margin-left: -8px;
  border-bottom: 2px solid currentColor;
  pointer-events: none;
}
.wordbook-controls { padding-top: 20px; }
.wordbook-controls input { width: 100%; min-height: 44px; padding: 8px 12px; border: 1px solid var(--rule); border-radius: 22px; background: var(--wash); color: inherit; font: inherit; }
.wordbook-controls input:focus { outline: none; border-color: var(--ink); }
.wordbook-count { display: flex; align-items: center; justify-content: space-between; margin-top: 14px; color: var(--muted); font-size: 14px; }
.wordbook-list { list-style: none; padding: 0; margin: 14px 0 0; }
.wordbook-list li { border-bottom: 0; padding: 18px 0 8px; border-top: 1px solid var(--rule); }
.wordbook-word { display: flex; flex-wrap: wrap; align-items: baseline; }
.wordbook-word strong { max-width: 100%; margin-right: 12px; font: 600 24px/1.4 Georgia, serif; }
.wordbook-word span, .wordbook-form { max-width: 100%; color: var(--muted); font-size: 14px; }
.wordbook-gloss { margin: 8px 0; }
.wordbook-shell blockquote { margin: 12px 0 4px; padding-left: 14px; border-left: 2px solid var(--rule); }
.wordbook-shell blockquote p { margin: 4px 0; white-space: pre-wrap; }
.wordbook-shell blockquote p + p { color: var(--muted); font-size: 14px; }
#wordbook-dialog .wordbook-remove { font-weight: 400; color: var(--muted); font-size: 14px; }
.wordbook-delete { display: flex; align-items: center; flex-wrap: wrap; font-size: 14px; }
#wordbook-dialog .wordbook-delete button { margin-left: 10px; }
.wordbook-empty { margin: 28px 0; color: var(--muted); }
.wordbook-notice, .wordbook-save-error { order: 1; flex-basis: 100%; font: 13px/1.6 var(--ui); }
.wordbook-notice { color: var(--study-muted); }
.wordbook-save-error { font-weight: 600; }
#study-dialog .study-entry-tools .wordbook-save { color: var(--zen-ink); }
#study-dialog .study-entry-tools .wordbook-save:disabled { color: var(--study-muted); opacity: 1; }
.wordbook-shell blockquote, .wordbook-gloss { font-family: serif; }
`;
