import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  fittedFontSize,
  layOutEmbeddedTextFrames,
  withLineBreaks,
} from "../src/embeddedTextFrames.mjs";

const TEXT_NODE = 3;
const ELEMENT_NODE = 1;

function textNode(data) {
  return {
    nodeType: TEXT_NODE,
    data,
    get textContent() {
      return this.data;
    },
  };
}

function elementNode(nodeName, childNodes = []) {
  const inline = {};
  const attributes = new Set();
  const self = {
    nodeType: ELEMENT_NODE,
    nodeName,
    inline,
    style: {
      setProperty(property, value) {
        inline[property] = value;
      },
    },
    childNodes,
    get children() {
      return childNodes.filter((node) => node.nodeType === ELEMENT_NODE);
    },
    get textContent() {
      return childNodes.map((node) => node.textContent).join("");
    },
    hasAttribute: (name) => attributes.has(name),
    setAttribute: (name) => attributes.add(name),
    querySelectorAll(selector) {
      assert.equal(selector, "*");
      return self.children.flatMap((child) => [
        child,
        ...child.querySelectorAll("*"),
      ]);
    },
  };
  self.children.forEach((child) => (child.parent = self));
  return self;
}

function whiteSpaceOf(element) {
  const own = element.inline["white-space"];
  if (own && own !== "inherit") return own;
  return element.parent ? whiteSpaceOf(element.parent) : "normal";
}

/*
 * A frame laid out like a browser would, from the publisher's markup (a
 * paragraph between newlines). Under `white-space: pre-line` each newline
 * starts a line, including one in the frame's own whitespace before the
 * paragraph, which pushes the paragraph down. A line wider than the frame
 * overflows it. Characters are half an em wide.
 */
function embeddedFrame({
  text,
  width = 1300,
  height = 159,
  opacity = "0",
  position = "absolute",
  marginTop = "0px",
  authoredFontSize = 12,
  wrapInSpan = false,
}) {
  const span = wrapInSpan ? elementNode("SPAN", [textNode(text)]) : null;
  const paragraph = elementNode("P", [span ?? textNode(text)]);
  const leadingWhitespace = textNode("\n");
  const frame = elementNode("DIV", [
    leadingWhitespace,
    paragraph,
    textNode("\n"),
  ]);
  const fontSize = () =>
    parseFloat(frame.inline["font-size"]) || authoredFontSize;
  const lines = () =>
    whiteSpaceOf(paragraph) === "pre-line"
      ? paragraph.textContent.split("\n")
      : [paragraph.textContent];
  const lineWidths = () =>
    lines().map((line) => line.trim().length * 0.5 * fontSize());
  const lineHeight = () =>
    frame.inline["line-height"]
      ? parseFloat(frame.inline["line-height"]) * fontSize()
      : fontSize();
  Object.defineProperty(paragraph, "offsetHeight", {
    get: () => lines().length * lineHeight(),
  });
  Object.defineProperty(paragraph, "offsetTop", {
    get: () =>
      whiteSpaceOf(frame) === "pre-line"
        ? leadingWhitespace.data.split("\n").length - 1
        : 0,
  });
  Object.defineProperty(frame, "scrollWidth", {
    get: () => Math.max(width, ...lineWidths()),
  });
  return Object.assign(frame, {
    paragraph,
    span,
    computedStyle: { opacity, position, marginTop },
    clientWidth: width,
    clientHeight: height,
  });
}

function layOut(...frames) {
  let relayouts = 0;
  const document = {
    querySelectorAll: (selector) => {
      assert.equal(selector, "div.embeddedFrame");
      return frames;
    },
  };
  layOutEmbeddedTextFrames(
    document,
    (frame) => frame.computedStyle,
    () => relayouts++
  );
  return relayouts;
}

const px = (value) => parseFloat(value);

describe("withLineBreaks", () => {
  it("ends a line at a run of spaces without changing the text's length", () => {
    const text = "Robots are remarkable!  Come on in";

    const broken = withLineBreaks(text);

    assert.equal(broken, "Robots are remarkable! \nCome on in");
    assert.equal(broken.length, text.length);
  });

  it("ends a line once at a gap of newlines", () => {
    assert.equal(
      withLineBreaks("machines \n\n of metal"),
      "machines   \nof metal"
    );
  });

  it("turns newlines at either end into spaces", () => {
    assert.equal(withLineBreaks("\n  Some bots\n"), "   Some bots ");
  });

  it("ignores single spaces and non-breaking spaces", () => {
    const text = "Some bots.\u00a0 seem";

    assert.equal(withLineBreaks(text), text);
  });
});

describe("fittedFontSize", () => {
  it("fills the frame from the first line's cap top to the last baseline", () => {
    const fontSize = fittedFontSize(159, () => ({
      lines: 2,
      overflows: false,
    }));

    assert.ok(Math.abs(fontSize - 86.413) < 0.01);
  });

  it("counts the lines a larger size wraps onto", () => {
    const fontSize = fittedFontSize(345, (size) => ({
      lines: size > 60 ? 4 : 2,
      overflows: false,
    }));

    assert.ok(Math.abs(fontSize - 88.462) < 0.01);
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
    const text = "Robots are remarkable!  Come on in and see . . .";
    const frame = embeddedFrame({ text });

    const relayouts = layOut(frame);

    assert.equal(
      frame.paragraph.textContent,
      "Robots are remarkable! \nCome on in and see . . ."
    );
    assert.equal(frame.paragraph.offsetTop, 0);
    assert.ok(Math.abs(px(frame.inline["font-size"]) - 86.413) < 0.01);
    assert.ok(Math.abs(px(frame.inline["margin-top"]) + 3.672) < 0.01);
    assert.equal(relayouts, 1);
  });

  it("sizes a four-line frame to its taller artwork", () => {
    const frame = embeddedFrame({
      text: "Some bots seem to be machines \n of metal,  with wires  and buttons.",
      width: 1610,
      height: 345,
    });

    layOut(frame);

    assert.ok(Math.abs(px(frame.inline["font-size"]) - 88.462) < 0.01);
  });

  it("ignores newlines around the text", () => {
    const frame = embeddedFrame({ text: "\nOne  Two\n" });

    layOut(frame);

    assert.equal(frame.paragraph.offsetTop, 0);
    assert.ok(Math.abs(px(frame.inline["font-size"]) - 86.413) < 0.01);
  });

  it("keeps the frame's authored top margin", () => {
    const frame = embeddedFrame({ text: "One  Two", marginTop: "10px" });

    layOut(frame);

    assert.ok(Math.abs(px(frame.inline["margin-top"]) - 6.328) < 0.01);
  });

  it("scales nested text with the frame", () => {
    const frame = embeddedFrame({ text: "One  Two", wrapInSpan: true });

    layOut(frame);

    assert.equal(frame.span.inline["font-size"], "1em");
  });

  it("leaves visible frames alone", () => {
    const frame = embeddedFrame({ text: "One  Two", opacity: "1" });

    assert.equal(layOut(frame), 0);
    assert.deepEqual(frame.inline, {});
    assert.equal(frame.paragraph.textContent, "One  Two");
  });

  it("leaves a frame in the page's flow alone", () => {
    const frame = embeddedFrame({ text: "One  Two", position: "static" });

    layOut(frame);

    assert.deepEqual(frame.inline, {});
  });

  it("leaves a frame whose text already fills it alone", () => {
    const frame = embeddedFrame({ text: "One  Two", authoredFontSize: 100 });

    layOut(frame);

    assert.deepEqual(frame.inline, {});
  });

  it("leaves a frame placed off the page with no size alone", () => {
    const frame = embeddedFrame({ text: "One  Two", width: 0 });

    layOut(frame);

    assert.deepEqual(frame.inline, {});
  });

  it("lays a frame out once", () => {
    const frame = embeddedFrame({ text: "One  Two" });

    layOut(frame);
    const fontSize = frame.inline["font-size"];
    const relayouts = layOut(frame);

    assert.equal(relayouts, 0);
    assert.equal(frame.inline["font-size"], fontSize);
    assert.equal(frame.paragraph.textContent, "One \nTwo");
  });
});
