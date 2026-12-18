import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  isSpacingCandidate,
  spansNeedingSpacing,
  processSpansForTextSpacing,
} from "../src/spanTextSpacing.mjs";

function container(element) {
  element.childNodes = [];
  element.insertBefore = (node, reference) => {
    const at = element.childNodes.indexOf(reference);
    element.childNodes.splice(at, 0, node);
  };
  return element;
}

function span(style = {}, parent = null, text = "") {
  const element = {
    tagName: "SPAN",
    style,
    parentElement: parent,
    textContent: text,
  };
  if (parent) {
    parent.childNodes.push(element);
  }
  return element;
}

function run(style, parent, children) {
  const element = container({ tagName: "span", style, parentElement: parent });
  parent.childNodes.push(element);
  children(element);
  element.textContent = textContentOf(element);
  return element;
}

function rendered(element, computed) {
  element.ownerDocument = {
    defaultView: {
      getComputedStyle: () => ({
        display: "inline",
        position: "static",
        cssFloat: "none",
        ...computed,
      }),
    },
  };
  return element;
}

function boxed(element, { left, top, width, height }) {
  element.getBoundingClientRect = () => ({
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
  });
  return element;
}

function absolute(text, root, rect) {
  return boxed(rendered(span({}, root, text), { display: "block", position: "absolute" }), rect);
}

function textNode(value, parent = null) {
  const node = { nodeType: 3, nodeValue: value, parentElement: parent };
  if (parent) {
    parent.childNodes.push(node);
  }
  return node;
}

function parent() {
  return container({ tagName: "P" });
}

function spansIn(root) {
  return (root.childNodes || []).flatMap((n) =>
    n.tagName && n.tagName.toLowerCase() === "span"
      ? [n, ...spansIn(n)]
      : spansIn(n)
  );
}

function documentOf(root) {
  return {
    querySelectorAll: () => spansIn(root),
    createTextNode: (value) => ({ nodeType: 3, nodeValue: value }),
  };
}

function textContentOf(root) {
  return (root.childNodes || [])
    .map((n) => {
      if (n.nodeType === 3) {
        return n.nodeValue;
      }
      return n.childNodes ? textContentOf(n) : n.textContent;
    })
    .join("");
}

describe("isSpacingCandidate", () => {
  it("accepts a span the page places itself", () => {
    assert.equal(
      isSpacingCandidate(span({ left: "12px", bottom: "40px" })),
      true
    );
    assert.equal(isSpacingCandidate(span({ bottom: "40px" })), true);
  });

  it("accepts an unplaced span that still carries text", () => {
    assert.equal(isSpacingCandidate(span({}, null, "word")), true);
  });

  it("rejects an empty span that only nudges kerning", () => {
    assert.equal(isSpacingCandidate(span({ marginLeft: "-4px" })), false);
    assert.equal(isSpacingCandidate(span({})), false);
  });

  it("rejects a span carrying text inside a placed run", () => {
    const root = parent();
    let kerned;
    run({ left: "7355px", bottom: "20110px" }, root, (line) => {
      textNode("ke", line);
      kerned = span({ marginLeft: "5.3px" }, line, "ep");
    });

    assert.equal(isSpacingCandidate(kerned), false);
  });

  it("rejects a span nested deeper inside a placed run", () => {
    const root = parent();
    let gap;
    run({ left: "7355px", bottom: "20110px" }, root, (line) => {
      run({ marginLeft: "5.3px" }, line, (kerned) => {
        gap = span({ wordSpacing: "0px" }, kerned, " ");
      });
    });

    assert.equal(isSpacingCandidate(gap), false);
  });
});

describe("spansNeedingSpacing", () => {
  it("separates two placed spans that start a new line", () => {
    const root = parent();
    span({ left: "100px", bottom: "80px" }, root);
    const next = span({ left: "100px", bottom: "40px" }, root);

    assert.deepEqual(spansNeedingSpacing([root.childNodes[0], next]), [next]);
  });

  it("leaves two placed spans that continue the same line alone", () => {
    const root = parent();
    const first = span({ left: "100px", bottom: "80px" }, root);
    const second = span({ left: "220px", bottom: "80px" }, root);

    assert.deepEqual(spansNeedingSpacing([first, second]), []);
  });

  it("never separates spans that carry no coordinate", () => {
    const root = parent();
    const spans = [
      span({ marginLeft: "-4px" }, root),
      span({ marginLeft: "-3px" }, root),
      span({ marginLeft: "-7px" }, root),
    ];

    assert.deepEqual(spansNeedingSpacing(spans), []);
  });

  it("pairs placed spans across a kerning span between them", () => {
    const root = parent();
    const first = span({ left: "100px", bottom: "80px" }, root);
    span({ marginLeft: "-4px" }, root);
    const third = span({ left: "100px", bottom: "40px" }, root);

    assert.deepEqual(spansNeedingSpacing(root.childNodes), [third]);
  });

  it("still separates unplaced spans that carry text outside a placed run", () => {
    const root = parent();
    span({}, root, "African");
    const next = span({}, root, "elephant");

    assert.deepEqual(spansNeedingSpacing(root.childNodes), [next]);
  });

  it("still separates placed runs that hold kerned spans", () => {
    const root = parent();
    run({ left: "100px", bottom: "80px" }, root, (line) => {
      textNode("ke", line);
      span({ marginLeft: "5.3px" }, line, "ep");
    });
    const next = run({ left: "100px", bottom: "40px" }, root, (line) => {
      textNode("cool", line);
    });

    assert.deepEqual(spansNeedingSpacing(spansIn(root)), [next]);
  });
});

describe("spansNeedingSpacing between placed lines", () => {
  // The shape "Casper and Daisy's Big Day at the Park" (9780744057850) ships on page012 (RR-6413).
  it("separates a line high on a page that starts at another left", () => {
    const root = parent();
    rendered(
      span({ left: "4224.28px", bottom: "39058.3px" }, root, "the place"),
      {
        fontSize: "1344px",
      }
    );
    const next = rendered(
      span({ left: "4455.44px", bottom: "36946.9px" }, root, "until Casper"),
      { fontSize: "1344px" }
    );

    assert.deepEqual(spansNeedingSpacing(root.childNodes), [next]);
  });

  it("keeps a larger word joined to the punctuation on its baseline", () => {
    const root = parent();
    rendered(span({ left: "24633px", bottom: "36883.9px" }, root, "face"), {
      fontSize: "1728px",
    });
    rendered(span({ left: "28349.9px", bottom: "36946.3px" }, root, "!"), {
      fontSize: "1344px",
    });

    assert.deepEqual(spansNeedingSpacing(root.childNodes), []);
  });

  it("keeps a larger word joined to its punctuation low on a page", () => {
    const root = parent();
    rendered(span({ left: "26795.8px", bottom: "448.8px" }, root, "speed"), {
      fontSize: "1728px",
    });
    rendered(span({ left: "36152.8px", bottom: "537.12px" }, root, "."), {
      fontSize: "1344px",
    });

    assert.deepEqual(spansNeedingSpacing(root.childNodes), []);
  });

  // The shapes below ship on page007, where each letter of a curved line is its own span.
  it("keeps the letters of a steeply curved word joined", () => {
    const root = parent();
    rendered(span({ left: "37136.5px", bottom: "32155.5px" }, root, "e"), {
      fontSize: "1728px",
    });
    rendered(span({ left: "37834.3px", bottom: "31519.7px" }, root, "p"), {
      fontSize: "1728px",
    });
    rendered(span({ left: "38588.9px", bottom: "30704.6px" }, root, "."), {
      fontSize: "1344px",
    });

    assert.deepEqual(spansNeedingSpacing(root.childNodes), []);
  });

  it("separates a curved line that wraps back to the left", () => {
    const root = parent();
    rendered(span({ left: "37233.9px", bottom: "35163.4px" }, root, "s"), {
      fontSize: "1728px",
    });
    const next = rendered(
      span({ left: "26480.8px", bottom: "34871.1px" }, root, "a"),
      { fontSize: "1344px" }
    );

    assert.deepEqual(spansNeedingSpacing(root.childNodes), [next]);
  });

  it("keeps a placed drop cap joined to the rest of its word", () => {
    const root = parent();
    rendered(span({ left: "4224px", bottom: "33586px" }, root, "O"), {
      fontSize: "4800px",
    });
    rendered(span({ left: "7300px", bottom: "36946px" }, root, "nce upon"), {
      fontSize: "1344px",
    });

    assert.deepEqual(spansNeedingSpacing(root.childNodes), []);
  });

  it("falls back to the baseline ratio for lines placed in points", () => {
    const root = parent();
    rendered(span({ left: "40pt", bottom: "100pt" }, root, "the place"), {
      fontSize: "16px",
    });
    const next = rendered(
      span({ left: "52pt", bottom: "85.6pt" }, root, "until Casper"),
      { fontSize: "16px" }
    );

    assert.deepEqual(spansNeedingSpacing(root.childNodes), [next]);
  });

  it("falls back to the baseline ratio when the font size is unknown", () => {
    const root = parent();
    span({ left: "24633px", bottom: "36883.9px" }, root, "face");
    span({ left: "28349.9px", bottom: "36946.3px" }, root, "!");

    assert.deepEqual(spansNeedingSpacing(root.childNodes), []);
  });
});

describe("spansNeedingSpacing between unplaced spans", () => {
  it("keeps a floated drop cap joined to the rest of its word", () => {
    // The shape "Escargot" (9781466896970) ships on its first story page.
    const root = parent();
    rendered(span({}, root, "B"), { display: "block", cssFloat: "left" });
    rendered(span({}, root, "onjour!"));

    assert.deepEqual(spansNeedingSpacing(root.childNodes), []);
  });

  it("keeps two spans in the same line flow joined", () => {
    const root = parent();
    rendered(span({}, root, "sun"));
    rendered(span({}, root, "flower"));

    assert.deepEqual(spansNeedingSpacing(root.childNodes), []);
  });

  it("separates spans a stylesheet positions on their own", () => {
    const root = parent();
    rendered(span({}, root, "African"), { position: "absolute" });
    const next = rendered(span({}, root, "elephant"), {
      position: "absolute",
    });

    assert.deepEqual(spansNeedingSpacing(root.childNodes), [next]);
  });

  it("keeps a drop cap a stylesheet positions beside its word joined to it", () => {
    // The shape "Georgie's Best Bad Day" (9781250162557) ships on page_07 (RR-10111).
    const root = parent();
    absolute("O", root, { left: 264, top: 647, width: 37, height: 55 });
    absolute("n Saturday, Georgie woke up ", root, { left: 305, top: 653, width: 210, height: 16 });
    const nextLine = absolute("on the wrong side of the bed.", root, { left: 305, top: 676, width: 212, height: 16 });

    assert.deepEqual(spansNeedingSpacing(root.childNodes), [nextLine]);
  });

  it("separates a large letter from a span that starts below it", () => {
    const root = parent();
    absolute("A", root, { left: 264, top: 647, width: 37, height: 55 });
    const next = absolute("pples and pears", root, { left: 264, top: 710, width: 210, height: 16 });

    assert.deepEqual(spansNeedingSpacing(root.childNodes), [next]);
  });

  it("separates a large word from the text beside it", () => {
    const root = parent();
    absolute("Wow", root, { left: 264, top: 647, width: 120, height: 55 });
    const next = absolute("said Georgie", root, { left: 390, top: 653, width: 110, height: 16 });

    assert.deepEqual(spansNeedingSpacing(root.childNodes), [next]);
  });

  it("separates a same-size letter from the text beside it", () => {
    const root = parent();
    absolute("I", root, { left: 264, top: 653, width: 5, height: 16 });
    const next = absolute("ran home", root, { left: 273, top: 653, width: 60, height: 16 });

    assert.deepEqual(spansNeedingSpacing(root.childNodes), [next]);
  });

  it("separates a span laid out as its own block", () => {
    const root = parent();
    rendered(span({}, root, "African"), { display: "block" });
    const next = rendered(span({}, root, "elephant"));

    assert.deepEqual(spansNeedingSpacing(root.childNodes), [next]);
  });

  it("joins a floated cap to an inline block holding the rest of its word", () => {
    const root = parent();
    rendered(span({}, root, "V"), { display: "block", cssFloat: "left" });
    rendered(span({}, root, "ernestra"), { display: "inline-block" });

    assert.deepEqual(spansNeedingSpacing(root.childNodes), []);
  });

  it("separates two inline blocks", () => {
    const root = parent();
    rendered(span({}, root, "African"), { display: "inline-block" });
    const next = rendered(span({}, root, "elephant"), {
      display: "inline-block",
    });

    assert.deepEqual(spansNeedingSpacing(root.childNodes), [next]);
  });
});

describe("processSpansForTextSpacing", () => {
  it("extracts a drop-cap word as one word", () => {
    const root = parent();
    rendered(span({}, root, "B"), { display: "block", cssFloat: "left" });
    rendered(span({}, root, "onjour!"));
    textNode(" I see you are staring at me!", root);

    processSpansForTextSpacing(documentOf(root));

    assert.equal(textContentOf(root), "Bonjour! I see you are staring at me!");
  });

  it("extracts a drop-cap word whose rest is an inline block as one word", () => {
    // The shape "Star Wars: The High Republic: Out of the Shadows" (9781368063203) ships on chapter one (RR-8795).
    const root = parent();
    rendered(span({}, root, "V"), { display: "block", cssFloat: "left" });
    rendered(span({}, root, "ernestra Rwoh"), { display: "inline-block" });
    textNode(" closed her eyes", root);

    processSpansForTextSpacing(documentOf(root));

    assert.equal(textContentOf(root), "Vernestra Rwoh closed her eyes");
  });

  it("extracts a positioned drop-cap word as one word", () => {
    // The shape "Georgie's Best Bad Day" (9781250162557) ships on page_07 (RR-10111).
    const root = parent();
    absolute("O", root, { left: 264, top: 647, width: 37, height: 55 });
    absolute("n Saturday, Georgie woke up ", root, { left: 305, top: 653, width: 210, height: 16 });
    absolute("on the wrong side of the bed.", root, { left: 305, top: 676, width: 212, height: 16 });

    processSpansForTextSpacing(documentOf(root));

    assert.equal(
      textContentOf(root).replace(/\s+/g, " "),
      "On Saturday, Georgie woke up on the wrong side of the bed."
    );
  });

  it("extracts the last word of a line high on a page apart from the next line", () => {
    // The shape "Casper and Daisy's Big Day at the Park" (9780744057850) ships on page012 (RR-6413).
    const root = parent();
    const line = (left, bottom, fontSize, text) =>
      rendered(span({ left, bottom }, root, text), { fontSize });
    line(
      "4224.28px",
      "39058.3px",
      "1344px",
      "In the park they ran all over the place"
    );
    line(
      "4455.44px",
      "36946.9px",
      "1344px",
      "until Casper landed flat on his "
    );
    line("24633px", "36883.9px", "1728px", "face");
    line("28349.9px", "36946.3px", "1344px", "!");

    processSpansForTextSpacing(documentOf(root));

    assert.equal(
      textContentOf(root),
      "In the park they ran all over the place until Casper landed flat on his face!"
    );
  });

  it("keeps a word the publisher split around a kerning span whole", () => {
    // The shape "When I Grow Up" (9781338291162) ships on its second page.
    const root = parent();
    textNode("She has a ba", root);
    span({ marginLeft: "-4px" }, root);
    textNode("sket ", root);
    span({ marginLeft: "-3px" }, root);
    textNode("full of fun ha", root);
    span({ marginLeft: "-7px" }, root);
    textNode("ts for them to", root);

    processSpansForTextSpacing(documentOf(root));

    assert.equal(
      textContentOf(root),
      "She has a basket full of fun hats for them to"
    );
  });

  it("keeps words the publisher kerned with spans that carry text whole", () => {
    // The shape "E is for Elephant" (9780744043068) ships on page004.
    const root = parent();
    run({ left: "7355.2px", bottom: "20110.7px" }, root, (line) => {
      textNode("Elephants", line);
      span({ wordSpacing: "0px" }, line, " ");
      textNode("ke", line);
      run({ marginLeft: "5.3px" }, line, (kerned) => {
        textNode("ep", kerned);
        span({ wordSpacing: "0px" }, kerned, " ");
        textNode("cool", kerned);
        span({ wordSpacing: "0px" }, kerned, " ");
        textNode("by ", kerned);
        span({ wordSpacing: "0px" }, kerned, " ");
      });
    });
    run({ left: "9096.64px", bottom: "17806.7px" }, root, (line) => {
      textNode("f", line);
      span({ marginLeft: "57.6px" }, line, "l");
      span({ marginLeft: "-19.2px" }, line, "apping their ears.");
    });

    processSpansForTextSpacing(documentOf(root));

    assert.equal(
      textContentOf(root).replace(/\s+/g, " "),
      "Elephants keep cool by flapping their ears."
    );
  });
});
