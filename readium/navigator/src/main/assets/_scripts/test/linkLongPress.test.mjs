import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  selectLinkWordOnLongPress,
  wordBoundsAt,
} from "../src/linkLongPress.mjs";
import { element } from "./support/fakeElement.mjs";

describe("wordBoundsAt (RR-6003)", () => {
  it("finds the word around an offset inside it", () => {
    assert.deepEqual(wordBoundsAt("Begin Reading", 2), { start: 0, end: 5 });
  });

  it("finds the word that ends at the offset, as a press on its last letter's right half gives", () => {
    assert.deepEqual(wordBoundsAt("Begin Reading", 5), { start: 0, end: 5 });
  });

  it("leaves punctuation out of the word", () => {
    assert.deepEqual(wordBoundsAt("Now, I'm here", 1), { start: 0, end: 3 });
  });

  it("keeps a contraction in one word", () => {
    assert.deepEqual(wordBoundsAt("Now, I’m here", 6), { start: 5, end: 8 });
  });

  it("finds no word on whitespace between words", () => {
    assert.equal(wordBoundsAt("a  b", 2), null);
  });
});

function textNode(data, parentElement) {
  return { nodeType: 3, data, parentElement };
}

function fakeDocument(caretNode, caretOffset) {
  const selection = {
    isCollapsed: true,
    ranges: [],
    removeAllRanges() {
      this.ranges = [];
    },
    addRange(range) {
      this.ranges.push(range);
    },
  };
  return {
    selection,
    getSelection: () => selection,
    caretRangeFromPoint: () =>
      caretNode && { startContainer: caretNode, startOffset: caretOffset },
    createRange: () => ({
      setStart(node, offset) {
        this.node = node;
        this.start = offset;
      },
      setEnd(node, offset) {
        this.end = offset;
      },
    }),
  };
}

function longPressOn(target, pointerType = "touch") {
  return {
    target,
    pointerType,
    clientX: 10,
    clientY: 10,
    defaultPrevented: false,
  };
}

describe("selectLinkWordOnLongPress (RR-6003)", () => {
  const link = element("a", { href: "toc.htm#c01" });
  const linkText = textNode("Begin Reading", link);

  it("selects the pressed word of a link, which Chromium leaves unselected", () => {
    const doc = fakeDocument(linkText, 2);

    assert.equal(selectLinkWordOnLongPress(longPressOn(link), doc), true);
    assert.equal(doc.selection.ranges.length, 1);
    const [range] = doc.selection.ranges;
    assert.equal(range.node, linkText);
    assert.equal(linkText.data.slice(range.start, range.end), "Begin");
  });

  it("leaves a press outside a link to Chromium's own selection", () => {
    const paragraph = element("p");
    const doc = fakeDocument(textNode("Now, I'm not the one", paragraph), 1);

    assert.equal(selectLinkWordOnLongPress(longPressOn(paragraph), doc), false);
    assert.equal(doc.selection.ranges.length, 0);
  });

  it("leaves a placeholder anchor without href to Chromium", () => {
    const anchor = element("a", { id: "page1" });
    const doc = fakeDocument(textNode("Begin", anchor), 1);

    assert.equal(selectLinkWordOnLongPress(longPressOn(anchor), doc), false);
  });

  it("leaves a mouse right click alone", () => {
    const doc = fakeDocument(linkText, 2);

    assert.equal(
      selectLinkWordOnLongPress(longPressOn(link, "mouse"), doc),
      false
    );
  });

  it("leaves a context menu opened from the keyboard alone", () => {
    const doc = fakeDocument(linkText, 2);

    assert.equal(selectLinkWordOnLongPress(longPressOn(link, ""), doc), false);
  });

  it("keeps a selection the reader already has", () => {
    const doc = fakeDocument(linkText, 2);
    doc.selection.isCollapsed = false;

    assert.equal(selectLinkWordOnLongPress(longPressOn(link), doc), false);
  });

  it("selects nothing when the caret lands outside the pressed link", () => {
    const doc = fakeDocument(textNode("Garbage Delight", element("h1")), 2);

    assert.equal(selectLinkWordOnLongPress(longPressOn(link), doc), false);
    assert.equal(doc.selection.ranges.length, 0);
  });

  it("respects a book script that cancelled the press", () => {
    const doc = fakeDocument(linkText, 2);

    assert.equal(
      selectLinkWordOnLongPress(
        { ...longPressOn(link), defaultPrevented: true },
        doc
      ),
      false
    );
  });
});
