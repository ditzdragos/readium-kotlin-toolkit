import { oncePerFrame } from "./layoutBatching.mjs";

export const OVERFLOWING_TABLE_ATTRIBUTE = "data-readium-overflowing-table";

const STYLE_ID = "readium-overflowing-tables";

// A table whose longest words are wider than its column spilled onto the next page, so reading aloud turned the page mid-row (RR-7683). Only such a table may break inside a word: one that fits keeps whole words.
export function wrapOverflowingTables(document) {
  var tables = document.querySelectorAll("table");
  if (tables.length === 0) {
    return;
  }
  addWrapRule(document);
  var scroller = document.scrollingElement;
  var scrollLeft = scroller ? scroller.scrollLeft : 0;
  var scrollTop = scroller ? scroller.scrollTop : 0;
  for (var i = 0; i < tables.length; i++) {
    tables[i].removeAttribute(OVERFLOWING_TABLE_ATTRIBUTE);
  }
  var overflowing = [];
  for (var j = 0; j < tables.length; j++) {
    if (overflowsItsContainer(document, tables[j])) {
      overflowing.push(tables[j]);
    }
  }
  for (var k = 0; k < overflowing.length; k++) {
    overflowing[k].setAttribute(OVERFLOWING_TABLE_ATTRIBUTE, "");
  }
  // Measured unwrapped, the chapter may lose its last page and clamp the scroll position.
  if (scroller) {
    scroller.scrollLeft = scrollLeft;
    scroller.scrollTop = scrollTop;
  }
}

// Font size and spacing settings land in the root's style attribute, and a late font changes word widths.
export function keepOverflowingTablesWrapped(window, document, requestFrame) {
  var wrap = oncePerFrame(function () {
    wrapOverflowingTables(document);
  }, requestFrame);
  wrapOverflowingTables(document);
  new window.MutationObserver(wrap).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["style"],
  });
  window.addEventListener("load", wrap);
  window.addEventListener("resize", wrap);
  if (document.fonts) {
    document.fonts.ready.then(wrap);
  }
}

function addWrapRule(document) {
  if (document.getElementById(STYLE_ID)) {
    return;
  }
  var style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = `table[${OVERFLOWING_TABLE_ATTRIBUTE}], table[${OVERFLOWING_TABLE_ATTRIBUTE}] * { overflow-wrap: anywhere; }`;
  document.head.appendChild(style);
}

function overflowsItsContainer(document, table) {
  var container = table.parentElement;
  if (!container) {
    return false;
  }
  var view = document.defaultView;
  var box = view.getComputedStyle(container);
  var margins = view.getComputedStyle(table);
  var available =
    container.clientWidth -
    parseFloat(box.paddingLeft) -
    parseFloat(box.paddingRight) -
    parseFloat(margins.marginLeft) -
    parseFloat(margins.marginRight);
  return available > 0 && table.offsetWidth > available + 0.5;
}
