import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { nearestInteractiveElement } from "../src/interactiveElements.mjs";

const XLINK_NAMESPACE = "http://www.w3.org/1999/xlink";

function element(nodeName, attributes = {}, parentElement = null, xlinkAttributes = {}) {
  return {
    nodeName: nodeName.toUpperCase(),
    parentElement,
    outerHTML: `<${nodeName}>`,
    hasAttribute: (name) => name in attributes,
    hasAttributeNS: (namespace, name) => namespace === XLINK_NAMESPACE && name in xlinkAttributes,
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

  it("finds an SVG link written with xlink:href", () => {
    const svgLink = element("a", {}, null, { href: "#chapter2" });

    assert.equal(nearestInteractiveElement(element("text", {}, svgLink)), "<a>");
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
