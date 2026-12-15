// RR-6316: some fixed-layout pages bake their words into the page image and keep the text as small
// left-aligned lines in an invisible frame, so the underline and highlights sat at the frame's corner.

const LINE_HEIGHT = 1.03;
const FIRST_BASELINE_EM = 0.81;
// Metrics of the Times New Roman clone that fxl-default-serif.css serves for the template's font.
const CLONE_ASCENT_EM = 0.891;
const CLONE_DESCENT_EM = 0.216;
const BASELINE_IN_LINE_EM =
  (LINE_HEIGHT - CLONE_ASCENT_EM - CLONE_DESCENT_EM) / 2 + CLONE_ASCENT_EM;
const LINE_BREAK = /[ \t\r]*\n[ \t\r\n]*|[ \t\r]{2,}/g;
const MAX_AUTHORED_FILL = 0.5;
const SEARCH_STEPS = 24;
const LAID_OUT = "data-readium-embedded-text";
const TEXT_NODE = 3;
const ELEMENT_NODE = 1;

export function withLineBreaks(text) {
  return text.replace(LINE_BREAK, (gap, index) => {
    const spaces = gap.replace(/\n/g, " ");
    return index === 0 || index + gap.length === text.length
      ? spaces
      : `${spaces.slice(0, -1)}\n`;
  });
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
    style.position === "absolute" &&
    frame.clientWidth >= 1 &&
    frame.clientHeight >= 1 &&
    frame.textContent.trim() !== "" &&
    Array.from(frame.childNodes).every(
      (node) => node.nodeType === ELEMENT_NODE || !node.textContent.trim()
    ) &&
    textHeight(frame) < frame.clientHeight * MAX_AUTHORED_FILL
  );
}

function textNodesOf(node) {
  if (node.nodeType === TEXT_NODE) {
    return [node];
  }
  return Array.from(node.childNodes || []).flatMap(textNodesOf);
}

function breakLines(frame) {
  for (const node of textNodesOf(frame)) {
    const broken = withLineBreaks(node.data);
    if (broken !== node.data) {
      node.data = broken;
    }
  }
}

function centreLines(frame) {
  frame.style.setProperty("text-align", "center");
  frame.style.setProperty("line-height", String(LINE_HEIGHT));
  frame.style.setProperty("white-space", "normal");
  for (const element of Array.from(frame.querySelectorAll("*"))) {
    element.style.setProperty("font-size", "1em");
    element.style.setProperty("line-height", "inherit");
    element.style.setProperty("text-align", "inherit");
    element.style.setProperty("white-space", "pre-line");
    element.style.setProperty("margin", "0");
  }
}

function setFontSize(frame, fontSize) {
  frame.style.setProperty("font-size", `${fontSize}px`);
}

function fitToArtwork(frame, authoredMarginTop) {
  const fontSize = fittedFontSize(frame.clientHeight, (size) => {
    setFontSize(frame, size);
    return {
      lines: Math.round(textHeight(frame) / (LINE_HEIGHT * size)),
      overflows: frame.scrollWidth > frame.clientWidth + 0.5,
    };
  });
  setFontSize(frame, fontSize);
  const baselineShift = (FIRST_BASELINE_EM - BASELINE_IN_LINE_EM) * fontSize;
  frame.style.setProperty(
    "margin-top",
    `${authoredMarginTop + baselineShift}px`
  );
}

export function layOutEmbeddedTextFrames(
  document,
  getComputedStyle,
  requestGroupsLayout
) {
  let laidOut = false;
  for (const frame of Array.from(
    document.querySelectorAll("div.embeddedFrame")
  )) {
    const style = getComputedStyle(frame);
    if (!needsLayout(frame, style)) {
      continue;
    }
    const authoredMarginTop = parseFloat(style.marginTop) || 0;
    frame.setAttribute(LAID_OUT, "");
    breakLines(frame);
    centreLines(frame);
    fitToArtwork(frame, authoredMarginTop);
    laidOut = true;
  }
  if (laidOut) {
    requestGroupsLayout();
  }
}
