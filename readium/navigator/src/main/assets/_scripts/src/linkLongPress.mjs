import { nearestLink } from "./interactiveElements.mjs";

const TEXT_NODE = 3;
const LONG_PRESS_POINTERS = new Set(["touch", "pen"]);
const WORD_PATTERN = "[\\p{L}\\p{M}\\p{N}]+(?:['’][\\p{L}\\p{M}\\p{N}]+)*";

// The word of `text` that contains `offset`, or ends at it: a press on a last letter's right half puts the caret after it.
export function wordBoundsAt(text, offset) {
  const word = new RegExp(WORD_PATTERN, "gu");
  let match;
  while ((match = word.exec(text)) !== null) {
    const start = match.index;
    const end = start + match[0].length;
    if (start <= offset && offset <= end) {
      return { start, end };
    }
  }
  return null;
}

// RR-6003: Chromium selects no text on a long press over a link, so the pressed word is selected here.
export function selectLinkWordOnLongPress(event, doc) {
  if (event.defaultPrevented || !LONG_PRESS_POINTERS.has(event.pointerType)) {
    return false;
  }
  const link = nearestLink(event.target);
  const selection = doc.getSelection();
  if (link == null || selection == null || !selection.isCollapsed) return false;

  const caret = doc.caretRangeFromPoint(event.clientX, event.clientY);
  const node = caret?.startContainer;
  if (
    node?.nodeType !== TEXT_NODE ||
    nearestLink(node.parentElement) !== link
  ) {
    return false;
  }
  const word = wordBoundsAt(node.data, caret.startOffset);
  if (word == null) return false;

  const range = doc.createRange();
  range.setStart(node, word.start);
  range.setEnd(node, word.end);
  selection.removeAllRanges();
  selection.addRange(range);
  return true;
}
