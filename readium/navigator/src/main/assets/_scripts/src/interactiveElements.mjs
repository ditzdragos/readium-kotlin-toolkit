// See. https://github.com/JayPanoz/architecture/tree/touch-handling/misc/touch-handling
const INTERACTIVE_TAGS = new Set([
  "audio",
  "button",
  "canvas",
  "details",
  "input",
  "label",
  "option",
  "select",
  "textarea",
  "video",
]);

const XLINK_NAMESPACE = "http://www.w3.org/1999/xlink";

// An anchor without href is a placeholder, not a link: some books wrap all their text in one (RR-6646).
function isLink(element) {
  return (
    element.hasAttribute("href") ||
    element.hasAttributeNS(XLINK_NAMESPACE, "href")
  );
}

function isInteractiveTag(element) {
  const tag = element.nodeName.toLowerCase();
  return INTERACTIVE_TAGS.has(tag) || (tag === "a" && isLink(element));
}

export function nearestLink(element) {
  for (let node = element; node != null; node = node.parentElement) {
    if (node.nodeName.toLowerCase() === "a" && isLink(node)) return node;
  }
  return null;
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
