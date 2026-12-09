/*
 * Copyright 2021 Readium Foundation. All rights reserved.
 * Use of this source code is governed by the BSD-style license
 * available in the top-level LICENSE file of the project.
 */

import { handleDecorationClickEvent } from "./decorator";
import { createCancelledTouchTapReporter } from "./cancelledTouchTaps.mjs";
import { nearestInteractiveElement } from "./interactiveElements.mjs";
import { log } from "./utils";

window.addEventListener("DOMContentLoaded", function () {
  document.addEventListener("click", onClick, false);
  bindDragGesture(document);
});

function onClick(event) {
  var pixelRatio = window.devicePixelRatio;
  let clickEvent = {
    defaultPrevented: event.defaultPrevented,
    x: event.clientX * pixelRatio,
    y: event.clientY * pixelRatio,
    targetElement: event.target.outerHTML,
    interactiveElement: nearestInteractiveElement(event.target),
    clickCount: event.detail,
    pointerType: event.pointerType || null,
    selectsText: event.detail >= 2 && isSelectionUnderPointer(event),
  };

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
  // passive: false is necessary to be able to prevent the default behavior. The capture phase runs
  // before book scripts that stop the touch propagation (RR-6646), so the handlers never stop it
  // themselves: the book still sees every touch.
  const options = { passive: false, capture: true };
  element.addEventListener("touchstart", onStart, options);
  element.addEventListener("touchend", onEnd, options);
  element.addEventListener("touchmove", onMove, options);

  var state = undefined;
  var startEvent = undefined;
  var isStartingDrag = false;
  const pixelRatio = window.devicePixelRatio;
  const cancelledTaps = createCancelledTouchTapReporter({
    pixelRatio: pixelRatio,
    now: () => performance.now(),
    defer: (callback) => setTimeout(callback, 0),
    reportTap: reportTap,
  });

  function onStart(event) {
    isStartingDrag = true;
    startEvent = event;
    cancelledTaps.start(event);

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

  function onMove(event) {
    if (!state) return;

    state.currentX = event.touches[0].clientX * pixelRatio;
    state.currentY = event.touches[0].clientY * pixelRatio;
    state.offsetX = state.currentX - state.startX;
    state.offsetY = state.currentY - state.startY;
    // Read once the book's own touchstart handlers have run.
    state.defaultPrevented = startEvent.defaultPrevented;

    var shouldPreventDefault = false;
    // Wait for a movement of at least 6 pixels before reporting a drag.
    if (isStartingDrag) {
      if (Math.abs(state.offsetX) >= 6 || Math.abs(state.offsetY) >= 6) {
        isStartingDrag = false;
        shouldPreventDefault = Android.onDragStart(JSON.stringify(state));
      }
    } else {
      shouldPreventDefault = Android.onDragMove(JSON.stringify(state));
    }

    if (shouldPreventDefault) {
      event.preventDefault();
    }
  }

  function onEnd(event) {
    if (!state) return;

    state.defaultPrevented = startEvent.defaultPrevented;
    const shouldPreventDefault = Android.onDragEnd(JSON.stringify(state));
    if (shouldPreventDefault) {
      event.preventDefault();
    }
    cancelledTaps.end(event, shouldPreventDefault);
    state = undefined;
    startEvent = undefined;
  }
}
