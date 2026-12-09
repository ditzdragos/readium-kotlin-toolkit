import { nearestInteractiveElement } from "./interactiveElements.mjs";
import { isTap, tapFromTouch } from "./tapGesture.mjs";

// Kindle region magnification: its scripts stop the touches and cancel the click on the page text (RR-6646).
const MAGNIFY_REGION = ".app-amzn-magnify, [data-app-amzn-magnify]";

export function isInMagnifyRegion(target) {
  return (
    typeof target?.closest === "function" &&
    target.closest(MAGNIFY_REGION) != null
  );
}

// Reports a tap whose click the magnifier cancelled, once the touchend dispatch shows the cancellation.
export function createMagnifyRegionTapReporter({
  pixelRatio,
  now,
  defer,
  reportTap,
}) {
  let clickArrived = false;

  function touchEnded(event, tapGesture) {
    if (
      !isTap(tapGesture, event, now()) ||
      nearestInteractiveElement(event.target) != null
    ) {
      return;
    }
    clickArrived = false;
    const touch = event.changedTouches[0];
    defer(() => {
      if (event.defaultPrevented && !clickArrived) {
        reportTap(touch, tapFromTouch(touch, event.target, pixelRatio));
      }
    });
  }

  return {
    touchEnded: touchEnded,
    clickArrived: () => {
      clickArrived = true;
    },
  };
}
