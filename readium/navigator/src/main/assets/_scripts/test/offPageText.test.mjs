import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { isInOffPageFrame } from "../src/offPageText.mjs";

const PAGE = { width: 768, height: 973 };

function box(left, top, width, height) {
  return { left, top, right: left + width, bottom: top + height, width, height };
}

function element({ rect, display = "block", parent = null }) {
  return { parentElement: parent, display, getBoundingClientRect: () => rect };
}

const displayOf = (element) => element.display;

function check(element) {
  return isInOffPageFrame(element, { ...PAGE, displayOf });
}

describe("isInOffPageFrame", () => {
  it("skips a printer slug whose zero-width frame sits left of the page (RR-7374)", () => {
    const slug = element({ rect: box(-21.9, 339, 0, 8) });

    assert.equal(check(slug), true);
  });

  it("skips frames wholly past any page edge", () => {
    assert.equal(check(element({ rect: box(-40, 900, 16, 11) })), true);
    assert.equal(check(element({ rect: box(780, 100, 50, 11) })), true);
    assert.equal(check(element({ rect: box(100, -30, 50, 11) })), true);
    assert.equal(check(element({ rect: box(100, 990, 50, 11) })), true);
  });

  it("keeps a frame on the page", () => {
    assert.equal(check(element({ rect: box(261, 400, 249, 20) })), false);
  });

  it("keeps a frame that straddles a page edge", () => {
    assert.equal(check(element({ rect: box(-10, 400, 40, 20) })), false);
  });

  it("keeps an empty frame at the page origin", () => {
    assert.equal(check(element({ rect: box(0, 0, 0, 0) })), false);
  });

  it("judges inline text by the block frame that holds it", () => {
    const frame = element({ rect: box(-21.9, 339, 0, 8) });
    const span = element({ rect: box(-21.9, 339, 54, 60), display: "inline", parent: frame });

    assert.equal(check(span), true);
  });

  it("keeps a missing element", () => {
    assert.equal(check(null), false);
  });
});
