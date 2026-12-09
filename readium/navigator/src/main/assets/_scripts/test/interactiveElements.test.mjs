import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { nearestInteractiveElement } from "../src/interactiveElements.mjs";

function element(nodeName, attributes = {}, parentElement = null) {
  return {
    nodeName: nodeName.toUpperCase(),
    parentElement,
    outerHTML: `<${nodeName}>`,
    hasAttribute: (name) => name in attributes,
    getAttribute: (name) => attributes[name] ?? null,
  };
}

describe("nearestInteractiveElement", () => {
  it("finds the link around a tapped word", () => {
    const link = element("a", { href: "#note1" });
    const word = element("em", {}, element("p", {}, link));

    assert.equal(nearestInteractiveElement(word), "<a>");
  });

  it("ignores an anchor without href wrapping the page text (RR-6646)", () => {
    const body = element("body");
    const magnify = element("a", { class: "app-amzn-magnify" }, element("div", {}, body));
    const paragraph = element("p", {}, magnify);

    assert.equal(nearestInteractiveElement(paragraph), null);
  });

  it("still finds a button inside an anchor without href", () => {
    const button = element("button", {}, element("a"));

    assert.equal(nearestInteractiveElement(element("span", {}, button)), "<button>");
  });

  it("finds an editable element", () => {
    const editable = element("div", { contenteditable: "true" });

    assert.equal(nearestInteractiveElement(element("span", {}, editable)), "<div>");
  });
});
