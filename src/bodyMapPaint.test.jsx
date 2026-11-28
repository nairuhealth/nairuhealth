import assert from "node:assert/strict";
import test from "node:test";
import { createRoot } from "react-dom/client";
import { act } from "react";
import { JSDOM } from "jsdom";
import { BodySystemMap } from "./App.jsx";
import { SYSTEM_DEFS, VISIBLE_MARKER_RADIUS, closestOnSegment, connectorSegment } from "./bodyMapHit.js";

const CROSSING = { x: 176.8, y: 43.8 };

function installDom() {
  const dom = new JSDOM("<!doctype html><html><body><div id=\"root\"></div></body></html>");
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.HTMLElement = dom.window.HTMLElement;
  globalThis.SVGElement = dom.window.SVGElement;
  globalThis.Node = dom.window.Node;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  return dom;
}

function coversCrossing(element) {
  const tag = element.tagName.toLowerCase();
  if (tag === "circle") {
    const distance = Math.hypot(
      CROSSING.x - Number(element.getAttribute("cx")),
      CROSSING.y - Number(element.getAttribute("cy")),
    );
    return distance <= Number(element.getAttribute("r"));
  }
  if (tag === "line") {
    const segment = {
      x1: Number(element.getAttribute("x1")),
      y1: Number(element.getAttribute("y1")),
      x2: Number(element.getAttribute("x2")),
      y2: Number(element.getAttribute("y2")),
    };
    const width = Number(element.getAttribute("stroke-width"));
    return closestOnSegment(CROSSING, segment).dist <= width / 2;
  }
  return false;
}

function useSvgCoordinates(svg) {
  svg.createSVGPoint = () => ({
    x: 0,
    y: 0,
    matrixTransform() {
      return { x: this.x, y: this.y };
    },
  });
  svg.getScreenCTM = () => ({ inverse() { return {}; } });
}

test("the rendered Hearing dot is painted after the Mind line and the crossing opens Hearing", async () => {
  const dom = installDom();
  const rootElement = document.getElementById("root");
  const opened = [];
  const root = createRoot(rootElement);
  await act(async () => {
    root.render(
      <BodySystemMap
        memberId="appa"
        onSystemClick={(key) => opened.push(key)}
      />,
    );
  });

  const svg = rootElement.querySelector("svg");
  const hearing = SYSTEM_DEFS.find((system) => system.key === "hearing");
  const mind = SYSTEM_DEFS.find((system) => system.key === "mental");
  const mindSegment = connectorSegment(mind);
  const mindLine = [...svg.querySelectorAll("line")].find((line) => (
    line.getAttribute("stroke") !== "transparent"
    && Number(line.getAttribute("x1")) === mindSegment.x1
    && Number(line.getAttribute("y1")) === mindSegment.y1
  ));
  const hearingDot = [...svg.querySelectorAll("circle")].find((circle) => (
    Number(circle.getAttribute("cx")) === hearing.ax
    && Number(circle.getAttribute("cy")) === hearing.ay
    && Number(circle.getAttribute("r")) === VISIBLE_MARKER_RADIUS
  ));
  assert.ok(mindLine, "expected the visible Mind connector");
  assert.ok(hearingDot, "expected the visible Hearing dot");
  assert.ok(
    mindLine.compareDocumentPosition(hearingDot) & Node.DOCUMENT_POSITION_FOLLOWING,
    "the Hearing dot is painted after the Mind connector",
  );

  useSvgCoordinates(svg);
  const top = [...svg.querySelectorAll("line, circle")].filter(coversCrossing).at(-1);
  assert.equal(top.tagName.toLowerCase(), "circle");
  assert.equal(Number(top.getAttribute("cx")), hearing.ax);
  assert.equal(Number(top.getAttribute("cy")), hearing.ay);
  await act(async () => {
    top.dispatchEvent(new window.MouseEvent("click", {
      bubbles: true,
      cancelable: true,
      clientX: CROSSING.x,
      clientY: CROSSING.y,
    }));
  });
  assert.deepEqual(opened, ["hearing"]);

  await act(async () => {
    root.unmount();
  });
  dom.window.close();
});
