import {
  hasPixelSize,
  keepImageAttributeSizes,
} from "./imageAttributeSizes.mjs";

export const WRAP_SHAPE_IMAGE_ATTRIBUTE = "data-readium-wrap-shape-image";

function wrapsTextAround(node, view, body) {
  for (; node && node !== body; node = node.parentElement) {
    var style = view.getComputedStyle(node);
    if (style.float !== "none" && style.shapeOutside !== "none") {
      return true;
    }
  }
  return false;
}

// A floated picture's text wrap is drawn for its attribute size, so at the image's natural size the text ran over it (RR-8349).
export function keepWrapShapeImageSizes(document) {
  var view = document.defaultView;
  var images = Array.from(
    document.querySelectorAll("img[width], img[height]")
  ).filter(
    (image) =>
      hasPixelSize(image) && wrapsTextAround(image, view, document.body)
  );
  if (
    images.length === 0 ||
    !keepImageAttributeSizes(
      document,
      images,
      `[${WRAP_SHAPE_IMAGE_ATTRIBUTE}]`
    )
  ) {
    return;
  }
  for (var image of images) {
    image.setAttribute(WRAP_SHAPE_IMAGE_ATTRIBUTE, "");
  }
}
