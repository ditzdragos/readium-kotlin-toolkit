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

/**
 * A flat document in reading order. Each text node lays out one character per 10px on its own
 * line; an element has the box it is given. Points compare as (node index, offset).
 */
function documentOf(specs) {
  const doc = {};
  const nodes = specs.map((spec, index) =>
    spec.text === undefined
      ? { nodeType: 1, index, box: spec.box, ownerDocument: doc }
      : {
          nodeType: 3,
          index,
          length: spec.text.length,
          top: spec.top,
          ownerDocument: doc,
        }
  );
  const root = { nodeType: 1, index: -1, ownerDocument: doc };

  const textBoxes = (node, start, end) => [
    box(start * 10, node.top, (end - start) * 10, 20),
  ];
  const compare = (node1, offset1, node2, offset2) =>
    Math.sign(node1.index - node2.index || offset1 - offset2);

  function range() {
    const self = {
      setStart(node, offset) {
        self.startContainer = node;
        self.startOffset = offset;
      },
      setEnd(node, offset) {
        self.endContainer = node;
        self.endOffset = offset;
      },
      get commonAncestorContainer() {
        return self.startContainer === self.endContainer
          ? self.startContainer
          : root;
      },
      comparePoint(node, offset) {
        if (compare(node, offset, self.startContainer, self.startOffset) < 0) {
          return -1;
        }
        return compare(node, offset, self.endContainer, self.endOffset) > 0
          ? 1
          : 0;
      },
      intersectsNode(node) {
        const length = node.length ?? 0;
        return (
          compare(node, 0, self.endContainer, self.endOffset) < 0 &&
          compare(node, length, self.startContainer, self.startOffset) > 0
        );
      },
      // What Chromium returns: the box of each element inside, then the text's own boxes.
      getClientRects() {
        const rects = [];
        for (const node of nodes) {
          if (!self.intersectsNode(node) && node.nodeType === 3) continue;
          if (node.nodeType === 1) {
            if (
              self.comparePoint(node, 0) === 0 &&
              node !== self.endContainer
            ) {
              rects.push(node.box);
            }
            continue;
          }
          const start = node === self.startContainer ? self.startOffset : 0;
          const end = node === self.endContainer ? self.endOffset : node.length;
          rects.push(...textBoxes(node, start, end));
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
        const from = walker.currentNode.index ?? -1;
        const next = nodes.find(
          (node) => node.index > from && node.nodeType === 3
        );
        if (next) walker.currentNode = next;
        return next ?? null;
      },
    };
    return walker;
  };
  return { nodes, range };
}

/** `<p>and <img> <span><strong>milk.</strong></span></p>` from Ginger Bear (9780375986291). */
function gingerBearMilk() {
  const picture = box(28, 19, 372, 649);
  const { nodes, range } = documentOf([
    { text: "and ", top: 0 },
    { box: picture },
    { text: " ", top: 668 },
    { text: "milk.", top: 668 },
  ]);
  return { nodes, range, picture };
}

describe("textClientRects", () => {
  it("leaves out a picture between the words of the range", () => {
    const { nodes, range, picture } = gingerBearMilk();
    const andMilk = range();
    andMilk.setStart(nodes[0], 0);
    andMilk.setEnd(nodes[3], 5);

    assert.ok(andMilk.getClientRects().includes(picture));
    assert.deepEqual(textClientRects(andMilk), [
      box(0, 0, 40, 20),
      box(0, 668, 10, 20),
      box(0, 668, 50, 20),
    ]);
  });

  it("clips the first and last text nodes to the range", () => {
    const { nodes, range } = gingerBearMilk();
    const dMilk = range();
    dMilk.setStart(nodes[0], 2);
    dMilk.setEnd(nodes[3], 4);

    assert.deepEqual(textClientRects(dMilk), [
      box(20, 0, 20, 20),
      box(0, 668, 10, 20),
      box(0, 668, 40, 20),
    ]);
  });

  it("measures a range inside one text node directly", () => {
    const { nodes, range } = gingerBearMilk();
    const milk = range();
    milk.setStart(nodes[3], 0);
    milk.setEnd(nodes[3], 4);

    assert.deepEqual(textClientRects(milk), [box(0, 668, 40, 20)]);
  });

  it("draws nothing for a range holding only a picture", () => {
    const { nodes, range } = gingerBearMilk();
    const pictureOnly = range();
    pictureOnly.setStart(nodes[0], 4);
    pictureOnly.setEnd(nodes[2], 0);

    assert.deepEqual(textClientRects(pictureOnly), []);
  });
});
