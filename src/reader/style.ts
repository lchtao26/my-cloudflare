import { PIN_DARK_STYLE, PIN_STYLE } from "./pin-style.ts";
import { SETTINGS_STYLE } from "./settings-style.ts";
import { wordbookStyle } from "./wordbook-style.ts";
import { ZEN_STYLE } from "./zen-style.ts";

// Keep the reading column and type independent of the navigation and dialog controls.
export const EINK_STYLE = [
  "*,*::before,*::after{box-sizing:border-box;animation:none!important;transition:none!important;}",
  "html{-webkit-text-size-adjust:100%;color-scheme:light dark;}",
  // Keep touch, wheel and keyboard scrolling. Silk uses the WebKit fallback.
  `html, body, dialog, .search-body, #share-dialog .article-sheet-scroll, .highlight-delete-quote,
.excerpt-body table, .excerpt-body pre, #explanation-text pre {
  scrollbar-width: none;
}
html::-webkit-scrollbar, body::-webkit-scrollbar, dialog::-webkit-scrollbar,
.search-body::-webkit-scrollbar, #share-dialog .article-sheet-scroll::-webkit-scrollbar, .highlight-delete-quote::-webkit-scrollbar,
.excerpt-body table::-webkit-scrollbar, .excerpt-body pre::-webkit-scrollbar,
#explanation-text pre::-webkit-scrollbar { display: none; width: 0; height: 0; }`,
  // Fixed rem gutters + main max-width (no vw); Kindles often ignore CSS min()/max().
  ":root{--reader-width:365px;--reader-gutter:1.625rem;}",
  "@media (min-width:440px){:root{--reader-gutter:1.25rem;}}",
  "@media (min-width:720px){:root{--reader-width:36rem;}}",
  ".reader-column{width:100%;max-width:calc(var(--reader-width) + 2 * var(--reader-gutter));margin-left:auto;margin-right:auto;padding-left:var(--reader-gutter);padding-right:var(--reader-gutter);}",
  // OS-bundled faces first: Safari hides user-installed fonts, and partial installs (e.g. Heavy only) render body text too bold in Chrome.
  "body{margin:0;padding:1.25rem var(--reader-gutter) 2.5rem;font-family:serif;font-size:1.0625rem;font-weight:400;line-height:1.75;letter-spacing:normal;text-align:left;word-break:normal;overflow-wrap:break-word;color:var(--ink);background:var(--paper);}",
  ':lang(zh){font-family:"Songti SC","STSong","Noto Serif CJK SC","SimSun",serif;}',
  ':lang(ja){font-family:"Hiragino Mincho ProN","Hiragino Mincho Pro","Yu Mincho","YuMincho","Noto Serif CJK JP","MS PMincho",serif;}',
  ':lang(en){font-family:Georgia,"Times New Roman",serif;}',
  ":lang(zh),:lang(ja){line-break:strict;}",
  // Pangu already inserts mixed-script spaces; leave unsupported CSS harmless on old readers.
  "body{text-autospace:no-autospace;}",
  "main{max-width:var(--reader-width);margin:0 auto;}",
  "h1{font-size:1.5rem;line-height:1.35;font-weight:700;margin:0 0 1rem;}",
  // Keep mixed-language reading text evenly spaced and scale paragraph gaps with its size.
  "p{margin:0.85em 0;}",
  ".excerpt-body[data-field=bilingual]>[data-paragraph]{margin:0 0 1.5rem}",
  ".excerpt-body[data-field=bilingual]>[data-field=original]{font-size:1rem;line-height:1.62;margin-bottom:0.45em}",
  ".excerpt-body[data-field=bilingual]>[data-field=original]+[data-field=original]{margin-top:1.5rem}",
  ".excerpt-body[data-field=bilingual]>[data-field=translation]{--translation-indent:16px;margin-left:3px;padding-left:calc(var(--translation-indent) - 5px);border-left:2px solid var(--rule)}",
  ".excerpt-body[data-field=bilingual]>[data-paragraph]>:first-child{margin-top:0}",
  ".excerpt-body[data-field=bilingual]>[data-paragraph]>:last-child{margin-bottom:0}",
  "@media(min-width:440px){.excerpt-body[data-field=bilingual]>[data-field=original]{font-size:1.0625rem}}",
  "@media(min-width:720px){.excerpt-body[data-field=bilingual]>[data-field=original]{font-size:1.1875rem}.excerpt-body[data-field=bilingual]>[data-field=translation]{padding-left:14px;margin-left:4px}}",
  ".excerpt-body[data-hold=paragraph]{touch-action:manipulation;}",
  ".excerpt-body[data-hold=paragraph] [data-paragraph]{-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}",
  ".excerpt-body ul{list-style:disc;padding-left:1.5em}.excerpt-body ol{padding-left:1.5em}.excerpt-body li,.excerpt-body li:last-child{border:0;padding:0;margin:0}.excerpt-body a{text-decoration:underline}.excerpt-body blockquote{border-left:2px solid;margin:1em 0;padding-left:1em}.excerpt-body pre{overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere}.excerpt-body table{border-collapse:collapse;display:block;overflow-x:auto}.excerpt-body th,.excerpt-body td{border:1px solid;padding:0.3em 0.5em}",
  "li{margin:0;}",
  "ul{list-style:none;margin:0;padding:0;}",
  ".visually-hidden{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0;}",
  "@media (min-width:440px){body{font-size:1.125rem;}}",
  "@media (min-width:720px){body{font-size:1.25rem;}h1{font-size:1.65rem;}}",
  `
:root {
  --list-header-height: calc(68px + env(safe-area-inset-top,0px));
  --ink: #111;
  --paper: #fff;
  --muted: #666;
  --rule: #e4e4e4;
  --accent: var(--ink);
  --on-accent: var(--paper);
  --wash: #f5f5f5;
  --ui: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
  --radius: 11px;
  --panel-radius: 18px;
}
@media (prefers-color-scheme: dark) {
  html:not(.kindle-scribe) {
    --ink: #eee;
    --paper: #111;
    --muted: #aaa;
    --rule: #383838;
    --wash: #242424;
  }
}
html.kindle-scribe {
  --ink: #000;
  --muted: #222;
  --rule: #666;
  --progress-track: #ddd;
  --wash: #fff;
  --radius: 6px;
  --panel-radius: 10px;
}
a { color: inherit; text-decoration: none; }
button, a { touch-action: manipulation; -webkit-tap-highlight-color: rgba(128,128,128,.15); }
button:enabled { cursor: pointer; }
input { caret-color: var(--ink); }
input[type=search]::-webkit-search-cancel-button { filter: grayscale(1); }
.excerpt-body[data-hold] ::selection { background: var(--ink); color: var(--paper); }
button:disabled { cursor: default; opacity: .5; }
a:focus, button:focus, input:focus { outline-color: var(--accent); outline-offset: 2px; }
a:active, button:enabled:active { opacity: .65; }
.btn, .dialog-actions button, #highlight-error button, .favorite-close, .relocate-bar-actions button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  min-width: 44px;
  padding: 8px 16px;
  background: var(--paper);
  color: var(--accent);
  border: 1px solid var(--rule);
  border-radius: var(--radius);
  font: 600 15px/1.45 var(--ui);
}
.btn[hidden] { display: none; }
.dialog-actions button:last-child, #highlight-error button:last-child {
  color: var(--on-accent);
  background: var(--accent);
  border-color: var(--accent);
}
.read-bar, .list-dock {
  position: fixed;
  z-index: 2;
  left: var(--reader-gutter);
  right: var(--reader-gutter);
  max-width: var(--reader-width);
  margin: 0 auto;
  background: var(--paper);
}
.read-bar { top: 0; justify-content: space-between; }
.read-bar h1 { margin: 0; font: 700 23px/1.3 var(--ui); letter-spacing: -.025em; }
@media (min-width:720px) {
  .read-bar h1 { font-size: 26px; }
  :root { --list-header-height: calc(80px + env(safe-area-inset-top,0px)); }
}
html:not(.kindle-scribe) .read-bar::before {
  content: "";
  position: absolute;
  left: 0;
  right: 0;
  top: 100%;
  height: 10px;
  background: linear-gradient(to bottom, var(--paper), transparent);
  pointer-events: none;
}
.read-bar {
  display: flex;
  align-items: center;
  height: var(--list-header-height);
  padding-top: env(safe-area-inset-top,0px);
}
.read-bar a {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--ink);
  font: 500 15px/1.4 var(--ui);
}
.account-actions { display: flex; align-items: center; background: var(--wash); border-radius: 24px; }
.account-actions a { border-radius: 24px; }
.account-actions a:not(:last-child) { width: auto; min-width: 60px; padding: 0 10px 0 16px; font-size: 14px; }
.account-actions a + a { position: relative; }
.account-actions a + a::before { content: ""; position: absolute; left: 0; height: 16px; border-left: 1px solid var(--rule); }
.kindle-scribe .account-actions { border: 1px solid var(--rule); }
.search-bar {
  position: relative;
  flex: none;
  padding: 8px 16px 14px;
  padding-right: calc(16px + env(safe-area-inset-right,0px));
  padding-bottom: calc(14px + env(safe-area-inset-bottom,0px));
  padding-left: calc(16px + env(safe-area-inset-left,0px));
}
.search-bar::before {
  content: "";
  position: absolute;
  top: -15px;
  right: 0;
  left: 0;
  height: 15px;
  pointer-events: none;
  background: linear-gradient(transparent, var(--paper));
}
.search-bar-row {
  display: flex;
  align-items: center;
  max-width: var(--reader-width);
  min-height: 52px;
  margin: 0 auto;
  padding: 2px 3px;
  border: 1px solid var(--rule);
  border-radius: 26px;
  background: var(--paper);
  box-shadow: 0 3px 18px rgba(0,0,0,.08), 0 1px 3px rgba(0,0,0,.03);
}
.kindle-scribe .search-bar-row { box-shadow: none; }
.kindle-scribe .search-bar::before { display: none; }
.search-bar button {
  position: relative;
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  min-width: 44px;
  min-height: 44px;
  padding: 0;
  border: 0;
  border-radius: var(--radius);
  color: var(--ink);
  background: transparent;
  font: 500 15px/1.4 var(--ui);
}
.search-bar .search-cancel { padding: 0 15px; white-space: nowrap; border-radius: 22px; }
.search-cancel::before {
  content: "";
  position: absolute;
  left: 0;
  height: 18px;
  border-left: 1px solid var(--rule);
}
.search-clear svg { border-radius: 50%; background: var(--wash); }
@media (hover:hover) and (pointer:fine) {
  .search-bar .search-form button:hover { color: var(--ink); }
  .search-bar .search-cancel:hover { color: var(--muted); }
}
.search-bar button:focus { outline: none; }
html:not([data-reader-pointer]) .search-bar button:focus::after {
  content: "";
  position: absolute;
  bottom: 4px;
  left: 50%;
  width: 16px;
  margin-left: -8px;
  border-bottom: 2px solid currentColor;
  pointer-events: none;
}
.search-form {
  display: flex;
  flex: 1 1 auto;
  min-width: 0;
  align-items: center;
  margin: 0;
  padding: 0;
  color: var(--muted);
  font: 400 16px/1.4 var(--ui);
}
.search-form svg { stroke-width: 1.8; }
.search-form button { color: var(--muted); }
.search-form input:not(:focus) { text-overflow: ellipsis; }
.search-form input {
  flex: 1 1 auto;
  width: 100%;
  min-width: 0;
  height: 46px;
  padding: 0 8px 0 0;
  border: 0;
  background: transparent;
  color: var(--ink);
  font: inherit;
  -webkit-appearance: none;
}
.search-form input::placeholder { color: var(--muted); opacity: 1; }
.search-form input::-webkit-search-cancel-button { display: none; }
.search-form input:focus { outline: none; }
.search-form:focus-within button[type=submit] { color: var(--ink); }
.list-dock {
  bottom: 0;
  display: flex;
  align-items: center;
  padding-bottom: calc(14px + env(safe-area-inset-bottom,0px));
}
.categories{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:0.2rem;position:relative;flex:1 1 0;min-width:0;padding:5px}
.search-trigger {
  display: flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 56px;
  height: 56px;
  margin-left: 10px;
  padding: 0;
  color: var(--ink);
  border-radius: 50%;
}
.search-trigger svg { width: 23px; height: 23px; stroke-width: 1.8; }
.article-dock-wrap { position: fixed; z-index: 2; bottom: 0; left: 0; right: 0; background: var(--paper); }
.kindle-scribe .article-dock-wrap { padding-top: 10px; }
.article-dock { position: relative; display: flex; width: calc(100% - 2 * var(--reader-gutter)); max-width: var(--reader-width); margin: 0 auto; }
.article-dock {
  padding: 5px 5px calc(19px + env(safe-area-inset-bottom,0px));
}
.categories::before, .article-dock::before {
  content: "";
  position: absolute;
  left: 0;
  right: 0;
  top: 0;
  height: 54px;
  border-radius: 28px;
  pointer-events: none;
}
.categories::before { height: 100%; border-radius: 32px; }
.categories::before, .article-dock::before, .search-trigger {
  background: var(--paper);
  border: 1px solid var(--rule);
  box-shadow: 0 3px 14px rgba(0,0,0,.07);
}
.list-dock::after, .article-dock-wrap::after {
  content: "";
  position: absolute;
  left: 0;
  right: 0;
  bottom: 100%;
  height: 18px;
  background: linear-gradient(to bottom, transparent, var(--paper));
  pointer-events: none;
}
.kindle-scribe .search-trigger, .kindle-scribe .categories::before, .kindle-scribe .article-dock::before { box-shadow: none; }
.kindle-scribe .list-dock::after, .kindle-scribe .article-dock-wrap::after { display: none; }
.categories a, .article-dock > button {
  position: relative;
  display: flex;
  flex: 1 1 0;
  align-items: center;
  justify-content: center;
  min-width: 44px;
  height: 44px;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 24px;
  font: 500 15px/1.4 var(--ui);
  color: var(--ink);
  background: transparent;
  outline-offset: -2px;
}
.categories a {
  flex-direction: column;
  height: 52px;
  border-radius: 26px;
  font: 500 12px/1.25 var(--ui);
  white-space: nowrap;
}
.category-lens { display: none; }
.categories svg { flex: none; margin-bottom: 3px; }
@media (min-width: 720px) {
  .categories a { flex-direction: row; font-size: 15px; }
  .categories svg { margin: 0 7px 0 0; }
}
.categories a[aria-current=page] {
  background: var(--ink);
  color: var(--paper);
  font-weight: 600;
  outline-offset: 2px;
}
.article-dock svg { flex: none; pointer-events: none; }
.article-dock > button[aria-busy=true] { opacity: 1; }
.article-dock-favorite[aria-pressed=true] path { fill: currentColor; }
.read-list-content > ul:not(.highlight-list) > li + li, .search-results li + li { border-top: 1px solid var(--rule); }
.item-link {
  display: block;
  padding: 22px 0;
  font: 600 1.0625rem/1.55 var(--ui);
  outline-offset: -2px;
}
.item-title { font-family: var(--ui); }
.item-link:visited { color: var(--muted); }
.item-info { display: flex; align-items: baseline; justify-content: space-between; }
.meta, .article-byline, .item-progress {
  min-width: 0;
  margin: 8px 0 0;
  color: var(--muted);
  font: 400 14px/1.55 var(--ui);
}
.meta span, .article-byline span { font-family: var(--ui); }
.item-progress { display: inline-flex; align-items: center; flex: none; margin-left: auto; padding-left: 10px; font-size: 13px; }
.item-progress svg { flex: none; margin-right: 5px; color: var(--ink); }
.item-progress circle:first-child { stroke: var(--rule); }
.highlight-source h2 {
  margin: 14px 0 6px;
  font: 600 16px/1.5 var(--ui);
}
.highlight-source h2 span {
  color: var(--muted);
  margin-left: 10px;
  font: 400 13px/1.5 var(--ui);
}
.highlight-list li + .highlight-source { margin-top: 32px; }
.highlight-list li + li:not(.highlight-source) { border-top: 1px solid var(--rule); }
.read-list-content .highlight-list .quote-row {
  display: flex;
  align-items: center;
  width: 100%;
  min-height: 60px;
  padding: 17px 0;
  margin: 0;
  font: inherit;
  text-align: left;
  color: var(--ink);
  border: 0;
  background: transparent;
}
.list-quote { flex: 1; min-width: 0; line-height: 1.75; }
.quote-row svg { color: var(--muted); margin-left: 14px; flex: none; }
.quote-row[aria-expanded] svg { transform: rotate(90deg); margin-left: 5px; }
.quote-row[aria-expanded=true] svg { transform: rotate(-90deg); }
.quote-state { margin-left: 12px; color: var(--muted); font: 13px/1.5 var(--ui); }
.highlight-orphan-actions { display: flex; flex-wrap: wrap; padding-bottom: 14px; }
.highlight-orphan-actions p { width: 100%; margin: -5px 0 10px; font: 13px/1.6 var(--ui); color: var(--muted); }
.highlight-orphan-actions a, .highlight-orphan-actions button {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  min-width: 48px;
  padding: 0 12px;
  border: 0;
  border-radius: var(--radius);
  background: var(--wash);
  font: 500 14px/1.5 var(--ui);
  color: var(--ink);
}
.highlight-orphan-actions a + a { margin-left: 8px; }
.highlight-orphan-actions a + button { margin-left: auto; }
.kindle-scribe .highlight-orphan-actions > :not(p) { border: 1px solid var(--rule); }
.reader-error, .list-empty, .read-list-content > [role=alert] {
  padding: 12vh 0 1rem;
  text-align: center;
  color: var(--muted);
  font: 15px/1.65 var(--ui);
}
.reader-error .btn + .btn { margin-left: 12px; }
.list-empty h2 { font-family: var(--ui); margin: 10px 0; font-size: 20px; color: var(--ink); }
.list-empty p { margin: 0 auto; max-width: 20em; }
.list-empty .btn { margin-top: 22px; }
.list-actions { display: flex; justify-content: center; margin: 1rem 0; font: 15px/1.5 var(--ui); color: var(--muted); }
.article-byline { margin: 0 0 1.75rem; }
.article-date { display: inline-block; }
.article-date:not(:first-child) { margin-left: 12px; }
.reader-scroll article > h1 { font: 700 1.5rem/1.4 var(--ui); margin-bottom: 12px; }
.detail-metadata { margin-bottom: 0; font: 15px/1.8 var(--ui); color: var(--muted); }
.terms-heading { margin: 0; font: 600 1.15em/1.5 var(--ui); }
@media (min-width:720px) {
  .read-list-content .item-link { font-size: 1.25rem; padding: 24px 0; }
  .meta, .article-byline { font-size: 15px; }
  .reader-scroll article > h1 { font-size: 1.875rem; }
}
@media (hover:hover) and (pointer:fine) {
  .item-link:hover .item-title { color: var(--ink); border-bottom: 1px solid var(--muted); padding-bottom: 2px; }
  .quote-row:hover .list-quote { color: var(--muted); }
  .read-bar a:hover { opacity: .65; }
  .search-trigger:hover { background: var(--rule); }
  .categories a:not([aria-current]):hover, .article-dock > button:hover, .btn:hover { background: var(--wash); }
}
.list-empty p, .search-state span { font-family: var(--ui); }
`,
  "a.metadata-link{text-decoration:underline;text-decoration-thickness:1px;text-decoration-skip-ink:none;text-underline-offset:0.28em;}",
  ".other-link{color:inherit;font:inherit;text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:0.28em;}",
  ".other-link + .other-link{margin-left:0.35em;}",
  "button.other-link{padding:0;border:0;background:transparent;cursor:pointer;}",
  ".other-link[aria-disabled=true],button.other-link:disabled{opacity:0.4;cursor:default;}",
  PIN_STYLE,
  PIN_DARK_STYLE,
  `
dialog:not([open]) { display: none; }
dialog {
  color: var(--ink);
  background: var(--paper);
  border: 1px solid var(--rule);
  border-radius: var(--panel-radius);
  overscroll-behavior: contain;
}
dialog::backdrop { background: rgba(0,0,0,.32); }
#favorite-dialog, #highlight-delete-dialog, #highlight-error {
  position: fixed;
  z-index: 12;
  top: 50%;
  left: 50%;
  width: calc(100% - 32px);
  max-width: 24rem;
  margin: 0;
  padding: 20px;
  transform: translate(-50%,-50%);
  font: 16px/1.6 var(--ui);
}
#highlight-error p, #highlight-delete-dialog p { margin: 0; }
#favorite-error:empty, #favorite-message:empty { display: none; }
.favorite-close { display: flex; width: 100%; margin-top: 20px; }
#highlight-delete-dialog p + p { margin-top: 12px; }
.highlight-delete-title { font-weight: 700; }
#highlight-delete-dialog[open] { display: flex; flex-direction: column; max-height: calc(100% - 24px); }
#highlight-delete-dialog .dialog-actions, .highlight-delete-title { flex: none; }
.highlight-delete-quote {
  flex: 0 1 auto;
  min-height: 2em;
  max-height: 12em;
  overflow-y: auto;
  overscroll-behavior: contain;
  border-left: 2px solid var(--rule);
  padding-left: 12px;
  white-space: pre-wrap;
  overflow-wrap: break-word;
}
html:not(.kindle-scribe) .highlight-delete-quote {
  background:
    linear-gradient(to bottom, var(--paper) 25%, transparent) top / 100% 22px no-repeat local,
    linear-gradient(to top, var(--paper) 25%, transparent) bottom / 100% 22px no-repeat local,
    linear-gradient(to bottom, var(--rule), transparent) top / 100% 6px no-repeat scroll,
    linear-gradient(to top, var(--rule), transparent) bottom / 100% 6px no-repeat scroll;
}
.highlight-delete-quote:focus { outline: none; }
html:not([data-reader-pointer]) .highlight-delete-quote:focus { border-color: var(--ink); }
.dialog-actions, #highlight-error div { display: flex; justify-content: flex-end; margin-top: 20px; }
.dialog-actions button + button, #highlight-error button + button { margin-left: 8px; }
.relocate-bar {
  flex: none;
  padding-top: calc(8px + env(safe-area-inset-top,0px));
  padding-bottom: 8px;
  border-bottom: 1px solid var(--rule);
  background: var(--paper);
  font: 14px/1.5 var(--ui);
}
.relocate-bar-actions { display: flex; align-items: center; justify-content: flex-end; margin-top: 6px; }
.relocate-bar-quote { margin: 0; max-height: 3em; font-weight: 700; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.relocate-bar-note { margin: 4px 0 0; color: var(--muted); }
.relocate-bar-actions button { padding: 6px 8px; margin-left: 6px; }
.relocate-bar-actions .relocate-remove { margin-left: 0; margin-right: auto; border-color: transparent; color: var(--muted); font-weight: 400; }
.relocate-bar-actions .relocate-update { background: var(--accent); color: var(--on-accent); }
.related-header { text-align: center; }
.search-body:focus { outline: none; }
.search-snippet { display: block; margin-top: 6px; font: 400 14px/1.6 var(--ui); overflow-wrap: break-word; }
.search-state, .search-more { font: 14px/1.6 var(--ui); color: var(--muted); }
.search-state { margin: 20px 0; text-align: center; }
.search-state .btn { display: flex; margin: 12px auto 0; }
.search-results .item-link { padding: 16px 0; font-size: 17px; }
.search-more { display: flex; align-items: center; justify-content: center; margin: 8px 0 4px; }
.search-more[role=alert] .btn { margin-left: 8px; flex: none; }
`,
  "img{max-width:100%;height:auto;display:block;margin:1rem 0;}",
  // Mobile article images may extend beyond the reading column to the screen edges.
  "@media (max-width:440px){@supports (container-type:inline-size) and (width:100cqw){html{container-type:inline-size;}.excerpt-body img{width:100cqw;max-width:none;margin-left:calc(50% - 50cqw);}}}",
  "@media (max-width:440px){.reader-scroll .excerpt-body img{width:calc(100% + 2 * var(--reader-gutter) + var(--translation-indent,0px));max-width:none;margin-left:calc(0px - var(--reader-gutter) - var(--translation-indent,0px));}}",
  "hr{border:0;border-top:1px solid var(--rule);margin:1.5rem 0;}",
  "cite{font-style:normal;font-weight:700;}",

  `
.reading-progress {
  flex: none;
  padding-top: calc(8px + env(safe-area-inset-top,0px));
  padding-bottom: var(--progress-after);
  --progress-muted: var(--muted);
}
.progress-line { position: relative; }
.progress-line [role=status] { position: absolute; right: 0; top: 12px; color: var(--progress-muted); font: 12px/14px var(--ui); }
.progress { flex: 1; display: flex; align-items: center; height: 18px; pointer-events: none; }
.progress[data-start] { opacity: 0; }
.progress-track { flex: 1; height: 3px; background: var(--progress-track, var(--rule)); overflow: hidden; border-radius: 2px; }
.progress-bar { display: block; height: 100%; background: var(--accent); transform-origin: left center; }
.progress-sync {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: var(--progress-sync-height);
  margin-top: var(--progress-sync-gap);
  color: var(--progress-muted);
  font: 14px/1.5 var(--ui);
}
`,
  ".progress-sync-actions{display:flex;flex:none;margin-left:8px}",
  ".progress-sync button{min-width:48px;height:var(--progress-sync-height);margin:0;padding:0;border:0;background:transparent;color:var(--article-ink);font:inherit;font-size:15px;cursor:pointer;touch-action:manipulation}",
  ".progress-sync button:first-child{margin-right:10px;font-weight:600;color:var(--accent)}",
  ".progress-sync button+button{position:relative;padding-left:10px;text-align:right;color:var(--progress-muted)}",
  '.progress-sync button+button::before{content:"";position:absolute;top:50%;left:1px;height:12px;margin-top:-6px;border-left:1px solid var(--rule)}',
  "#search-dialog:not([open]){display:none;}",
  `
#search-dialog[open]:not(.article-sheet) {
  position: fixed;
  top: var(--search-viewport-top,0px);
  right: auto;
  bottom: auto;
  left: 0;
  display: flex;
  flex-direction: column;
  width: 100%;
  height: var(--search-viewport-height,100%);
  max-width: none;
  max-height: none;
  margin: 0;
  padding: 0;
  overflow: hidden;
  border: 0;
  border-radius: 0;
}
#search-dialog:not(.article-sheet) .search-body {
  flex: 1 1 auto;
  min-height: 0;
  margin: 0;
  padding: 4px 16px 16px;
  padding-top: calc(4px + env(safe-area-inset-top,0px));
  padding-right: calc(16px + env(safe-area-inset-right,0px));
  padding-left: calc(16px + env(safe-area-inset-left,0px));
  overflow-y: auto;
  overscroll-behavior-y: contain;
}
#search-dialog:not(.article-sheet) .search-body > * {
  max-width: var(--reader-width);
  margin-left: auto;
  margin-right: auto;
}
#search-dialog:not(.article-sheet) .search-body > .search-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-height: 100%;
  margin-top: 0;
  margin-bottom: 0;
}
.search-draft {
  max-width: var(--reader-width);
  margin: 0 auto 6px;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  color: var(--muted);
  font: 14px/1.5 var(--ui);
}
`,
  "#search-dialog:modal{overscroll-behavior:contain;}",
  ".reader-article{--article-ink:var(--ink);--article-paper:var(--paper)}",
  ".article-sheet:not([open]){display:none}",
  `
.article-sheet[open] {
  position: fixed;
  top: auto;
  right: 0;
  bottom: 0;
  left: 0;
  display: flex;
  flex-direction: column;
  width: 100%;
  max-width: 405px;
  max-height: 75%;
  max-height: calc(75% - env(safe-area-inset-top,0px));
  margin: 0 auto;
  padding: 0 16px 8px;
  padding-bottom: calc(8px + env(safe-area-inset-bottom,0px));
  overflow: hidden;
  overscroll-behavior: contain;
  border: 1px solid var(--rule);
  border-bottom: 0;
  border-radius: var(--panel-radius) var(--panel-radius) 0 0;
  color: var(--article-ink);
  background: var(--article-paper);
  text-align: left;
}
@media (min-width:440px) { .article-sheet[open] { padding-right: 20px; padding-left: 20px; } }
@media (min-width:720px) { #search-dialog.article-sheet[open], #share-dialog.article-sheet[open] { max-width: 616px; } }
.article-sheet-grip {
  display: flex;
  flex: none;
  height: 28px;
  align-items: center;
  justify-content: center;
  cursor: grab;
  touch-action: none;
  -webkit-user-select: none;
  user-select: none;
}
.article-sheet-grip::before { content: ""; width: 36px; height: 4px; border-radius: 2px; background: var(--muted); opacity: .6; }
.article-sheet[data-sheet-dragging] { transform: translateY(var(--sheet-drag,0px)); }
html:not(.kindle-scribe) .article-sheet[open][data-sheet-dragging] { animation: none!important; }
.article-sheet-header { flex: none; margin: 0 0 8px; }
.article-sheet-header h2 { margin: 0; font: 600 16px/1.35 var(--ui); }
.article-sheet-scroll, .article-sheet .search-body { flex: 0 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior-y: none; }
/* The paper layer moves with the content and covers the shadow at the end. */
html:not(.kindle-scribe) #share-dialog .article-sheet-scroll {
  background:
    linear-gradient(transparent, var(--paper) 55%) center bottom / 100% 36px no-repeat local,
    radial-gradient(ellipse farthest-side at bottom, var(--rule), transparent) center bottom / 100% 16px no-repeat scroll;
}
.article-sheet .search-body { padding-top: 0; }
.article-sheet-actions { display: flex; flex: none; align-items: stretch; padding: 14px 0 6px; }
@media (max-height: 240px) { .article-sheet-actions { padding: 6px 0 0; } }
.article-sheet button.article-panel-close, #share-dialog .share-dialog-copy, #reading-mode-dialog .reading-mode-options button {
  display: flex;
  align-items: center;
  justify-content: center;
  margin: 0;
  border: 0;
  color: inherit;
  background: transparent;
  font: 600 15px/1.2 var(--ui);
  outline-offset: -3px;
  -webkit-tap-highlight-color: transparent;
}
.article-sheet button.article-panel-close {
  flex: 1 1 auto;
  min-width: 88px;
  min-height: 44px;
  padding: 0 12px;
  border: 1px solid var(--rule);
  border-radius: var(--radius);
  background: var(--wash);
}
#search-dialog.article-sheet[open] {
  bottom: calc(100% - var(--search-viewport-top,0px) - var(--search-viewport-height,100%));
  max-height: calc(var(--search-viewport-height,100%) * .75 - env(safe-area-inset-top,0px));
}
#search-dialog.article-sheet .search-bar { padding: 8px 0 6px; }
#search-dialog.article-sheet .search-bar-row { max-width: none; }
#search-dialog.article-sheet .search-state { margin: 10px 0 16px; }
#search-dialog.article-sheet .article-sheet-header { margin: 0; padding-bottom: 6px; }
#search-dialog.article-sheet .item-link { padding: 17px 0; font-size: 16px; }
#search-dialog.article-sheet .meta { margin-top: 5px; font-size: 13px; }

#reading-mode-dialog {
  position: fixed;
  top: auto;
  bottom: calc(80px + env(safe-area-inset-bottom,0px));
  width: calc(100% - 2 * var(--reader-gutter));
  max-width: 322px;
  max-height: calc(100% - 90px - env(safe-area-inset-bottom,0px));
  margin: 0 auto;
  padding: 6px 14px 14px;
  box-shadow: 0 5px 24px rgba(0,0,0,.1);
}
@media (max-height: 240px) {
  #reading-mode-dialog { bottom: 8px; max-height: calc(100% - 16px); }
  #favorite-dialog, #highlight-error, #highlight-delete-dialog[open] { max-height: calc(100% - 12px); padding: 10px 16px; }
  #highlight-delete-dialog p + p, .dialog-actions, #highlight-error div, .favorite-close { margin-top: 6px; }
  .article-sheet[open], #search-dialog.article-sheet[open] { max-height: calc(100% - 6px); }
  .article-sheet-grip { height: 16px; }
}
#reading-mode-dialog::backdrop { background: rgba(0,0,0,.07); }
#reading-mode-dialog .article-sheet-header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 4px; }
.reading-mode-close { display: flex; justify-content:center; align-items:center; width:44px; height:44px; padding:0; margin-right:-10px; background:transparent; color:inherit; border:0; }
.kindle-scribe #reading-mode-dialog { box-shadow:none; }
@media (prefers-color-scheme:dark) { html:not(.kindle-scribe) #reading-mode-dialog::backdrop { background:rgba(0,0,0,.25); } }
`,
  ".reading-mode-options{display:flex;padding:3px;background:var(--wash);border-radius:var(--radius);border:1px solid var(--rule)}",
  "#reading-mode-dialog .reading-mode-options button{flex:1 1 0;min-width:0;min-height:44px;border-radius:8px;padding:0 4px;white-space:nowrap}",
  "#reading-mode-dialog .reading-mode-options button:last-child{flex-grow:1.35}",
  '#reading-mode-dialog .reading-mode-options button[aria-pressed="true"],#share-dialog .share-dialog-copy{color:var(--on-accent);background:var(--accent);font-family:var(--ui);font-weight:700}',
  `
.share-link-row { display: flex; align-items: center; padding: 0 12px; background: var(--wash); border-radius: var(--radius); }
.share-link-row svg { flex: none; margin-right: 10px; color: var(--muted); }
.share-dialog-url {
  flex: 1 1 auto;
  min-width: 0;
  padding: 13px 0;
  overflow-wrap: break-word;
  font: 15px/1.45 var(--ui);
  -webkit-user-select: all;
  user-select: all;
}
.share-dialog-url span { white-space: nowrap; font-family: var(--ui); }
.share-dialog-copy span { font-family: var(--ui); }
.share-dialog-url:focus { outline: 2px solid currentColor; outline-offset: -2px; }
#share-dialog .article-panel-close { flex: 1 1 0; }
#share-dialog .share-dialog-copy { flex: 2 1 0; min-height: 46px; margin-left: 10px; padding: 0 12px; border-radius: var(--radius); }
`,
  ".share-dialog-copy svg{flex:none;margin-right:9px}",
  ".share-dialog-status{margin:0;font-size:14px}",
  ".share-dialog-status:not(:empty){margin-top:8px}",
  // Silk 80 collapses a zero flex basis inside an auto-height dialog with only max-height.
  // Size from the content first, then allow the result pane to shrink and scroll.
  ".search-body{flex:1 1 auto;min-height:0;overflow-y:auto;overscroll-behavior:contain;padding-top:0.5rem;}",
  ".keyboard-only:not(:focus){position:absolute!important;width:1px!important;height:1px!important;min-width:0!important;min-height:0!important;min-inline-size:0!important;min-block-size:0!important;padding:0!important;margin:-1px!important;overflow:hidden;clip:rect(0,0,0,0);clip-path:inset(50%);white-space:nowrap;border:0!important;pointer-events:none}@supports selector(:focus-visible){.keyboard-only:not(:focus-visible){position:absolute!important;width:1px!important;height:1px!important;min-width:0!important;min-height:0!important;min-inline-size:0!important;min-block-size:0!important;padding:0!important;margin:-1px!important;overflow:hidden;clip:rect(0,0,0,0);clip-path:inset(50%);white-space:nowrap;border:0!important;pointer-events:none}}",
  ".reader-toast{position:fixed;z-index:4;bottom:24px;bottom:calc(24px + env(safe-area-inset-bottom,0px));left:50%;transform:translateX(-50%);padding:7px 16px;border:1px solid var(--ink);border-radius:20px;color:var(--paper);background:var(--ink);font:14px/1.5 var(--ui);white-space:nowrap;pointer-events:none}.reader-toast:not([data-visible]){display:none}.article-dock-wrap~.reader-toast{bottom:86px;bottom:calc(86px + env(safe-area-inset-bottom,0px))}",

  ".excerpt-body{position:relative}",
  "mark.hl{background:none;color:inherit;border-bottom:2px solid var(--accent)}",
  '.excerpt-body mark.hl[data-arrival]::before{content:"";position:absolute;left:-14px;width:6px;height:6px;margin-top:0.68em;border-radius:50%;background:currentColor;pointer-events:none}',
  ".excerpt-body[data-hold] mark.hl{padding-top:0.25em;cursor:pointer}",

  ZEN_STYLE,
  wordbookStyle,
  SETTINGS_STYLE,

  "#explanation-text ul{list-style:disc}#explanation-text ol{list-style:decimal}#explanation-text ul,#explanation-text ol{padding-left:1.5em}#explanation-text li,#explanation-text li:last-child{border:0;padding:0;margin:0}#explanation-text h1,#explanation-text h2,#explanation-text h3,#explanation-text h4,#explanation-text h5,#explanation-text h6{font:700 1.1em/1.5 var(--ui);margin:1.4em 0 .5em}#explanation-text blockquote{border-left:2px solid var(--rule);margin:0.85em 0;padding-left:0.75em}#explanation-text pre{overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere}#explanation-text pre,#explanation-text code{font-family:monospace;font-size:0.95em}",
  ".reader-surface{display:flow-root;min-height:100vh;padding:1.25rem var(--reader-gutter) 2.5rem}html.reader-list{scroll-padding-top:var(--list-header-height);scroll-padding-bottom:calc(76px + env(safe-area-inset-bottom,0px));overscroll-behavior-y:contain}body.reader-list{padding:0}.reader-surface.reader-list{padding-top:var(--list-header-height);padding-bottom:calc(8rem + env(safe-area-inset-bottom,0px));}",
  ".reader-scroll{flex:1 1 auto;min-height:0;overflow:auto;overscroll-behavior-y:contain;padding-bottom:2.5rem;scrollbar-width:none;-ms-overflow-style:none;}.reader-scroll::-webkit-scrollbar{display:none;width:0;height:0;}",
  ".reader-scroll[data-dock]{--progress-scroll-compensation:calc(var(--progress-sync-height) + var(--progress-sync-gap));padding-bottom:calc(100px + var(--progress-scroll-compensation));padding-bottom:calc(100px + var(--progress-scroll-compensation) + env(safe-area-inset-bottom,0px))}",
  ".reading-progress[data-sync]~.reader-scroll[data-dock]{--progress-scroll-compensation:0px}",
  // Chrome 73-80 drop :has(). The article and list routes set these classes so both engines share one layout.
  "html.reader-article,body.reader-article{height:100%;overflow:hidden;}body.reader-article{padding:0;}.reader-surface.reader-article{display:flex;flex-direction:column;height:100vh;height:100dvh;min-height:0;padding:0;overflow:hidden;}",
  ".reader-surface.reader-article{--progress-after:8px;--progress-sync-height:44px;--progress-sync-gap:3px}",

  `
@media (prefers-reduced-motion:no-preference) {
  html:not(.kindle-scribe) .categories { isolation: isolate; }
  html:not(.kindle-scribe) .categories a {
    z-index: 1;
    color: #fff;
    mix-blend-mode: difference;
    background: transparent;
    -webkit-tap-highlight-color: transparent;
  }
  html:not(.kindle-scribe) .categories a:not([aria-current]):hover { background: transparent; opacity: .74; }
  html:not(.kindle-scribe) .category-lens {
    display: block;
    position: absolute;
    grid-column: 1 / 2;
    grid-row: 1 / 2;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
    transition: transform 380ms cubic-bezier(.23,.8,.28,1.08)!important;
  }
  html:not(.kindle-scribe) .category-lens::before {
    content: "";
    display: block;
    height: 100%;
    border-radius: 28px;
    background: linear-gradient(115deg, transparent 28%, rgba(255,255,255,.19) 47%, transparent 65%) var(--ink) var(--shine, 0%) 50% / 200% 100%;
    box-shadow: inset 0 1px 2px rgba(255,255,255,.5), inset 0 -1px 2px rgba(0,0,0,.16), 0 2px 6px rgba(0,0,0,.13);
    transition: transform 300ms ease-out, background-position 420ms ease!important;
  }
  html:not(.kindle-scribe) .categories:active .category-lens::before {
    transform: scale(1.05);
    transition-duration: 80ms!important;
  }
  .categories a:nth-child(2)[aria-current=page] ~ .category-lens {
    transform: translateX(calc(100% + .2rem));
    --shine: 50%;
  }
  .categories a:nth-child(3)[aria-current=page] ~ .category-lens {
    transform: translateX(calc(200% + .4rem));
    --shine: 100%;
  }
  html:not(.kindle-scribe) .article-dock,
  html:not(.kindle-scribe) .article-sheet[open] {
    animation: reader-rise 150ms ease-out!important;
  }
  html:not(.kindle-scribe) #search-dialog[open]:not(.article-sheet) .search-body {
    animation: reader-search-in 130ms ease-out!important;
  }
  html:not(.kindle-scribe) .search-trigger,
  html:not(.kindle-scribe) .article-dock > button,
  html:not(.kindle-scribe) .categories a,
  html:not(.kindle-scribe) .item-link {
    transition: background-color 120ms ease, opacity 100ms ease!important;
  }
}
@keyframes reader-rise { from { opacity: 0; transform: translateY(6px); } }
@keyframes reader-search-in { from { opacity: 0; transform: translateY(-4px); } }
`,
  ".read-list{position:relative}.read-list-content{transform:translateY(var(--pull-offset,0px))}.pull-refresh{position:absolute;top:0;right:0;bottom:auto;left:0;display:grid;place-items:center;height:44px;pointer-events:none;opacity:var(--pull-progress,0);transform:translateY(calc(var(--pull-offset,0px) - 44px))}.pull-refresh-dots{display:flex;align-items:center;}.pull-refresh-dots>span+span{margin-left:6px}.pull-refresh-dots>span{display:block;width:5px;height:5px;border-radius:50%;background:currentColor;opacity:0.4}[data-pull-state=ready] .pull-refresh-dots>span,[data-pull-state=refreshing] .pull-refresh-dots>span{opacity:1}",
  "@media (prefers-reduced-motion:no-preference){.read-list-content{transition:transform 260ms cubic-bezier(0.22,1,0.36,1)!important}.pull-refresh{transition:transform 260ms cubic-bezier(0.22,1,0.36,1),opacity 180ms ease!important}[data-pull-dragging] .read-list-content,[data-pull-dragging] .pull-refresh{transition:none!important}[data-pull-state=refreshing] .pull-refresh-dots>span{animation:refresh-dot 1s ease-in-out infinite!important}[data-pull-state=refreshing] .pull-refresh-dots>span:nth-child(2){animation-delay:120ms!important}[data-pull-state=refreshing] .pull-refresh-dots>span:nth-child(3){animation-delay:240ms!important}}",
  "@keyframes refresh-dot{0%,60%,100%{transform:translateY(0);opacity:0.35}30%{transform:translateY(-4px);opacity:1}}",
  ".loading{position:fixed;padding:0 16px;text-align:center;top:0;right:0;bottom:0;left:0;z-index:1;display:flex;justify-content:center;align-items:center;margin:0;color:var(--muted);font:15px/1.5 var(--ui);pointer-events:none}",
  `
.reader-spinner {
  display: inline-block;
  position: relative;
  width: 18px;
  height: 18px;
  flex: none;
  vertical-align: middle;
}
.reader-spinner::before, .reader-spinner::after {
  content: "";
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  border: 2px solid currentColor;
  border-radius: 50%;
}
.reader-spinner::before { opacity: .2; }
.reader-spinner::after { border-right-color: transparent; border-bottom-color: transparent; }
.loading .reader-spinner { width: 26px; height: 26px; }
.article-dock .reader-spinner { width: 20px; height: 20px; }
.reader-toast[data-busy] { display: flex; align-items: center; justify-content: center; width: 36px; height: 36px; padding: 0; }
@keyframes reader-spin { to { transform: rotate(360deg); } }
.loader { position: relative; width: 48px; height: 48px; color: var(--ink); }
.loader::before, .loader::after {
  content: "";
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  border: 2px solid;
  border-radius: 50%;
  opacity: .4;
}
.loader::after { transform: scale(.5); }
@media (prefers-reduced-motion: no-preference) {
  .reader-spinner::after { animation: reader-spin .8s linear infinite!important; }
  .loader::before, .loader::after { animation: reader-pulse 2s linear infinite!important; }
  .loader::after { animation-delay: -1s!important; }
}
@keyframes reader-pulse {
  from { transform: scale(0); opacity: .4; }
  to { transform: scale(1); opacity: 0; }
}
`,
  "html.kindle-scribe .read-list-content,html.kindle-scribe .pull-refresh,html.kindle-scribe [data-pull-state] .pull-refresh-dots>span{animation:none!important;transition:none!important}",
  // color-scheme is Chrome 98+. Silk 80 ignores it, so the dark palette is overridden directly.
  // The html background is set with the scheme so text and canvas stay a matched pair.
  "html.kindle-scribe{color-scheme:only light;background-color:#fff;color:#000;}",
  "@media (prefers-color-scheme:dark){html.kindle-scribe,html.kindle-scribe body{color:#000;background-color:#fff;}}",
  `
/* Pointer activation keeps DOM focus. Text inputs keep their own editing cues. */
html[data-reader-pointer] body button:focus,
html[data-reader-pointer] body a:focus,
html[data-reader-pointer] body [role=button]:focus,
html[data-reader-pointer] body input[type=radio]:focus,
html[data-reader-pointer] body [data-paragraph]:focus,
html[data-reader-pointer] body .share-dialog-url:focus {
  outline: none;
}
html:not([data-reader-pointer]) [data-paragraph]:focus { outline: none; box-shadow: -3px 0 var(--ink); }
.read-bar a:focus, .search-trigger:focus, .categories a:focus, .article-dock > button:focus {
  position: relative;
  outline: none;
}
html:not([data-reader-pointer]) .read-bar a:focus::after,
html:not([data-reader-pointer]) .search-trigger:focus::after,
html:not([data-reader-pointer]) .categories a:focus::after,
html:not([data-reader-pointer]) .article-dock > button:focus::after {
  content: "";
  position: absolute;
  bottom: 3px;
  left: 50%;
  width: 18px;
  margin-left: -9px;
  border-bottom: 2px solid currentColor;
  pointer-events: none;
}
`,
].join("");
