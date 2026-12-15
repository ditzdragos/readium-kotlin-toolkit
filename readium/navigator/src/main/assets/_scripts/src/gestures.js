/*
 * Copyright 2021 Readium Foundation. All rights reserved.
 * Use of this source code is governed by the BSD-style license
 * available in the top-level LICENSE file of the project.
 */

import { handleDecorationClickEvent } from "./decorator";
import {
  createMagnifyRegionTapReporter,
  isInMagnifyRegion,
} from "./magnifyRegionTaps.mjs";
import { nearestInteractiveElement } from "./interactiveElements.mjs";
import { selectLinkWordOnLongPress } from "./linkLongPress.mjs";
import {
  DRAG_SLOP_PX,
  moveTapGesture,
  startTapGesture,
  tapFromClick,
  tapFromLongPress,
} from "./tapGesture.mjs";
import { log } from "./utils";

const magnifyRegionTaps = createMagnifyRegionTapReporter({
  pixelRatio: window.devicePixelRatio,
  now: () => performance.now(),
  defer: (callback) => setTimeout(callback, 0),
  reportTap: reportTap,
});

window.addEventListener("DOMContentLoaded", function () {
  document.addEventListener("click", onClick, false);
  document.addEventListener("contextmenu", onContextMenu, false);
  bindDragGesture(document);
});

function onClick(event) {
  magnifyRegionTaps.clickArrived();
  const selectsText = event.detail >= 2 && isSelectionUnderPointer(event);
  const clickEvent = tapFromClick(event, selectsText, window.devicePixelRatio);

  // A double click on blank space still selects the nearest word.
  if (event.detail >= 2 && !clickEvent.selectsText) {
    window.getSelection().removeAllRanges();
  }

  if (reportTap(event, clickEvent)) {
    event.stopPropagation();
    event.preventDefault();
  }
}

function onContextMenu(event) {
  if (!selectLinkWordOnLongPress(event, document)) return;
  event.preventDefault();
  const tap = tapFromLongPress(event, window.devicePixelRatio);
  if (!Android.onTap(JSON.stringify(tap))) {
    document.getSelection().removeAllRanges();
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
    element.addEventListener(
      "touchstart",
      (event) => {
        const inMagnifyRegion = isInMagnifyRegion(event.target);
        if (inMagnifyRegion === capture) onStart(event, inMagnifyRegion);
      },
      options
    );
    const inGesturePhase = (handler) => (event) => {
      if (gesture && gesture.inMagnifyRegion === capture) handler(event);
    };
    element.addEventListener("touchend", inGesturePhase(onEnd), options);
    element.addEventListener("touchmove", inGesturePhase(onMove), options);
  }

  var gesture = undefined;
  const pixelRatio = window.devicePixelRatio;

  function onStart(event, inMagnifyRegion) {
    const startX = event.touches[0].clientX * pixelRatio;
    const startY = event.touches[0].clientY * pixelRatio;
    gesture = {
      inMagnifyRegion: inMagnifyRegion,
      isStartingDrag: true,
      tap: startTapGesture(event, performance.now()),
      drag: {
        defaultPrevented: event.defaultPrevented,
        startX: startX,
        startY: startY,
        currentX: startX,
        currentY: startY,
        offsetX: 0,
        offsetY: 0,
        interactiveElement: nearestInteractiveElement(event.target),
      },
    };
  }

  function onMove(event) {
    const drag = gesture.drag;
    moveTapGesture(gesture.tap, event);
    drag.currentX = event.touches[0].clientX * pixelRatio;
    drag.currentY = event.touches[0].clientY * pixelRatio;
    drag.offsetX = drag.currentX - drag.startX;
    drag.offsetY = drag.currentY - drag.startY;

    var shouldPreventDefault = false;
    // Wait for a minimal movement before reporting a drag.
    if (gesture.isStartingDrag) {
      if (
        Math.abs(drag.offsetX) >= DRAG_SLOP_PX ||
        Math.abs(drag.offsetY) >= DRAG_SLOP_PX
      ) {
        gesture.isStartingDrag = false;
        shouldPreventDefault = Android.onDragStart(JSON.stringify(drag));
      }
    } else {
      shouldPreventDefault = Android.onDragMove(JSON.stringify(drag));
    }

    if (shouldPreventDefault) {
      preventDefault(event);
    }
  }

  function onEnd(event) {
    if (Android.onDragEnd(JSON.stringify(gesture.drag))) {
      preventDefault(event);
    } else if (gesture.inMagnifyRegion) {
      magnifyRegionTaps.touchEnded(event, gesture.tap);
    }
    gesture = undefined;
  }

  // In a magnify region, stopping the event would hide it from the book's own scripts.
  function preventDefault(event) {
    if (!gesture.inMagnifyRegion) {
      event.stopPropagation();
    }
    event.preventDefault();
  }
}
