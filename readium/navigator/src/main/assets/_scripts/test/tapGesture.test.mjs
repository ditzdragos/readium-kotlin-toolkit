import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  isTap,
  moveTapGesture,
  startTapGesture,
  tapFromClick,
  tapFromLongPress,
  tapFromTouch,
} from "../src/tapGesture.mjs";
import { element } from "./support/fakeElement.mjs";

const touchAt = (clientX, clientY) => ({ clientX, clientY });
const start = (...touches) => startTapGesture({ touches }, 0);
const lift = (touch, remaining = []) => ({
  touches: remaining,
  changedTouches: [touch],
});

describe("isTap", () => {
  it("accepts a short single touch with finger jitter", () => {
    const gesture = start(touchAt(100, 100));
    moveTapGesture(gesture, { touches: [touchAt(106, 104)] });

    assert.equal(isTap(gesture, lift(touchAt(105, 103)), 100), true);
  });

  it("rejects a swipe, even one that comes back to its start", () => {
    const gesture = start(touchAt(100, 100));
    moveTapGesture(gesture, { touches: [touchAt(160, 100)] });

    assert.equal(isTap(gesture, lift(touchAt(100, 100)), 100), false);
    assert.equal(
      isTap(start(touchAt(100, 100)), lift(touchAt(140, 100)), 100),
      false
    );
  });

  it("rejects a long press and a pinch", () => {
    assert.equal(
      isTap(start(touchAt(100, 100)), lift(touchAt(100, 100)), 500),
      false
    );
    assert.equal(
      isTap(
        start(touchAt(100, 100), touchAt(200, 200)),
        lift(touchAt(100, 100)),
        100
      ),
      false
    );
    assert.equal(
      isTap(
        start(touchAt(100, 100)),
        lift(touchAt(100, 100), [touchAt(200, 200)]),
        100
      ),
      false
    );
  });
});

describe("tap payloads", () => {
  const paragraph = element("p");

  it("reports a long press that selected a link's word as a word tap, not a link tap (RR-6003)", () => {
    const link = element("a", { href: "toc.htm" });
    const press = {
      clientX: 10,
      clientY: 20,
      target: link,
      pointerType: "touch",
    };

    assert.deepEqual(tapFromLongPress(press, 2), {
      defaultPrevented: false,
      x: 20,
      y: 40,
      targetElement: "<a>",
      interactiveElement: null,
      clickCount: 1,
      pointerType: "touch",
      selectsText: true,
      longPress: true,
    });
  });

  it("describes a click for the reader", () => {
    const click = {
      clientX: 10,
      clientY: 20,
      target: paragraph,
      detail: 2,
      pointerType: "mouse",
      defaultPrevented: true,
    };

    assert.deepEqual(tapFromClick(click, true, 2), {
      defaultPrevented: true,
      x: 20,
      y: 40,
      targetElement: "<p>",
      interactiveElement: null,
      clickCount: 2,
      pointerType: "mouse",
      selectsText: true,
    });
  });

  it("describes a touch tap as a single uncancelled touch click", () => {
    assert.deepEqual(tapFromTouch(touchAt(10, 20), paragraph, 2), {
      defaultPrevented: false,
      x: 20,
      y: 40,
      targetElement: "<p>",
      interactiveElement: null,
      clickCount: 1,
      pointerType: "touch",
      selectsText: false,
    });
  });
});
