import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  OVERFLOWING_TABLE_ATTRIBUTE,
  SMALLEST_TABLE_SCALE,
  fitTables,
  keepTablesFitted,
} from "../src/overflowingTables.mjs";

function style() {
  const properties = new Map();
  return {
    setProperty(name, value, priority = "") {
      if (value === "") {
        properties.delete(name);
      } else {
        properties.set(name, { value, priority });
      }
    },
    removeProperty(name) {
      properties.delete(name);
    },
    getPropertyValue(name) {
      return properties.get(name)?.value ?? "";
    },
    getPropertyPriority(name) {
      return properties.get(name)?.priority ?? "";
    },
  };
}

function element(fontSize) {
  const attributes = new Map();
  return {
    fontSize,
    style: style(),
    setAttribute(name, value) {
      attributes.set(name, value);
    },
    removeAttribute(name) {
      attributes.delete(name);
    },
    hasAttribute(name) {
      return attributes.has(name);
    },
    getAttribute(name) {
      return attributes.get(name) ?? null;
    },
  };
}

// A table is `fixed` px of padding and borders plus its whole words, set in cell text of its own 20px size; "wrap" lets the words break to fit.
function table(wordsWidth, container, { margin = 0, fixed = 24, rows = [], pages = rows.length > 0 ? 2 : 1, inner } = {}) {
  const text = element("20px");
  const self = element("16px");
  Object.assign(self, {
    parentElement: container,
    margin,
    text,
    rows,
    querySelectorAll(selector) {
      assert.equal(selector, "*");
      return inner ? [text, inner, inner.text] : [text];
    },
    getClientRects() {
      return Array.from({ length: pages }, () => ({}));
    },
  });
  return Object.defineProperty(self, "offsetWidth", {
    get() {
      if (self.getAttribute(OVERFLOWING_TABLE_ATTRIBUTE) === "wrap") {
        return Math.min(wordsWidth, container.clientWidth);
      }
      const scale = parseFloat(text.style.getPropertyValue("font-size") || "20px") / 20;
      return fixed + (wordsWidth - fixed) * scale;
    },
  });
}

function shrunk(table) {
  return table.text.style.getPropertyValue("font-size") !== "";
}

// A row the page edge sliced into `fragments` heights, in cells with `padding` px of padding, in columns `column` px tall.
function row(fragments, padding = 2, column = 763) {
  const cell = Object.assign(element("16px"), { paddingBottom: padding });
  return {
    cells: [cell],
    getClientRects() {
      return fragments.map((height, index) =>
        index === 0 ? { height, top: column - height, bottom: column } : { height, top: 0, bottom: height }
      );
    },
  };
}

function container(clientWidth, padding = 0) {
  return { clientWidth, padding };
}

function chapter(tables, innerHeight = 763) {
  const head = [];
  return {
    head: {
      appendChild(node) {
        head.push(node);
      },
    },
    styles: head,
    querySelectorAll(selector) {
      assert.equal(selector, "table");
      return tables;
    },
    getElementById(id) {
      return head.find((node) => node.id === id) ?? null;
    },
    createElement(tag) {
      return { tag, id: "", textContent: "" };
    },
    defaultView: {
      innerHeight,
      getComputedStyle(element) {
        const padding = `${element.padding ?? 0}px`;
        const margin = `${element.margin ?? 0}px`;
        return {
          fontSize: element.fontSize,
          paddingLeft: padding,
          paddingRight: padding,
          paddingBottom: `${element.paddingBottom ?? 0}px`,
          marginTop: `${element.marginTop ?? 0}px`,
          marginLeft: margin,
          marginRight: margin,
        };
      },
    },
  };
}

describe("fitTables", () => {
  it("shrinks the text of a table wider than its sidebar until its whole words fit", () => {
    // "Who Was Betsy Ross?" (9780698187399): "The Thirteen Colonies" needs 345px in a 274px sidebar on a phone.
    const colonies = table(345, container(296, 11));
    const document = chapter([colonies]);

    fitTables(document);

    const tableSize = parseFloat(colonies.style.getPropertyValue("font-size"));
    const textSize = parseFloat(colonies.text.style.getPropertyValue("font-size"));
    assert.equal(colonies.hasAttribute(OVERFLOWING_TABLE_ATTRIBUTE), false);
    assert.equal(colonies.text.style.getPropertyPriority("font-size"), "important");
    assert.ok(colonies.offsetWidth <= 274, `${colonies.offsetWidth}px`);
    assert.ok(colonies.offsetWidth > 270, `${colonies.offsetWidth}px`);
    assert.ok(textSize < 20 && textSize > 20 * SMALLEST_TABLE_SCALE, `${textSize}px`);
    assert.ok(Math.abs(textSize / tableSize - 20 / 16) < 1e-9, `${textSize}px in ${tableSize}px`);
  });

  it("breaks words only in a table still too wide at the smallest text", () => {
    const census = table(1000, container(296, 11));

    fitTables(chapter([census]));

    assert.equal(census.getAttribute(OVERFLOWING_TABLE_ATTRIBUTE), "wrap");
    assert.equal(census.text.style.getPropertyValue("font-size"), `${20 * SMALLEST_TABLE_SCALE}px`);
  });

  it("keeps whole words in a table that fits", () => {
    const fits = table(300, container(320, 10));

    fitTables(chapter([fits]));

    assert.equal(shrunk(fits), false);
  });

  it("counts the table's own side margins", () => {
    const indented = table(300, container(320), { margin: 15 });

    fitTables(chapter([indented]));

    assert.equal(shrunk(indented), true);
  });

  it("measures again at full size, so a larger page gets its text back", () => {
    const sidebar = container(296, 11);
    const colonies = table(345, sidebar);
    const document = chapter([colonies]);
    fitTables(document);

    sidebar.clientWidth = 600;
    fitTables(document);

    assert.equal(colonies.hasAttribute(OVERFLOWING_TABLE_ATTRIBUTE), false);
    assert.equal(colonies.style.getPropertyValue("font-size"), "");
    assert.equal(colonies.text.style.getPropertyValue("font-size"), "");
    assert.equal(document.styles.length, 1);
  });

  it("leaves the text of a table with a width of its own", () => {
    const wide = table(345, container(296, 11), { fixed: 345 });

    fitTables(chapter([wide]));

    assert.equal(shrunk(wide), false);
    assert.equal(wide.style.getPropertyValue("font-size"), "");
    assert.equal(wide.hasAttribute(OVERFLOWING_TABLE_ATTRIBUTE), false);
  });

  it("scales a table inside an overflowing table once, with its outer table", () => {
    const nested = table(345, container(200));
    const outer = table(345, container(296, 11), { inner: nested });

    fitTables(chapter([outer, nested]));

    assert.equal(nested.text.style.getPropertyValue("font-size"), outer.text.style.getPropertyValue("font-size"));
  });

  it("leaves a table in a container that has no width of its own", () => {
    const inline = table(345, container(0));

    fitTables(chapter([inline]));

    assert.equal(shrunk(inline), false);
  });

  it("adds no style to a chapter without tables", () => {
    const document = chapter([]);

    fitTables(document);

    assert.deepEqual(document.styles, []);
  });

  it("moves a row the page edge sliced onto the next page by growing the row before it", () => {
    // On a phone, "DELAWARE" came 28px from the bottom of the page and its second line straddled the edge.
    const carolina = row([69]);
    const delaware = row([28, 22]);
    const colonies = table(345, container(296, 11), { rows: [carolina, delaware, row([50])] });

    fitTables(chapter([colonies]));

    assert.equal(carolina.cells[0].style.getPropertyValue("padding-bottom"), "30px");
    assert.equal(carolina.cells[0].style.getPropertyPriority("padding-bottom"), "important");
    assert.equal(delaware.cells[0].style.getPropertyValue("padding-bottom"), "");
  });

  it("moves a sliced first row with the table's top margin", () => {
    const header = row([28, 22]);
    const colonies = table(200, container(296), { rows: [header] });

    fitTables(chapter([colonies]));

    assert.equal(colonies.style.getPropertyValue("margin-top"), "28px");
  });

  it("moves a sliced first row whole when the table's top margin collapses with the one above it", () => {
    const colonies = table(200, container(296), { rows: [], pages: 2 });
    const above = 16;
    // A collapsed margin moves the table by how far its own margin exceeds the paragraph's bottom margin.
    const header = row([28, 22]);
    header.getClientRects = () => {
      const left = 28 - Math.max(0, parseFloat(colonies.style.getPropertyValue("margin-top") || "0") - above);
      return left > 0
        ? [{ height: left, top: 763 - left, bottom: 763 }, { height: 22, top: 0, bottom: 22 }]
        : [{ height: 50, top: 0, bottom: 50 }];
    };
    colonies.rows.push(header);
    const document = chapter([colonies]);
    document.defaultView.getComputedStyle = ((computed) => (element) => {
      const style = computed(element);
      return element === colonies
        ? { ...style, marginTop: colonies.style.getPropertyValue("margin-top") || "0px" }
        : style;
    })(document.defaultView.getComputedStyle);

    fitTables(document);

    assert.equal(header.getClientRects().length, 1);
  });

  it("grows no cell that spans into the sliced row", () => {
    const carolina = row([69]);
    carolina.cells[0].rowSpan = 2;

    fitTables(chapter([table(200, container(296), { rows: [carolina, row([28, 22])] })]));

    assert.equal(carolina.cells[0].style.getPropertyValue("padding-bottom"), "");
  });

  it("leaves a row taller than a page where it is", () => {
    const before = row([69]);

    fitTables(chapter([table(200, container(296), { rows: [before, row([500, 400])] })]));

    assert.equal(before.cells[0].style.getPropertyValue("padding-bottom"), "");
  });

  it("leaves a row taller than the column's text area where it is", () => {
    const before = row([69], 2, 600);

    fitTables(chapter([table(200, container(296), { rows: [before, row([400, 300], 2, 600)] })]));

    assert.equal(before.cells[0].style.getPropertyValue("padding-bottom"), "");
  });

  it("measures no rows of a table on one page", () => {
    const before = row([69]);

    fitTables(chapter([table(200, container(296), { rows: [before, row([28, 22])], pages: 1 })]));

    assert.equal(before.cells[0].style.getPropertyValue("padding-bottom"), "");
  });

  it("gives a grown row its own padding back before measuring again", () => {
    const before = row([69]);
    before.cells[0].style.setProperty("padding-bottom", "4px");
    const maryland = row([28, 22]);
    const document = chapter([table(200, container(296), { rows: [before, maryland] })]);
    fitTables(document);

    maryland.getClientRects = () => [{ height: 50 }];
    fitTables(document);

    assert.equal(before.cells[0].style.getPropertyValue("padding-bottom"), "4px");
    assert.equal(before.cells[0].style.getPropertyPriority("padding-bottom"), "");
  });

  it("keeps the page it was on when full-size text shortened the chapter", () => {
    const scroller = { scrollLeft: 1440, scrollTop: 0 };
    const colonies = table(345, container(296, 11));
    const unwrap = colonies.removeAttribute;
    colonies.removeAttribute = (name) => {
      unwrap(name);
      scroller.scrollLeft = 1080;
    };
    const document = chapter([colonies]);
    document.scrollingElement = scroller;

    fitTables(document);

    assert.equal(scroller.scrollLeft, 1440);
  });
});

describe("keepTablesFitted", () => {
  function reader(tables = null) {
    const sidebar = container(600, 11);
    const colonies = table(345, sidebar);
    const document = chapter(tables ?? [colonies]);
    const layouts = [];
    document.documentElement = {};
    const listeners = {};
    const observers = [];
    const frames = [];
    const window = {
      MutationObserver: class {
        constructor(callback) {
          this.callback = callback;
        }
        observe(target, options) {
          observers.push({ target, options, callback: this.callback });
        }
      },
      addEventListener(type, listener) {
        listeners[type] = listener;
      },
    };
    keepTablesFitted(
      window,
      document,
      () => layouts.push("decorations"),
      (frame) => frames.push(frame)
    );
    const nextFrame = () => frames.splice(0).forEach((frame) => frame());
    return {
      sidebar,
      colonies,
      document,
      listeners,
      observers,
      frames,
      layouts,
      nextFrame,
    };
  }

  it("fits at once, then again after a larger font narrows the column", () => {
    const { sidebar, colonies, document, observers, nextFrame } = reader();
    assert.equal(shrunk(colonies), false);

    sidebar.clientWidth = 296;
    observers[0].callback();
    nextFrame();

    assert.equal(observers[0].target, document.documentElement);
    assert.deepEqual(observers[0].options.attributeFilter, ["style"]);
    assert.equal(shrunk(colonies), true);
  });

  it("lays decorations out again after a refit moves the table's text", () => {
    const { sidebar, observers, layouts, nextFrame } = reader();

    sidebar.clientWidth = 296;
    observers[0].callback();
    nextFrame();

    assert.deepEqual(layouts, ["decorations"]);
  });

  it("leaves decorations alone when a refit changes nothing", () => {
    const { sidebar, listeners, observers, layouts, nextFrame } = reader();
    sidebar.clientWidth = 296;
    observers[0].callback();
    nextFrame();

    listeners.resize();
    nextFrame();

    assert.deepEqual(layouts, ["decorations"]);
  });

  it("leaves decorations alone in a chapter without tables", () => {
    const { listeners, layouts, nextFrame } = reader([]);

    listeners.resize();
    nextFrame();

    assert.deepEqual(layouts, []);
  });

  it("measures once per frame however many changes arrive", () => {
    const { listeners, observers, frames } = reader();

    listeners.resize();
    listeners.load();
    observers[0].callback();

    assert.equal(frames.length, 1);
  });
});
