import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";

import {
  createMagnifyRegionTapReporter,
  isInMagnifyRegion,
  isTap,
} from "../src/magnifyRegionTaps.mjs";

function element(nodeName, attributes = {}, parentElement = null) {
  const self = {
    nodeName: nodeName.toUpperCase(),
    parentElement,
    outerHTML: `<${nodeName}>`,
    hasAttribute: (name) => name in attributes,
    hasAttributeNS: () => false,
    getAttribute: (name) => attributes[name] ?? null,
    closest: (selector) => {
      const matches = (node) =>
        (selector.includes(".app-amzn-magnify") && node.classes?.includes("app-amzn-magnify")) ||
        (selector.includes("[data-app-amzn-magnify]") && node.hasAttribute("data-app-amzn-magnify"));
      for (let node = self; node; node = node.parentElement) {
        if (matches(node)) return node;
      }
      return null;
    },
    classes: (attributes.class ?? "").split(" "),
  };
  return self;
}

const body = element("body");
const magnify = element("a", { class: "app-amzn-magnify" }, element("div", {}, body));
const paragraph = element("p", {}, magnify);

describe("isInMagnifyRegion", () => {
  it("finds the Kindle magnify region around the page text (RR-6646)", () => {
    assert.equal(isInMagnifyRegion(paragraph), true);
    assert.equal(isInMagnifyRegion(element("p", {}, element("div", { "data-app-amzn-magnify": "{}" }))), true);
  });

  it("leaves text outside a magnify region alone", () => {
    assert.equal(isInMagnifyRegion(element("p", {}, body)), false);
  });
});

describe("isTap", () => {
  const lifted = { touches: [] };

  it("accepts a short still single touch", () => {
    assert.equal(isTap({ startTime: 0, dragStarted: false, touchCount: 1 }, lifted, 100), true);
  });

  it("rejects a swipe, a long press and a pinch", () => {
    assert.equal(isTap({ startTime: 0, dragStarted: true, touchCount: 1 }, lifted, 100), false);
    assert.equal(isTap({ startTime: 0, dragStarted: false, touchCount: 1 }, lifted, 500), false);
    assert.equal(isTap({ startTime: 0, dragStarted: false, touchCount: 2 }, lifted, 100), false);
    assert.equal(isTap({ startTime: 0, dragStarted: false, touchCount: 1 }, { touches: [{}] }, 100), false);
  });
});

describe("createMagnifyRegionTapReporter", () => {
  let deferred;
  let taps;
  let reporter;

  beforeEach(() => {
    deferred = [];
    taps = [];
    reporter = createMagnifyRegionTapReporter({
      pixelRatio: 2,
      defer: (callback) => deferred.push(callback),
      reportTap: (point, tap) => taps.push({ point, tap }),
    });
  });

  function endTouch({ target = paragraph, bookCancelsEnd = true, clickFollows = false } = {}) {
    const touch = { clientX: 100, clientY: 200 };
    const end = { target, defaultPrevented: false, touches: [], changedTouches: [touch] };
    reporter.touchEnded(end);
    end.defaultPrevented = bookCancelsEnd;
    if (clickFollows) reporter.clickArrived();
    deferred.forEach((callback) => callback());
  }

  it("reports a tap whose click the magnifier cancelled (RR-6646)", () => {
    endTouch();

    assert.deepEqual(taps, [
      {
        point: { clientX: 100, clientY: 200 },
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
});
