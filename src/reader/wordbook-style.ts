export const wordbookStyle = `
#wordbook-dialog { position: fixed; top: 0; right: 0; bottom: 0; left: 0; width: 100%; height: 100%; max-width: none; max-height: none; margin: 0; padding: 0; border: 0; border-radius: 0; overflow-y: auto; scroll-padding-top: calc(125px + env(safe-area-inset-top, 0px)); }
.wordbook-shell { padding-bottom: 60px; font: 16px/1.7 var(--ui); overflow-wrap: break-word; }
.wordbook-header {
  position: sticky;
  top: 0;
  z-index: 1;
  background: var(--paper);
  border-bottom: 1px solid var(--rule);
  padding: 12px 0 16px;
  padding-top: calc(12px + env(safe-area-inset-top, 0px));
}
.wordbook-title, .wordbook-controls { display: flex; align-items: center; }
.wordbook-title { margin-right: -10px; color: var(--muted); font: 13px/1.4 var(--ui); }
.wordbook-title h1 { flex: none; margin: 0 10px 0 0; color: var(--ink); font: 700 22px/1.35 var(--ui); }
.wordbook-title button { display: flex; align-items: center; justify-content: center; margin-left: auto; }
#wordbook-dialog a { display: inline-block; color: var(--accent); font: 14px/44px var(--ui); }
.wordbook-shell button:not(.btn) { flex: none; min-height: 44px; min-width: 44px; padding: 0; border: 0; background: transparent; color: var(--accent); font: 600 15px/1.5 var(--ui); white-space: nowrap; }
#wordbook-dialog a:focus, #wordbook-dialog button:focus { position: relative; outline: none; }
html:not([data-reader-pointer]) #wordbook-dialog a:focus::after,
html:not([data-reader-pointer]) #wordbook-dialog button:focus::after {
  content: "";
  position: absolute;
  left: 50%;
  bottom: 4px;
  width: 16px;
  margin-left: -8px;
  border-bottom: 2px solid currentColor;
  pointer-events: none;
}
.wordbook-controls { margin-top: 8px; }
.wordbook-search { position: relative; flex: 1; min-width: 0; }
.wordbook-search svg { position: absolute; top: 13px; left: 12px; color: var(--muted); pointer-events: none; }
.wordbook-search input { width: 100%; min-height: 44px; padding: 8px 10px 8px 38px; border: 1px solid transparent; border-radius: 12px; background: var(--wash); color: var(--ink); font: 16px/1.5 var(--ui); }
.wordbook-search input::placeholder { color: var(--muted); opacity: 1; }
.wordbook-search input:focus { outline: none; }
html:not([data-reader-pointer]) .wordbook-search input:focus, .kindle-scribe .wordbook-search input { border-color: var(--ink); }
#wordbook-dialog .wordbook-controls button { margin-left: 16px; font: 500 14px/1.4 var(--ui); }
.wordbook-hint { margin: 12px 0 0; font-size: 14px; color: var(--muted); }
.wordbook-row { display: flex; flex-wrap: wrap; align-items: center; }
#wordbook-dialog .wordbook-audio { display: flex; align-items: center; justify-content: center; margin: 0 -8px 0 8px; border-radius: 50%; color: var(--muted); }
#wordbook-dialog .wordbook-audio[aria-pressed=true] { color: var(--paper); background: var(--ink); }
#wordbook-dialog .wordbook-notice { position: fixed; bottom: 24px; left:16px;right:16px;text-align:center;pointer-events:none; }
#wordbook-dialog .wordbook-notice span { padding:6px 12px; border-radius:10px; font:14px/1.6 var(--ui); color: var(--paper); background: var(--ink); }
.wordbook-shell blockquote strong { font-weight: 700; color: var(--ink); background: var(--wash); }
.wordbook-list li { border-bottom: 1px solid var(--rule); }
#wordbook-dialog button.word-summary {
  position: relative;
  display: block;
  flex: 1 1 0%;
  min-width: 0;
  min-height: 60px;
  padding: 16px 24px 16px 0;
  text-align: left;
  white-space: normal;
  overflow-wrap: break-word;
  color: var(--ink);
  font: 16px/1.55 serif;
}
.word-summary svg { position: absolute; right: 4px; top: 50%; margin-top: -7px; color: var(--muted); transform: rotate(90deg); }
.word-summary[aria-expanded=true] svg { transform: rotate(-90deg); }
.word-label { display: flex; flex-wrap: wrap; align-items: baseline; }
.word-label strong { max-width: 100%; margin-right: 10px; font-size: 21px; line-height: 1.4; }
.word-label span { color:var(--muted); font:13px/1.5 var(--ui); }
.word-preview { display:block; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; color:var(--muted); margin-top:4px; font:14px/1.6 var(--ui); }
.word-definition { margin:0 0 12px; font:15px/1.65 var(--ui); }
.word-context { padding-left:14px; border-left:2px solid var(--rule); margin-bottom:16px; }
.word-context blockquote { margin:0; font-size:18px; line-height:1.6; }
.word-context p { margin:0; white-space:pre-wrap; }
.word-context p + p { margin-top:6px; }
.word-context .word-adjacent { color:var(--muted); font-size:16px; }
#wordbook-dialog .word-context a { display:flex; align-items:center; margin-top:10px; min-height:44px; color:var(--muted); }
.word-context a span span:first-child { color:var(--ink); text-decoration:underline; }
.word-context a > span { flex:1; min-width:0; }
.word-context a span span { display:block; font:13px/1.6 var(--ui); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.word-context a svg { flex:none; margin-left:12px; }
#wordbook-dialog button.wordbook-remove { margin-left: 16px; font-weight: 400; color: var(--muted); font-size: 14px; }
.wordbook-delete { display: flex; width: 100%; align-items: center; flex-wrap: wrap; justify-content: flex-end; font-size: 14px; }
.wordbook-delete > span { max-width: 100%; margin-right: auto; }
.wordbook-delete > div { display: flex; flex: none; }
#wordbook-dialog .wordbook-delete button { margin-left: 10px; }
#wordbook-dialog .wordbook-delete button:last-child { min-width: 4em; }
.wordbook-more { display: flex; min-width: calc(4em + 34px); margin: 12px auto; }
.wordbook-empty { margin: 28px 0; color: var(--muted); text-align: center; }
`;
