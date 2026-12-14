import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { textClientRects } from "../src/textClientRects.mjs";

function box(left, top, width, height) {
  return {
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
  };
}

const text = (data, top) => ({ text: data, top });
const element = (children, props = {}) => ({ children, ...props });

/**
 * A document from a tree spec. A text node lays out one character per 10px at its `top`; an
 * element has the `box` it is given. Points order by (document index, offset), as in the DOM.
 */
function documentOf(...children) {
  const doc = {};
  const nodes = [];
  function build(spec, parentElement) {
    const node = { index: nodes.length, parentElement, ownerDocument: doc };
    nodes.push(node);
    if (spec.text !== undefined) {
      return Object.assign(node, {
        nodeType: 3,
        length: spec.text.length,
        top: spec.top,
      });
    }
    Object.assign(node, { nodeType: 1, box: spec.box, hidden: spec.hidden });
    node.childNodes = spec.children.map((child) => build(child, node));
    node.lastIndex = nodes.length - 1;
    return node;
  }
  const root = build(element(children), null);

  const key = (node, offset) => {
    if (node.nodeType === 3) return [node.index, offset];
    const child = node.childNodes[offset];
    return child ? [child.index, -1] : [node.lastIndex, Infinity];
  };
  const compare = ([index1, offset1], [index2, offset2]) =>
    Math.sign(index1 - index2 || offset1 - offset2);

  function range() {
    const self = {
      setStart(node, offset) {
        self.startContainer = node;
        self.startOffset = offset;
        self.start = key(node, offset);
      },
      setEnd(node, offset) {
        self.endContainer = node;
        self.endOffset = offset;
        self.end = key(node, offset);
      },
      get commonAncestorContainer() {
        return self.startContainer === self.endContainer
          ? self.startContainer
          : root;
      },
      comparePoint(node, offset) {
        const point = key(node, offset);
        if (compare(point, self.start) < 0) return -1;
        return compare(point, self.end) > 0 ? 1 : 0;
      },
      intersectsNode(node) {
        return (
          compare([node.index, -1], self.end) < 0 &&
          compare([node.index, Infinity], self.start) > 0
        );
      },
      // Chromium's: the box of each element wholly inside, else the text's own boxes.
      getClientRects() {
        const inside = (node) =>
          node &&
          compare([node.index, -1], self.start) >= 0 &&
          compare([node.lastIndex, Infinity], self.end) <= 0;
        const rects = [];
        for (const node of nodes) {
          if (inside(node.parentElement)) continue;
          if (node.nodeType === 1) {
            if (inside(node)) rects.push(node.box);
            continue;
          }
          const start = node === self.startContainer ? self.startOffset : 0;
          const end = node === self.endContainer ? self.endOffset : node.length;
          if (self.intersectsNode(node) && start < end) {
            rects.push(box(start * 10, node.top, (end - start) * 10, 20));
          }
        }
        return rects;
      },
    };
    return self;
  }

  doc.createRange = range;
  doc.createTreeWalker = (walkRoot, whatToShow) => {
    assert.equal(whatToShow, 4);
    const walker = {
      currentNode: walkRoot,
      nextNode() {
        const next = nodes.find(
          (node) =>
            node.index > walker.currentNode.index &&
            node.index <= walkRoot.lastIndex &&
            node.nodeType === 3
        );
        if (next) walker.currentNode = next;
        return next ?? null;
      },
    };
    return walker;
  };
  return { nodes, range };
}

const getStyle = (element) =>
  element.hidden
    ? { overflow: "hidden", width: "1px", height: "1px" }
    : { overflow: "visible", width: "300px", height: "20px" };

function rangeOf(document, [startNode, startOffset], [endNode, endOffset]) {
  const range = document.range();
  range.setStart(startNode, startOffset);
  range.setEnd(endNode, endOffset);
  return range;
}

/** `<p>and <img> <span><strong>milk.</strong></span></p>` from Ginger Bear (9780375986291). */
const picture = box(28, 19, 372, 649);
function gingerBearMilk() {
  return documentOf(
    text("and ", 0),
    element([], { box: picture }),
    text(" ", 668),
    element([element([text("milk.", 668)], { box: box(0, 668, 50, 20) })], {
      box: box(0, 668, 50, 20),
    })
  );
}

describe("textClientRects", () => {
  it("leaves out a picture between the words of the range", () => {
    const document = gingerBearMilk();
    const [and, , , , , milk] = document.nodes.slice(1);
    const andMilk = rangeOf(document, [and, 0], [milk, 5]);

    assert.ok(andMilk.getClientRects().includes(picture));
    assert.deepEqual(textClientRects(andMilk, getStyle), [
      box(0, 0, 40, 20),
      box(0, 668, 10, 20),
      box(0, 668, 50, 20),
    ]);
  });

  it("clips the first and last text nodes to the range", () => {
    const document = gingerBearMilk();
    const [and, , , , , milk] = document.nodes.slice(1);

    assert.deepEqual(
      textClientRects(rangeOf(document, [and, 2], [milk, 4]), getStyle),
      [box(20, 0, 20, 20), box(0, 668, 10, 20), box(0, 668, 40, 20)]
    );
  });

  it("measures a range inside one text node directly", () => {
    const document = gingerBearMilk();
    const milk = document.nodes[6];

    assert.deepEqual(
      textClientRects(rangeOf(document, [milk, 0], [milk, 4]), getStyle),
      [box(0, 668, 40, 20)]
    );
  });

  it("draws nothing for a range holding only a picture", () => {
    const document = gingerBearMilk();
    const [and, , space] = document.nodes.slice(1);

    assert.deepEqual(
      textClientRects(rangeOf(document, [and, 4], [space, 0]), getStyle),
      []
    );
  });

  it("leaves out text clipped out of sight, like an image's alt repeated for screen readers", () => {
    const document = documentOf(
      text("and ", 0),
      element([], { box: picture }),
      element([text("milk carton", 20)], {
        hidden: true,
        box: box(0, 20, 1, 1),
      }),
      text(" milk.", 668)
    );
    const [and, , , , milk] = document.nodes.slice(1);

    assert.deepEqual(
      textClientRects(rangeOf(document, [and, 0], [milk, 6]), getStyle),
      [box(0, 0, 40, 20), box(0, 668, 60, 20)]
    );
  });

  it("starts after the children before an element start point", () => {
    const document = documentOf(
      element([text("skip ", 0), element([text("kept", 20)])])
    );
    const [paragraph, , , kept] = document.nodes.slice(1);

    assert.deepEqual(
      textClientRects(rangeOf(document, [paragraph, 1], [kept, 4]), getStyle),
      [box(0, 20, 40, 20)]
    );
  });

  it("skips text the range only touches at its edges", () => {
    const document = documentOf(
      text("one", 0),
      text("two", 20),
      text("three", 40)
    );
    const [one, two, three] = document.nodes.slice(1);

    assert.deepEqual(
      textClientRects(rangeOf(document, [one, 3], [three, 0]), getStyle),
      [box(0, 20, 30, 20)]
    );
  });
});
