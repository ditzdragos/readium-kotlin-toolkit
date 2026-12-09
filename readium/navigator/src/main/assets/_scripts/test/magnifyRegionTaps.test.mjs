import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";

import {
  createMagnifyRegionTapReporter,
  isInMagnifyRegion,
} from "../src/magnifyRegionTaps.mjs";
import { startTapGesture } from "../src/tapGesture.mjs";
import { element } from "./support/fakeElement.mjs";

const body = element("body");
const magnify = element(
  "a",
  { class: "app-amzn-magnify" },
  element("div", {}, body)
);
const paragraph = element("p", {}, magnify);

describe("isInMagnifyRegion", () => {
  it("finds the Kindle magnify region around the page text (RR-6646)", () => {
    assert.equal(isInMagnifyRegion(paragraph), true);
    assert.equal(
      isInMagnifyRegion(
        element("p", {}, element("div", { "data-app-amzn-magnify": "{}" }))
      ),
      true
    );
  });

  it("leaves text outside a magnify region alone", () => {
    assert.equal(isInMagnifyRegion(element("p", {}, body)), false);
  });
});

describe("createMagnifyRegionTapReporter", () => {
  const touch = { clientX: 100, clientY: 200 };
  let deferred;
  let taps;
  let now;
  let reporter;

  beforeEach(() => {
    deferred = [];
    taps = [];
    now = 100;
    reporter = createMagnifyRegionTapReporter({
      pixelRatio: 2,
      now: () => now,
      defer: (callback) => deferred.push(callback),
      reportTap: (point, tap) => taps.push({ point, tap }),
    });
  });

  function endTouch({
    target = paragraph,
    bookCancelsEnd = true,
    clickFollows = false,
  } = {}) {
    const gesture = startTapGesture({ touches: [touch] }, 0);
    const end = {
      target,
      defaultPrevented: false,
      touches: [],
      changedTouches: [touch],
    };
    reporter.touchEnded(end, gesture);
    end.defaultPrevented = bookCancelsEnd;
    if (clickFollows) reporter.clickArrived();
    deferred.forEach((callback) => callback());
  }

  it("reports a tap whose click the magnifier cancelled (RR-6646)", () => {
    endTouch();

    assert.deepEqual(taps, [
      {
        point: touch,
        tap: {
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
    endTouch({ bookCancelsEnd: false });

    assert.deepEqual(taps, []);
  });

  it("does not report a tap twice when the book sends its own click", () => {
    endTouch({ clickFollows: true });

    assert.deepEqual(taps, []);
  });

  it("leaves a cancelled tap on a link to the book", () => {
    endTouch({ target: element("a", { href: "#note1" }, paragraph) });

    assert.deepEqual(taps, []);
  });

  it("ignores a long press", () => {
    now = 600;
    endTouch();

    assert.deepEqual(taps, []);
  });
});
