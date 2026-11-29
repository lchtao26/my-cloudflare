import assert from "node:assert/strict";
import test from "node:test";
import { installReleaseGuard, MOVE_SLOP_PX, pressCancelled, RELEASE_GUARD_MS, SCROLL_SLOP_PX } from "../src/reader/press-hold.ts";

test("a hold cancels after the move or scroll threshold", () => {
  assert.equal(pressCancelled(MOVE_SLOP_PX, 0, 0), false);
  assert.equal(pressCancelled(MOVE_SLOP_PX + 1, 0, 0), true);
  assert.equal(pressCancelled(0, -(MOVE_SLOP_PX + 1), 0), true);
  assert.equal(pressCancelled(0, 0, SCROLL_SLOP_PX), false);
  assert.equal(pressCancelled(0, 0, SCROLL_SLOP_PX + 1), true);
});

test("the release guard swallows the click that follows a hold and then lets later clicks through", () => {
  const target = new EventTarget();
  const stop = installReleaseGuard(target);
  const during = new Event("click", { cancelable: true });
  target.dispatchEvent(during);
  assert.equal(during.defaultPrevented, true);

  target.dispatchEvent(new Event("pointerup"));
  const releaseClick = new Event("click", { cancelable: true });
  target.dispatchEvent(releaseClick);
  assert.equal(releaseClick.defaultPrevented, true);

  const later = new Event("click", { cancelable: true });
  target.dispatchEvent(later);
  assert.equal(later.defaultPrevented, false);
  stop();
  assert.equal(RELEASE_GUARD_MS > 0, true);
});
