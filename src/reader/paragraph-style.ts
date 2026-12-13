export const PARAGRAPH_STYLE = `
.excerpt-body [data-paragraph] {
  position: relative;
}
.excerpt-body [data-selected]::before {
  content: "";
  position: absolute;
  left: -12px;
  top: 4px;
  bottom: 4px;
  width: 3px;
  background: var(--article-ink);
  pointer-events: none;
}
.paragraph-tools {
  position: fixed;
  z-index: 1;
  top: 0;
  left: 0;
  display: flex;
  align-items: center;
  width: 224px;
  max-width: calc(100% - 24px);
  height: 52px;
  padding: 4px;
  border-radius: 26px;
  background: var(--article-ink);
  color: var(--article-paper);
  box-shadow: 0 0 0 2px var(--article-paper);
  visibility: hidden;
  -webkit-user-select: none;
  user-select: none;
}
.paragraph-tools[data-mode="mark"] {
  width: 256px;
}
.paragraph-tools button {
  display: flex;
  flex: 1 1 0;
  align-items: center;
  justify-content: center;
  min-width: 44px;
  height: 44px;
  margin: 0;
  padding: 0 4px;
  border: 0;
  border-radius: 22px;
  background: transparent;
  color: inherit;
  font: 500 14px/1 "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
  white-space: nowrap;
  cursor: pointer;
  touch-action: manipulation;
  -webkit-tap-highlight-color: transparent;
}
.paragraph-tools #body-unhighlight {
  flex-grow: 1.45;
}
.paragraph-tools svg {
  flex: none;
  width: 16px;
  height: 16px;
  margin-right: 5px;
}
.paragraph-tools button:focus {
  outline: 2px solid currentColor;
  outline-offset: -3px;
}
.paragraph-tools button:disabled {
  opacity: 0.6;
  cursor: default;
}
.paragraph-tools button:active {
  background: var(--article-paper);
  color: var(--article-ink);
}
.paragraph-tools .keyboard-only {
  position: absolute;
  z-index: 1;
  top: 4px;
  left: 50%;
  width: 68px;
  transform: translateX(-50%);
  border: 1px solid var(--article-ink);
  background: var(--article-paper);
  color: var(--article-ink);
}
@media (max-width: 319px) {
  .paragraph-tools button { font-size: 13px; }
  .paragraph-tools svg { width: 14px; height: 14px; margin-right: 3px; }
}
@media (min-width: 720px) {
  .excerpt-body [data-selected]::before { left: -18px; }
}
`;
