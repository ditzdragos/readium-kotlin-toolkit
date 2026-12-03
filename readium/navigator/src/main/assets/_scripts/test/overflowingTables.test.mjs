import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  OVERFLOWING_TABLE_ATTRIBUTE,
  wrapOverflowingTables,
} from "../src/overflowingTables.mjs";

// A table's width is its whole words' width until it carries the attribute, which lets it wrap.
function table(wordsWidth, container, { margin = 0 } = {}) {
  const attributes = new Map();
  return {
    parentElement: container,
    margin,
    get offsetWidth() {
      return attributes.has(OVERFLOWING_TABLE_ATTRIBUTE)
        ? Math.min(wordsWidth, container.clientWidth)
        : wordsWidth;
    },
    setAttribute(name, value) {
      attributes.set(name, value);
    },
    removeAttribute(name) {
      attributes.delete(name);
    },
    hasAttribute(name) {
      return attributes.has(name);
    },
  };
}

function container(clientWidth, padding = 0) {
  return { clientWidth, padding };
}

function chapter(tables) {
  const head = [];
  return {
    head: {
      appendChild(node) {
        head.push(node);
      },
    },
    styles: head,
    querySelectorAll(selector) {
      assert.equal(selector, "table");
      return tables;
    },
    getElementById(id) {
      return head.find((node) => node.id === id) ?? null;
    },
    createElement(tag) {
      return { tag, id: "", textContent: "" };
    },
    defaultView: {
      getComputedStyle(element) {
        const padding = `${element.padding ?? 0}px`;
        const margin = `${element.margin ?? 0}px`;
        return {
          paddingLeft: padding,
          paddingRight: padding,
          marginLeft: margin,
          marginRight: margin,
        };
      },
    },
  };
}

describe("wrapOverflowingTables", () => {
  it("lets a table wider than its sidebar wrap", () => {
    // "Who Was Betsy Ross?" (9780698187399): "The Thirteen Colonies" needs 345px in a 274px sidebar on a phone.
    const colonies = table(345, container(296, 11));
    const document = chapter([colonies]);

    wrapOverflowingTables(document);

    assert.equal(colonies.hasAttribute(OVERFLOWING_TABLE_ATTRIBUTE), true);
    assert.equal(document.styles.length, 1);
    assert.match(document.styles[0].textContent, /overflow-wrap: anywhere/);
  });

  it("keeps whole words in a table that fits", () => {
    const fits = table(300, container(320, 10));

    wrapOverflowingTables(chapter([fits]));

    assert.equal(fits.hasAttribute(OVERFLOWING_TABLE_ATTRIBUTE), false);
  });

  it("counts the table's own side margins", () => {
    const indented = table(300, container(320), { margin: 15 });

    wrapOverflowingTables(chapter([indented]));

    assert.equal(indented.hasAttribute(OVERFLOWING_TABLE_ATTRIBUTE), true);
  });

  it("measures again without the wrap, so a larger page lets the words back together", () => {
    const sidebar = container(296, 11);
    const colonies = table(345, sidebar);
    const document = chapter([colonies]);
    wrapOverflowingTables(document);

    sidebar.clientWidth = 600;
    wrapOverflowingTables(document);

    assert.equal(colonies.hasAttribute(OVERFLOWING_TABLE_ATTRIBUTE), false);
    assert.equal(document.styles.length, 1);
  });

  it("leaves a table in a container that has no width of its own", () => {
    const inline = table(345, container(0));

    wrapOverflowingTables(chapter([inline]));

    assert.equal(inline.hasAttribute(OVERFLOWING_TABLE_ATTRIBUTE), false);
  });

  it("adds no style to a chapter without tables", () => {
    const document = chapter([]);

    wrapOverflowingTables(document);

    assert.deepEqual(document.styles, []);
  });
});
