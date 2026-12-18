import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  imageWordBoxes,
  inkMask,
  inkWordBoxes,
  pictureRect,
} from "../src/imageWordBoxes.mjs";
import { spanBox, wordSpan } from "../src/hiddenTextStandIn.mjs";

function picture(lines) {
  const width = lines[0].length;
  const ink = new Uint8Array(width * lines.length);
  lines.forEach((line, y) => {
    for (let x = 0; x < width; x++) {
      ink[y * width + x] = line[x] === "#" ? 1 : 0;
    }
  });
  return { ink, width, height: lines.length };
}

function inPixels(boxes, width, height) {
  return boxes.map((box) => [
    box.left * width,
    box.top * height,
    box.right * width,
    box.bottom * height,
  ]);
}

// Two rows like the Sleepless title image: "CHAPTER ONE" over "MICKEY PRIMA" (RR-9104).
const TITLE = [
  "                              ",
  " # # # #     # #              ",
  " # # # #     # #              ",
  "                              ",
  "                              ",
  "                              ",
  "  # # #     # # #             ",
  "  # # #     # # #             ",
  "                              ",
];

describe("inkWordBoxes", () => {
  it("splits each row of a title picture into its words", () => {
    const { ink, width, height } = picture(TITLE);

    assert.deepEqual(
      inPixels(inkWordBoxes(ink, width, height), width, height),
      [
        [1, 1, 8, 3],
        [13, 1, 16, 3],
        [2, 6, 7, 8],
        [12, 6, 17, 8],
      ]
    );
  });

  it("keeps a word whose glyphs are evenly spaced whole", () => {
    const { ink, width, height } = picture(["# # # # #", "# # # # #"]);

    assert.equal(inkWordBoxes(ink, width, height).length, 1);
  });

  it("keeps an i-dot in its row", () => {
    const { ink, width, height } = picture([
      "  #           ",
      "              ",
      "  #     # # # ",
      "  #     # # # ",
      "  #     # # # ",
      "  #     # # # ",
    ]);

    assert.deepEqual(
      inPixels(inkWordBoxes(ink, width, height), width, height),
      [
        [2, 0, 3, 6],
        [8, 0, 13, 6],
      ]
    );
  });

  it("finds nothing in a blank picture", () => {
    const { ink, width, height } = picture(["    ", "    "]);

    assert.deepEqual(inkWordBoxes(ink, width, height), []);
  });
});

describe("inkMask", () => {
  it("marks pixels that differ from the corner as ink", () => {
    const white = [255, 255, 255, 255];
    const black = [0, 0, 0, 255];
    const grey = [230, 230, 230, 255];

    assert.deepEqual(
      [...inkMask(Uint8ClampedArray.from([...white, ...black, ...grey]), 3)],
      [0, 1, 0]
    );
  });

  it("marks opaque pixels as ink on a clear picture", () => {
    const clear = [0, 0, 0, 0];
    const white = [255, 255, 255, 255];

    assert.deepEqual(
      [...inkMask(Uint8ClampedArray.from([...clear, ...white]), 2)],
      [0, 1]
    );
  });
});

describe("wordSpan", () => {
  const text = "CHAPTER ONE:\n MICKEY PRIMA";

  it("finds the word a range starts in", () => {
    assert.deepEqual(wordSpan(text, 0, 7), { first: 0, last: 0, count: 4 });
    assert.deepEqual(wordSpan(text, 14, 20), { first: 2, last: 2, count: 4 });
  });

  it("covers every word a longer range touches", () => {
    assert.deepEqual(wordSpan(text, 8, 26), { first: 1, last: 3, count: 4 });
  });

  it("finds the word at a collapsed range", () => {
    assert.deepEqual(wordSpan(text, 21, 21), { first: 3, last: 3, count: 4 });
  });
});

describe("spanBox", () => {
  const boxes = [
    { left: 0, top: 0, right: 0.5, bottom: 0.25 },
    { left: 0.6, top: 0, right: 1, bottom: 0.25 },
    { left: 0.1, top: 0.75, right: 0.45, bottom: 1 },
    { left: 0.55, top: 0.75, right: 0.9, bottom: 1 },
  ];

  it("is the box of the word", () => {
    assert.deepEqual(spanBox(boxes, { first: 0, last: 0, count: 4 }), boxes[0]);
  });

  it("joins the boxes of several words on one line", () => {
    assert.deepEqual(spanBox(boxes, { first: 0, last: 1, count: 4 }), {
      left: 0,
      top: 0,
      right: 1,
      bottom: 0.25,
    });
  });

  it("is the whole picture when the words run onto the next line", () => {
    assert.equal(spanBox(boxes, { first: 1, last: 2, count: 4 }), null);
  });

  it("is the whole picture when the words in it don't match the text", () => {
    assert.equal(spanBox(boxes, { first: 0, last: 0, count: 5 }), null);
    assert.equal(spanBox(null, { first: 0, last: 0, count: 4 }), null);
  });
});

describe("pictureRect", () => {
  const rect = { left: 10, top: 20, right: 410, bottom: 220 };

  it("is the content box of a stretched picture", () => {
    const style = {
      objectFit: "fill",
      borderLeftWidth: "2px",
      paddingLeft: "8px",
      borderTopWidth: "1px",
      paddingTop: "4px",
      borderRightWidth: "0px",
      paddingRight: "10px",
      borderBottomWidth: "0px",
      paddingBottom: "5px",
    };
    assert.deepEqual(pictureRect(rect, style, 800, 400), {
      left: 20,
      top: 25,
      width: 380,
      height: 190,
    });
  });

  it("letterboxes a contained picture", () => {
    assert.deepEqual(pictureRect(rect, { objectFit: "contain" }, 200, 200), {
      left: 110,
      top: 20,
      width: 200,
      height: 200,
    });
  });

  it("keeps a scaled-down picture at its natural size", () => {
    assert.deepEqual(pictureRect(rect, { objectFit: "scale-down" }, 100, 50), {
      left: 160,
      top: 95,
      width: 100,
      height: 50,
    });
  });
});

describe("imageWordBoxes", () => {
  it("scans the picture again when its source changes", () => {
    const image = { complete: true, naturalWidth: 0, currentSrc: "a.png" };
    assert.equal(imageWordBoxes(image), null);
    image.naturalWidth = 1;
    image.naturalHeight = 1;
    image.ownerDocument = {
      createElement: () => {
        throw new Error("no canvas");
      },
    };
    assert.equal(imageWordBoxes(image), null);
    let drawn = 0;
    image.currentSrc = "b.png";
    image.ownerDocument = {
      createElement: () => ({
        getContext: () => ({
          drawImage: () => drawn++,
          getImageData: () => ({
            data: new Uint8ClampedArray([255, 255, 255, 255]),
          }),
        }),
      }),
    };
    assert.deepEqual(imageWordBoxes(image), []);
    assert.equal(drawn, 1);
  });
});
