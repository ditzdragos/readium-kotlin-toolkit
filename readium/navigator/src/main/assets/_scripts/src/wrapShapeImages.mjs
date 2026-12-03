function floatsWithShapeInPixels(element, view) {
  if (!element) {
    return false;
  }
  var style = view.getComputedStyle(element);
  return (
    style.float !== "none" &&
    !style.shapeOutside.startsWith("url(") &&
    /\dpx/.test(style.shapeOutside)
  );
}

// A float's text wrap drawn in pixels fits its picture only at the picture's attribute size, so at natural size the text ran over it (RR-8349).
export function wrapShapeImages(document) {
  var view = document.defaultView;
  return Array.from(
    document.querySelectorAll("img[width], img[height]")
  ).filter(
    (image) =>
      floatsWithShapeInPixels(image, view) ||
      floatsWithShapeInPixels(image.parentElement, view)
  );
}
