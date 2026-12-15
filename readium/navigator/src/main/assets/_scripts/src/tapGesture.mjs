import { nearestInteractiveElement } from "./interactiveElements.mjs";

export const DRAG_SLOP_PX = 6;
// In CSS px, close to the browser's own tap slop, so finger jitter doesn't turn a tap into a drag.
const TAP_SLOP_CSS_PX = 10;
const LONG_PRESS_MS = 500;

export function tapFromClick(event, selectsText, pixelRatio) {
  return tapPayload(event, event.target, pixelRatio, {
    defaultPrevented: event.defaultPrevented,
    clickCount: event.detail,
    pointerType: event.pointerType || null,
    selectsText: selectsText,
  });
}

export function tapFromTouch(touch, target, pixelRatio) {
  return tapPayload(touch, target, pixelRatio, {
    // The book cancelled the click, not the reader's tap.
    defaultPrevented: false,
    clickCount: 1,
    pointerType: "touch",
    selectsText: false,
  });
}

// A long press that selected a link's word: the reader answers it with its word menu, not the link.
export function tapFromLongPress(event, pixelRatio) {
  return {
    ...tapPayload(event, event.target, pixelRatio, {
      defaultPrevented: false,
      clickCount: 1,
      pointerType: event.pointerType,
      selectsText: true,
    }),
    interactiveElement: null,
    longPress: true,
  };
}

function tapPayload(
  point,
  target,
  pixelRatio,
  { defaultPrevented, clickCount, pointerType, selectsText }
) {
  return {
    defaultPrevented: defaultPrevented,
    x: point.clientX * pixelRatio,
    y: point.clientY * pixelRatio,
    targetElement: target.outerHTML,
    interactiveElement: nearestInteractiveElement(target),
    clickCount: clickCount,
    pointerType: pointerType,
    selectsText: selectsText,
  };
}

export function startTapGesture(touchStart, now) {
  const touch = touchStart.touches[0];
  return {
    startTime: now,
    clientX: touch.clientX,
    clientY: touch.clientY,
    multiTouch: touchStart.touches.length > 1,
    moved: false,
  };
}

export function moveTapGesture(gesture, touchMove) {
  if (isBeyondTapSlop(gesture, touchMove.touches[0])) {
    gesture.moved = true;
  }
}

export function isTap(gesture, touchEnd, now) {
  return (
    !gesture.multiTouch &&
    !gesture.moved &&
    touchEnd.touches.length === 0 &&
    !isBeyondTapSlop(gesture, touchEnd.changedTouches[0]) &&
    now - gesture.startTime < LONG_PRESS_MS
  );
}

function isBeyondTapSlop(gesture, touch) {
  return (
    Math.hypot(
      touch.clientX - gesture.clientX,
      touch.clientY - gesture.clientY
    ) > TAP_SLOP_CSS_PX
  );
}
