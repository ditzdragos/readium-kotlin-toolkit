import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";

import { createCancelledTouchTapReporter } from "../src/cancelledTouchTaps.mjs";

function element(nodeName, attributes = {}, parentElement = null) {
  return {
    nodeName: nodeName.toUpperCase(),
    parentElement,
    outerHTML: `<${nodeName}>`,
    hasAttribute: (name) => name in attributes,
    hasAttributeNS: () => false,
    getAttribute: (name) => attributes[name] ?? null,
  };
}

function touchEvent(target, clientX, clientY) {
  const touch = { clientX, clientY };
  return { target, defaultPrevented: false, touches: [touch], changedTouches: [touch] };
}

describe("createCancelledTouchTapReporter", () => {
  let time;
  let deferred;
  let taps;
  let reporter;
  const paragraph = element("p", {}, element("div", {}, element("body")));

  beforeEach(() => {
    time = 0;
    deferred = [];
    taps = [];
    reporter = createCancelledTouchTapReporter({
      pixelRatio: 2,
      now: () => time,
      defer: (callback) => deferred.push(callback),
      reportTap: (point, tapEvent) => taps.push({ point, tapEvent }),
    });
  });

  function touch({ to = [100, 200], after = 100, bookCancelsEnd = true, readiumCancelsEnd = false } = {}) {
    reporter.start(touchEvent(paragraph, 100, 200));
    time += after;
    const end = touchEvent(paragraph, ...to);
    reporter.end(end, readiumCancelsEnd);
    end.defaultPrevented = bookCancelsEnd || readiumCancelsEnd;
    deferred.forEach((callback) => callback());
  }

  it("reports a tap on text whose click the book cancelled (RR-6646)", () => {
    touch();

    assert.deepEqual(taps, [
      {
        point: { clientX: 100, clientY: 200 },
        tapEvent: {
          defaultPrevented: false,
          x: 200,
          y: 400,
          targetElement: "<p>",
          interactiveElement: null,
          clickCount: 1,
          pointerType: "touch",
          selectsText: false,
        },
      },
    ]);
  });

  it("leaves a tap the browser turns into a click to the click handler", () => {
    touch({ bookCancelsEnd: false });

    assert.deepEqual(taps, []);
  });

  it("ignores a touch end Readium itself cancelled", () => {
    touch({ bookCancelsEnd: false, readiumCancelsEnd: true });

    assert.deepEqual(taps, []);
  });

  it("ignores a swipe", () => {
    touch({ to: [100, 206] });

    assert.deepEqual(taps, []);
  });

  it("ignores a long press", () => {
    touch({ after: 500 });

    assert.deepEqual(taps, []);
  });

  it("leaves a cancelled tap on a link to the book", () => {
    const link = element("a", { href: "#note1" }, paragraph);
    reporter.start(touchEvent(link, 100, 200));
    const end = touchEvent(link, 100, 200);
    reporter.end(end, false);
    end.defaultPrevented = true;
    deferred.forEach((callback) => callback());

    assert.deepEqual(taps, []);
  });

  it("ignores a touch end without a tracked start", () => {
    const end = touchEvent(paragraph, 100, 200);
    reporter.end(end, false);
    end.defaultPrevented = true;
    deferred.forEach((callback) => callback());

    assert.deepEqual(taps, []);
  });
});
