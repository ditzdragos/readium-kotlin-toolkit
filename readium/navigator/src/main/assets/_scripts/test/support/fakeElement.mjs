const XLINK_NAMESPACE = "http://www.w3.org/1999/xlink";

export function element(
  nodeName,
  attributes = {},
  parentElement = null,
  xlinkAttributes = {}
) {
  const self = {
    nodeName: nodeName.toUpperCase(),
    parentElement,
    outerHTML: `<${nodeName}>`,
    hasAttribute: (name) => name in attributes,
    hasAttributeNS: (namespace, name) =>
      namespace === XLINK_NAMESPACE && name in xlinkAttributes,
    getAttribute: (name) => attributes[name] ?? null,
    matches: (selectors) =>
      selectors
        .split(",")
        .some((selector) => matchesSimple(self, selector.trim())),
    closest: (selectors) => {
      for (let node = self; node; node = node.parentElement) {
        if (node.matches(selectors)) return node;
      }
      return null;
    },
  };
  return self;
}

// Supports `tag`, `.class` and `[attribute]` selectors.
function matchesSimple(node, selector) {
  if (selector.startsWith(".")) {
    return (node.getAttribute("class") ?? "")
      .split(/\s+/)
      .includes(selector.slice(1));
  }
  if (selector.startsWith("[") && selector.endsWith("]")) {
    return node.hasAttribute(selector.slice(1, -1));
  }
  return node.nodeName === selector.toUpperCase();
}
