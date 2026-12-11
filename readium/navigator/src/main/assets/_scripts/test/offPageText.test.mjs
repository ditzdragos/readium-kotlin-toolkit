import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { isOffPageWord } from "../src/offPageText.mjs";

const PAGE = { width: 768, height: 973 };

function box(left, top, width, height) {
  return { left, top, right: left + width, bottom: top + height, width, height };
}

function element({ rect, display = "block", position = "static", parent = null }) {
  return { parentElement: parent, display, position, getBoundingClientRect: () => rect };
}

const styleOf = (element) => element;

function check(element, wordRect = element?.getBoundingClientRect()) {
  return isOffPageWord({ element, wordRect, ...PAGE, styleOf });
}

describe("isOffPageWord", () => {
  it("skips a printer slug word overflowing a zero-width frame left of the page (RR-7374)", () => {
    const slug = element({ rect: box(-21.9, 339, 0, 8) });

    assert.equal(check(slug, box(-21.9, 339, 54, 8)), true);
  });

  it("skips words whose frame is wholly past any page edge", () => {
    assert.equal(check(element({ rect: box(-40, 900, 16, 11) })), true);
    assert.equal(check(element({ rect: box(780, 100, 50, 11) })), true);
    assert.equal(check(element({ rect: box(100, -30, 50, 11) })), true);
    assert.equal(check(element({ rect: box(100, 990, 50, 11) })), true);
  });

  it("keeps a word in a frame on the page", () => {
    assert.equal(check(element({ rect: box(261, 400, 249, 20) })), false);
  });

  it("keeps a word in a frame that straddles a page edge", () => {
    assert.equal(check(element({ rect: box(-10, 400, 40, 20) })), false);
  });

  it("keeps a word in an empty frame at the page origin", () => {
    assert.equal(check(element({ rect: box(0, 0, 0, 0) })), false);
  });

  it("judges plain inline text by the block frame that holds it", () => {
    const frame = element({ rect: box(-21.9, 339, 0, 8) });
    const span = element({ rect: box(-21.9, 339, 54, 60), display: "inline", parent: frame });

    assert.equal(check(span, box(-21.9, 339, 54, 8)), true);
  });

  it("judges an inline-block or a positioned inline by its own box", () => {
    const frame = element({ rect: box(-200, 400, 0, 20) });
    const moved = { rect: box(100, 400, 60, 20), parent: frame };

    assert.equal(check(element({ ...moved, display: "inline-block" })), false);
    assert.equal(check(element({ ...moved, display: "inline", position: "relative" })), false);
  });

  it("keeps a word that reaches the middle of the page, whatever its frame", () => {
    const frame = element({ rect: box(-21.9, 339, 0, 8) });

    assert.equal(check(frame, box(300, 400, 80, 20)), false);
  });

  it("keeps a missing element", () => {
    assert.equal(check(null, box(-40, 0, 10, 10)), false);
  });
});
