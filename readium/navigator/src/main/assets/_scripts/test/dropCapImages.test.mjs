import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { dropCapImages } from "../src/dropCapImages.mjs";

describe("dropCapImages", () => {
  it("finds pictures inside or marked as drop caps", () => {
    const found = [{}, {}];
    let query = "";
    const document = {
      querySelectorAll(selector) {
        query = selector;
        return found;
      },
    };

    assert.deepEqual(dropCapImages(document), found);
    for (const selector of [
      'span[class*="dropcap"] img',
      'span[class*="drop-cap"] img',
      "span.initial img",
      'img[class*="dropcap"]',
      'img[class*="drop-cap"]',
    ]) {
      assert.ok(query.split(", ").includes(selector), selector);
    }
  });
});
