export const OVERFLOWING_TABLE_ATTRIBUTE = "data-readium-overflowing-table";

const STYLE_ID = "readium-overflowing-tables";

// A table whose longest words are wider than its column spilled onto the next page, so reading aloud turned the page mid-row (RR-7683). Only such a table may break inside a word: one that fits keeps whole words.
export function wrapOverflowingTables(document) {
  var tables = document.querySelectorAll("table");
  if (tables.length === 0) {
    return;
  }
  addWrapRule(document);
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
