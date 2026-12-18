import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ocrReferenceRect } from "../src/ocrOverlay.mjs";

globalThis.window = {
  getComputedStyle: (element) => element.computedStyle,
};

function element({
  rect,
  background = null,
  border = 0,
  children = [],
  img = null,
  layout = null,
}) {
  const el = {
    children,
    offsetWidth: layout?.width,
    offsetHeight: layout?.height,
    parentElement: null,
    clientLeft: border,
    clientTop: border,
    clientWidth: rect.width - 2 * border,
    clientHeight: rect.height - 2 * border,
    computedStyle: {
      backgroundImage: background ? 'url("page.jpg")' : "none",
      backgroundSize: background?.size ?? "auto",
      backgroundPosition: background?.position ?? "0% 0%",
      backgroundRepeat: background?.repeat ?? "no-repeat",
      backgroundOrigin: background?.origin ?? "padding-box",
    },
    getBoundingClientRect: () => ({
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height,
    }),
    querySelector: (selector) => (selector === "img" ? img : null),
    querySelectorAll: (selector) => (selector === "img" && img ? [img] : []),
  };
  children.forEach((child) => (child.parentElement = el));
  return el;
}

function collapsedContainer(page) {
  return element({
    rect: { left: page.left, top: page.top, width: 0, height: 717 },
    children: [page],
  });
}

function boxOf(rect) {
  return {
    left: rect.left,
    top: rect.top,
    width: rect.width,
    height: rect.height,
  };
}

describe("ocrReferenceRect", () => {
  // "Lucy Fell Down the Mountain" (9781466898790) lays its back cover out as a
  // full 1108x717 spread whose artwork is a 554x717 background centred in it.
  // The OCR percentages are relative to that artwork, not to the spread
  // (RR-8804).
  it("uses the artwork a cover page centres in its spread", () => {
    const page = element({
      rect: { left: 10, top: 20, width: 1108, height: 717 },
      background: { size: "554px 717px", position: "50% 50%" },
    });

    assert.deepEqual(boxOf(ocrReferenceRect(collapsedContainer(page))), {
      left: 10 + 277,
      top: 20,
      width: 554,
      height: 717,
    });
  });

  it("places artwork at a pixel offset inside the page", () => {
    const page = element({
      rect: { left: 0, top: 0, width: 1108, height: 717 },
      background: { size: "554px 717px", position: "40px 0px" },
    });

    assert.deepEqual(boxOf(ocrReferenceRect(collapsedContainer(page))), {
      left: 40,
      top: 0,
      width: 554,
      height: 717,
    });
  });

  it("centres the artwork inside the page's border", () => {
    const page = element({
      rect: { left: 10, top: 20, width: 1112, height: 721 },
      border: 2,
      background: { size: "554px 717px", position: "50% 50%" },
    });

    assert.deepEqual(boxOf(ocrReferenceRect(collapsedContainer(page))), {
      left: 10 + 2 + 277,
      top: 20 + 2,
      width: 554,
      height: 717,
    });
  });

  it("keeps the page box when the artwork is a tiled pattern", () => {
    const page = element({
      rect: { left: 0, top: 0, width: 1108, height: 717 },
      background: { size: "40px 40px", position: "0% 0%", repeat: "repeat" },
    });

    assert.deepEqual(boxOf(ocrReferenceRect(collapsedContainer(page))), {
      left: 0,
      top: 0,
      width: 1108,
      height: 717,
    });
  });

  it("keeps the page box when the page crops a larger picture", () => {
    const page = element({
      rect: { left: 0, top: 0, width: 554, height: 717 },
      background: { size: "1108px 717px", position: "100% 0%" },
    });

    assert.deepEqual(boxOf(ocrReferenceRect(collapsedContainer(page))), {
      left: 0,
      top: 0,
      width: 554,
      height: 717,
    });
  });

  it("keeps the page box when the artwork is offset past its edge", () => {
    const page = element({
      rect: { left: 0, top: 0, width: 1108, height: 717 },
      background: { size: "554px 717px", position: "600px 0px" },
    });

    assert.deepEqual(boxOf(ocrReferenceRect(collapsedContainer(page))), {
      left: 0,
      top: 0,
      width: 1108,
      height: 717,
    });
  });

  it("keeps the page box when the artwork is placed from another box", () => {
    const page = element({
      rect: { left: 0, top: 0, width: 1108, height: 717 },
      background: {
        size: "554px 717px",
        position: "50% 50%",
        origin: "content-box",
      },
    });

    assert.deepEqual(boxOf(ocrReferenceRect(collapsedContainer(page))), {
      left: 0,
      top: 0,
      width: 1108,
      height: 717,
    });
  });

  it("keeps the page box when the artwork fills the spread", () => {
    const page = element({
      rect: { left: 0, top: 0, width: 1108, height: 717 },
      background: { size: "1108px 717px", position: "0% 0%" },
    });

    assert.deepEqual(boxOf(ocrReferenceRect(collapsedContainer(page))), {
      left: 0,
      top: 0,
      width: 1108,
      height: 717,
    });
  });

  it("keeps the page box when the artwork size depends on the image", () => {
    const page = element({
      rect: { left: 0, top: 0, width: 1108, height: 717 },
      background: { size: "contain", position: "50% 50%" },
    });

    assert.deepEqual(boxOf(ocrReferenceRect(collapsedContainer(page))), {
      left: 0,
      top: 0,
      width: 1108,
      height: 717,
    });
  });

  it("keeps the page box when the page draws no artwork", () => {
    const page = element({
      rect: { left: 0, top: 0, width: 792, height: 1152 },
    });

    assert.deepEqual(boxOf(ocrReferenceRect(collapsedContainer(page))), {
      left: 0,
      top: 0,
      width: 792,
      height: 1152,
    });
  });

  // "E is for Elephant" (9780744043068) page 10 nests its page-sized
  // .ocr-container inside the first word of a text box scaled to 0.0835, so it
  // is drawn 147px wide. Its percentages are of the 1762px page (RR-9368).
  it("uses the page when the container is drawn scaled inside its text", () => {
    const container = element({
      rect: { left: 788.1, top: 354.6, width: 147.2, height: 147.2 },
      layout: { width: 1762, height: 1762 },
    });
    const word = element({
      rect: { left: 788.1, top: 354.6, width: 0, height: 3.7 },
      layout: { width: 0, height: 44 },
      children: [container],
    });
    const textBox = element({
      rect: { left: 0, top: 1655.4, width: 107, height: 107 },
      layout: { width: 1762, height: 1762 },
      children: [word],
    });
    element({
      rect: { left: 0, top: 0, width: 1762.4, height: 1762.4 },
      layout: { width: 1762, height: 1762 },
      children: [textBox],
    });

    assert.deepEqual(boxOf(ocrReferenceRect(container)), {
      left: 0,
      top: 0,
      width: 1762.4,
      height: 1762.4,
    });
  });

  // Its next page ("toot toot!") puts the container straight in the scaled text
  // box, which it fills; the artwork is a sibling of that box (RR-9368).
  it("uses the page when the container fills a scaled text box", () => {
    const container = element({
      rect: { left: 0, top: 1655.4, width: 107, height: 107 },
      layout: { width: 1762, height: 1762 },
    });
    const textBox = element({
      rect: { left: 0, top: 1655.4, width: 107, height: 107 },
      layout: { width: 1762, height: 1762 },
      children: [container],
    });
    const artwork = element({
      rect: { left: 0, top: 0, width: 1762.4, height: 1762.4 },
      layout: { width: 1762, height: 1762 },
    });
    element({
      rect: { left: 0, top: 0, width: 1762.4, height: 1762.4 },
      layout: { width: 1762, height: 1762 },
      children: [artwork, textBox],
    });

    assert.deepEqual(boxOf(ocrReferenceRect(container)), {
      left: 0,
      top: 0,
      width: 1762.4,
      height: 1762.4,
    });
  });

  // "Georgie's Best Bad Day" (9781250162557) pages 32 and 35 nest the
  // page-sized .ocr-container in a text frame scaled to 0.05. The body holding
  // the 612x792 page image is 797px tall (the image's baseline gap), so no
  // ancestor is laid out at the page size (RR-10114).
  it("uses the page image when no ancestor is laid out at the page size", () => {
    const container = element({
      rect: { left: 365.8, top: 131, width: 30.6, height: 39.6 },
      layout: { width: 612, height: 792 },
    });
    const frame = element({
      rect: { left: 365.8, top: 131, width: 283.9, height: 52.2 },
      layout: { width: 5679, height: 1044 },
      children: [container],
    });
    const textBox = element({
      rect: { left: 365.8, top: 125.9, width: 283.9, height: 58.3 },
      layout: { width: 284, height: 58 },
      children: [frame],
    });
    element({
      rect: { left: 0, top: 0, width: 611.8, height: 797.3 },
      layout: { width: 612, height: 797 },
      children: [textBox],
      img: element({
        rect: { left: 0, top: 0, width: 612, height: 792 },
        layout: { width: 612, height: 792 },
      }),
    });

    assert.deepEqual(boxOf(ocrReferenceRect(container)), {
      left: 0,
      top: 0,
      width: 612,
      height: 792,
    });
  });

  it("keeps the container's own box when the page-sized image is another page", () => {
    const container = element({
      rect: { left: 977.8, top: 131, width: 30.6, height: 39.6 },
      layout: { width: 612, height: 792 },
    });
    const frame = element({
      rect: { left: 977.8, top: 131, width: 283.9, height: 52.2 },
      layout: { width: 5679, height: 1044 },
      children: [container],
    });
    element({
      rect: { left: 0, top: 0, width: 1224, height: 797.3 },
      layout: { width: 1224, height: 797 },
      children: [frame],
      img: element({
        rect: { left: 0, top: 0, width: 612, height: 792 },
        layout: { width: 612, height: 792 },
      }),
    });

    assert.deepEqual(boxOf(ocrReferenceRect(container)), {
      left: 977.8,
      top: 131,
      width: 30.6,
      height: 39.6,
    });
  });

  it("keeps the container's own box when the page image is not page-sized", () => {
    const container = element({
      rect: { left: 365.8, top: 131, width: 30.6, height: 39.6 },
      layout: { width: 612, height: 792 },
    });
    const frame = element({
      rect: { left: 365.8, top: 131, width: 283.9, height: 52.2 },
      layout: { width: 5679, height: 1044 },
      children: [container],
    });
    element({
      rect: { left: 0, top: 0, width: 611.8, height: 797.3 },
      layout: { width: 612, height: 797 },
      children: [frame],
      img: element({
        rect: { left: 0, top: 0, width: 40, height: 40 },
        layout: { width: 40, height: 40 },
      }),
    });

    assert.deepEqual(boxOf(ocrReferenceRect(container)), {
      left: 365.8,
      top: 131,
      width: 30.6,
      height: 39.6,
    });
  });

  it("keeps a page-sized container drawn at its own size", () => {
    const container = element({
      rect: { left: 3, top: 4, width: 1762.4, height: 1762.4 },
      layout: { width: 1762, height: 1762 },
    });
    element({
      rect: { left: 0, top: 0, width: 1800, height: 1800 },
      layout: { width: 1800, height: 1800 },
      children: [container],
    });

    assert.deepEqual(boxOf(ocrReferenceRect(container)), {
      left: 3,
      top: 4,
      width: 1762.4,
      height: 1762.4,
    });
  });

  it("keeps a container that fills a page the publisher scaled", () => {
    const container = element({
      rect: { left: 0, top: 0, width: 768, height: 1024 },
      layout: { width: 1536, height: 2048 },
    });
    const page = element({
      rect: { left: 0, top: 0, width: 768, height: 1024 },
      layout: { width: 1536, height: 2048 },
      children: [container],
      img: element({
        rect: { left: 0, top: 0, width: 768, height: 1024 },
        layout: { width: 1536, height: 2048 },
      }),
    });
    element({
      rect: { left: 0, top: 0, width: 1536, height: 2048 },
      layout: { width: 1536, height: 2048 },
      children: [page],
    });

    assert.deepEqual(boxOf(ocrReferenceRect(container)), {
      left: 0,
      top: 0,
      width: 768,
      height: 1024,
    });
  });

  it("prefers the page image when there is one", () => {
    const img = element({ rect: { left: 5, top: 6, width: 600, height: 800 } });
    const container = element({
      rect: { left: 0, top: 0, width: 600, height: 800 },
      img,
    });

    assert.deepEqual(boxOf(ocrReferenceRect(container)), {
      left: 5,
      top: 6,
      width: 600,
      height: 800,
    });
  });
});
