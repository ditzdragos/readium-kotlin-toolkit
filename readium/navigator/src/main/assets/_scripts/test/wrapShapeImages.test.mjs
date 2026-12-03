import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  WRAP_SHAPE_IMAGE_ATTRIBUTE,
  keepWrapShapeImageSizes,
} from "../src/wrapShapeImages.mjs";

const POLYGON =
  "polygon(0px 0px, 159px 0px, 289px 194px, 278px 281px, 245px 380px, 0px 380px)";

function element({
  float = "none",
  shapeOutside = "none",
  parent = null,
} = {}) {
  return { style: { float, shapeOutside }, parentElement: parent };
}

function image(attributes, options = {}) {
  const node = element(options);
  node.attributes = { ...attributes };
  node.getAttribute = (name) => node.attributes[name] ?? null;
  node.setAttribute = (name, value) => {
    node.attributes[name] = value;
  };
  return node;
}

function chapter(images, { readiumCss = true } = {}) {
  const inserted = [];
  const body = element();
  for (const img of images) {
    let node = img;
    while (node.parentElement) node = node.parentElement;
    node.parentElement = body;
  }
  return {
    inserted,
    body,
    defaultView: {
      getComputedStyle(node) {
        return node.style;
      },
    },
    querySelector(selector) {
      assert.equal(selector, 'link[href$="ReadiumCSS-before.css"]');
      return readiumCss
        ? {
            after(node) {
              inserted.push(node);
            },
          }
        : null;
    },
    querySelectorAll(selector) {
      assert.equal(selector, "img[width], img[height]");
      return images;
    },
    createElement(tag) {
      return { tag, textContent: "" };
    },
  };
}

function rules(document) {
  return document.inserted.flatMap((node) => node.textContent.split("\n"));
}

function wishtreePicture() {
  // Wishtree, chapter 2: <p class="IMG-pg6"><img width="280" height="352" src="../images/pg_06.png"/></p>, the polygon drawn for 280×352.
  const paragraph = element({ float: "left", shapeOutside: POLYGON });
  return image({ width: "280", height: "352" }, { parent: paragraph });
}

describe("keepWrapShapeImageSizes", () => {
  it("keeps the size the text wrap was drawn for", () => {
    const picture = wishtreePicture();
    const document = chapter([picture]);

    keepWrapShapeImageSizes(document);

    assert.equal(picture.attributes[WRAP_SHAPE_IMAGE_ATTRIBUTE], "");
    assert.equal(document.inserted.length, 1);
    assert.equal(document.inserted[0].tag, "style");
    assert.deepEqual(rules(document), [
      `img:where([${WRAP_SHAPE_IMAGE_ATTRIBUTE}]):where([width="280"]) { width: 280px; }`,
      `img:where([${WRAP_SHAPE_IMAGE_ATTRIBUTE}]):where([height="352"]) { height: 352px; }`,
    ]);
  });

  it("keeps a picture that floats with its own wrap shape", () => {
    const picture = image(
      { width: "200" },
      { float: "right", shapeOutside: POLYGON }
    );
    const document = chapter([picture]);

    keepWrapShapeImageSizes(document);

    assert.equal(picture.attributes[WRAP_SHAPE_IMAGE_ATTRIBUTE], "");
    assert.equal(rules(document).length, 1);
  });

  it("leaves floats without a wrap shape to the reader styles", () => {
    const paragraph = element({ float: "left" });
    const picture = image(
      { width: "280", height: "352" },
      { parent: paragraph }
    );
    const document = chapter([picture]);

    keepWrapShapeImageSizes(document);

    assert.equal(picture.attributes[WRAP_SHAPE_IMAGE_ATTRIBUTE], undefined);
    assert.deepEqual(document.inserted, []);
  });

  it("leaves wrapped pictures without a pixel size to the reader styles", () => {
    const paragraph = element({ float: "left", shapeOutside: POLYGON });
    const picture = image({ width: "50%" }, { parent: paragraph });
    const document = chapter([picture]);

    keepWrapShapeImageSizes(document);

    assert.equal(picture.attributes[WRAP_SHAPE_IMAGE_ATTRIBUTE], undefined);
    assert.deepEqual(document.inserted, []);
  });

  it("does nothing when ReadiumCSS isn't on the page", () => {
    const picture = wishtreePicture();
    const document = chapter([picture], { readiumCss: false });

    keepWrapShapeImageSizes(document);

    assert.equal(picture.attributes[WRAP_SHAPE_IMAGE_ATTRIBUTE], undefined);
    assert.deepEqual(document.inserted, []);
  });
});
