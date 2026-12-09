/*
 * Copyright 2021 Readium Foundation. All rights reserved.
 * Use of this source code is governed by the BSD-style license
 * available in the top-level LICENSE file of the project.
 */

import { handleDecorationClickEvent } from "./decorator";
import {
  createMagnifyRegionTapReporter,
  DRAG_SLOP_PX,
  isInMagnifyRegion,
  isTap,
  tapEvent,
} from "./magnifyRegionTaps.mjs";
import { nearestInteractiveElement } from "./interactiveElements.mjs";
import { log } from "./utils";

const magnifyRegionTaps = createMagnifyRegionTapReporter({
  pixelRatio: window.devicePixelRatio,
  defer: (callback) => setTimeout(callback, 0),
  reportTap: reportTap,
});

window.addEventListener("DOMContentLoaded", function () {
  document.addEventListener("click", onClick, false);
  bindDragGesture(document);
});

function onClick(event) {
  magnifyRegionTaps.clickArrived();
  const selectsText = event.detail >= 2 && isSelectionUnderPointer(event);
  const clickEvent = tapEvent(
    {
      clientX: event.clientX,
      clientY: event.clientY,
      target: event.target,
      clickCount: event.detail,
      pointerType: event.pointerType || null,
      selectsText: selectsText,
      defaultPrevented: event.defaultPrevented,
    },
    window.devicePixelRatio
  );

  // A double click on blank space still selects the nearest word.
  if (event.detail >= 2 && !clickEvent.selectsText) {
    window.getSelection().removeAllRanges();
  }

  if (reportTap(event, clickEvent)) {
    event.stopPropagation();
    event.preventDefault();
  }
}

// Returns whether the default behavior of the tap should be prevented.
function reportTap(point, clickEvent) {
  if (handleDecorationClickEvent(point, clickEvent)) {
    return false;
  }

  // Send the tap data over the JS bridge even if it's been handled within the web view, so that
  // it can be preserved and used by the toolkit if needed.
  return Android.onTap(JSON.stringify(clickEvent));
}

function isSelectionUnderPointer(event) {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
    return false;
  }
  const x = event.clientX;
  const y = event.clientY;
  return Array.from(selection.getRangeAt(0).getClientRects()).some(
    (rect) =>
      x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom
  );
}

function bindDragGesture(element) {
  // passive: false is necessary to be able to prevent the default behavior. Touches in a Kindle
  // magnify region are read in the capture phase, before its scripts stop them, and stay visible to them.
  for (const capture of [false, true]) {
    const options = { passive: false, capture: capture };
    const inPhase = (handler) => (event) => {
      if (isInMagnifyRegion(event.target) === capture) handler(event, capture);
    };
    element.addEventListener("touchstart", inPhase(onStart), options);
    element.addEventListener("touchend", inPhase(onEnd), options);
    element.addEventListener("touchmove", inPhase(onMove), options);
  }

  var state = undefined;
  var tapState = undefined;
  var isStartingDrag = false;
  const pixelRatio = window.devicePixelRatio;

  function onStart(event) {
    isStartingDrag = true;
    tapState = {
      startTime: performance.now(),
      touchCount: tapState ? tapState.touchCount + 1 : 1,
    };

    const startX = event.touches[0].clientX * pixelRatio;
    const startY = event.touches[0].clientY * pixelRatio;
    state = {
      defaultPrevented: event.defaultPrevented,
      startX: startX,
      startY: startY,
      currentX: startX,
      currentY: startY,
      offsetX: 0,
      offsetY: 0,
      interactiveElement: nearestInteractiveElement(event.target),
    };
  }

  function onMove(event, capture) {
    if (!state) return;

    state.currentX = event.touches[0].clientX * pixelRatio;
    state.currentY = event.touches[0].clientY * pixelRatio;
    state.offsetX = state.currentX - state.startX;
    state.offsetY = state.currentY - state.startY;

    var shouldPreventDefault = false;
    // Wait for a minimal movement before reporting a drag.
    if (isStartingDrag) {
      if (Math.abs(state.offsetX) >= DRAG_SLOP_PX || Math.abs(state.offsetY) >= DRAG_SLOP_PX) {
        isStartingDrag = false;
        shouldPreventDefault = Android.onDragStart(JSON.stringify(state));
      }
    } else {
      shouldPreventDefault = Android.onDragMove(JSON.stringify(state));
    }

    if (shouldPreventDefault) {
      preventDefault(event, capture);
    }
  }

  function onEnd(event, capture) {
    if (!state) return;

    const shouldPreventDefault = Android.onDragEnd(JSON.stringify(state));
    if (shouldPreventDefault) {
      preventDefault(event, capture);
    } else if (capture && isTap({ ...tapState, dragStarted: !isStartingDrag }, event, performance.now())) {
      magnifyRegionTaps.touchEnded(event);
    }
    state = undefined;
    tapState = undefined;
  }

  // In the capture phase, stopping the event would hide it from the book's own scripts.
  function preventDefault(event, capture) {
    if (!capture) {
      event.stopPropagation();
    }
    event.preventDefault();
  }
}
