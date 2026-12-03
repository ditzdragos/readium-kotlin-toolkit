import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  ATTRIBUTE_SIZE_ATTRIBUTE,
  keepImageAttributeSizes,
} from "../src/imageAttributeSizes.mjs";

function image(attributes) {
  const node = { attributes: { ...attributes } };
  node.getAttribute = (name) => node.attributes[name] ?? null;
  node.setAttribute = (name, value) => {
    node.attributes[name] = value;
  };
  return node;
}

function chapter({ readiumCss = true } = {}) {
  const inserted = [];
  return {
    inserted,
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
    createElement(tag) {
      return { tag, textContent: "" };
    },
  };
}

function rules(document) {
  return document.inserted.flatMap((node) => node.textContent.split("\n"));
}

function isMarked(picture) {
  return picture.attributes[ATTRIBUTE_SIZE_ATTRIBUTE] === "";
}

describe("keepImageAttributeSizes", () => {
  it("sizes a picture from its attributes", () => {
    const picture = image({ width: "280", height: "352" });
    const document = chapter();

    keepImageAttributeSizes(document, [picture]);

    assert.ok(isMarked(picture));
    assert.equal(document.inserted.length, 1);
    assert.equal(document.inserted[0].tag, "style");
    assert.deepEqual(rules(document), [
      `img:where([${ATTRIBUTE_SIZE_ATTRIBUTE}]):where([width="280"]) { width: 280px; }`,
      `img:where([${ATTRIBUTE_SIZE_ATTRIBUTE}]):where([height="352"]) { height: 352px; }`,
    ]);
  });

  it("sizes at ReadiumCSS's specificity so the publisher's CSS still wins", () => {
    const document = chapter();

    keepImageAttributeSizes(document, [image({ height: "120" })]);

    const selector = rules(document)[0].split(" {")[0];
    assert.match(selector, /^img(:where\([^{]*\))+$/);
  });

  it("writes each size once", () => {
    const document = chapter();

    keepImageAttributeSizes(document, [
      image({ width: "40", height: "96px" }),
      image({ width: "40", height: "96px" }),
    ]);

    assert.deepEqual(
      rules(document).map((rule) => rule.split("{ ")[1]),
      ["width: 40px; }", "height: 96px; }"]
    );
  });

  it("leaves pictures without a pixel size to the reader styles", () => {
    const pictures = [
      image({}),
      image({ width: "50%", height: "auto" }),
      image({ width: "280\n" }),
    ];
    const document = chapter();

    keepImageAttributeSizes(document, pictures);

    assert.ok(pictures.every((picture) => !isMarked(picture)));
    assert.deepEqual(document.inserted, []);
  });

  it("does nothing when ReadiumCSS isn't on the page", () => {
    const picture = image({ height: "120" });
    const document = chapter({ readiumCss: false });

    keepImageAttributeSizes(document, [picture]);

    assert.ok(!isMarked(picture));
    assert.deepEqual(document.inserted, []);
  });
});
