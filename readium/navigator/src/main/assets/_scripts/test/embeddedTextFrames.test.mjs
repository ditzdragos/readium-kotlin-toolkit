import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  FIRST_BASELINE_EM,
  LINE_HEIGHT,
  fittedFontSize,
  layOutEmbeddedTextFrames,
  lineStarts,
} from "../src/embeddedTextFrames.mjs";

const TEXT_NODE = 3;
const ELEMENT_NODE = 1;

function textNode(data) {
  const self = {
    nodeType: TEXT_NODE,
    data,
    parentNode: null,
    get textContent() {
      return self.data;
    },
    splitText(offset) {
      const rest = textNode(self.data.slice(offset));
      self.data = self.data.slice(0, offset);
      self.parentNode.insertBefore(rest, self.nextSibling());
      return rest;
    },
    nextSibling() {
      const siblings = self.parentNode.childNodes;
      return siblings[siblings.indexOf(self) + 1] ?? null;
    },
  };
  return self;
}

function styleOf(inline) {
  return {
    setProperty(property, value) {
      inline[property] = value;
    },
  };
}

function elementNode(nodeName, children = []) {
  const inline = {};
  const self = {
    nodeType: ELEMENT_NODE,
    nodeName,
    inline,
    style: styleOf(inline),
    childNodes: [],
    parentNode: null,
    get children() {
      return self.childNodes.filter((node) => node.nodeType === ELEMENT_NODE);
    },
    get textContent() {
      return self.childNodes.map((node) => node.textContent).join("");
    },
    attributes: new Set(),
    hasAttribute: (name) => self.attributes.has(name),
    setAttribute: (name) => self.attributes.add(name),
    insertBefore(node, reference) {
      node.parentNode = self;
      const index = reference
        ? self.childNodes.indexOf(reference)
        : self.childNodes.length;
      self.childNodes.splice(index, 0, node);
      return node;
    },
    appendChild(node) {
      return self.insertBefore(node, null);
    },
  };
  children.forEach((child) => self.appendChild(child));
  return self;
}

/*
 * A frame laid out like a browser would: each `<br>`-separated run is a line,
 * a line wider than the frame wraps, and the paragraph is one line box tall per
 * line. Characters are half an em wide.
 */
function embeddedFrame({
  text,
  width = 1300,
  height = 159,
  opacity = "0",
  authoredFontSize = 12,
}) {
  const paragraph = elementNode("P", [textNode(text)]);
  const frame = elementNode("DIV", [paragraph]);
  const fontSize = () =>
    parseFloat(frame.inline["font-size"]) || authoredFontSize;
  const lineWidths = () =>
    paragraph.childNodes
      .filter((node) => node.nodeType === TEXT_NODE)
      .map((node) => node.data.trim().length * 0.5 * fontSize());
  const lineHeight = () =>
    frame.inline["line-height"] ? LINE_HEIGHT * fontSize() : fontSize();
  Object.defineProperties(paragraph, {
    offsetHeight: {
      get: () =>
        lineWidths().reduce(
          (lines, lineWidth) =>
            lines + Math.max(1, Math.ceil(lineWidth / width)),
          0
        ) * lineHeight(),
    },
  });
  Object.assign(frame, {
    paragraph,
    opacity,
    clientWidth: width,
    clientHeight: height,
  });
  Object.defineProperty(frame, "scrollWidth", {
    get: () => Math.max(width, ...lineWidths().map((w) => (w > width ? w : 0))),
  });
  return frame;
}

function page(...frames) {
  return {
    querySelectorAll: (selector) => {
      assert.equal(selector, "div.embeddedFrame");
      return frames;
    },
    createElement: (nodeName) => elementNode(nodeName.toUpperCase()),
  };
}

const computedStyle = (element) => ({ opacity: element.opacity });

const lineTexts = (paragraph) =>
  paragraph.childNodes
    .filter((node) => node.nodeType === TEXT_NODE)
    .map((node) => node.data);

describe("lineStarts", () => {
  it("starts a line after a run of spaces", () => {
    assert.deepEqual(lineStarts("Robots are remarkable!  Come on in"), [24]);
  });

  it("starts a line after a newline and the spaces around it", () => {
    assert.deepEqual(lineStarts("machines \n of metal"), [11]);
  });

  it("ignores single spaces and whitespace at either end", () => {
    assert.deepEqual(lineStarts("\n  Some bots seem  "), []);
  });
});

describe("fittedFontSize", () => {
  it("fills the frame from the first line's cap top to the last baseline", () => {
    const fontSize = fittedFontSize(159, () => ({
      lines: 2,
      overflows: false,
    }));

    assert.ok(
      Math.abs(fontSize - 159 / (LINE_HEIGHT + FIRST_BASELINE_EM)) < 0.01
    );
  });

  it("counts the lines a larger size wraps onto", () => {
    const fontSize = fittedFontSize(345, (size) => ({
      lines: size > 60 ? 4 : 2,
      overflows: false,
    }));

    assert.ok(
      Math.abs(fontSize - 345 / (3 * LINE_HEIGHT + FIRST_BASELINE_EM)) < 0.01
    );
  });

  it("never picks a size that overflows the frame's width", () => {
    const fontSize = fittedFontSize(159, (size) => ({
      lines: 1,
      overflows: size > 40,
    }));

    assert.ok(fontSize <= 40 && fontSize > 39.9);
  });
});

describe("layOutEmbeddedTextFrames", () => {
  it("sets an invisible frame's text in lines over the words in the artwork", () => {
    const frame = embeddedFrame({
      text: "Robots are remarkable!  Come on in and see . . .",
    });

    layOutEmbeddedTextFrames(page(frame), computedStyle);

    assert.deepEqual(lineTexts(frame.paragraph), [
      "Robots are remarkable!  ",
      "Come on in and see . . .",
    ]);
    assert.equal(frame.paragraph.childNodes[1].nodeName, "BR");
    assert.equal(frame.inline["text-align"], "center");
    const fontSize = parseFloat(frame.inline["font-size"]);
    assert.ok(
      Math.abs(fontSize - 159 / (LINE_HEIGHT + FIRST_BASELINE_EM)) < 0.1
    );
    assert.ok(parseFloat(frame.inline["margin-top"]) < 0);
    assert.equal(
      frame.textContent,
      "Robots are remarkable!  Come on in and see . . ."
    );
  });

  it("leaves visible frames alone", () => {
    const frame = embeddedFrame({ text: "One  Two", opacity: "1" });

    layOutEmbeddedTextFrames(page(frame), computedStyle);

    assert.deepEqual(frame.inline, {});
    assert.equal(frame.paragraph.childNodes.length, 1);
  });

  it("leaves a frame whose text already fills it alone", () => {
    const frame = embeddedFrame({ text: "One  Two", authoredFontSize: 100 });

    layOutEmbeddedTextFrames(page(frame), computedStyle);

    assert.deepEqual(frame.inline, {});
  });

  it("leaves a frame placed off the page with no size alone", () => {
    const frame = embeddedFrame({ text: "One  Two", width: 0 });

    layOutEmbeddedTextFrames(page(frame), computedStyle);

    assert.deepEqual(frame.inline, {});
  });

  it("lays a frame out once", () => {
    const frame = embeddedFrame({ text: "One  Two" });

    layOutEmbeddedTextFrames(page(frame), computedStyle);
    layOutEmbeddedTextFrames(page(frame), computedStyle);

    assert.equal(
      frame.paragraph.childNodes.filter((node) => node.nodeName === "BR")
        .length,
      1
    );
  });
});
