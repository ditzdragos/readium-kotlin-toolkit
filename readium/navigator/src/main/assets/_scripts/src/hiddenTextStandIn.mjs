import { imageWordBoxes, pictureRect } from "./imageWordBoxes.mjs";
import { containingElement } from "./rangeCoverage.mjs";

const titles = new WeakMap();
const wordStandIns = new WeakMap();

function normalized(text) {
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}

export function isVisuallyHidden(style) {
  return (
    style.overflow === "hidden" &&
    parseFloat(style.width) <= 1 &&
    parseFloat(style.height) <= 1
  );
}

function imageWithAlt(hidden) {
  const text = normalized(hidden.textContent);
  for (let scope = hidden.parentElement; scope; scope = scope.parentElement) {
    const images = scope.querySelectorAll("img[alt]");
    for (let i = 0; i < images.length; i++) {
      if (normalized(images[i].alt) === text) {
        return images[i];
      }
    }
  }
  return null;
}

function imageTitle(element, getStyle) {
  if (titles.has(element)) {
    return titles.get(element);
  }
  let title = null;
  if (isVisuallyHidden(getStyle(element))) {
    const image = imageWithAlt(element);
    title = image ? { hidden: element, image } : null;
  } else if (element.parentElement && element !== element.ownerDocument.body) {
    title = imageTitle(element.parentElement, getStyle);
  }
  titles.set(element, title);
  return title;
}

export function hiddenTextStandIn(element, getStyle) {
  return imageTitle(element, getStyle)?.image ?? null;
}

/** Indices of the first and last words of [text] that the characters [start, end) touch. */
export function wordSpan(text, start, end) {
  const words = [];
  const pattern = /\S+/g;
  let match;
  while ((match = pattern.exec(text)) !== null) {
    words.push([match.index, match.index + match[0].length]);
  }
  let first = -1;
  let last = -1;
  words.forEach(([wordStart, wordEnd], i) => {
    if (wordEnd > start && wordStart < Math.max(end, start + 1)) {
      if (first < 0) first = i;
      last = i;
    }
  });
  return { first, last, count: words.length };
}

/** The part of the picture that shows words [first, last] of one line, as fractions of its size; null for all of it. */
export function spanBox(boxes, { first, last, count }) {
  if (!boxes || boxes.length !== count || first < 0) {
    return null;
  }
  const span = boxes.slice(first, last + 1);
  if (span.some((box) => box.top !== span[0].top)) {
    return null;
  }
  return {
    left: Math.min(...span.map((box) => box.left)),
    top: Math.min(...span.map((box) => box.top)),
    right: Math.max(...span.map((box) => box.right)),
    bottom: Math.max(...span.map((box) => box.bottom)),
  };
}

function textOffset(hidden, node, offset) {
  const before = hidden.ownerDocument.createRange();
  before.setStart(hidden, 0);
  before.setEnd(node, offset);
  return before.toString().length;
}

function standInFor(image, box) {
  const key = box ? `${box.left},${box.top},${box.right},${box.bottom}` : "";
  if (!wordStandIns.has(image)) {
    wordStandIns.set(image, new Map());
  }
  const known = wordStandIns.get(image);
  if (!known.has(key)) {
    known.set(key, {
      getBoundingClientRect() {
        const rect = image.getBoundingClientRect();
        if (!box) {
          return rect;
        }
        const picture = pictureRect(
          rect,
          getComputedStyle(image),
          image.naturalWidth,
          image.naturalHeight
        );
        return new DOMRect(
          picture.left + box.left * picture.width,
          picture.top + box.top * picture.height,
          (box.right - box.left) * picture.width,
          (box.bottom - box.top) * picture.height
        );
      },
    });
  }
  return known.get(key);
}

// Text clipped out of sight is drawn on the image that shows it, e.g. a chapter title set as a picture (RR-9717),
// on the word's own place in the picture when its words can be told apart (RR-9104).
export function rangeStandIn(range) {
  const element = containingElement(range.startContainer);
  const title = element ? imageTitle(element, getComputedStyle) : null;
  if (!title) {
    return null;
  }
  const span = wordSpan(
    title.hidden.textContent,
    textOffset(title.hidden, range.startContainer, range.startOffset),
    textOffset(title.hidden, range.endContainer, range.endOffset)
  );
  return standInFor(title.image, spanBox(imageWordBoxes(title.image), span));
}

// Words drawn on the same part of the image draw it once: stacked translucent washes turned it white (RR-9717).
export function standInDrawnByAnother(items, item) {
  return (
    Boolean(item.standIn) &&
    items.some(
      (other) =>
        other !== item && other.standIn === item.standIn && other.container
    )
  );
}

export function nextOnStandIn(items, removed) {
  if (!removed.standIn) {
    return null;
  }
  return (
    items.find(
      (other) => other.standIn === removed.standIn && !other.container
    ) ?? null
  );
}
