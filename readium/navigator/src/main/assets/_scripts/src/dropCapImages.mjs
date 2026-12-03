import { keepImageAttributeSizes } from "./imageAttributeSizes.mjs";

const DROP_CAP_IMAGES = [
  'span[class*="dropcap"] img',
  'span[class*="drop-cap"] img',
  "span.initial img",
  'img[class*="dropcap"]',
  'img[class*="drop-cap"]',
].join(", ");

// A drop cap picture sized only by its attributes grew page-tall and hid its chapter's first letter (RR-9318).
export function keepDropCapImageSizes(document) {
  keepImageAttributeSizes(
    document,
    document.querySelectorAll(DROP_CAP_IMAGES),
    DROP_CAP_IMAGES
  );
}
