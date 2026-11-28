import assert from "node:assert/strict";
import test from "node:test";
import { createRoot } from "react-dom/client";
import { act } from "react-dom/test-utils";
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

test("a map narrower than 400 pixels keeps diagram hits and the list opens Vision", async () => {
  const dom = installDom();
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    right: 326,
    bottom: 277,
    width: 326,
    height: 277,
    toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe() { this.callback(); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  const rootElement = document.getElementById("root");
  const opened = [];
  const root = createRoot(rootElement);
  await act(async () => {
    root.render(
      <BodySystemMap
        memberId="appa"
        onSystemClick={(key, opener) => opened.push({ key, opener })}
      />,
    );
  });

  const svg = rootElement.querySelector("svg");
  const hearing = SYSTEM_DEFS.find((system) => system.key === "hearing");
  const hitLines = [...svg.querySelectorAll("line")].filter((line) => line.getAttribute("stroke") === "transparent");
  const marker = [...svg.querySelectorAll("circle")].find((circle) => (
    circle.getAttribute("fill") === "transparent"
    && Number(circle.getAttribute("cx")) === hearing.ax
    && Number(circle.getAttribute("cy")) === hearing.ay
  ));
  const listButtons = [...rootElement.querySelectorAll("button.body-system-label")].filter((button) => !svg.contains(button));
  assert.ok(hitLines.length > 0, "the diagram keeps its pointer targets");
  assert.equal(svg.querySelectorAll("button").length, 0);
  assert.ok(marker, "expected the Hearing hit target");
  assert.equal(listButtons.length, 10);
  useSvgCoordinates(svg);
  await act(async () => {
    marker.dispatchEvent(new window.MouseEvent("click", {
      bubbles: true,
      cancelable: true,
      clientX: hearing.ax,
      clientY: hearing.ay,
    }));
  });
  assert.equal(opened[0]?.key, "hearing");
  assert.equal(svg.contains(opened[0]?.opener), false);
  assert.equal(opened[0]?.opener?.getAttribute("aria-label"), "Hear");
  const vision = listButtons.find((button) => button.getAttribute("aria-label") === "Vision");
  assert.ok(vision, "expected the Vision list button");
  await act(async () => {
    vision.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  assert.equal(opened[1]?.key, "vision");

  await act(async () => {
    root.unmount();
  });
  dom.window.close();
});
