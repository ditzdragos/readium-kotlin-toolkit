import { nearestInteractiveElement } from "./interactiveElements.mjs";

// Same threshold, in device pixels, as the start of a drag.
const TAP_SLOP = 6;
const LONG_PRESS_MS = 500;

// A book script that cancels touchend (Kindle's region magnifier, RR-6646) also cancels the click,
// so Readium reports the tap itself, once the touchend dispatch shows the cancellation.
export function createCancelledTouchTapReporter({ pixelRatio, now, defer, reportTap }) {
  let start = undefined;

  function onStart(event) {
    const touch = event.touches[0];
    start = { clientX: touch.clientX, clientY: touch.clientY, time: now() };
  }

  function onEnd(event, cancelledByReadium) {
    const touchStart = start;
    start = undefined;
    const touch = event.changedTouches[0];
    if (!touchStart || !touch || cancelledByReadium || !isTap(touchStart, touch)) {
      return;
    }
    const interactiveElement = nearestInteractiveElement(event.target);
    if (interactiveElement != null) {
      return;
    }
    defer(() => {
      if (!event.defaultPrevented) {
        return;
      }
      reportTap(
        { clientX: touch.clientX, clientY: touch.clientY },
        {
          defaultPrevented: false,
          x: touch.clientX * pixelRatio,
          y: touch.clientY * pixelRatio,
          targetElement: event.target.outerHTML,
          interactiveElement,
          clickCount: 1,
          pointerType: "touch",
          selectsText: false,
        }
      );
    });
  }

  function isTap(touchStart, touch) {
    return (
      Math.abs(touch.clientX - touchStart.clientX) * pixelRatio < TAP_SLOP &&
      Math.abs(touch.clientY - touchStart.clientY) * pixelRatio < TAP_SLOP &&
      now() - touchStart.time < LONG_PRESS_MS
    );
  }

  return { start: onStart, end: onEnd };
}
