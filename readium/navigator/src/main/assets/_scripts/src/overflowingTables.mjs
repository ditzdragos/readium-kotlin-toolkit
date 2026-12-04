import { oncePerFrame } from "./layoutBatching.mjs";

export const OVERFLOWING_TABLE_ATTRIBUTE = "data-readium-overflowing-table";
export const SMALLEST_TABLE_SCALE = 0.6;

const STYLE_ID = "readium-overflowing-tables";
const WRAP = "wrap";
const FIT_ATTEMPTS = 4;
const overridden = new Map();

// Reading aloud only pages forward, so a table must read top to bottom across pages (RR-7683): one wider than its column gets smaller text until its whole words fit (words break only past the smallest size), and a row the page edge slices starts on the next page.
export function fitTables(document) {
  var tables = document.querySelectorAll("table");
  if (tables.length === 0) {
    return false;
  }
  addFitRules(document);
  var scroller = document.scrollingElement;
  var scrollLeft = scroller ? scroller.scrollLeft : 0;
  var scrollTop = scroller ? scroller.scrollTop : 0;
  var before = fitState(tables);
  restoreOverrides();
  for (var i = 0; i < tables.length; i++) {
    tables[i].removeAttribute(OVERFLOWING_TABLE_ATTRIBUTE);
  }
  var overflowing = [];
  for (var j = 0; j < tables.length; j++) {
    var available = availableWidth(document, tables[j]);
    if (overflows(tables[j], available)) {
      overflowing.push({ table: tables[j], available: available });
    }
  }
  for (var k = 0; k < overflowing.length; k++) {
    shrinkToFit(document, overflowing[k].table, overflowing[k].available);
  }
  for (var m = 0; m < tables.length; m++) {
    keepRowsWhole(document, tables[m]);
  }
  // Measured at full size, the chapter may lose its last page and clamp the scroll position.
  if (scroller) {
    scroller.scrollLeft = scrollLeft;
    scroller.scrollTop = scrollTop;
  }
  return !sameState(before, fitState(tables));
}

function fitState(tables) {
  var state = [];
  overridden.forEach(function (originals, element) {
    originals.forEach(function (original, property) {
      state.push(element, property, element.style.getPropertyValue(property));
    });
  });
  for (var i = 0; i < tables.length; i++) {
    state.push(tables[i], OVERFLOWING_TABLE_ATTRIBUTE, tables[i].getAttribute(OVERFLOWING_TABLE_ATTRIBUTE));
  }
  return state;
}

function sameState(before, after) {
  return (
    before.length === after.length &&
    before.every(function (value, index) {
      return value === after[index];
    })
  );
}

// Font size and spacing settings land in the root's style attribute, and a late font changes word widths. A refit that changes the table moves text within the same pages, which no resize reports, so decorations drawn over it are laid out again.
export function keepTablesFitted(window, document, layoutDecorations, requestFrame) {
  var fit = oncePerFrame(function () {
    if (fitTables(document)) {
      layoutDecorations();
    }
  }, requestFrame);
  fitTables(document);
  new window.MutationObserver(fit).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["style"],
  });
  window.addEventListener("load", fit);
  window.addEventListener("resize", fit);
  if (document.fonts) {
    document.fonts.ready.then(fit);
  }
}

// Cell text often has its own size, which a Readium setting pins with !important, so every element scales from its own size inline. Padding and borders don't shrink with the text, so one guess falls short; each retry closes most of the gap.
function shrinkToFit(document, table, available) {
  // A table inside a table already scaled with it.
  if (overridden.has(table)) {
    return;
  }
  var view = document.defaultView;
  var elements = elementsOf(table);
  var fontSizes = elements.map(function (element) {
    return parseFloat(view.getComputedStyle(element).fontSize);
  });
  var fullWidth = table.offsetWidth;
  var scale = 1;
  for (var attempt = 0; attempt < FIT_ATTEMPTS; attempt++) {
    scale = Math.max(SMALLEST_TABLE_SCALE, (scale * (available - 1)) / table.offsetWidth);
    scaleText(elements, fontSizes, scale);
    // A table with a width of its own doesn't narrow with its text.
    if (attempt === 0 && table.offsetWidth >= fullWidth - 0.5) {
      restore(elements, "font-size");
      return;
    }
    if (!overflows(table, available) || scale === SMALLEST_TABLE_SCALE) {
      break;
    }
  }
  if (overflows(table, available) && scale > SMALLEST_TABLE_SCALE) {
    scaleText(elements, fontSizes, SMALLEST_TABLE_SCALE);
  }
  if (overflows(table, available)) {
    table.setAttribute(OVERFLOWING_TABLE_ATTRIBUTE, WRAP);
  }
}

function scaleText(elements, fontSizes, scale) {
  elements.forEach(function (element, index) {
    override(element, "font-size", fontSizes[index] * scale + "px");
  });
}

// Older WebViews (Chrome 113) slice a row at the column edge instead of moving it, then paint the rest of the row a slice below where its text reports itself, so read-aloud marks miss the words. Growing the row before it by the slice moves the whole row to the next column.
function keepRowsWhole(document, table) {
  var view = document.defaultView;
  if (table.getClientRects().length < 2) {
    return;
  }
  var rows = table.rows || [];
  for (var i = 0; i < rows.length; i++) {
    var fragments = rows[i].getClientRects();
    if (!sliced(fragments)) {
      continue;
    }
    var slice = fragments[0].height;
    if (i === 0) {
      pushDown(view, table, rows[0]);
      continue;
    }
    var cells = rows[i - 1].cells;
    for (var j = 0; j < cells.length; j++) {
      if (!(cells[j].rowSpan > 1)) {
        grow(view, cells[j], "padding-bottom", "paddingBottom", slice);
      }
    }
  }
}

// The rest of a sliced row starts at the top of the next column, so the two fragments span a column's height.
function sliced(fragments) {
  return (
    fragments.length === 2 &&
    fragments[0].height + fragments[1].height <= fragments[0].bottom - fragments[1].top
  );
}

// The table's top margin collapses with the margin above it, so one grow can move it less than the slice.
function pushDown(view, table, row) {
  for (var attempt = 0; attempt < 2; attempt++) {
    var fragments = row.getClientRects();
    if (!sliced(fragments)) {
      return;
    }
    grow(view, table, "margin-top", "marginTop", fragments[0].height);
  }
}

function grow(view, element, property, computedName, by) {
  var current = parseFloat(view.getComputedStyle(element)[computedName]) || 0;
  override(element, property, current + by + "px");
}

function override(element, property, value) {
  var originals = overridden.get(element);
  if (!originals) {
    originals = new Map();
    overridden.set(element, originals);
  }
  if (!originals.has(property)) {
    originals.set(property, {
      value: element.style.getPropertyValue(property),
      priority: element.style.getPropertyPriority(property),
    });
  }
  element.style.setProperty(property, value, "important");
}

function restore(elements, property) {
  elements.forEach(function (element) {
    var originals = overridden.get(element);
    var original = originals && originals.get(property);
    if (!original) {
      return;
    }
    element.style.setProperty(property, original.value, original.priority);
    originals.delete(property);
    if (originals.size === 0) {
      overridden.delete(element);
    }
  });
}

function restoreOverrides() {
  overridden.forEach(function (originals, element) {
    originals.forEach(function (original, property) {
      element.style.setProperty(property, original.value, original.priority);
    });
  });
  overridden.clear();
}

function elementsOf(table) {
  return [table].concat(Array.from(table.querySelectorAll("*")));
}

function addFitRules(document) {
  if (document.getElementById(STYLE_ID)) {
    return;
  }
  var style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = `table[${OVERFLOWING_TABLE_ATTRIBUTE}="${WRAP}"], table[${OVERFLOWING_TABLE_ATTRIBUTE}="${WRAP}"] * { overflow-wrap: anywhere; }`;
  document.head.appendChild(style);
}

function overflows(table, available) {
  return available > 0 && table.offsetWidth > available + 0.5;
}

function availableWidth(document, table) {
  var container = table.parentElement;
  if (!container) {
    return 0;
  }
  var view = document.defaultView;
  var box = view.getComputedStyle(container);
  var margins = view.getComputedStyle(table);
  return (
    container.clientWidth -
    parseFloat(box.paddingLeft) -
    parseFloat(box.paddingRight) -
    parseFloat(margins.marginLeft) -
    parseFloat(margins.marginRight)
  );
}
