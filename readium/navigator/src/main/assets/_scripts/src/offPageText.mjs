// A fixed-layout page can carry printer furniture (a slug, a folio) in a frame placed outside the
// page; its words can overflow onto the page, so the frame decides, not the word (RR-7374).

function textFrame(element, styleOf) {
  let frame = element;
  while (frame.parentElement) {
    const style = styleOf(frame);
    if (style.display !== "inline" || style.position !== "static") break;
    frame = frame.parentElement;
  }
  return frame;
}

function isOutside(rect, width, height) {
  return rect.right < 0 || rect.bottom < 0 || rect.left > width || rect.top > height;
}

function reachesPageCentre(rect, width, height) {
  return (
    rect.right > width / 4 &&
    rect.left < (width * 3) / 4 &&
    rect.bottom > height / 4 &&
    rect.top < (height * 3) / 4
  );
}

export function isOffPageWord({ element, wordRect, width, height, styleOf }) {
  if (!element || reachesPageCentre(wordRect, width, height)) return false;
  const frame = textFrame(element, styleOf).getBoundingClientRect();
  return isOutside(wordRect, width, height) || isOutside(frame, width, height);
}
