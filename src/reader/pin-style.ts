export const PIN_STYLE = `
.pin-wrap { position: relative; }
label[for="pin"] { font: 15px/1.5 var(--ui); }
.pin-form > p:first-child { display: flex; align-items: center; justify-content: space-between; }
.pin-form [role=status] { display: flex; flex: none; width: 18px; margin-left: 8px; }
.pin-form > p:first-child, #auth-form > p:first-of-type { margin: 0 0 0.75rem; }
.pin-message, #auth-form #auth-error { margin: 0.75rem 0 0; color: var(--ink); font: 14px/1.5 var(--ui); }
input#pin{box-sizing:border-box;display:block;width:100%;
  min-height: 48px;
  padding: 0.5rem;
  border: 1px solid var(--muted);
  border-radius: var(--radius);
  background: var(--paper);
  color: var(--ink);
  font: 1.25rem/1.5 monospace;
}
input#pin:focus { outline: 2px solid var(--accent); outline-offset: 2px; }
.pin-slots { display: none; }
.pin-enhanced input#pin {
  position: absolute;
  top: 0;
  left: 0;
  z-index: 1;
  height: 100%;
  opacity: 0;
}
.pin-enhanced .pin-slots { display: flex; height: 48px; pointer-events: none; }
.pin-slots span {
  display: flex;
  align-items: center;
  justify-content: center;
  flex: 1;
  min-width: 0;
  border: 1px solid var(--muted);
  border-radius: var(--radius);
  background: var(--paper);
}
.pin-slots span + span { margin-left: 6px; }
.pin-slots span.filled::after {
  content: "";
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--ink);
}
.pin-enhanced input#pin:focus + .pin-slots .active {
  border-color: var(--accent);
  outline: 2px solid var(--accent);
  outline-offset: -2px;
  background: var(--wash);
}
@media (forced-colors: active) {
  .pin-enhanced input#pin { position: static; opacity: 1; }
  .pin-enhanced .pin-slots { display: none; }
}
`;
export const PIN_DARK_STYLE = "@media (prefers-color-scheme:dark){html:not(.kindle-scribe) #favorite-form .btn{background:var(--paper);color:var(--ink)}}";
