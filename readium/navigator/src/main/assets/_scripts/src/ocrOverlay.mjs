//
//  Copyright 2025 Readium Foundation. All rights reserved.
//  Use of this source code is governed by the BSD-style license
//  available in the top-level LICENSE file of the project.
//

/**
 * Geometry helpers for OCR picture books: a full-page artwork image with an
 * invisible `.text-overlay` per word, positioned in percentages of the page
 * inside an `.ocr-container`.
 *
 * The overlay box tracks the artwork word, while the invisible text inside it
 * is laid out at the reader's font size and hugs the top of that box, so only
 * the overlay box can carry a decoration.
 */

import { containingElement, elementsCoveredByRange } from "./rangeCoverage.mjs";
import { rectAt } from "./rangeRects.mjs";

export function rotationDegreesFromTransform(transform) {
  if (!transform || transform === "none") {
    return undefined;
  }

  const rotateMatch = transform.match(/rotate\(([-\d.]+)deg\)/);
  if (rotateMatch) {
    const angle = parseFloat(rotateMatch[1]);
    return Number.isFinite(angle) ? angle : undefined;
  }

  try {
    const matrix = new DOMMatrixReadOnly(transform);
    const angle = (Math.atan2(matrix.b, matrix.a) * 180) / Math.PI;
    if (Number.isFinite(angle) && Math.abs(angle) > 0.01) {
      return angle;
    }
  } catch (error) {
    return undefined;
  }

  return undefined;
}

export function getClosestRotationDegrees(node, boundaryElement = null) {
  let element = containingElement(node);
  while (element) {
    const style = window.getComputedStyle(element);
    const angle = rotationDegreesFromTransform(style.transform);
    if (angle !== undefined) {
      return angle;
    }
    if (boundaryElement && element === boundaryElement) {
      break;
    }
    element = element.parentElement;
  }
  return undefined;
}

export function overlayElement(range) {
  let startNode = range.startContainer;
  if (startNode && startNode.nodeType === Node.TEXT_NODE) {
    startNode = startNode.parentElement;
  }
  if (!startNode || typeof startNode.closest !== "function") {
    return null;
  }
  return startNode.closest(".text-overlay");
}

/** The deepest element the overlay's first word starts in. */
function innermostFirstElement(element) {
  let innermost = element;
  while (innermost.firstElementChild) {
    innermost = innermost.firstElementChild;
  }
  return innermost;
}

function overlayRotationDegrees(textOverlayElement) {
  if (!textOverlayElement) {
    return undefined;
  }

  // Books author the rotation as readily on a wrapper around the word as on the
  // overlay itself, so the walk has to start inside the overlay.
  const closestAngle = getClosestRotationDegrees(
    innermostFirstElement(textOverlayElement),
    textOverlayElement
  );
  if (closestAngle !== undefined) {
    return closestAngle;
  }

  const transform = window.getComputedStyle(textOverlayElement).transform;
  if (!transform || transform === "none") {
    return undefined;
  }

  const inlineAngle = rotationDegreesFromTransform(
    textOverlayElement.style.transform
  );
  return inlineAngle !== undefined
    ? inlineAngle
    : rotationDegreesFromTransform(transform);
}

/**
 * The `.text-overlay` elements a range covers, in reading order. A range
 * ending where the next word begins covers none of it: washing that word would
 * read as a highlight running one word long.
 *
 * Returns [] when the range is not inside an OCR overlay, or when it reaches
 * past the container the scan can see.
 */
export function overlayElementsInRange(range) {
  const startOverlay = overlayElement(range);
  if (!startOverlay) {
    return [];
  }

  const ocrContainer = startOverlay.closest(".ocr-container");
  if (!ocrContainer || !ocrContainer.ownerDocument) {
    return [startOverlay];
  }

  // A range reaching past the container covers words this scan cannot see, and
  // a partial answer is worse than none: the caller drops its client rects as
  // soon as one box exists, so the tail would go undecorated.
  if (range.endContainer && !ocrContainer.contains(range.endContainer)) {
    return [];
  }

  const covered = elementsCoveredByRange(
    range,
    ocrContainer.querySelectorAll(".text-overlay")
  );
  return covered.length > 0 ? covered : [startOverlay];
}

const ORIENTATION_MARGIN = 1.2;

function lineHeightOf(element) {
  const style = window.getComputedStyle(element);
  const lineHeight = parseFloat(style.lineHeight);
  if (Number.isFinite(lineHeight) && lineHeight > 0) {
    return lineHeight;
  }
  const fontSize = parseFloat(style.fontSize);
  return Number.isFinite(fontSize) && fontSize > 0 ? fontSize * 1.2 : 0;
}

/**
 * The width the overlay's word occupies on one unwrapped line.
 *
 * `scrollWidth` cannot answer this: it never reports less than the box, so a
 * word that fits measures as the box itself. The probe inherits the overlay's
 * font, so it measures the same run the reader lays out, and `offsetWidth` is a
 * layout box — unlike a client rect, an overlay's rotation cannot inflate it.
 */
function unwrappedTextWidth(element) {
  const text = element.textContent ? element.textContent.trim() : "";
  const ownerDocument = element.ownerDocument;
  if (!text || !ownerDocument) {
    return 0;
  }

  const probe = ownerDocument.createElement("span");
  probe.textContent = text;
  probe.style.position = "absolute";
  probe.style.visibility = "hidden";
  probe.style.whiteSpace = "pre";

  element.appendChild(probe);
  const width = probe.offsetWidth;
  probe.remove();
  return width;
}

/**
 * Some overlays are authored a quarter turn off: the word runs along the box's
 * height rather than its width, because the OCR normalises the angle into a
 * narrow range and emits the equivalent box with its sides swapped. Anchoring a
 * line at `bottom: 0` on such a box draws it across the short far end — beside
 * the word instead of under it.
 *
 * Both comparisons are scale-free, so the reader's font size cancels out: a
 * portrait box holding a word that is naturally wider than a line is tall can
 * only be a swapped box. Measure the word, never the box that holds it — a
 * single letter is naturally portrait, and its box alone is wide enough to pass
 * for a whole line.
 *
 * `boxRect` must be the rect the decoration is about to occupy, resolved from
 * the percentages the overlay is authored in. The element's own layout box
 * cannot stand in for it: an `.ocr-container` whose children are all absolutely
 * positioned lays out zero pixels wide, and every percentage width under it
 * collapses with it, which reads as portrait for every word on the page.
 */
export function textRunsAlongBoxHeight(element, boxRect) {
  if (!element || !boxRect) {
    return false;
  }

  if (!(boxRect.height > boxRect.width * ORIENTATION_MARGIN)) {
    return false;
  }

  const lineHeight = lineHeightOf(element);
  return (
    lineHeight > 0 &&
    unwrappedTextWidth(element) > lineHeight * ORIENTATION_MARGIN
  );
}

function quarterTurn(rect) {
  return rectAt(
    rect.left + rect.width / 2 - rect.height / 2,
    rect.top + rect.height / 2 - rect.width / 2,
    rect.height,
    rect.width
  );
}

function uprightAngle(rotationAngle) {
  const angle = rotationAngle ?? 0;
  return angle > 0 ? angle - 90 : angle + 90;
}

/**
 * Resolves the page box the OCR overlay percentages are relative to.
 *
 * An `.ocr-container` whose children are all absolutely positioned has no in-flow content
 * and a 0x0 box; its sized child then carries both the page dimensions and the container's
 * offset. An ancestor is a last resort, as it loses that offset.
 *
 * A page-sized container drawn scaled inside its text resolves against the page: see
 * [pageOfScaledContainer]. Pages that paint their artwork as a background are measured by
 * that artwork, not by their own box: see [artworkRect].
 *
 * @param {Element} ocrContainer
 * @returns {DOMRect | null}
 */
export function ocrReferenceRect(ocrContainer) {
  const hasArea = (rect) => rect.width > 0 && rect.height > 0;

  const img = ocrContainer.querySelector("img");
  if (img && hasArea(img.getBoundingClientRect())) {
    return img.getBoundingClientRect();
  }

  const page = pageOfScaledContainer(ocrContainer);
  if (page) {
    return artworkRect(page);
  }

  const containerRect = artworkRect(ocrContainer);
  if (hasArea(containerRect)) {
    return containerRect;
  }

  for (const child of ocrContainer.children) {
    const childRect = artworkRect(child);
    if (hasArea(childRect)) {
      return childRect;
    }
  }

  let element = ocrContainer.parentElement;
  while (element) {
    const rect = element.getBoundingClientRect();
    if (hasArea(rect)) {
      return rect;
    }
    element = element.parentElement;
  }

  return null;
}

/**
 * The page an `.ocr-container` sized like the page belongs to, when a transform on an ancestor
 * draws the container at another size: the nearest ancestor of the same layout size that is drawn
 * at that size. Its percentages are of the page, not of the scaled text box it sits in (RR-9368).
 * When the walk reaches an ancestor that draws artwork first, the page is the page-sized image
 * under it that holds the container, if there is one; otherwise the container keeps its own box.
 *
 * @param {Element} ocrContainer
 * @returns {Element | null}
 */
function pageOfScaledContainer(ocrContainer) {
  const width = ocrContainer.offsetWidth;
  const height = ocrContainer.offsetHeight;
  if (!(width > 0 && height > 0) || drawnAtLayoutSize(ocrContainer)) {
    return null;
  }

  for (
    let element = ocrContainer.parentElement;
    element;
    element = element.parentElement
  ) {
    if (
      element.offsetWidth === width &&
      element.offsetHeight === height &&
      drawnAtLayoutSize(element)
    ) {
      return element;
    }
    if (drawsArtwork(element)) {
      return pageImageHolding(element, ocrContainer);
    }
  }
  return null;
}

/**
 * The image under [element] laid out and drawn at the container's size that holds the container:
 * the page itself when the box holding it is taller than the page, as a block holding an inline
 * image is by its baseline gap (RR-10114).
 */
function pageImageHolding(element, ocrContainer) {
  const box = ocrContainer.getBoundingClientRect();
  const centerX = box.left + box.width / 2;
  const centerY = box.top + box.height / 2;
  for (const img of element.querySelectorAll("img")) {
    const imgBox = img.getBoundingClientRect();
    if (
      img.offsetWidth === ocrContainer.offsetWidth &&
      img.offsetHeight === ocrContainer.offsetHeight &&
      drawnAtLayoutSize(img) &&
      centerX >= imgBox.left &&
      centerX <= imgBox.left + imgBox.width &&
      centerY >= imgBox.top &&
      centerY <= imgBox.top + imgBox.height
    ) {
      return img;
    }
  }
  return null;
}

function drawsArtwork(element) {
  return (
    element.querySelector("img") !== null ||
    window.getComputedStyle(element).backgroundImage !== "none"
  );
}

function drawnAtLayoutSize(element) {
  const rect = element.getBoundingClientRect();
  return (
    Math.abs(rect.width - element.offsetWidth) <= 1 &&
    Math.abs(rect.height - element.offsetHeight) <= 1
  );
}

/**
 * The box [element] paints its artwork into.
 *
 * A cover page is laid out as a full spread whose background image is drawn smaller than
 * the spread and centred in it, and its OCR percentages are relative to that image
 * (RR-8804). Only that shape is trusted: one picture, drawn at an explicit pixel size,
 * placed from the padding box and lying wholly inside it. A tiled pattern, or artwork
 * cropped by the page, says nothing about the page's own picture, so the element keeps
 * its own box.
 */
function artworkRect(element) {
  const rect = element.getBoundingClientRect();
  const style = window.getComputedStyle(element);
  if (
    !style ||
    !style.backgroundImage ||
    style.backgroundImage === "none" ||
    !/^no-repeat( no-repeat)?$/.test(firstLayer(style.backgroundRepeat)) ||
    firstLayer(style.backgroundOrigin || "padding-box") !== "padding-box"
  ) {
    return rect;
  }

  const size = pixelPair(firstLayer(style.backgroundSize));
  if (!size) {
    return rect;
  }

  const boxWidth = element.clientWidth;
  const boxHeight = element.clientHeight;
  const [positionX, positionY] = firstLayer(style.backgroundPosition).split(
    /\s+/
  );
  const offsetX = backgroundOffset(positionX, boxWidth - size[0]);
  const offsetY = backgroundOffset(positionY, boxHeight - size[1]);
  if (
    offsetX === null ||
    offsetY === null ||
    offsetX < 0 ||
    offsetY < 0 ||
    offsetX + size[0] > boxWidth ||
    offsetY + size[1] > boxHeight
  ) {
    return rect;
  }

  return rectAt(
    rect.left + element.clientLeft + offsetX,
    rect.top + element.clientTop + offsetY,
    size[0],
    size[1]
  );
}

function firstLayer(value) {
  return (value || "").split(",")[0].trim();
}

function pixelPair(value) {
  const match = value.match(/^(\d+(?:\.\d+)?)px\s+(\d+(?:\.\d+)?)px$/);
  return match ? [parseFloat(match[1]), parseFloat(match[2])] : null;
}

function backgroundOffset(position, freeSpace) {
  const match = (position || "").match(/^(-?\d+(?:\.\d+)?)(px|%)$/);
  if (!match) {
    return null;
  }
  const value = parseFloat(match[1]);
  return match[2] === "%" ? (freeSpace * value) / 100 : value;
}

/**
 * Resolves how a decoration on a single OCR overlay must be placed.
 */
export function ocrOverlayPlacementForOverlay(textOverlayElement, ocrRect) {
  const rotationAngle = overlayRotationDegrees(textOverlayElement);
  if (!ocrRect || !textRunsAlongBoxHeight(textOverlayElement, ocrRect)) {
    return { rect: ocrRect ?? null, rotationAngle };
  }

  return {
    rect: quarterTurn(ocrRect),
    rotationAngle: uprightAngle(rotationAngle),
  };
}

/**
 * The boxes a decoration must occupy, one per `.text-overlay` its range covers.
 *
 * A range's own client rects cannot stand in for these. The invisible text is
 * laid out at the reader's font size inside a box authored in percentages of
 * the page, so the rects track the text, not the artwork word — and where the
 * `.ocr-container` shrink-wraps to zero width they collapse to x = 0 for every
 * word on the page. Only the authored box tracks the word.
 *
 * Counting client rects cannot tell a wrapped word from a span of several
 * words, which is why the overlays themselves decide: each contributes its own
 * box however many rects its text happened to produce.
 *
 * Returns [] — leaving the caller on its client-rect path — unless every
 * overlay the range covers yields a box.
 */
export function ocrOverlayBoxes(range, correctedRectForOverlay) {
  if (!range || typeof correctedRectForOverlay !== "function") {
    return [];
  }

  const boxes = [];
  for (const overlay of overlayElementsInRange(range)) {
    const ocrRect = correctedRectForOverlay(overlay);
    // One unauthored overlay forfeits the whole span: the caller keeps its
    // client rects only while there is no box at all, so a partial answer would
    // leave that word with no decoration rather than a misplaced one.
    if (!ocrRect) {
      return [];
    }
    boxes.push(ocrOverlayPlacementForOverlay(overlay, ocrRect));
  }
  return boxes;
}
