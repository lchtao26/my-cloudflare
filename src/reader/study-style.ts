export const studyStyle = `
#study-dialog { --study-muted: #555; }
.study-scroll:focus, .study-entry:focus { outline: none; }
.study-page {
  padding-top: 40px;
  padding-top: calc(40px + env(safe-area-inset-top, 0px));
  padding-bottom: 24px;
  font-size: 18px;
  line-height: 1.9;
  overflow-wrap: break-word;
}
.study-quote { margin: 0 0 36px; padding: 0; border: 0; }
.study-quote p {
  margin: 0;
  font-size: 21px;
  line-height: 1.75;
  white-space: pre-wrap;
}
.study-quote .study-annotated { line-height: 2.12; }
.study-page [lang^="ja"] { font-family: "Hiragino Mincho ProN", "Hiragino Mincho Pro", "Yu Mincho", "Noto Serif CJK JP", serif; }
.study-page [lang^="en"] { font-family: Georgia, "Times New Roman", serif; }
.study-page rt {
  color: var(--study-muted);
  font: 13px/1.15 "Hiragino Sans", sans-serif;
  letter-spacing: 0;
}
.study-page [lang^="en"] rt { font: 14px/1.15 "Times New Roman", serif; }
#study-dialog button {
  margin: 0;
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  cursor: pointer;
  touch-action: manipulation;
  -webkit-tap-highlight-color: transparent;
}
#study-dialog button:focus { outline-offset: -2px; }
#study-dialog button:disabled { opacity: .4; cursor: default; }
#study-dialog .study-word {
  display: inline;
  max-width: 100%;
  overflow-wrap: break-word;
  border-bottom: 1px dotted var(--zen-underline);
  border-radius: 2px;
  text-align: inherit;
  font: inherit;
  line-height: 1.4;
  -webkit-box-decoration-break: clone;
  box-decoration-break: clone;
}
#study-dialog .study-word:focus, #study-dialog .study-word:hover { border-bottom-color: currentColor; }
#study-dialog .study-word[data-selected], .study-word[data-selected] rt {
  color: var(--zen-paper);
  background: var(--zen-ink);
  border-color: var(--zen-ink);
}
.study-heading {
  display: flex;
  align-items: center;
  min-height: 44px;
  margin-bottom: 14px;
  padding-top: 12px;
  border-top: 1px solid var(--zen-underline);
  font: 600 15px/1.5 sans-serif;
}
.study-heading > svg { flex: none; margin-right: 6px; }
.study-heading > span {
  margin-left: 8px;
  color: var(--study-muted);
  font: 13px/1.5 sans-serif;
}
.study-heading-tools {
  display: flex;
  flex: none;
  align-items: center;
  margin-left: auto;
}
.study-heading-tools button { min-height: 44px; font: 14px/1.4 sans-serif; }
#study-dialog .study-audio {
  display: inline-flex;
  flex: none;
  justify-content: center;
  align-items: center;
  width: 44px;
  height: 44px;
  border-radius: 50%;
  vertical-align: middle;
}
#study-dialog .study-audio[aria-pressed=true] {
  color: var(--zen-paper);
  background: var(--zen-ink);
}
.study-summary p, .study-error { margin: 0 0 8px; white-space: pre-wrap; }
.study-summary p:last-child { margin-bottom: 0; }
.study-error { margin-top: 12px; }
.study-dictionary { margin-top: 28px; }
.study-sentence + .study-sentence { margin-top: 28px; }
.study-sentence:last-child {
  min-height: calc(100vh - 84px);
  min-height: calc(100vh - 84px - env(safe-area-inset-bottom, 0px));
}
.study-sentence, .study-entry, .study-question { border-top: 1px solid var(--zen-underline); }
.study-line-head { padding: 10px 0 16px; }
.study-line-tools, .study-entry-row, .study-example-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.study-line-tools h2 { margin: 0; font: 600 15px/1.5 sans-serif; }
.study-line { font-size: 20px; line-height: 1.65; }
.study-line.study-annotated { line-height: 2.12; }
.study-line-meaning, .study-translation { color: var(--study-muted); font-size: 16px; line-height: 1.65; }
.study-line-meaning { margin-top: 5px; }
.study-entry { padding: 10px 0 8px; }
.study-entry:first-child { border-top: 0; }
.study-brief { padding: 4px 0; }
.study-entry[data-selected] { border-color: var(--zen-ink); }
.study-entry[data-selected] .study-headword { box-shadow: inset 0 -1px var(--zen-ink); }
#study-dialog .study-head {
  display: flex;
  flex: 1 1 auto;
  flex-wrap: wrap;
  align-items: baseline;
  min-width: 0;
  min-height: 44px;
  padding: 5px 0;
  text-align: left;
}
.study-headword { max-width: 100%; margin-right: 10px; font-size: 23px; font-weight: 600; line-height: 1.48; }
#study-dialog .study-brief .study-head { position: relative; padding-right: 24px; }
#study-dialog .study-head[aria-expanded=false] { flex-wrap: nowrap; align-items: center; }
.study-head[aria-expanded=false] .study-headword { flex: none; max-width: 55%; }
.study-head[aria-expanded=false] .study-part { min-width: 0; }
.study-brief .study-headword { font-size: 19px; font-weight: 500; }
.study-headword rt { font-size: 14px; }
.study-part { margin-right: 8px; color: var(--study-muted); font: 14px/1.5 sans-serif; }
#study-dialog .study-entry-row > .study-audio,
#study-dialog .study-example-row > .study-audio,
#study-dialog .study-line-tools > .study-audio { margin-right: -8px; }
.study-entry-chevron {
  position: absolute;
  right: 0;
  top: 50%;
  margin-top: -12px;
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 24px;
}
.study-entry-chevron svg, .study-deeper svg { transform: rotate(90deg); }
.study-head[aria-expanded=true] svg, .study-deeper[aria-expanded=true] svg { transform: rotate(-90deg); }
.study-source-form { color: var(--study-muted); font: 14px/1.5 sans-serif; }
.study-source-form span { margin-left: 10px; font-size: 17px; }
.study-gloss { margin: 6px 0 10px; font-size: 17px; line-height: 1.85; }
.study-example {
  margin: 10px 0 6px;
  padding-left: 14px;
  border-left: 2px solid var(--zen-underline);
  line-height: 1.8;
}
.study-example-row { align-items: flex-start; }
.study-example-row > [lang] { min-width: 0; flex: 1 1 auto; }
.study-example-row ruby { line-height: 2; }
.study-translation { font-size: 15px; }
.study-entry-tools { display: flex; flex-wrap: wrap; align-items: center; }
#study-dialog .study-entry-tools button {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  padding-right: 12px;
  color: var(--study-muted);
  font: 14px/1.4 sans-serif;
}
#study-dialog .study-entry-tools button:hover { text-decoration: underline; }
#study-dialog .study-entry-tools .study-deeper {
  margin-left: auto;
  padding-right: 0;
  color: inherit;
  font-weight: 600;
}
.study-deeper svg { margin-left: 4px; }
.study-question > button {
  display: flex;
  justify-content: space-between;
  align-items: center;
  width: 100%;
  min-height: 44px;
  text-align: left;
  font: 500 15px/1.6 sans-serif;
}
.study-question > button svg { flex: none; margin-left: 10px; }
.study-question > button[aria-expanded=true] svg { transform: rotate(90deg); }
.study-question > p { margin: 0; padding: 2px 0 12px; font-size: 16px; }
.study-tone { padding: 6px 0 12px; color: var(--study-muted); font: 14px/1.7 sans-serif; }
.study-pitch-graph { display: flex; align-items: stretch; margin: 9px 0; overflow-x: auto; }
.study-page .study-pitch-graph { color: var(--zen-ink); font: 17px/1.5 sans-serif; }
.study-pitch-graph span { padding: 1px 5px; border: 2px solid transparent; border-right: 0; border-left-width: 0; }
.study-pitch-graph .high { border-top-color: currentColor; }
.study-pitch-graph .low { border-bottom-color: currentColor; }
.study-pitch-graph .high + .low, .study-pitch-graph .low + .high { border-left: 2px solid currentColor; }
.study-pitch-graph span:last-child { color: var(--study-muted); }
.study-dock {
  display: flex;
  flex: none;
  justify-content: center;
  align-items: center;
  width: calc(100% - 32px);
  max-width: 344px;
  margin: 12px auto 20px;
  margin-bottom: calc(20px + env(safe-area-inset-bottom, 0px));
}
.study-dock-recovery { display: flex; flex: none; justify-content: center; }
.study-navigation {
  position: relative;
  display: flex;
  flex: 1 1 0;
  min-width: 0;
  height: 52px;
  margin-right: 12px;
  padding: 4px;
  border-radius: 26px;
  color: var(--zen-paper);
  background: var(--zen-ink);
}
.study-navigation.study-single { flex: 0 1 155px; }
.study-links, .study-pager { display: flex; flex: 1 1 0; align-items: center; }
#study-dialog .study-navigation button {
  position: relative;
  display: flex;
  flex: 1 1 0;
  align-items: center;
  justify-content: center;
  min-width: 0;
  height: 44px;
  border-radius: 22px;
  font: 500 14px/1 sans-serif;
  white-space: nowrap;
}
.study-links button[aria-current=true]::after {
  content: "";
  position: absolute;
  bottom: 4px;
  left: 50%;
  width: 23px;
  height: 1px;
  margin-left: -12px;
  background: currentColor;
}
.study-pager::before { content: ""; width: 1px; height: 18px; background: currentColor; opacity: .4; }
.study-pager span { font: 15px/1.4 Georgia, serif; white-space: nowrap; }
.study-pager button:first-child svg { transform: rotate(180deg); }
#study-dialog .study-exit, #study-dialog .study-retry {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  height: 52px;
  border: 1px solid var(--zen-ink);
  border-radius: 26px;
  font: 14px/1.4 sans-serif;
}
#study-dialog .study-exit { width: 52px; }
#study-dialog .study-retry {
  margin-right: 12px;
  padding: 0 24px;
  color: var(--zen-paper);
  background: var(--zen-ink);
}
#study-dialog .study-dock-recovery .study-retry { margin: 0; height: 44px; }
#study-dialog .study-exit:active { color: var(--zen-paper); background: var(--zen-ink); }
#study-dialog .study-navigation button:active { color: var(--zen-ink); background: var(--zen-paper); }
.study-notice {
  position: absolute;
  right: 16px;
  bottom: 84px;
  bottom: calc(84px + env(safe-area-inset-bottom, 0px));
  left: 16px;
  text-align: center;
  pointer-events: none;
}
.study-notice span {
  display: inline-block;
  padding: 5px 14px;
  border-radius: 16px;
  color: var(--zen-paper);
  background: var(--zen-ink);
  font: 14px/1.5 sans-serif;
}
@media (hover: hover) and (pointer: fine) {
  #study-dialog .study-navigation button:hover { background: rgba(128,128,128,.24); }
  #study-dialog .study-audio:not([aria-pressed=true]):hover, .study-question > button:hover { background: rgba(128,128,128,.1); }
}
@media (max-height: 680px), (max-width: 340px) {
  .study-page { padding-top: 28px; padding-top: calc(28px + env(safe-area-inset-top, 0px)); padding-bottom: 12px; font-size: 17px; }
  .study-quote { margin-bottom: 24px; }
  .study-quote p, .study-line { font-size: 19px; }
  .study-heading { padding-top: 6px; }
  .study-headword { font-size: 21px; }
}
@media (max-width: 354px) {
  #study-dialog .study-audio { width: 40px; }
  .study-dock { width: calc(100% - 24px); }
  .study-navigation { margin-right: 8px; }
}
@media (prefers-color-scheme: dark) {
  html:not(.kindle-scribe) #study-dialog {
    --study-muted: #bcbcbc;
  }
}
`;
