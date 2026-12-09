import { nearestInteractiveElement } from "./interactiveElements.mjs";

export const DRAG_SLOP_PX = 6;
const LONG_PRESS_MS = 500;

// Kindle region magnification: its scripts stop the touches and cancel the click on the page text (RR-6646).
const MAGNIFY_REGION = ".app-amzn-magnify, [data-app-amzn-magnify]";

export function isInMagnifyRegion(target) {
  return typeof target?.closest === "function" && target.closest(MAGNIFY_REGION) != null;
}

export function tapEvent(
  { clientX, clientY, target, clickCount, pointerType, selectsText, defaultPrevented },
  pixelRatio
) {
  return {
    defaultPrevented,
    x: clientX * pixelRatio,
    y: clientY * pixelRatio,
    targetElement: target.outerHTML,
    interactiveElement: nearestInteractiveElement(target),
    clickCount,
    pointerType,
    selectsText,
  };
}

export function isTap({ startTime, dragStarted, touchCount }, endEvent, now) {
  return !dragStarted && touchCount === 1 && endEvent.touches.length === 0 && now - startTime < LONG_PRESS_MS;
}

// Reports a tap whose click the magnifier cancelled, once the touchend dispatch shows the cancellation.
export function createMagnifyRegionTapReporter({ pixelRatio, defer, reportTap }) {
  let clickArrived = false;

  function onTouchEnd(event) {
    const touch = event.changedTouches[0];
    const tap = tapEvent(
      {
        clientX: touch.clientX,
        clientY: touch.clientY,
        target: event.target,
        clickCount: 1,
        pointerType: "touch",
        selectsText: false,
        // The magnifier cancelled the click, not the reader's tap.
        defaultPrevented: false,
      },
      pixelRatio
    );
    if (tap.interactiveElement != null) {
      return;
    }
    clickArrived = false;
    defer(() => {
      if (event.defaultPrevented && !clickArrived) {
        reportTap({ clientX: touch.clientX, clientY: touch.clientY }, tap);
      }
    });
  }

  return {
    touchEnded: onTouchEnd,
    clickArrived: () => {
      clickArrived = true;
    },
  };
}
