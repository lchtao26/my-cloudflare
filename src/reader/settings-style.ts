export const SETTINGS_STYLE = `
.reader-surface.settings-page {
  --settings-muted: #555;
  --settings-rule: #c8c8c8;
  --settings-paper: #fff;
  min-height: calc(100vh - 2.5rem);
  margin-top: -1.25rem;
  padding: 0;
  padding-bottom: env(safe-area-inset-bottom, 0px);
}
.settings-header {
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  padding-top: env(safe-area-inset-top, 0px);
  border-bottom: 1px solid var(--settings-rule);
}
.settings-header h1 {
  margin: 0;
  text-align: center;
  font-size: 1.0625rem;
}
.settings-back,
.settings-page .settings-button {
  display: inline-flex;
  min-height: 44px;
  align-items: center;
  color: inherit;
  font: 14px/1.4 sans-serif;
  cursor: pointer;
}
.settings-back {
  justify-self: start;
  padding-right: 10px;
}
.settings-back:visited { color: inherit; }
.settings-back svg { flex: none; margin-right: 3px; }
.settings-section, .settings-status { margin: 1.5rem 0 0; }
.settings-section h2 {
  display: flex;
  align-items: center;
  min-height: 32px;
  margin: 0 0 6px;
  font: 600 15px/1.5 sans-serif;
}
.settings-section h2 svg { flex: none; margin-right: 6px; }
#settings-provider-unavailable {
  margin: 10px 0 0;
  color: var(--settings-muted);
  font: 14px/1.5 sans-serif;
}
.settings-option {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 56px;
  border-top: 1px solid var(--settings-rule);
  cursor: pointer;
  touch-action: manipulation;
  -webkit-tap-highlight-color: transparent;
}
.settings-option:last-child { border-bottom: 1px solid var(--settings-rule); }
.settings-option input {
  -webkit-appearance: none;
  appearance: none;
  order: 1;
  flex: none;
  width: 19px;
  height: 19px;
  margin: 0 2px 0 12px;
  padding: 3px;
  border: 1px solid currentColor;
  border-radius: 50%;
  background-color: transparent;
  background-clip: content-box;
  color: inherit;
  cursor: inherit;
}
.settings-option input:checked { background-color: currentColor; }
.settings-option input:checked + span { font-weight: 700; }
.settings-option input:disabled { border-style: dashed; }
.settings-option[data-unavailable] {
  color: var(--settings-muted);
  cursor: default;
}
.settings-page .settings-button {
  justify-content: center;
  min-width: 44px;
  padding: 0 12px;
  border: 1px solid transparent;
  border-radius: 22px;
  background: transparent;
}
.settings-page .settings-cancel {
  border-color: currentColor;
  background: #111;
  color: var(--settings-paper);
}
.settings-page :focus { outline-color: currentColor; outline-offset: 2px; }
.settings-page h1:focus { outline: none; }
.settings-session {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  padding-top: 4px;
  border-top: 1px solid var(--settings-rule);
}
.settings-session p { margin: 0; }
.settings-session-actions { display: flex; margin-left: auto; }
.settings-session[data-confirming] {
  flex-direction: column;
  align-items: stretch;
  padding-top: 12px;
}
.settings-session[data-confirming] .settings-session-actions {
  justify-content: space-between;
  margin: 8px 0 0;
}
.settings-cancel:focus { outline-color: var(--settings-muted); }
@media (prefers-color-scheme: dark) {
  html:not(.kindle-scribe) .settings-page {
    --settings-muted: #aaa;
    --settings-rule: #767676;
    --settings-paper: #111;
  }
  html:not(.kindle-scribe) .settings-page .settings-cancel {
    background: #eee;
  }
}
`;
