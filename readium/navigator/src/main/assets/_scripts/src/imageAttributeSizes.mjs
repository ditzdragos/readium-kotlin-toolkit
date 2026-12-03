export const ATTRIBUTE_SIZE_ATTRIBUTE = "data-readium-attribute-size";

const PIXEL_LENGTH = /^[ \t]*(\d+(?:\.\d+)?)[ \t]*(?:px)?[ \t]*$/;

// ReadiumCSS sizes every image `auto`, dropping the size its attributes give; the rules match ReadiumCSS's specificity so a publisher's own sizing still wins (RR-9318).
export function keepImageAttributeSizes(document, images) {
  var readiumBefore = document.querySelector(
    'link[href$="ReadiumCSS-before.css"]'
  );
  if (!readiumBefore) {
    return;
  }
  var rules = [];
  for (var image of images) {
    var imageRules = ["width", "height"]
      .map((dimension) =>
        attributeSizeRule(dimension, image.getAttribute(dimension))
      )
      .filter((rule) => rule !== null);
    if (imageRules.length === 0) {
      continue;
    }
    image.setAttribute(ATTRIBUTE_SIZE_ATTRIBUTE, "");
    for (var rule of imageRules) {
      if (!rules.includes(rule)) {
        rules.push(rule);
      }
    }
  }
  if (rules.length === 0) {
    return;
  }
  var style = document.createElement("style");
  style.textContent = rules.join("\n");
  readiumBefore.after(style);
}

function attributeSizeRule(dimension, value) {
  var length = PIXEL_LENGTH.exec(value ?? "");
  if (!length) {
    return null;
  }
  return `img:where([${ATTRIBUTE_SIZE_ATTRIBUTE}]):where([${dimension}="${value}"]) { ${dimension}: ${length[1]}px; }`;
}
