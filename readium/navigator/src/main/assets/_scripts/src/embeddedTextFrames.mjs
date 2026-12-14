// RR-6316: some fixed-layout pages bake their words into the page image and keep the text as small
// left-aligned lines in an invisible frame, so the underline and highlights sat at the frame's corner.

export const LINE_HEIGHT = 1.03;
export const FIRST_BASELINE_EM = 0.81;

const CLONE_ASCENT_EM = 0.891;
const CLONE_DESCENT_EM = 0.216;
const BASELINE_IN_LINE_EM =
  (LINE_HEIGHT - CLONE_ASCENT_EM - CLONE_DESCENT_EM) / 2 + CLONE_ASCENT_EM;
const LINE_BREAK = /\s*\n\s*|\s{2,}/g;
const SEARCH_STEPS = 24;
const LAID_OUT = "data-readium-embedded-text";
const TEXT_NODE = 3;
const ELEMENT_NODE = 1;

export function lineStarts(text) {
  const starts = [];
  for (const match of text.matchAll(LINE_BREAK)) {
    const end = match.index + match[0].length;
    if (match.index > 0 && end < text.length) {
      starts.push(end);
    }
  }
  return starts;
}

export function fittedFontSize(frameHeight, measure) {
  const fits = (fontSize) => {
    const { lines, overflows } = measure(fontSize);
    return (
      !overflows &&
      ((lines - 1) * LINE_HEIGHT + FIRST_BASELINE_EM) * fontSize <= frameHeight
    );
  };
  let low = 0;
  let high = frameHeight / FIRST_BASELINE_EM;
  for (let step = 0; step < SEARCH_STEPS; step++) {
    const middle = (low + high) / 2;
    if (fits(middle)) {
      low = middle;
    } else {
      high = middle;
    }
  }
  return low;
}

function textHeight(frame) {
  return Array.from(frame.children).reduce(
    (sum, child) => sum + child.offsetHeight,
    0
  );
}

function needsLayout(frame, style) {
  return (
    !frame.hasAttribute(LAID_OUT) &&
    style.opacity === "0" &&
    frame.clientWidth >= 1 &&
    frame.clientHeight >= 1 &&
    frame.textContent.trim() !== "" &&
    Array.from(frame.childNodes).every(
      (node) => node.nodeType === ELEMENT_NODE || !node.textContent.trim()
    ) &&
    textHeight(frame) < frame.clientHeight / 2
  );
}

function textNodesOf(node) {
  if (node.nodeType === TEXT_NODE) {
    return [node];
  }
  return Array.from(node.childNodes || []).flatMap(textNodesOf);
}

function breakLines(frame, document) {
  for (const node of textNodesOf(frame)) {
    for (const start of lineStarts(node.data).reverse()) {
      const rest = node.splitText(start);
      rest.parentNode.insertBefore(document.createElement("br"), rest);
    }
  }
}

function setFontSize(frame, fontSize) {
  frame.style.setProperty("font-size", `${fontSize}px`);
}

export function layOutEmbeddedTextFrames(document, getComputedStyle) {
  for (const frame of Array.from(
    document.querySelectorAll("div.embeddedFrame")
  )) {
    if (!needsLayout(frame, getComputedStyle(frame))) {
      continue;
    }
    frame.setAttribute(LAID_OUT, "");
    breakLines(frame, document);
    frame.style.setProperty("text-align", "center");
    frame.style.setProperty("line-height", String(LINE_HEIGHT));
    frame.style.setProperty("white-space", "normal");
    for (const child of Array.from(frame.children)) {
      child.style.setProperty("font-size", "1em");
      child.style.setProperty("line-height", "inherit");
      child.style.setProperty("text-align", "inherit");
      child.style.setProperty("margin", "0");
    }
    const fontSize = fittedFontSize(frame.clientHeight, (size) => {
      setFontSize(frame, size);
      return {
        lines: Math.round(textHeight(frame) / (LINE_HEIGHT * size)),
        overflows: frame.scrollWidth > frame.clientWidth + 0.5,
      };
    });
    setFontSize(frame, fontSize);
    frame.style.setProperty(
      "margin-top",
      `${(FIRST_BASELINE_EM - BASELINE_IN_LINE_EM) * fontSize}px`
    );
  }
}
