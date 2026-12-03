import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { wrapShapeImages } from "../src/wrapShapeImages.mjs";

const WISHTREE_POLYGON =
  "polygon(0px 0px, 159px 0px, 289px 194px, 278px 281px, 245px 380px, 0px 380px)";

function element({
  float = "none",
  shapeOutside = "none",
  parent = null,
} = {}) {
  return { style: { float, shapeOutside }, parentElement: parent };
}

function chapter(images) {
  return {
    defaultView: {
      getComputedStyle(node) {
        return node.style;
      },
    },
    querySelectorAll(selector) {
      assert.equal(selector, "img[width], img[height]");
      return images;
    },
  };
}

function pictureIn(paragraphStyle) {
  return element({ parent: element(paragraphStyle) });
}

describe("wrapShapeImages", () => {
  it("finds a picture whose paragraph wraps text along a pixel shape", () => {
    const picture = pictureIn({
      float: "left",
      shapeOutside: WISHTREE_POLYGON,
    });

    assert.deepEqual(wrapShapeImages(chapter([picture])), [picture]);
  });

  it("finds a picture that floats with its own pixel shape", () => {
    const picture = element({ float: "right", shapeOutside: WISHTREE_POLYGON });

    assert.deepEqual(wrapShapeImages(chapter([picture])), [picture]);
  });

  it("leaves floats whose wrap follows the picture's own box", () => {
    const pictures = [
      pictureIn({ float: "left" }),
      pictureIn({ float: "left", shapeOutside: "margin-box" }),
      pictureIn({ float: "left", shapeOutside: "circle(50% at 50% 50%)" }),
      pictureIn({ float: "left", shapeOutside: 'url("leaf-10px.png")' }),
    ];

    assert.deepEqual(wrapShapeImages(chapter(pictures)), []);
  });

  it("leaves pictures that don't float", () => {
    const picture = pictureIn({ shapeOutside: WISHTREE_POLYGON });

    assert.deepEqual(wrapShapeImages(chapter([picture])), []);
  });

  it("looks no further than the picture's own paragraph", () => {
    const section = element({ float: "left", shapeOutside: WISHTREE_POLYGON });
    const picture = element({ parent: element({ parent: section }) });

    assert.deepEqual(wrapShapeImages(chapter([picture])), []);
  });
});
