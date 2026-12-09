// See. https://github.com/JayPanoz/architecture/tree/touch-handling/misc/touch-handling
// Use Set for O(1) lookup instead of array indexOf
const INTERACTIVE_TAGS = new Set([
  "a",
  "audio",
  "button",
  "canvas",
  "details",
  "input",
  "label",
  "option",
  "select",
  "submit",
  "textarea",
  "video",
]);

// An anchor without href is a placeholder, not a link: some books wrap all their text in one (RR-6646).
function isInteractiveTag(element) {
  const tag = element.nodeName.toLowerCase();
  return tag === "a"
    ? element.hasAttribute("href")
    : INTERACTIVE_TAGS.has(tag);
}

export function nearestInteractiveElement(element) {
  if (element == null) {
    return null;
  }
  if (isInteractiveTag(element)) {
    return element.outerHTML;
  }

  // Checks whether the element is editable by the user.
  if (
    element.hasAttribute("contenteditable") &&
    element.getAttribute("contenteditable").toLowerCase() != "false"
  ) {
    return element.outerHTML;
  }

  // Checks parents recursively because the touch might be for example on an <em> inside a <a>.
  if (element.parentElement) {
    return nearestInteractiveElement(element.parentElement);
  }

  return null;
}
