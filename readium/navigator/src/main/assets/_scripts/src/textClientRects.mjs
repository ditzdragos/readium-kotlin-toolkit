const TEXT_NODE = 3;
const SHOW_TEXT = 4;

// Only the text a range covers: its own client rects add each element it holds, so a wash over
// "and <img> milk." painted the whole picture (RR-6222).
export function textClientRects(range) {
  const root = range.commonAncestorContainer;
  if (root.nodeType === TEXT_NODE) {
    return Array.from(range.getClientRects());
  }
  const doc = root.ownerDocument;
  const walker = doc.createTreeWalker(root, SHOW_TEXT);
  const part = doc.createRange();
  const rects = [];
  walker.currentNode = range.startContainer;
  let node =
    range.startContainer.nodeType === TEXT_NODE
      ? range.startContainer
      : walker.nextNode();
  for (; node; node = walker.nextNode()) {
    if (range.comparePoint(node, 0) > 0) {
      break;
    }
    if (!range.intersectsNode(node)) {
      continue;
    }
    const start = node === range.startContainer ? range.startOffset : 0;
    const end = node === range.endContainer ? range.endOffset : node.length;
    if (start >= end) {
      continue;
    }
    part.setStart(node, start);
    part.setEnd(node, end);
    for (const rect of part.getClientRects()) {
      rects.push(rect);
    }
  }
  return rects;
}
