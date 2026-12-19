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
  min-height: 120px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 22px 0 32px;
  border-bottom: 1px solid var(--rule);
}
.settings-profile { display: flex; align-items: center; }
.settings-avatar { flex: none; border-radius: 50%; overflow: hidden; }
.settings-identity { margin-left: 14px; }
.settings-identity strong { font: 600 20px/1.35 var(--ui); }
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
.settings-row {
  display: flex;
  align-items: center;
  width: 100%;
  padding: 19px 0;
  margin: 0;
  border: 0;
  color: var(--ink);
  background: transparent;
  text-align: left;
}
.settings-label { flex: 1; min-width: 0; font: 500 16px/1.4 var(--ui); }
.settings-detail { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.settings-row > svg { flex: none; margin-left: 12px; color: var(--muted); }
.settings-section { border-top: 1px solid var(--rule); }
.settings-value {
  position: relative;
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  margin-left: 12px;
  min-width: 90px;
  min-height: 34px;
  padding: 0 10px 0 13px;
  border-radius: 18px;
  background: var(--wash);
  color: var(--ink);
  font: 500 14px/1.4 var(--ui);
}
.settings-value svg { margin-left: 6px; color: var(--muted); transform: rotate(90deg); }
.settings-row[aria-expanded=true] .settings-value svg { transform: rotate(-90deg); }
@media (max-width: 360px) {
  .settings-avatar { width: 44px; height: 44px; }
  .settings-identity { margin-left: 10px; }
  .settings-identity span { font-size: 12px; }
  .settings-button { min-width: 68px; padding: 0 11px; }
}
#provider-options { padding-bottom: 18px; }
#provider-options [role=radiogroup] { display: flex; padding: 3px; background: var(--wash); border-radius: 13px; }
.settings-option { flex: 1; cursor: pointer; position: relative; touch-action: manipulation; }
.settings-option input { position: absolute; width: 1px; height: 1px; margin: 0; opacity: 0; }
.settings-option span {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  font: 500 14px/1.4 var(--ui);
  border-radius: 10px;
}
.settings-option input:checked + span { background: var(--paper); box-shadow: 0 1px 3px rgba(0,0,0,.12); font-weight: 600; }
@media (prefers-color-scheme: dark) {
  .settings-option input:checked + span { background: #414141; }
}
.settings-option[data-unavailable] { color: var(--muted); cursor: default; }
#settings-provider-unavailable { margin-top: 8px; color: var(--muted); font-size: 13px; }
.settings-page a, .settings-page button { position: relative; outline: none; }
.settings-option input:focus { outline: none; }
html:not([data-reader-pointer]) .settings-page a:focus::after,
html:not([data-reader-pointer]) .settings-row[aria-haspopup]:focus::after,
html:not([data-reader-pointer]) .settings-page .settings-button:focus::after,
html:not([data-reader-pointer]) .settings-row:focus .settings-value::after,
html:not([data-reader-pointer]) .settings-option input:focus + span::after {
  content: "";
  position: absolute;
  left: 50%;
  bottom: 4px;
  width: 16px;
  margin-left: -8px;
  border-bottom: 2px solid currentColor;
}
html:not([data-reader-pointer]) .settings-page .settings-row:focus::after { left: 8px; bottom: 10px; }
.kindle-scribe .settings-button, .kindle-scribe .settings-value, .kindle-scribe #provider-options [role=radiogroup] { border: 1px solid var(--rule); }
.kindle-scribe .settings-option input:checked + span { color: var(--paper); background: var(--ink); box-shadow: none; }
@media (hover:hover) and (pointer:fine) {
  .settings-row:not([aria-expanded]):hover { color: var(--muted); }
  .settings-section button:hover .settings-value { background: var(--rule); }
  .settings-header .settings-back:hover { background: var(--wash); }
}
@media (forced-colors: active) {
  .settings-option input:checked + span { border: 2px solid currentColor; }
}
`;
