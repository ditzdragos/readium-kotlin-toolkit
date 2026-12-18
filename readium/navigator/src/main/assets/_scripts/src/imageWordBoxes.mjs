const MAX_SCAN_WIDTH = 600;
const INK_CONTRAST = 96;
const OPAQUE = 128;

const scanned = new WeakMap();

function runs(counts) {
  const found = [];
  let start = -1;
  for (let i = 0; i < counts.length; i++) {
    if (counts[i] > 0 && start < 0) {
      start = i;
    } else if (counts[i] === 0 && start >= 0) {
      found.push([start, i]);
      start = -1;
    }
  }
  if (start >= 0) {
    found.push([start, counts.length]);
  }
  return found;
}

function textRows(ink, width, height) {
  const counts = new Array(height).fill(0);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      counts[y] += ink[y * width + x];
    }
  }
  const rows = [];
  for (const row of runs(counts)) {
    const last = rows[rows.length - 1];
    const tallest = last ? Math.max(last[1] - last[0], row[1] - row[0]) : 0;
    if (last && row[0] - last[1] < tallest * 0.35) {
      last[1] = row[1];
    } else {
      rows.push(row);
    }
  }
  return rows;
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function wordsInRow(ink, width, [top, bottom]) {
  const counts = new Array(width).fill(0);
  for (let y = top; y < bottom; y++) {
    for (let x = 0; x < width; x++) {
      counts[x] += ink[y * width + x];
    }
  }
  const glyphs = runs(counts);
  const gaps = glyphs.slice(1).map((glyph, i) => glyph[0] - glyphs[i][1]);
  const wordGap =
    gaps.length > 0
      ? Math.max(median(gaps) * 2, (bottom - top) * 0.2)
      : Infinity;
  const words = [];
  glyphs.forEach((glyph, i) => {
    if (i > 0 && gaps[i - 1] > wordGap) {
      words.push([...glyph]);
    } else if (words.length > 0) {
      words[words.length - 1][1] = glyph[1];
    } else {
      words.push([...glyph]);
    }
  });
  return words;
}

/**
 * The words drawn in a picture, in reading order, as fractions of its size: rows of ink split
 * where the gap between glyphs is a word space. [ink] holds 1 for each pixel that is text.
 */
export function inkWordBoxes(ink, width, height) {
  const boxes = [];
  for (const row of textRows(ink, width, height)) {
    for (const [left, right] of wordsInRow(ink, width, row)) {
      boxes.push({
        left: left / width,
        top: row[0] / height,
        right: right / width,
        bottom: row[1] / height,
      });
    }
  }
  return boxes;
}

export function inkMask(rgba, pixelCount) {
  const luma = (i) =>
    0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
  const clearBackground = rgba[3] < OPAQUE;
  const background = luma(0);
  const ink = new Uint8Array(pixelCount);
  for (let p = 0; p < pixelCount; p++) {
    const i = p * 4;
    const opaque = rgba[i + 3] >= OPAQUE;
    ink[p] = clearBackground
      ? Number(opaque)
      : Number(opaque && Math.abs(luma(i) - background) > INK_CONTRAST);
  }
  return ink;
}

function scan(image) {
  const scale = Math.min(1, MAX_SCAN_WIDTH / image.naturalWidth);
  const width = Math.max(1, Math.round(image.naturalWidth * scale));
  const height = Math.max(1, Math.round(image.naturalHeight * scale));
  const canvas = image.ownerDocument.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  context.drawImage(image, 0, 0, width, height);
  const { data } = context.getImageData(0, 0, width, height);
  return inkWordBoxes(inkMask(data, width * height), width, height);
}

/** The word boxes of a loaded picture, scanned once per source; null until it has loaded or if it can't be read. */
export function imageWordBoxes(image) {
  const source = image.currentSrc || image.src;
  const known = scanned.get(image);
  if (known && known.source === source) {
    return known.boxes;
  }
  if (!image.complete || !image.naturalWidth) {
    return null;
  }
  let boxes = null;
  try {
    boxes = scan(image);
  } catch (error) {
    boxes = null;
  }
  scanned.set(image, { source, boxes });
  return boxes;
}

/** Where the picture itself sits inside an img's border box: inside padding and border, letterboxed by object-fit. */
export function pictureRect(rect, style, naturalWidth, naturalHeight) {
  const px = (name) => parseFloat(style[name]) || 0;
  const left = rect.left + px("borderLeftWidth") + px("paddingLeft");
  const top = rect.top + px("borderTopWidth") + px("paddingTop");
  const width = Math.max(
    0,
    rect.right - px("borderRightWidth") - px("paddingRight") - left
  );
  const height = Math.max(
    0,
    rect.bottom - px("borderBottomWidth") - px("paddingBottom") - top
  );
  const fit = style.objectFit;
  if (
    (fit !== "contain" && fit !== "scale-down") ||
    !naturalWidth ||
    !naturalHeight
  ) {
    return { left, top, width, height };
  }
  let scale = Math.min(width / naturalWidth, height / naturalHeight);
  if (fit === "scale-down") {
    scale = Math.min(scale, 1);
  }
  const fitWidth = naturalWidth * scale;
  const fitHeight = naturalHeight * scale;
  return {
    left: left + (width - fitWidth) / 2,
    top: top + (height - fitHeight) / 2,
    width: fitWidth,
    height: fitHeight,
  };
}
