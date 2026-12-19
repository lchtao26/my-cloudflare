export const SETTINGS_STYLE = `
.reader-surface.settings-page {
  min-height: calc(100vh - 2.5rem);
  margin-top: -1.25rem;
  padding: 0 0 env(safe-area-inset-bottom, 0px);
  color: var(--ink);
}
.settings-header, .read-bar.settings-header {
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  height: var(--list-header-height);
  padding-top: env(safe-area-inset-top, 0px);
}
.settings-header h1 {
  margin: 0;
  text-align: center;
  font: 600 18px/1.35 var(--ui);
}
.settings-header h1:focus { outline: none; }
.settings-back, .settings-button {
  display: inline-flex;
  min-height: 44px;
  min-width: 44px;
  align-items: center;
  justify-content: center;
  font: 500 14px/1.4 var(--ui);
}
.settings-header .settings-back { justify-self: start; margin-left: -10px; border-radius: 24px; }
.settings-session, .settings-status, .settings-page .loading {
  min-height: 100px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 0 24px;
}
.settings-profile { display: flex; align-items: center; }
.settings-avatar { flex: none; width: 54px; height: 54px; border-radius: 50%; overflow: hidden; }
.settings-identity { margin-left: 14px; }
.settings-identity strong { font: 600 18px/1.35 var(--ui); }
.settings-identity span, .settings-detail {
  display: block;
  margin-top: 4px;
  color: var(--muted);
  font: 400 13px/1.5 var(--ui);
}
.settings-page .loading { position: static; justify-content: center; }
.settings-page p { margin: 0; font: 15px/1.6 var(--ui); }
.settings-button {
  min-width: 80px;
  padding: 0 15px;
  border: none;
  border-radius: 24px;
  color: var(--ink);
  background: var(--wash);
  white-space: nowrap;
}
.settings-primary { background: var(--ink); color: var(--paper); }
.settings-session-actions { display: flex; }
.settings-session[data-confirming] { display: block; padding-bottom: 20px; }
.settings-session[data-confirming] p { margin: 22px 0 12px; }
.settings-session-actions .settings-button { flex: 1; }
.settings-session-actions button + button { margin-left: 12px; }
.settings-detail { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.settings-library { display: flex; margin-bottom: 40px; }
.settings-tile {
  display: block;
  flex: 1 1 0;
  min-width: 0;
  text-align: left;
  padding: 18px;
  border: 0;
  background: var(--wash);
  color: var(--ink);
  border-radius: 18px;
}
.settings-tile + .settings-tile { margin-left: 12px; }
.settings-tile > svg:first-child { display: block; margin-bottom: 18px; }
.settings-tile > svg:last-child { position: absolute; right: 14px; top: 21px; color: var(--muted); }
.settings-tile .settings-label { font: 600 17px/1.4 var(--ui); }
.settings-api { padding-bottom: 24px; }
.settings-api h2 { margin: 0 0 6px; font: 500 14px/1.5 var(--ui); color: var(--muted); }
.settings-api li { display: flex; align-items: center; }
.settings-api a {
  flex: 1;
  min-width: 0;
  padding: 14px 0;
  font: 500 16px/1.4 var(--ui);
}
.settings-api code {
  display: block;
  margin-top: 4px;
  color: var(--muted);
  font: 12px/1.5 Menlo, Consolas, monospace;
  overflow-wrap: break-word;
}
.settings-copy {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  min-width: 44px;
  min-height: 44px;
  margin-right: -3px;
  padding: 3px;
  border: 0;
  border-radius: 50%;
  color: var(--ink);
  background: transparent;
}
.settings-copy svg { box-sizing: content-box; padding: 10px; border-radius: 50%; background: var(--wash); }
.settings-copy span {
  white-space: nowrap;
  font: 500 12px/1.5 var(--ui);
}
.settings-copy span:not(:empty) { margin: 0 9px 0 5px; }
.settings-copy span:not(:empty) + svg { color: var(--paper); background: var(--ink); }
.settings-edition {
  display: flex;
  align-items: center;
  padding: 19px 0;
  border-top: 1px solid var(--rule);
}
.settings-edition .settings-label { flex: 1; min-width: 0; font: 500 16px/1.4 var(--ui); }
.settings-edition > svg { flex: none; margin-left: 12px; color: var(--muted); }
@media (max-width: 360px) {
  .settings-tile { padding: 14px; }
  .settings-avatar { width: 44px; height: 44px; }
  .settings-identity { margin-left: 10px; }
  .settings-identity span { font-size: 12px; }
  .settings-button { min-width: 68px; padding: 0 11px; }
}
.settings-page a, .settings-page button { position: relative; outline: none; }
html:not([data-reader-pointer]) .settings-page a:focus::after,
html:not([data-reader-pointer]) .settings-page button:focus::after {
  content: "";
  position: absolute;
  left: 50%;
  bottom: 4px;
  width: 16px;
  margin-left: -8px;
  border-bottom: 2px solid currentColor;
}
html:not([data-reader-pointer]) .settings-page .settings-edition:focus::after,
html:not([data-reader-pointer]) .settings-page .settings-api a:focus::after { left: 8px; bottom: 6px; }
html:not([data-reader-pointer]) .settings-page .settings-copy:focus::after { left: auto; right: 14px; bottom: 1px; }
.kindle-scribe .settings-button, .kindle-scribe .settings-tile { border: 1px solid var(--rule); }
@media (hover:hover) and (pointer:fine) {
  .settings-edition:hover { color: var(--muted); }
  .settings-api a:hover code { color: var(--ink); text-decoration: underline; }
  .settings-tile:hover, .settings-button:not(.settings-primary):hover { background: var(--rule); }
  .settings-copy:hover svg { background: var(--rule); }
  .settings-header .settings-back:hover { background: var(--wash); }
}
`;
