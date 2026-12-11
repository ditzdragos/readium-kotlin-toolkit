// A fixed-layout page can carry printer furniture (a slug, a folio) in a frame placed outside the
// page; its words can overflow onto the page, so the frame decides, not the word (RR-7374).

function textFrame(element, displayOf) {
  let frame = element;
  while (frame.parentElement && displayOf(frame).startsWith("inline")) {
    frame = frame.parentElement;
  }
  return frame;
}

export function isInOffPageFrame(element, { width, height, displayOf }) {
  if (!element) return false;
  const rect = textFrame(element, displayOf).getBoundingClientRect();
  return rect.right < 0 || rect.bottom < 0 || rect.left > width || rect.top > height;
}
