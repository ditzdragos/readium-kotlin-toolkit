const PIXEL_LENGTH = /^\s*(\d+(?:\.\d+)?)\s*(?:px)?\s*$/;

export function hasPixelSize(image) {
  return ["width", "height"].some((dimension) =>
    PIXEL_LENGTH.test(image.getAttribute(dimension) ?? "")
  );
}

// ReadiumCSS sizes every image `auto`, dropping the size its attributes give; the rules match ReadiumCSS's specificity so a publisher's own sizing still wins.
export function keepImageAttributeSizes(document, images, scope) {
  var readiumBefore = document.querySelector(
    'link[href$="ReadiumCSS-before.css"]'
  );
  if (!readiumBefore) {
    return false;
  }
  var rules = [];
  for (var i = 0; i < images.length; i++) {
    for (var dimension of ["width", "height"]) {
      var rule = attributeSizeRule(
        scope,
        dimension,
        images[i].getAttribute(dimension)
      );
      if (rule && !rules.includes(rule)) {
        rules.push(rule);
      }
    }
  }
  if (rules.length === 0) {
    return false;
  }
  var style = document.createElement("style");
  style.textContent = rules.join("\n");
  readiumBefore.after(style);
  return true;
}

function attributeSizeRule(scope, dimension, value) {
  var length = PIXEL_LENGTH.exec(value ?? "");
  if (!length) {
    return null;
  }
  return `img:where(${scope}):where([${dimension}="${value}"]) { ${dimension}: ${length[1]}px; }`;
}
