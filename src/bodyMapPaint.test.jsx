import assert from "node:assert/strict";
import test from "node:test";
import { StrictMode, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { act } from "react-dom/test-utils";
import { JSDOM } from "jsdom";
import App, { BodySystemMap, FrameLayer, MEMBERS, MemberDetail, ScrollAndVoice, VoiceModal, bindAppScrollListeners, observeMapRender } from "./App.jsx";
import { BODY_MAP_LAYOUT, SYSTEM_DEFS, VISIBLE_MARKER_RADIUS, closestOnSegment, connectorSegment } from "./bodyMapHit.js";

const CROSSING = { x: 176.8, y: 43.8 };

function installDom() {
  const dom = new JSDOM("<!doctype html><html><body><div id=\"root\"></div></body></html>");
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.HTMLElement = dom.window.HTMLElement;
  globalThis.SVGElement = dom.window.SVGElement;
  globalThis.Node = dom.window.Node;
  globalThis.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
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

test("a held connector press across a resize opens the system under the pointer", async () => {
  const dom = installDom();
  let width = 480;
  let observer = null;
  dom.window.SVGElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.tagName.toLowerCase() === "svg") {
      return { x: 0, y: 0, top: 0, left: 0, right: width, bottom: 300, width, height: 300, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; observer = this; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(<BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />);
  });
  const svg = document.querySelector("svg");
  useSvgCoordinates(svg);
  const vision = document.querySelector('line[data-connector-key="vision"]');
  const liver = document.querySelector('line[data-connector-key="liver"]');
  const at = (type, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId: 1, isPrimary: true,
  });
  await act(async () => {
    liver.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, clientX: 213.96, clientY: 138.71,
    }));
  });
  assert.deepEqual(opened, ["digestion"], "a click on the expanded Liver target opens the visible Digestion dash");
  opened.length = 0;
  await act(async () => {
    liver.dispatchEvent(at("pointerdown", 213.96, 138.71));
    dom.window.dispatchEvent(at("pointerup", 213.96, 138.71));
    liver.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 213.96, clientY: 138.71,
    }));
  });
  assert.deepEqual(opened, ["digestion"], "a press on the expanded Liver target keeps Digestion");
  opened.length = 0;
  await act(async () => {
    vision.dispatchEvent(at("pointerdown", 280, 40));
    width = 320;
    observer.callback([{ target: vision.ownerSVGElement, contentRect: vision.ownerSVGElement.getBoundingClientRect() }]);
    dom.window.dispatchEvent(at("pointerup", 280, 40));
    liver.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 280, clientY: 40,
    }));
  });
  assert.deepEqual(opened, ["vision"], "the release keeps the connector that was pressed");

  const gone = document.querySelector('line[data-connector-key="vision"]');
  await act(async () => {
    gone.dispatchEvent(at("pointerdown", 280, 40));
    gone.remove();
    dom.window.dispatchEvent(at("pointerup", 280, 40));
    liver.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 280, clientY: 40,
    }));
  });
  assert.deepEqual(opened, ["vision"], "a connector that leaves the diagram does not open a neighbor");

  opened.length = 0;
  await act(async () => {
    liver.dispatchEvent(at("pointerdown", 231.72, 147.23));
    dom.window.dispatchEvent(at("pointerup", 300, 125));
    liver.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 300, clientY: 125,
    }));
  });
  assert.deepEqual(opened, [], "a release inside the connector box and off its stroke does not open it");

  const mind = document.querySelector('line[data-connector-key="mental"]');
  await act(async () => {
    mind.dispatchEvent(at("pointerdown", 160, 65));
    dom.window.dispatchEvent(at("pointerup", 161, 65));
    mind.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 161, clientY: 65,
    }));
  });
  assert.deepEqual(opened, [], "a one-pixel release outside the connector does not open it");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a drag that returns to its screen point after a resize does not open the system", async () => {
  const dom = installDom();
  let width = 480;
  let originX = 0;
  let originY = 0;
  let observer = null;
  dom.window.SVGElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.tagName.toLowerCase() === "svg") {
      return { x: 0, y: 0, top: 0, left: 0, right: width, bottom: 300, width, height: 300, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; observer = this; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(<BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />);
  });
  const svg = document.querySelector("svg");
  svg.createSVGPoint = () => ({
    x: 0,
    y: 0,
    matrixTransform() { return { x: this.x + originX, y: this.y + originY }; },
  });
  svg.getScreenCTM = () => ({ inverse() { return {}; } });
  const vision = document.querySelector('line[data-connector-key="vision"]');
  const marker = document.querySelector('circle[data-marker-key="vision"]');
  const at = (type, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId: 1, isPrimary: true,
  });
  const resizeOffScreenPoint = (x, y) => {
    width = 320;
    originX = -x;
    originY = -y;
    observer.callback([{ target: svg, contentRect: svg.getBoundingClientRect() }]);
  };
  await act(async () => {
    vision.dispatchEvent(at("pointerdown", 280, 40));
    dom.window.dispatchEvent(at("pointermove", 20, 300));
    dom.window.dispatchEvent(at("pointermove", 280, 40));
    resizeOffScreenPoint(280, 40);
    dom.window.dispatchEvent(at("pointerup", 280, 40));
  });
  assert.deepEqual(opened, [], "a drag back to the same screen point misses the connector after the map moves");

  originX = 0;
  originY = 0;
  width = 480;
  await act(async () => {
    marker.dispatchEvent(at("pointerdown", 192, 38));
    dom.window.dispatchEvent(at("pointermove", 20, 300));
    dom.window.dispatchEvent(at("pointermove", 192, 38));
    resizeOffScreenPoint(192, 38);
    dom.window.dispatchEvent(at("pointerup", 192, 38));
  });
  assert.deepEqual(opened, [], "a drag back to the same screen point misses the marker after the map moves");

  originX = 0;
  originY = 0;
  width = 480;
  await act(async () => {
    vision.dispatchEvent(at("pointerdown", 280, 40));
    resizeOffScreenPoint(280, 40);
    dom.window.dispatchEvent(at("pointerup", 280, 40));
  });
  assert.deepEqual(opened, ["vision"], "a press that never moves still opens the connector after the map moves");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a drag from Cardio onto the Respiration marker does not open Cardio", async () => {
  const dom = installDom();
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: 480, bottom: 400, width: 480, height: 400, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(<BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />);
  });
  const svg = document.querySelector("svg");
  useSvgCoordinates(svg);
  const cardio = document.querySelector('line[data-connector-key="cardio"]');
  const respiration = document.querySelector('circle[data-marker-key="respiration"]');
  assert.ok(cardio && respiration, "the map draws the Cardio connector and the Respiration marker");
  const at = (type, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId: 1, isPrimary: true,
  });
  await act(async () => {
    cardio.dispatchEvent(at("pointerdown", 244, 100.5));
    dom.window.dispatchEvent(at("pointermove", 213, 95));
    dom.window.dispatchEvent(at("pointerup", 213, 95));
    respiration.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 213, clientY: 95,
    }));
  });
  assert.deepEqual(opened, [], "releasing on the Respiration marker cancels the Cardio press");

  await act(async () => {
    cardio.dispatchEvent(at("pointerdown", 244, 100.5));
    dom.window.dispatchEvent(at("pointermove", 213, 95));
    dom.window.dispatchEvent(at("pointermove", 244, 100.5));
    dom.window.dispatchEvent(at("pointerup", 244, 100.5));
  });
  assert.deepEqual(opened, [], "a drag onto the Respiration marker and back stays closed");

  const batched = at("pointermove", 244, 100.5);
  batched.getCoalescedEvents = () => [
    { clientX: 213, clientY: 95 },
    { clientX: 244, clientY: 100.5 },
  ];
  await act(async () => {
    cardio.dispatchEvent(at("pointerdown", 244, 100.5));
    dom.window.dispatchEvent(batched);
    dom.window.dispatchEvent(at("pointerup", 244, 100.5));
  });
  assert.deepEqual(opened, [], "a coalesced drag onto the Respiration marker and back stays closed");

  await act(async () => {
    cardio.dispatchEvent(at("pointerdown", 244, 100.5));
    dom.window.dispatchEvent(at("pointermove", 245, 100.5));
    dom.window.dispatchEvent(at("pointerup", 245, 100.5));
  });
  assert.deepEqual(opened, ["cardio"], "a one-pixel move that stays on Cardio opens it");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("the first diagram pointer's click stays closed after another pointer releases", async () => {
  const dom = installDom();
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: 480, bottom: 400, width: 480, height: 400, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(<BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />);
  });
  const svg = document.querySelector("svg");
  useSvgCoordinates(svg);
  const cardio = document.querySelector('line[data-connector-key="cardio"]');
  const at = (type, pointerId, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId, isPrimary: true,
  });
  const click = (pointerId) => new dom.window.PointerEvent("click", {
    bubbles: true, cancelable: true, detail: 1, pointerId, clientX: 244, clientY: 100.5,
  });
  await act(async () => {
    cardio.dispatchEvent(at("pointerdown", 1, 244, 100.5));
    dom.window.dispatchEvent(at("pointermove", 1, 20, 20));
    dom.window.dispatchEvent(at("pointerup", 1, 244, 100.5));
    cardio.dispatchEvent(at("pointerdown", 2, 244, 100.5));
    cardio.dispatchEvent(at("pointerup", 2, 244, 100.5));
    cardio.dispatchEvent(click(1));
  });
  assert.deepEqual(opened, ["cardio"], "the first pointer's move keeps its click closed when it releases back on the connector");

  opened.length = 0;
  await act(async () => {
    cardio.dispatchEvent(at("pointerdown", 1, 244, 100.5));
    cardio.dispatchEvent(at("pointerup", 1, 244, 100.5));
    cardio.dispatchEvent(at("pointerdown", 2, 244, 100.5));
    cardio.dispatchEvent(at("pointerup", 2, 244, 100.5));
    cardio.dispatchEvent(click(1));
  });
  assert.deepEqual(opened, ["cardio", "cardio"], "the first pointer's click stays closed after both releases open Cardio");

  opened.length = 0;
  await act(async () => {
    cardio.dispatchEvent(at("pointerdown", 1, 244, 100.5));
    dom.window.dispatchEvent(at("pointermove", 1, 20, 20));
    dom.window.dispatchEvent(at("pointerup", 1, 20, 20));
    cardio.dispatchEvent(at("pointerdown", 2, 244, 100.5));
    cardio.dispatchEvent(at("pointerup", 2, 244, 100.5));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  await act(async () => {
    cardio.dispatchEvent(click(1));
  });
  assert.deepEqual(opened, ["cardio"], "the first pointer's click stays closed when it arrives in a later turn");
  await act(async () => {
    cardio.dispatchEvent(at("pointerdown", 3, 244, 100.5));
    cardio.dispatchEvent(at("pointerup", 3, 244, 100.5));
  });
  assert.deepEqual(opened, ["cardio", "cardio"], "a later press opens Cardio after that delayed click");

  opened.length = 0;
  const anonymous = () => new dom.window.MouseEvent("click", {
    bubbles: true, cancelable: true, detail: 1, clientX: 244, clientY: 100.5,
  });
  await act(async () => {
    cardio.dispatchEvent(at("pointerdown", 1, 244, 100.5));
    dom.window.dispatchEvent(at("pointermove", 1, 20, 20));
    dom.window.dispatchEvent(at("pointerup", 1, 20, 20));
    cardio.dispatchEvent(at("pointerdown", 2, 244, 100.5));
    cardio.dispatchEvent(at("pointerup", 2, 244, 100.5));
  });
  await act(async () => {
    cardio.dispatchEvent(anonymous());
    cardio.dispatchEvent(anonymous());
  });
  assert.deepEqual(opened, ["cardio"], "two clicks without a pointer id stay closed while two diagram guards are pending");
  await act(async () => {
    cardio.dispatchEvent(at("pointerdown", 4, 244, 100.5));
    cardio.dispatchEvent(at("pointerup", 4, 244, 100.5));
  });
  assert.deepEqual(opened, ["cardio", "cardio"], "a later press opens Cardio after the anonymous clicks");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("an interrupted diagram press keeps the completed release's click closed", async () => {
  const dom = installDom();
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: 480, bottom: 400, width: 480, height: 400, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />
      </ScrollAndVoice>,
    );
  });
  const cardio = document.querySelector('line[data-connector-key="cardio"]');
  useSvgCoordinates(cardio.ownerSVGElement);
  const at = (type, pointerId, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId, isPrimary: true,
  });
  const anonymous = () => new dom.window.MouseEvent("click", {
    bubbles: true, cancelable: true, detail: 1, clientX: 244, clientY: 100.5,
  });
  const identified = (pointerId) => new dom.window.PointerEvent("click", {
    bubbles: true, cancelable: true, detail: 1, pointerId, clientX: 244, clientY: 100.5,
  });
  await act(async () => {
    cardio.dispatchEvent(at("pointerdown", 1, 244, 100.5));
    dom.window.dispatchEvent(new dom.window.Event("blur"));
    cardio.dispatchEvent(at("pointerdown", 2, 244, 100.5));
    cardio.dispatchEvent(at("pointerup", 2, 244, 100.5));
  });
  assert.deepEqual(opened, ["cardio"], "the completed release opens Cardio once");
  await act(async () => {
    cardio.dispatchEvent(anonymous());
    cardio.dispatchEvent(identified(2));
  });
  assert.deepEqual(opened, ["cardio"], "the interrupted click and the completed click both stay closed");
  await act(async () => {
    cardio.dispatchEvent(at("pointerdown", 3, 244, 100.5));
    cardio.dispatchEvent(at("pointerup", 3, 244, 100.5));
  });
  assert.deepEqual(opened, ["cardio", "cardio"], "a later press opens Cardio after both follow-up clicks");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("follow-up clicks on two connectors stay with the release they match", async () => {
  const dom = installDom();
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: 480, bottom: 400, width: 480, height: 400, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(<BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />);
  });
  const svg = document.querySelector("svg");
  useSvgCoordinates(svg);
  const cardio = document.querySelector('line[data-connector-key="cardio"]');
  const respiration = document.querySelector('line[data-connector-key="respiration"]');
  const at = (type, pointerId, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId, isPrimary: true,
  });
  await act(async () => {
    cardio.dispatchEvent(at("pointerdown", 1, 244, 100.5));
    cardio.dispatchEvent(at("pointerup", 1, 244, 100.5));
    respiration.dispatchEvent(at("pointerdown", 2, 256.5, 116.5));
    respiration.dispatchEvent(at("pointerup", 2, 256.5, 116.5));
  });
  assert.deepEqual(opened, ["cardio", "respiration"], "each connector opens from its release");
  await act(async () => {
    respiration.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 256.5, clientY: 116.5,
    }));
    cardio.dispatchEvent(new dom.window.PointerEvent("click", {
      bubbles: true, cancelable: true, detail: 1, pointerId: 1, clientX: 244, clientY: 100.5,
    }));
  });
  assert.deepEqual(opened, ["cardio", "respiration"], "the later connector's click leaves the earlier connector's click closed");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a layout shift under the original press point cancels a drag that returns there", async () => {
  const dom = installDom();
  let originX = 0;
  let originY = 0;
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: 480, bottom: 400, width: 480, height: 400, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(<BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />);
  });
  const svg = document.querySelector("svg");
  svg.createSVGPoint = () => ({
    x: 0,
    y: 0,
    matrixTransform() { return { x: this.x + originX, y: this.y + originY }; },
  });
  svg.getScreenCTM = () => ({ inverse() { return {}; } });
  const cardio = document.querySelector('line[data-connector-key="cardio"]');
  const at = (type, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId: 1, isPrimary: true,
  });
  const shiftRespirationUnderPress = () => {
    originX = 213 - 244;
    originY = 95 - 100.5;
  };
  await act(async () => {
    cardio.dispatchEvent(at("pointerdown", 244, 100.5));
    dom.window.dispatchEvent(at("pointermove", 260, 100.5));
    shiftRespirationUnderPress();
    dom.window.dispatchEvent(at("pointermove", 244, 100.5));
    dom.window.dispatchEvent(at("pointerup", 275, 106));
  });
  assert.deepEqual(opened, [], "returning to the press point after it covers Respiration keeps Cardio closed");

  originX = 0;
  originY = 0;
  const batched = at("pointermove", 244, 100.5);
  batched.getCoalescedEvents = () => [{ clientX: 244, clientY: 100.5 }];
  await act(async () => {
    cardio.dispatchEvent(at("pointerdown", 244, 100.5));
    dom.window.dispatchEvent(at("pointermove", 260, 100.5));
    shiftRespirationUnderPress();
    dom.window.dispatchEvent(batched);
    dom.window.dispatchEvent(at("pointerup", 275, 106));
  });
  assert.deepEqual(opened, [], "a coalesced return to the shifted press point keeps Cardio closed");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a batched move that returns to its screen point does not open the connector", async () => {
  const dom = installDom();
  let width = 480;
  let originX = 0;
  let originY = 0;
  let observer = null;
  dom.window.SVGElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.tagName.toLowerCase() === "svg") {
      return { x: 0, y: 0, top: 0, left: 0, right: width, bottom: 300, width, height: 300, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; observer = this; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(<BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />);
  });
  const svg = document.querySelector("svg");
  svg.createSVGPoint = () => ({
    x: 0,
    y: 0,
    matrixTransform() { return { x: this.x + originX, y: this.y + originY }; },
  });
  svg.getScreenCTM = () => ({ inverse() { return {}; } });
  const vision = document.querySelector('line[data-connector-key="vision"]');
  const at = (type, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId: 1, isPrimary: true,
  });
  const batched = at("pointermove", 280, 40);
  batched.getCoalescedEvents = () => [
    { clientX: 20, clientY: 300 },
    { clientX: 280, clientY: 40 },
  ];
  await act(async () => {
    vision.dispatchEvent(at("pointerdown", 280, 40));
    dom.window.dispatchEvent(batched);
    width = 320;
    originX = -280;
    originY = -40;
    observer.callback([{ target: svg, contentRect: svg.getBoundingClientRect() }]);
    dom.window.dispatchEvent(at("pointerup", 280, 40));
  });
  assert.deepEqual(opened, [], "a coalesced away-and-back move misses the connector after the map moves");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a drag off a diagram target that returns stays closed", async () => {
  const dom = installDom();
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: 480, bottom: 400, width: 480, height: 400, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(<BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />);
  });
  const svg = document.querySelector("svg");
  useSvgCoordinates(svg);
  const vision = document.querySelector('line[data-connector-key="vision"]');
  const marker = document.querySelector('circle[data-marker-key="vision"]');
  const at = (type, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId: 1, isPrimary: true,
  });
  await act(async () => {
    vision.dispatchEvent(at("pointerdown", 280, 39));
    dom.window.dispatchEvent(at("pointermove", 20, 300));
    dom.window.dispatchEvent(at("pointermove", 280, 39));
    dom.window.dispatchEvent(at("pointerup", 280, 39));
  });
  assert.deepEqual(opened, [], "a drag off the connector and back stays closed");

  const batched = at("pointermove", 280, 39);
  batched.getCoalescedEvents = () => [
    { clientX: 20, clientY: 300 },
    { clientX: 280, clientY: 39 },
  ];
  await act(async () => {
    vision.dispatchEvent(at("pointerdown", 280, 39));
    dom.window.dispatchEvent(batched);
    dom.window.dispatchEvent(at("pointerup", 280, 39));
  });
  assert.deepEqual(opened, [], "a coalesced drag off the connector and back stays closed");

  await act(async () => {
    vision.dispatchEvent(at("pointerdown", 280, 39));
    dom.window.dispatchEvent(at("pointermove", 281, 39));
    dom.window.dispatchEvent(at("pointerup", 281, 39));
  });
  assert.deepEqual(opened, ["vision"], "a one-pixel move that stays on the connector opens it");

  opened.length = 0;
  await act(async () => {
    marker.dispatchEvent(at("pointerdown", 192, 38));
    dom.window.dispatchEvent(at("pointermove", 20, 300));
    dom.window.dispatchEvent(at("pointermove", 192, 38));
    dom.window.dispatchEvent(at("pointerup", 192, 38));
  });
  assert.deepEqual(opened, [], "a drag off the marker and back stays closed");

  await act(async () => {
    marker.dispatchEvent(at("pointerdown", 192, 38));
    dom.window.dispatchEvent(at("pointermove", 193, 38));
    dom.window.dispatchEvent(at("pointerup", 193, 38));
  });
  assert.deepEqual(opened, ["vision"], "a one-pixel move that stays on the marker opens it");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a drag from a connector onto its label and back stays closed", async () => {
  const dom = installDom();
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: 480, bottom: 400, width: 480, height: 400, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(<BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />);
  });
  const svg = document.querySelector("svg");
  useSvgCoordinates(svg);
  const vision = document.querySelector('line[data-connector-key="vision"]');
  const label = document.querySelector('button[data-system-key="vision"]');
  assert.ok(label && svg.contains(label), "the wide map paints the Vision label over the connector cap");
  const onLabel = (x, y) => x >= 300 && x <= 396 && y >= 32 && y <= 56;
  document.elementFromPoint = (x, y) => (onLabel(x, y) ? label : vision);
  const at = (type, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId: 1, isPrimary: true,
  });
  await act(async () => {
    vision.dispatchEvent(at("pointerdown", 280, 39));
    dom.window.dispatchEvent(at("pointermove", 304, 44));
    dom.window.dispatchEvent(at("pointermove", 280, 39));
    dom.window.dispatchEvent(at("pointerup", 280, 39));
  });
  assert.deepEqual(opened, [], "a drag onto the label over the connector cap and back stays closed");

  const batched = at("pointermove", 280, 39);
  batched.getCoalescedEvents = () => [
    { clientX: 304, clientY: 44 },
    { clientX: 280, clientY: 39 },
  ];
  await act(async () => {
    vision.dispatchEvent(at("pointerdown", 280, 39));
    dom.window.dispatchEvent(batched);
    dom.window.dispatchEvent(at("pointerup", 280, 39));
  });
  assert.deepEqual(opened, [], "a coalesced drag onto the label and back stays closed");

  await act(async () => {
    vision.dispatchEvent(at("pointerdown", 280, 39));
    dom.window.dispatchEvent(at("pointermove", 281, 39));
    dom.window.dispatchEvent(at("pointerup", 281, 39));
  });
  assert.deepEqual(opened, ["vision"], "a one-pixel move that stays on the stroke opens the connector");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a press in the empty corner of a rounded label does not open it after a resize", async () => {
  const dom = installDom();
  let width = 320;
  let shifted = false;
  dom.window.SVGElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.tagName.toLowerCase() === "svg") {
      return { x: 0, y: 0, top: 0, left: 0, right: width, bottom: 300, width, height: 300, toJSON() { return this; } };
    }
    if (this.getAttribute("data-system-key") === "vision") {
      const left = shifted ? 40 : 220;
      return { x: left, y: 40, top: 40, left, right: left + 80, bottom: 64, width: 80, height: 24, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(<BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />);
  });
  const svg = document.querySelector("svg");
  const label = document.querySelector('g[data-system-key="vision"]');
  assert.ok(label, "the compact map draws the Vision label");
  const at = (type, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId: 1, isPrimary: true,
  });
  await act(async () => {
    svg.dispatchEvent(at("pointerdown", 221, 41));
    width = 280;
    shifted = true;
    dom.window.dispatchEvent(at("pointerup", 221, 41));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.deepEqual(opened, [], "the unpainted corner of the rounded label stays closed after the label moves");

  shifted = false;
  width = 320;
  await act(async () => {
    label.dispatchEvent(at("pointerdown", 260, 52));
    width = 280;
    shifted = true;
    dom.window.dispatchEvent(at("pointerup", 260, 52));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.deepEqual(opened, ["vision"], "a press on the label still opens it after the label moves");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("an interrupted press in a label corner still lets the next tap open", async () => {
  const dom = installDom();
  dom.window.SVGElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.tagName.toLowerCase() === "svg") {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 300, width: 320, height: 300, toJSON() { return this; } };
    }
    if (this.getAttribute("data-system-key") === "vision") {
      return { x: 220, y: 40, top: 40, left: 220, right: 300, bottom: 64, width: 80, height: 24, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />
      </ScrollAndVoice>,
    );
  });
  const svg = document.querySelector("svg");
  const label = document.querySelector('g[data-system-key="vision"]');
  assert.ok(label, "the compact map draws the Vision label");
  const at = (type, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId: 1, isPrimary: true,
  });
  const unnamedClick = (x, y) => new dom.window.MouseEvent("click", {
    bubbles: true, cancelable: true, detail: 1, clientX: x, clientY: y,
  });
  await act(async () => {
    svg.dispatchEvent(at("pointerdown", 221, 41));
    dom.window.dispatchEvent(new dom.window.Event("blur"));
  });
  assert.deepEqual(opened, [], "a press in the unpainted corner does not open the label");
  await act(async () => {
    label.dispatchEvent(at("pointerdown", 260, 52));
    dom.window.dispatchEvent(at("pointerup", 260, 52));
    label.dispatchEvent(unnamedClick(260, 52));
  });
  assert.deepEqual(opened, ["vision"], "a later tap whose click has no pointer id still opens the label");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a normal release in a label corner still lets the next tap open", async () => {
  const dom = installDom();
  dom.window.SVGElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.tagName.toLowerCase() === "svg") {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 300, width: 320, height: 300, toJSON() { return this; } };
    }
    if (this.getAttribute("data-system-key") === "vision") {
      return { x: 220, y: 40, top: 40, left: 220, right: 300, bottom: 64, width: 80, height: 24, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(<BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />);
  });
  const svg = document.querySelector("svg");
  const label = document.querySelector('g[data-system-key="vision"]');
  assert.ok(label, "the compact map draws the Vision label");
  const painted = (x, y) => x >= 228 && x <= 292 && y >= 48 && y <= 56;
  document.elementFromPoint = (x, y) => (painted(x, y) ? label : svg);
  const at = (type, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId: 1, isPrimary: true,
  });
  await act(async () => {
    svg.dispatchEvent(at("pointerdown", 221, 41));
    dom.window.dispatchEvent(at("pointerup", 221, 41));
    label.dispatchEvent(at("pointerdown", 260, 52));
    dom.window.dispatchEvent(at("pointerup", 260, 52));
    label.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 260, clientY: 52,
    }));
  });
  assert.deepEqual(opened, ["vision"], "a tap with no pointer id opens the label before the corner cleanup");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a connector release in a blank corner still lets the next label tap open", async () => {
  const dom = installDom();
  dom.window.SVGElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.tagName.toLowerCase() === "svg") {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 300, width: 320, height: 300, toJSON() { return this; } };
    }
    if (this.getAttribute("data-system-key") === "vision") {
      return { x: 220, y: 40, top: 40, left: 220, right: 300, bottom: 64, width: 80, height: 24, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(<BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />);
  });
  const svg = document.querySelector("svg");
  useSvgCoordinates(svg);
  const line = document.querySelector('line[data-connector-key="vision"]');
  const label = document.querySelector('g[data-system-key="vision"]');
  assert.ok(line, "the compact map draws the Vision connector");
  assert.ok(label, "the compact map draws the Vision label");
  const painted = (x, y) => x >= 228 && x <= 292 && y >= 48 && y <= 56;
  document.elementFromPoint = (x, y) => (painted(x, y) ? label : svg);
  const at = (type, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId: 1, isPrimary: true,
  });
  let afterCancelledClick = null;
  await act(async () => {
    line.dispatchEvent(at("pointerdown", 280, 39));
    dom.window.dispatchEvent(at("pointerup", 221, 63));
    line.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 280, clientY: 39,
    }));
    afterCancelledClick = opened.slice();
    label.dispatchEvent(at("pointerdown", 260, 52));
    dom.window.dispatchEvent(at("pointerup", 260, 52));
    label.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 260, clientY: 52,
    }));
  });
  assert.deepEqual(afterCancelledClick, [], "the cancelled connector click stays closed");
  assert.deepEqual(opened, ["vision"], "a label tap in the same turn opens after the corner release");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a height-only resize keeps the press on the original label", async () => {
  const dom = installDom();
  let shifted = false;
  dom.window.SVGElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.tagName.toLowerCase() === "svg") {
      return { x: 0, y: 0, top: 0, left: 0, right: 480, bottom: 300, width: 480, height: 300, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") === "vision") {
      const top = shifted ? 180 : 40;
      return { x: 220, y: top, top, left: 220, right: 300, bottom: top + 24, width: 80, height: 24, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(<BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />);
  });
  const svg = document.querySelector("svg");
  useSvgCoordinates(svg);
  const vision = document.querySelector('button[data-system-key="vision"]');
  const liver = document.querySelector('line[data-connector-key="liver"]');
  const at = (type, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId: 1, isPrimary: true,
  });
  await act(async () => {
    vision.dispatchEvent(at("pointerdown", 250, 50));
    shifted = true;
    dom.window.dispatchEvent(at("pointerup", 250, 50));
    liver.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 213.96, clientY: 138.71,
    }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.deepEqual(opened, ["vision"], "a taller viewport keeps the press on Vision and ignores the connector that the click reaches");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a batched drag that leaves a label and returns does not open it", async () => {
  const dom = installDom();
  dom.window.SVGElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.tagName.toLowerCase() === "svg") {
      return { x: 0, y: 0, top: 0, left: 0, right: 480, bottom: 300, width: 480, height: 300, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") === "vision") {
      return { x: 220, y: 40, top: 40, left: 220, right: 300, bottom: 64, width: 80, height: 24, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(<BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />);
  });
  const vision = document.querySelector('button[data-system-key="vision"]');
  const at = (type, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId: 1, isPrimary: true,
  });
  const batched = at("pointermove", 250, 50);
  batched.getCoalescedEvents = () => [
    { clientX: 10, clientY: 10 },
    { clientX: 250, clientY: 50 },
  ];
  await act(async () => {
    vision.dispatchEvent(at("pointerdown", 250, 50));
    dom.window.dispatchEvent(batched);
    dom.window.dispatchEvent(at("pointerup", 250, 50));
    vision.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 250, clientY: 50,
    }));
  });
  assert.deepEqual(opened, [], "a coalesced drag off the label and back does not open it");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a still press in a moved label's empty corner opens that label", async () => {
  const dom = installDom();
  let left = 220;
  let top = 40;
  dom.window.SVGElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.tagName.toLowerCase() === "svg") {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 300, width: 320, height: 300, toJSON() { return this; } };
    }
    if (this.getAttribute("data-system-key") === "vision") {
      return { x: left, y: top, top, left, right: left + 80, bottom: top + 24, width: 80, height: 24, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(<BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />);
  });
  const label = document.querySelector('g[data-system-key="vision"]');
  const hearing = [...document.querySelectorAll('button[data-system-key="hearing"]')].find((button) => !button.closest("svg"));
  assert.ok(label && hearing, "the compact map has the rounded Vision label and a Hearing row");
  document.elementFromPoint = () => hearing;
  const at = (type, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId: 1, isPrimary: true,
  });
  await act(async () => {
    label.dispatchEvent(at("pointerdown", 228, 48));
    left = 227.5;
    top = 47.5;
    dom.window.dispatchEvent(at("pointerup", 228, 48));
    hearing.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 228, clientY: 48,
    }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.deepEqual(opened, ["vision"], "the press point sits in the moved label's empty corner and still opens Vision");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a half-pixel shift into a label's empty corner still opens it", async () => {
  const dom = installDom();
  let left = 220;
  let top = 40;
  dom.window.SVGElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.tagName.toLowerCase() === "svg") {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 300, width: 320, height: 300, toJSON() { return this; } };
    }
    if (this.getAttribute("data-system-key") === "vision") {
      return { x: left, y: top, top, left, right: left + 80, bottom: top + 24, width: 80, height: 24, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(<BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />);
  });
  const label = document.querySelector('g[data-system-key="vision"]');
  const hearing = [...document.querySelectorAll('button[data-system-key="hearing"]')].find((button) => !button.closest("svg"));
  const svg = document.querySelector("svg");
  assert.ok(label && hearing && svg, "the compact map has the rounded Vision label");
  const painted = (x, y) => {
    if (x < left || y < top || x > left + 80 || y > top + 24) return false;
    const radius = 8;
    const zones = [
      [left + radius, top + radius, x < left + radius && y < top + radius],
      [left + 80 - radius, top + radius, x > left + 80 - radius && y < top + radius],
      [left + radius, top + 24 - radius, x < left + radius && y > top + 24 - radius],
      [left + 80 - radius, top + 24 - radius, x > left + 80 - radius && y > top + 24 - radius],
    ];
    return zones.every(([cx, cy, corner]) => !corner || Math.hypot(x - cx, y - cy) <= radius);
  };
  document.elementFromPoint = (x, y) => (painted(x, y) ? label : svg);
  const pressX = 220 + 8 - 7.5 / Math.SQRT2;
  const pressY = 40 + 8 - 7.5 / Math.SQRT2;
  const at = (type, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId: 1, isPrimary: true,
  });
  await act(async () => {
    label.dispatchEvent(at("pointerdown", pressX, pressY));
    left = 220.5;
    top = 40.5;
    dom.window.dispatchEvent(at("pointerup", pressX, pressY));
    hearing.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: pressX, clientY: pressY,
    }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.deepEqual(opened, ["vision"], "a half-pixel move leaves the finger in the empty corner and still opens Vision");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a drag through a rounded label's empty corner does not open it", async () => {
  const dom = installDom();
  const left = 220;
  const top = 40;
  dom.window.SVGElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.tagName.toLowerCase() === "svg") {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 300, width: 320, height: 300, toJSON() { return this; } };
    }
    if (this.getAttribute("data-system-key") === "vision") {
      return { x: left, y: top, top, left, right: left + 80, bottom: top + 24, width: 80, height: 24, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(<BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />);
  });
  const label = document.querySelector('g[data-system-key="vision"]');
  const svg = document.querySelector("svg");
  assert.ok(label && svg, "the compact map draws the rounded Vision label");
  const painted = (x, y) => {
    if (x < left || y < top || x > left + 80 || y > top + 24) return false;
    const radius = 8;
    const zones = [
      [left + radius, top + radius, x < left + radius && y < top + radius],
      [left + 80 - radius, top + radius, x > left + 80 - radius && y < top + radius],
      [left + radius, top + 24 - radius, x < left + radius && y > top + 24 - radius],
      [left + 80 - radius, top + 24 - radius, x > left + 80 - radius && y > top + 24 - radius],
    ];
    return zones.every(([cx, cy, corner]) => !corner || Math.hypot(x - cx, y - cy) <= radius);
  };
  document.elementFromPoint = (x, y) => (painted(x, y) ? label : svg);
  const at = (type, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId: 1, isPrimary: true,
  });
  const back = at("pointermove", 260, 52);
  back.getCoalescedEvents = () => [
    { clientX: 220.4, clientY: 40.4 },
    { clientX: 260, clientY: 52 },
  ];
  await act(async () => {
    label.dispatchEvent(at("pointerdown", 260, 52));
    dom.window.dispatchEvent(at("pointermove", 220.4, 40.4));
    dom.window.dispatchEvent(back);
    dom.window.dispatchEvent(at("pointerup", 260, 52));
    label.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 260, clientY: 52,
    }));
  });
  assert.deepEqual(opened, [], "a drag through the empty corner and back stays closed");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a subpixel drag through a shifted label's empty corner does not open it", async () => {
  const dom = installDom();
  let left = 220;
  let top = 40;
  dom.window.SVGElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.tagName.toLowerCase() === "svg") {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 300, width: 320, height: 300, toJSON() { return this; } };
    }
    if (this.getAttribute("data-system-key") === "vision") {
      return { x: left, y: top, top, left, right: left + 80, bottom: top + 24, width: 80, height: 24, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(<BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />);
  });
  const label = document.querySelector('g[data-system-key="vision"]');
  const svg = document.querySelector("svg");
  assert.ok(label && svg, "the compact map draws the rounded Vision label");
  const painted = (x, y) => {
    if (x < left || y < top || x > left + 80 || y > top + 24) return false;
    const radius = 8;
    const zones = [
      [left + radius, top + radius, x < left + radius && y < top + radius],
      [left + 80 - radius, top + radius, x > left + 80 - radius && y < top + radius],
      [left + radius, top + 24 - radius, x < left + radius && y > top + 24 - radius],
      [left + 80 - radius, top + 24 - radius, x > left + 80 - radius && y > top + 24 - radius],
    ];
    return zones.every(([cx, cy, corner]) => !corner || Math.hypot(x - cx, y - cy) <= radius);
  };
  document.elementFromPoint = (x, y) => (painted(x, y) ? label : svg);
  const pressX = 220 + 8 - 7.5 / Math.SQRT2;
  const pressY = 40 + 8 - 7.5 / Math.SQRT2;
  const at = (type, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId: 1, isPrimary: true,
  });
  const back = at("pointermove", pressX, pressY);
  back.getCoalescedEvents = () => [
    { clientX: pressX - 0.4, clientY: pressY - 0.4 },
    { clientX: pressX, clientY: pressY },
  ];
  await act(async () => {
    label.dispatchEvent(at("pointerdown", pressX, pressY));
    left = 220.5;
    top = 40.5;
    dom.window.dispatchEvent(back);
    dom.window.dispatchEvent(at("pointerup", pressX, pressY));
    label.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: pressX, clientY: pressY,
    }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.deepEqual(opened, [], "a half-pixel drag through the shifted corner and back stays closed");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a drag that returns to a shifted label's empty corner does not open it", async () => {
  const dom = installDom();
  let left = 220;
  let top = 40;
  dom.window.SVGElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.tagName.toLowerCase() === "svg") {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 300, width: 320, height: 300, toJSON() { return this; } };
    }
    if (this.getAttribute("data-system-key") === "vision") {
      return { x: left, y: top, top, left, right: left + 80, bottom: top + 24, width: 80, height: 24, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(<BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />);
  });
  const label = document.querySelector('g[data-system-key="vision"]');
  const svg = document.querySelector("svg");
  assert.ok(label && svg, "the compact map draws the rounded Vision label");
  const painted = (x, y) => {
    if (x < left || y < top || x > left + 80 || y > top + 24) return false;
    const radius = 8;
    const zones = [
      [left + radius, top + radius, x < left + radius && y < top + radius],
      [left + 80 - radius, top + radius, x > left + 80 - radius && y < top + radius],
      [left + radius, top + 24 - radius, x < left + radius && y > top + 24 - radius],
      [left + 80 - radius, top + 24 - radius, x > left + 80 - radius && y > top + 24 - radius],
    ];
    return zones.every(([cx, cy, corner]) => !corner || Math.hypot(x - cx, y - cy) <= radius);
  };
  document.elementFromPoint = (x, y) => (painted(x, y) ? label : svg);
  const pressX = 220 + 8 - 7.5 / Math.SQRT2;
  const pressY = 40 + 8 - 7.5 / Math.SQRT2;
  const at = (type, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId: 1, isPrimary: true,
  });
  await act(async () => {
    label.dispatchEvent(at("pointerdown", pressX, pressY));
    left = 220.5;
    top = 40.5;
    dom.window.dispatchEvent(at("pointermove", 230, 50));
    dom.window.dispatchEvent(at("pointerup", pressX, pressY));
    label.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: pressX, clientY: pressY,
    }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.deepEqual(opened, [], "moving onto the label and releasing in the empty corner stays closed");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a pointer that follows a resized label does not open it without a click", async () => {
  const dom = installDom();
  let left = 220;
  dom.window.SVGElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.tagName.toLowerCase() === "svg") {
      return { x: 0, y: 0, top: 0, left: 0, right: 480, bottom: 300, width: 480, height: 300, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") === "vision") {
      return { x: left, y: 40, top: 40, left, right: left + 80, bottom: 64, width: 80, height: 24, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(<BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />);
  });
  const vision = document.querySelector('button[data-system-key="vision"]');
  assert.ok(vision, "the map has the Vision label");
  document.elementFromPoint = (x, y) => (x >= left && x <= left + 80 && y >= 40 && y <= 64 ? vision : document.body);
  const at = (type, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId: 1, isPrimary: true,
  });
  await act(async () => {
    vision.dispatchEvent(at("pointerdown", 260, 52));
    left = 40;
    dom.window.dispatchEvent(at("pointermove", 80, 52));
    dom.window.dispatchEvent(at("pointerup", 80, 52));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.deepEqual(opened, [], "following the moved label without a click stays closed");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a subpixel move past a label edge does not open it", async () => {
  const dom = installDom();
  dom.window.SVGElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.tagName.toLowerCase() === "svg") {
      return { x: 0, y: 0, top: 0, left: 0, right: 480, bottom: 300, width: 480, height: 300, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") === "vision") {
      return { x: 220, y: 40, top: 40, left: 220, right: 300, bottom: 64, width: 80, height: 24, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(<BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />);
  });
  const vision = document.querySelector('button[data-system-key="vision"]');
  const at = (type, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId: 1, isPrimary: true,
  });
  await act(async () => {
    vision.dispatchEvent(at("pointerdown", 299.6, 50));
    dom.window.dispatchEvent(at("pointermove", 300.4, 50));
    dom.window.dispatchEvent(at("pointerup", 299.6, 50));
    vision.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 299.6, clientY: 50,
    }));
  });
  assert.deepEqual(opened, [], "a half-pixel step outside the label edge stays closed");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a resized label press ignores a click on a different list row", async () => {
  const dom = installDom();
  let shifted = false;
  dom.window.SVGElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.tagName.toLowerCase() === "svg") {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 300, width: 320, height: 300, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    const key = this.getAttribute("data-system-key");
    if (this.tagName === "BUTTON" && key === "vision") {
      const left = shifted ? 40 : 220;
      return { x: left, y: 40, top: 40, left, right: left + 80, bottom: 64, width: 80, height: 24, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && key === "hearing") {
      return { x: 220, y: 40, top: 40, left: 220, right: 300, bottom: 64, width: 80, height: 24, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(<BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />);
  });
  const vision = [...document.querySelectorAll('button[data-system-key="vision"]')].find((button) => !button.closest("svg"));
  const hearing = [...document.querySelectorAll('button[data-system-key="hearing"]')].find((button) => !button.closest("svg"));
  assert.ok(vision && hearing, "the compact map lists Vision and Hearing");
  const at = (type, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId: 1, isPrimary: true,
  });
  await act(async () => {
    vision.dispatchEvent(at("pointerdown", 250, 50));
    shifted = true;
    dom.window.dispatchEvent(at("pointerup", 250, 50));
    hearing.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 250, clientY: 50,
    }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.deepEqual(opened, ["vision"], "the click on the Hearing row does not replace the pressed Vision label");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a connector scroll that returns, or a release past the map edge, does not open it", async () => {
  const dom = installDom();
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 40, width: 320, height: 40, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />
      </ScrollAndVoice>,
    );
  });
  const svg = document.querySelector("svg");
  useSvgCoordinates(svg);
  const vision = document.querySelector('line[data-connector-key="vision"]');
  const scroller = document.querySelector("[data-app-scroll]");
  scroller.scrollTo = function scrollTo(x, y) {
    if (typeof x === "object" && x) {
      if (x.top != null) this.scrollTop = x.top;
      if (x.left != null) this.scrollLeft = x.left;
      return;
    }
    this.scrollLeft = x;
    this.scrollTop = y;
  };
  const at = (type, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId: 1, isPrimary: true,
  });
  const clickAt = (x, y) => new dom.window.MouseEvent("click", {
    bubbles: true, cancelable: true, detail: 1, clientX: x, clientY: y,
  });
  await act(async () => {
    vision.dispatchEvent(at("pointerdown", 280, 39));
    scroller.scrollTop = 48;
    scroller.scrollTop = 0;
    scroller.scrollTo(0, 48);
    scroller.scrollTo(0, 0);
    dom.window.dispatchEvent(at("pointerup", 280, 39));
    vision.dispatchEvent(clickAt(280, 39));
  });
  assert.deepEqual(opened, [], "a scroll round trip does not open the connector");

  await act(async () => {
    vision.dispatchEvent(at("pointerdown", 280, 39));
    dom.window.dispatchEvent(at("pointerup", 280, 44));
    vision.dispatchEvent(clickAt(280, 44));
  });
  assert.deepEqual(opened, [], "a release below the visible map does not open the connector");

  const footer = document.createElement("button");
  footer.textContent = "More";
  document.body.appendChild(footer);
  document.elementFromPoint = () => footer;
  await act(async () => {
    vision.dispatchEvent(at("pointerdown", 280, 39));
    dom.window.dispatchEvent(at("pointerup", 281, 39));
    vision.dispatchEvent(clickAt(281, 39));
  });
  assert.deepEqual(opened, [], "a release covered by the footer does not open the connector");

  document.elementFromPoint = () => vision;
  await act(async () => {
    vision.dispatchEvent(at("pointerdown", 280, 39));
    dom.window.dispatchEvent(at("pointerup", 281, 39));
    vision.dispatchEvent(clickAt(281, 39));
  });
  assert.deepEqual(opened, ["vision"], "a one-pixel move that stays on the visible stroke opens it");

  opened.length = 0;
  document.elementFromPoint = () => vision;
  await act(async () => {
    vision.dispatchEvent(at("pointerdown", 280, 39));
    dom.window.dispatchEvent(at("pointermove", 280, 44));
    dom.window.dispatchEvent(at("pointermove", 280, 39));
    dom.window.dispatchEvent(at("pointerup", 280, 39));
  });
  assert.deepEqual(opened, [], "a drag below the scrollport and back stays closed");

  const batched = at("pointermove", 280, 39);
  batched.getCoalescedEvents = () => [
    { clientX: 280, clientY: 44 },
    { clientX: 280, clientY: 39 },
  ];
  await act(async () => {
    vision.dispatchEvent(at("pointerdown", 280, 39));
    dom.window.dispatchEvent(batched);
    dom.window.dispatchEvent(at("pointerup", 280, 39));
  });
  assert.deepEqual(opened, [], "a coalesced drag below the scrollport and back stays closed");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

function MemberPage({ member }) {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    window.__rerenderMember = () => setTick((value) => value + 1);
    return () => { delete window.__rerenderMember; };
  }, []);
  return (
    <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
      <span data-tick={tick} />
      <MemberDetail member={member} onBack={() => {}} goRecords={() => {}} />
    </ScrollAndVoice>
  );
}

test("a member page re-render keeps a connector scroll from opening the system", async () => {
  const dom = installDom();
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: 480, bottom: 400, width: 480, height: 400, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div><div id=\"nh-modal-root\"></div>";
  const root = createRoot(document.getElementById("root"));
  const member = MEMBERS.find((item) => item.id === "appa");
  await act(async () => {
    root.render(<MemberPage member={member} />);
  });
  const vision = document.querySelector('line[data-connector-key="vision"]');
  useSvgCoordinates(vision.ownerSVGElement);
  const scroller = document.querySelector("[data-app-scroll]");
  scroller.scrollTo = function scrollTo(x, y) {
    this.scrollLeft = x;
    this.scrollTop = y;
  };
  const at = (type, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId: 1, isPrimary: true,
  });
  await act(async () => {
    vision.dispatchEvent(at("pointerdown", 280, 39));
    window.__rerenderMember();
  });
  assert.equal(document.querySelector("[data-tick]").getAttribute("data-tick"), "1");
  await act(async () => {
    scroller.scrollTop = 48;
    scroller.scrollTop = 0;
    scroller.scrollTo(0, 48);
    scroller.scrollTo(0, 0);
    dom.window.dispatchEvent(at("pointerup", 280, 39));
  });
  assert.equal(document.querySelector("[role='dialog']"), null, "a scroll after the page re-renders does not open the connector");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a pointer cancel keeps a deferred opener reveal until the swipe settles", async () => {
  const dom = installDom();
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 300, width: 320, height: 300, toJSON() { return this; },
  });
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 300, width: 320, height: 300, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") && !this.closest("svg")) {
      return { x: 20, y: 500, top: 500, left: 20, right: 200, bottom: 540, width: 180, height: 40, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  const at = (type) => new dom.window.PointerEvent(type, { bubbles: true, button: 0, pointerId: 4, isPrimary: true, pointerType: "touch" });
  const click = (el) => el.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  try {
    await act(async () => { root.render(<App />); });
    const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
    await act(async () => { click(start); });
    const appa = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Appa"));
    await act(async () => { click(appa); });
    const scroller = document.querySelector("[data-app-scroll]");
    const vision = [...document.querySelectorAll("button")].find((button) => button.getAttribute("data-system-key") === "vision" && !button.closest("svg"));
    assert.ok(vision, "Vision is on the member page");
    await act(async () => {
      vision.focus();
      click(vision);
    });
    assert.ok(document.querySelector("[role='dialog']"), "the system detail opens");
    scroller.scrollTop = 0;
    await act(async () => {
      scroller.dispatchEvent(at("pointerdown"));
      document.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    assert.equal(document.querySelector("[role='dialog']"), null, "Escape closes the detail while the finger is down");
    assert.equal(scroller.scrollTop, 0, "the opener reveal waits while the finger is down");
    await act(async () => {
      scroller.dispatchEvent(at("pointercancel"));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    assert.equal(scroller.scrollTop, 0, "the page stays put when the swipe starts before the first scroll");
    await act(async () => {
      scroller.scrollTop = 80;
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
    });
    assert.equal(scroller.scrollTop, 80, "the page keeps the swipe offset before the hold ends");
    await act(async () => {
      scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 150));
    });
    assert.equal(scroller.scrollTop, 80, "the page stays where the swipe left it after the hold ends");

    scroller.scrollTop = 0;
    await act(async () => {
      vision.focus();
      click(vision);
    });
    assert.ok(document.querySelector("[role='dialog']"), "the system detail opens again");
    await act(async () => { scroller.dispatchEvent(at("pointerdown")); });
    await act(async () => {
      scroller.dispatchEvent(at("pointercancel"));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    assert.equal(scroller.scrollTop, 0, "the page stays put when the swipe starts with the detail still open");
    await act(async () => {
      document.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    assert.equal(document.querySelector("[role='dialog']"), null, "Escape closes the detail during the swipe");
    assert.equal(scroller.scrollTop, 0, "closing the detail during the swipe leaves the page where it is");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 150));
    });
    assert.equal(document.activeElement, vision, "the opener keeps focus when the swipe settles");
    assert.ok(scroller.scrollTop > 0, "the opener reveals after the swipe settles without moving the page");

    scroller.scrollTop = 0;
    await act(async () => {
      vision.focus();
      click(vision);
    });
    assert.ok(document.querySelector("[role='dialog']"), "the system detail opens for the return swipe");
    await act(async () => { scroller.dispatchEvent(at("pointerdown")); });
    await act(async () => {
      scroller.dispatchEvent(at("pointercancel"));
      await new Promise((resolve) => setTimeout(resolve, 0));
      document.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    assert.equal(scroller.scrollTop, 0, "the page stays put when the return swipe starts");
    await act(async () => {
      scroller.scrollTop = 40;
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      scroller.scrollTop = 0;
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 150));
    });
    assert.equal(scroller.scrollTop, 0, "an away-and-back swipe keeps the offset the gesture ended on");
    assert.equal(document.activeElement, vision, "an away-and-back swipe keeps focus on the opener");
    await act(async () => { root.unmount(); });
  } finally {
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    delete dom.window.SVGElement.prototype.getBoundingClientRect;
    dom.window.close();
  }
});

test("a page wheel that settles after pointercancel keeps the swipe offset when focus returns", async () => {
  const dom = installDom();
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 300, width: 320, height: 300, toJSON() { return this; },
  });
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 300, width: 320, height: 300, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") && !this.closest("svg")) {
      return { x: 20, y: 500, top: 500, left: 20, right: 200, bottom: 540, width: 180, height: 40, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  const at = (type) => new dom.window.PointerEvent(type, { bubbles: true, button: 0, pointerId: 4, isPrimary: true, pointerType: "touch" });
  const click = (el) => el.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  const originals = {
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
    setInterval: globalThis.setInterval,
    clearInterval: globalThis.clearInterval,
    windowSetTimeout: dom.window.setTimeout,
    windowClearTimeout: dom.window.clearTimeout,
    windowSetInterval: dom.window.setInterval,
    windowClearInterval: dom.window.clearInterval,
  };
  let now = 0;
  let nextId = 1;
  const timers = new Map();
  const schedule = (fn, delay, repeat) => {
    const id = nextId++;
    const wait = Math.max(0, Number(delay) || 0);
    timers.set(id, { id, fn, repeat, wait, at: now + wait });
    return id;
  };
  const clockSetTimeout = (fn, delay, ...args) => schedule(() => fn(...args), delay, false);
  const clockClearTimeout = (id) => { timers.delete(id); };
  const clockSetInterval = (fn, delay, ...args) => schedule(() => fn(...args), delay, true);
  const clockClearInterval = (id) => { timers.delete(id); };
  const advance = (ms) => {
    const target = now + ms;
    for (;;) {
      let soonest = null;
      for (const timer of timers.values()) {
        if (timer.at > target) continue;
        if (!soonest || timer.at < soonest.at || (timer.at === soonest.at && timer.id < soonest.id)) soonest = timer;
      }
      if (!soonest) break;
      now = soonest.at;
      if (soonest.repeat) soonest.at = now + soonest.wait;
      else timers.delete(soonest.id);
      soonest.fn();
    }
    now = target;
  };
  const restoreClock = () => {
    globalThis.setTimeout = originals.setTimeout;
    globalThis.clearTimeout = originals.clearTimeout;
    globalThis.setInterval = originals.setInterval;
    globalThis.clearInterval = originals.clearInterval;
    dom.window.setTimeout = originals.windowSetTimeout;
    dom.window.clearTimeout = originals.windowClearTimeout;
    dom.window.setInterval = originals.windowSetInterval;
    dom.window.clearInterval = originals.windowClearInterval;
  };
  try {
    await act(async () => { root.render(<App />); });
    const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
    await act(async () => { click(start); });
    const appa = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Appa"));
    await act(async () => { click(appa); });
    const scroller = document.querySelector("[data-app-scroll]");
    const vision = [...document.querySelectorAll("button")].find((button) => button.getAttribute("data-system-key") === "vision" && !button.closest("svg"));
    assert.ok(vision, "Vision is on the member page");
    await act(async () => {
      vision.focus();
      click(vision);
    });
    assert.ok(document.querySelector("[role='dialog']"), "the system detail opens");
    scroller.scrollTop = 0;
    globalThis.setTimeout = clockSetTimeout;
    globalThis.clearTimeout = clockClearTimeout;
    globalThis.setInterval = clockSetInterval;
    globalThis.clearInterval = clockClearInterval;
    dom.window.setTimeout = clockSetTimeout;
    dom.window.clearTimeout = clockClearTimeout;
    dom.window.setInterval = clockSetInterval;
    dom.window.clearInterval = clockClearInterval;
    await act(async () => {
      scroller.dispatchEvent(at("pointerdown"));
      scroller.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 40 }));
      scroller.scrollTop = 80;
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      scroller.dispatchEvent(touch("touchstart", [{ identifier: 4 }]));
      advance(119);
      scroller.dispatchEvent(at("pointercancel"));
      scroller.dispatchEvent(touch("touchcancel", [], [{ identifier: 4 }]));
      advance(1);
      document.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      await Promise.resolve();
    });
    assert.equal(document.querySelector("[role='dialog']"), null, "Escape closes the detail after the wheel settles");
    assert.equal(scroller.scrollTop, 80, "the swipe offset stays while the pointercancel takeover is still pending");
    await act(async () => {
      advance(100);
    });
    assert.equal(document.activeElement, vision, "focus returns to the opener");
    assert.equal(scroller.scrollTop, 80, "focus returns at the swipe offset");
    await act(async () => { root.unmount(); });
  } finally {
    restoreClock();
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    delete dom.window.SVGElement.prototype.getBoundingClientRect;
    dom.window.close();
  }
});

test("a page wheel that moves before pointerdown keeps the swipe offset when focus returns", async () => {
  const dom = installDom();
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 300, width: 320, height: 300, toJSON() { return this; },
  });
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 300, width: 320, height: 300, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") && !this.closest("svg")) {
      return { x: 20, y: 500, top: 500, left: 20, right: 200, bottom: 540, width: 180, height: 40, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  const at = (type) => new dom.window.PointerEvent(type, { bubbles: true, button: 0, pointerId: 4, isPrimary: true, pointerType: "touch" });
  const click = (el) => el.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  const originals = {
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
    setInterval: globalThis.setInterval,
    clearInterval: globalThis.clearInterval,
    windowSetTimeout: dom.window.setTimeout,
    windowClearTimeout: dom.window.clearTimeout,
    windowSetInterval: dom.window.setInterval,
    windowClearInterval: dom.window.clearInterval,
  };
  let now = 0;
  let nextId = 1;
  const timers = new Map();
  const schedule = (fn, delay, repeat) => {
    const id = nextId++;
    const wait = Math.max(0, Number(delay) || 0);
    timers.set(id, { id, fn, repeat, wait, at: now + wait });
    return id;
  };
  const clockSetTimeout = (fn, delay, ...args) => schedule(() => fn(...args), delay, false);
  const clockClearTimeout = (id) => { timers.delete(id); };
  const clockSetInterval = (fn, delay, ...args) => schedule(() => fn(...args), delay, true);
  const clockClearInterval = (id) => { timers.delete(id); };
  const advance = (ms) => {
    const target = now + ms;
    for (;;) {
      let soonest = null;
      for (const timer of timers.values()) {
        if (timer.at > target) continue;
        if (!soonest || timer.at < soonest.at || (timer.at === soonest.at && timer.id < soonest.id)) soonest = timer;
      }
      if (!soonest) break;
      now = soonest.at;
      if (soonest.repeat) soonest.at = now + soonest.wait;
      else timers.delete(soonest.id);
      soonest.fn();
    }
    now = target;
  };
  const restoreClock = () => {
    globalThis.setTimeout = originals.setTimeout;
    globalThis.clearTimeout = originals.clearTimeout;
    globalThis.setInterval = originals.setInterval;
    globalThis.clearInterval = originals.clearInterval;
    dom.window.setTimeout = originals.windowSetTimeout;
    dom.window.clearTimeout = originals.windowClearTimeout;
    dom.window.setInterval = originals.windowSetInterval;
    dom.window.clearInterval = originals.windowClearInterval;
  };
  try {
    await act(async () => { root.render(<App />); });
    const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
    await act(async () => { click(start); });
    const appa = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Appa"));
    await act(async () => { click(appa); });
    const scroller = document.querySelector("[data-app-scroll]");
    const vision = [...document.querySelectorAll("button")].find((button) => button.getAttribute("data-system-key") === "vision" && !button.closest("svg"));
    assert.ok(vision, "Vision is on the member page");
    await act(async () => {
      vision.focus();
      click(vision);
    });
    assert.ok(document.querySelector("[role='dialog']"), "the system detail opens");
    scroller.scrollTop = 0;
    globalThis.setTimeout = clockSetTimeout;
    globalThis.clearTimeout = clockClearTimeout;
    globalThis.setInterval = clockSetInterval;
    globalThis.clearInterval = clockClearInterval;
    dom.window.setTimeout = clockSetTimeout;
    dom.window.clearTimeout = clockClearTimeout;
    dom.window.setInterval = clockSetInterval;
    dom.window.clearInterval = clockClearInterval;
    await act(async () => {
      scroller.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 40 }));
      scroller.scrollTop = 80;
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      scroller.dispatchEvent(at("pointerdown"));
      scroller.dispatchEvent(at("pointerup"));
      advance(0);
      document.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      await Promise.resolve();
    });
    assert.equal(document.querySelector("[role='dialog']"), null, "Escape closes the detail after the wheel moves");
    assert.equal(scroller.scrollTop, 80, "the swipe offset stays while the wheel is still settling");
    await act(async () => {
      advance(120);
    });
    assert.equal(document.activeElement, vision, "focus returns to the opener");
    assert.equal(scroller.scrollTop, 80, "focus returns at the swipe offset the wheel reached before the pointer");
    await act(async () => { root.unmount(); });
  } finally {
    restoreClock();
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    delete dom.window.SVGElement.prototype.getBoundingClientRect;
    dom.window.close();
  }
});

test("a second clamped wheel during a pointer press keeps the swipe offset when focus returns", async () => {
  const dom = installDom();
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 300, width: 320, height: 300, toJSON() { return this; },
  });
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 300, width: 320, height: 300, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") && !this.closest("svg")) {
      return { x: 20, y: 500, top: 500, left: 20, right: 200, bottom: 540, width: 180, height: 40, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  const at = (type) => new dom.window.PointerEvent(type, { bubbles: true, button: 0, pointerId: 4, isPrimary: true, pointerType: "touch" });
  const click = (el) => el.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  const originals = {
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
    setInterval: globalThis.setInterval,
    clearInterval: globalThis.clearInterval,
    windowSetTimeout: dom.window.setTimeout,
    windowClearTimeout: dom.window.clearTimeout,
    windowSetInterval: dom.window.setInterval,
    windowClearInterval: dom.window.clearInterval,
  };
  let now = 0;
  let nextId = 1;
  const timers = new Map();
  const schedule = (fn, delay, repeat) => {
    const id = nextId++;
    const wait = Math.max(0, Number(delay) || 0);
    timers.set(id, { id, fn, repeat, wait, at: now + wait });
    return id;
  };
  const clockSetTimeout = (fn, delay, ...args) => schedule(() => fn(...args), delay, false);
  const clockClearTimeout = (id) => { timers.delete(id); };
  const clockSetInterval = (fn, delay, ...args) => schedule(() => fn(...args), delay, true);
  const clockClearInterval = (id) => { timers.delete(id); };
  const advance = (ms) => {
    const target = now + ms;
    for (;;) {
      let soonest = null;
      for (const timer of timers.values()) {
        if (timer.at > target) continue;
        if (!soonest || timer.at < soonest.at || (timer.at === soonest.at && timer.id < soonest.id)) soonest = timer;
      }
      if (!soonest) break;
      now = soonest.at;
      if (soonest.repeat) soonest.at = now + soonest.wait;
      else timers.delete(soonest.id);
      soonest.fn();
    }
    now = target;
  };
  const restoreClock = () => {
    globalThis.setTimeout = originals.setTimeout;
    globalThis.clearTimeout = originals.clearTimeout;
    globalThis.setInterval = originals.setInterval;
    globalThis.clearInterval = originals.clearInterval;
    dom.window.setTimeout = originals.windowSetTimeout;
    dom.window.clearTimeout = originals.windowClearTimeout;
    dom.window.setInterval = originals.windowSetInterval;
    dom.window.clearInterval = originals.windowClearInterval;
  };
  try {
    await act(async () => { root.render(<App />); });
    const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
    await act(async () => { click(start); });
    const appa = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Appa"));
    await act(async () => { click(appa); });
    const scroller = document.querySelector("[data-app-scroll]");
    const vision = [...document.querySelectorAll("button")].find((button) => button.getAttribute("data-system-key") === "vision" && !button.closest("svg"));
    assert.ok(vision, "Vision is on the member page");
    await act(async () => {
      vision.focus();
      click(vision);
    });
    assert.ok(document.querySelector("[role='dialog']"), "the system detail opens");
    scroller.scrollTop = 0;
    globalThis.setTimeout = clockSetTimeout;
    globalThis.clearTimeout = clockClearTimeout;
    globalThis.setInterval = clockSetInterval;
    globalThis.clearInterval = clockClearInterval;
    dom.window.setTimeout = clockSetTimeout;
    dom.window.clearTimeout = clockClearTimeout;
    dom.window.setInterval = clockSetInterval;
    dom.window.clearInterval = clockClearInterval;
    const wheel = () => scroller.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 40 }));
    await act(async () => {
      wheel();
      scroller.scrollTop = 80;
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      scroller.dispatchEvent(at("pointerdown"));
      advance(120);
    });
    assert.equal(scroller.scrollTop, 80, "the first wheel settles at the swipe offset while the pointer is still down");
    await act(async () => {
      wheel();
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      document.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    assert.equal(document.querySelector("[role='dialog']"), null, "Escape closes the detail during the second wheel");
    assert.equal(document.activeElement, vision, "focus returns to the opener while the wheel is still settling");
    await act(async () => {
      scroller.dispatchEvent(at("pointerup"));
      advance(120);
    });
    assert.equal(document.activeElement, vision, "focus returns to the opener");
    assert.equal(scroller.scrollTop, 80, "focus returns at the swipe offset after the clamped second wheel settles");
    await act(async () => { click(vision); });
    assert.ok(document.querySelector("[role='dialog']"), "the system detail opens again with the reveal already settled");
    scroller.scrollTop = 0;
    await act(async () => {
      wheel();
      scroller.scrollTop = 80;
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      scroller.dispatchEvent(at("pointerdown"));
      advance(120);
    });
    await act(async () => {
      wheel();
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      document.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    assert.equal(document.querySelector("[role='dialog']"), null, "Escape closes the detail again during the settled reveal");
    assert.equal(document.activeElement, vision, "focus returns to the opener while that wheel is still settling");
    await act(async () => {
      scroller.dispatchEvent(at("pointerup"));
      advance(120);
    });
    assert.equal(scroller.scrollTop, 80, "the settled reveal leaves the opener at the swipe offset");
    await act(async () => { vision.blur(); });
    scroller.scrollTop = 80;
    await act(async () => { vision.focus(); });
    assert.equal(document.activeElement, vision, "a later focus lands on the opener again");
    assert.notEqual(scroller.scrollTop, 80, "a later focus of the opener reveals it");
    scroller.scrollTop = 80;
    const hearing = [...document.querySelectorAll("button")].find((button) => button.getAttribute("data-system-key") === "hearing" && !button.closest("svg"));
    assert.ok(hearing, "Hearing is on the member page");
    await act(async () => { hearing.focus(); });
    assert.equal(document.activeElement, hearing, "a later focus lands on Hearing");
    assert.notEqual(scroller.scrollTop, 80, "a later focus reveals Hearing");
    advance(0);
    await act(async () => { root.unmount(); });
    advance(0);
  } finally {
    restoreClock();
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    delete dom.window.SVGElement.prototype.getBoundingClientRect;
    dom.window.close();
  }
});

test("a clamped wheel that settles before the dialog closes still reveals the opener", async () => {
  const dom = installDom();
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 300, width: 320, height: 300, toJSON() { return this; },
  });
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 300, width: 320, height: 300, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") && !this.closest("svg")) {
      return { x: 20, y: 500, top: 500, left: 20, right: 200, bottom: 540, width: 180, height: 40, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  const at = (type) => new dom.window.PointerEvent(type, { bubbles: true, button: 0, pointerId: 4, isPrimary: true, pointerType: "touch" });
  const click = (el) => el.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  const originals = {
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
    setInterval: globalThis.setInterval,
    clearInterval: globalThis.clearInterval,
    windowSetTimeout: dom.window.setTimeout,
    windowClearTimeout: dom.window.clearTimeout,
    windowSetInterval: dom.window.setInterval,
    windowClearInterval: dom.window.clearInterval,
  };
  let now = 0;
  let nextId = 1;
  const timers = new Map();
  const schedule = (fn, delay, repeat) => {
    const id = nextId++;
    const wait = Math.max(0, Number(delay) || 0);
    timers.set(id, { id, fn, repeat, wait, at: now + wait });
    return id;
  };
  const clockSetTimeout = (fn, delay, ...args) => schedule(() => fn(...args), delay, false);
  const clockClearTimeout = (id) => { timers.delete(id); };
  const clockSetInterval = (fn, delay, ...args) => schedule(() => fn(...args), delay, true);
  const clockClearInterval = (id) => { timers.delete(id); };
  const advance = (ms) => {
    const target = now + ms;
    for (;;) {
      let soonest = null;
      for (const timer of timers.values()) {
        if (timer.at > target) continue;
        if (!soonest || timer.at < soonest.at || (timer.at === soonest.at && timer.id < soonest.id)) soonest = timer;
      }
      if (!soonest) break;
      now = soonest.at;
      if (soonest.repeat) soonest.at = now + soonest.wait;
      else timers.delete(soonest.id);
      soonest.fn();
    }
    now = target;
  };
  const restoreClock = () => {
    globalThis.setTimeout = originals.setTimeout;
    globalThis.clearTimeout = originals.clearTimeout;
    globalThis.setInterval = originals.setInterval;
    globalThis.clearInterval = originals.clearInterval;
    dom.window.setTimeout = originals.windowSetTimeout;
    dom.window.clearTimeout = originals.windowClearTimeout;
    dom.window.setInterval = originals.windowSetInterval;
    dom.window.clearInterval = originals.windowClearInterval;
  };
  try {
    await act(async () => { root.render(<App />); });
    const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
    await act(async () => { click(start); });
    const appa = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Appa"));
    await act(async () => { click(appa); });
    const scroller = document.querySelector("[data-app-scroll]");
    const vision = [...document.querySelectorAll("button")].find((button) => button.getAttribute("data-system-key") === "vision" && !button.closest("svg"));
    assert.ok(vision, "Vision is on the member page");
    await act(async () => {
      vision.focus();
      click(vision);
    });
    assert.ok(document.querySelector("[role='dialog']"), "the system detail opens");
    scroller.scrollTop = 0;
    globalThis.setTimeout = clockSetTimeout;
    globalThis.clearTimeout = clockClearTimeout;
    globalThis.setInterval = clockSetInterval;
    globalThis.clearInterval = clockClearInterval;
    dom.window.setTimeout = clockSetTimeout;
    dom.window.clearTimeout = clockClearTimeout;
    dom.window.setInterval = clockSetInterval;
    dom.window.clearInterval = clockClearInterval;
    const wheel = () => scroller.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 40 }));
    await act(async () => {
      wheel();
      scroller.scrollTop = 80;
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      scroller.dispatchEvent(at("pointerdown"));
      advance(120);
      wheel();
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      scroller.dispatchEvent(at("pointerup"));
      advance(120);
    });
    assert.ok(document.querySelector("[role='dialog']"), "the detail stays open after the wheel settles");
    scroller.scrollTop = 80;
    await act(async () => {
      document.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    assert.equal(document.querySelector("[role='dialog']"), null, "Escape closes the detail after the wheel settles");
    assert.equal(document.activeElement, vision, "focus returns to the opener after the settled wheel");
    assert.notEqual(scroller.scrollTop, 80, "closing the detail after the wheel settles reveals the opener");
    advance(0);
    await act(async () => { root.unmount(); });
    advance(0);
  } finally {
    restoreClock();
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    delete dom.window.SVGElement.prototype.getBoundingClientRect;
    dom.window.close();
  }
});

test("a clamped wheel that ends with no focus return still reveals the next focused control", async () => {
  const dom = installDom();
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 300, width: 320, height: 300, toJSON() { return this; },
  });
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 300, width: 320, height: 300, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") && !this.closest("svg")) {
      return { x: 20, y: 500, top: 500, left: 20, right: 200, bottom: 540, width: 180, height: 40, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  const at = (type) => new dom.window.PointerEvent(type, { bubbles: true, button: 0, pointerId: 4, isPrimary: true, pointerType: "touch" });
  const click = (el) => el.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  const originals = {
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
    setInterval: globalThis.setInterval,
    clearInterval: globalThis.clearInterval,
    windowSetTimeout: dom.window.setTimeout,
    windowClearTimeout: dom.window.clearTimeout,
    windowSetInterval: dom.window.setInterval,
    windowClearInterval: dom.window.clearInterval,
  };
  let now = 0;
  let nextId = 1;
  const timers = new Map();
  const schedule = (fn, delay, repeat) => {
    const id = nextId++;
    const wait = Math.max(0, Number(delay) || 0);
    timers.set(id, { id, fn, repeat, wait, at: now + wait });
    return id;
  };
  const clockSetTimeout = (fn, delay, ...args) => schedule(() => fn(...args), delay, false);
  const clockClearTimeout = (id) => { timers.delete(id); };
  const clockSetInterval = (fn, delay, ...args) => schedule(() => fn(...args), delay, true);
  const clockClearInterval = (id) => { timers.delete(id); };
  const advance = (ms) => {
    const target = now + ms;
    for (;;) {
      let soonest = null;
      for (const timer of timers.values()) {
        if (timer.at > target) continue;
        if (!soonest || timer.at < soonest.at || (timer.at === soonest.at && timer.id < soonest.id)) soonest = timer;
      }
      if (!soonest) break;
      now = soonest.at;
      if (soonest.repeat) soonest.at = now + soonest.wait;
      else timers.delete(soonest.id);
      soonest.fn();
    }
    now = target;
  };
  const restoreClock = () => {
    globalThis.setTimeout = originals.setTimeout;
    globalThis.clearTimeout = originals.clearTimeout;
    globalThis.setInterval = originals.setInterval;
    globalThis.clearInterval = originals.clearInterval;
    dom.window.setTimeout = originals.windowSetTimeout;
    dom.window.clearTimeout = originals.windowClearTimeout;
    dom.window.setInterval = originals.windowSetInterval;
    dom.window.clearInterval = originals.windowClearInterval;
  };
  try {
    await act(async () => { root.render(<App />); });
    const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
    await act(async () => { click(start); });
    const appa = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Appa"));
    await act(async () => { click(appa); });
    const scroller = document.querySelector("[data-app-scroll]");
    const hearing = [...document.querySelectorAll("button")].find((button) => button.getAttribute("data-system-key") === "hearing" && !button.closest("svg"));
    assert.ok(hearing, "Hearing is on the member page");
    scroller.scrollTop = 0;
    globalThis.setTimeout = clockSetTimeout;
    globalThis.clearTimeout = clockClearTimeout;
    globalThis.setInterval = clockSetInterval;
    globalThis.clearInterval = clockClearInterval;
    dom.window.setTimeout = clockSetTimeout;
    dom.window.clearTimeout = clockClearTimeout;
    dom.window.setInterval = clockSetInterval;
    dom.window.clearInterval = clockClearInterval;
    const wheel = () => scroller.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 40 }));
    await act(async () => {
      wheel();
      scroller.scrollTop = 80;
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      scroller.dispatchEvent(at("pointerdown"));
      advance(120);
      wheel();
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      scroller.dispatchEvent(at("pointerup"));
      advance(120);
    });
    assert.equal(scroller.scrollTop, 80, "the clamped wheel leaves the page at the swipe offset");
    await act(async () => { hearing.focus(); });
    assert.equal(document.activeElement, hearing, "the next focus lands on Hearing");
    assert.notEqual(scroller.scrollTop, 80, "the next focus reveals Hearing");
    scroller.scrollTop = 80;
    await act(async () => { hearing.blur(); });
    scroller.scrollTop = 80;
    await act(async () => { hearing.focus(); });
    assert.equal(document.activeElement, hearing, "Hearing takes focus again");
    assert.notEqual(scroller.scrollTop, 80, "focusing Hearing again reveals it");
    advance(0);
    await act(async () => { root.unmount(); });
    advance(0);
  } finally {
    restoreClock();
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    delete dom.window.SVGElement.prototype.getBoundingClientRect;
    dom.window.close();
  }
});

test("a label press and a connector press share the scroll tracker", async () => {
  const dom = installDom();
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: 480, bottom: 400, width: 480, height: 400, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 400, bottom: 400, width: 400, height: 400, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") === "vision") {
      return { x: 220, y: 40, top: 40, left: 220, right: 300, bottom: 64, width: 80, height: 24, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />
      </ScrollAndVoice>,
    );
  });
  const svg = document.querySelector("svg");
  useSvgCoordinates(svg);
  const label = document.querySelector('button[data-system-key="vision"]');
  const liver = document.querySelector('line[data-connector-key="liver"]');
  const scroller = document.querySelector("[data-app-scroll]");
  const at = (type, pointerId, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId, isPrimary: true,
  });
  await act(async () => {
    label.dispatchEvent(at("pointerdown", 1, 250, 50));
    liver.dispatchEvent(at("pointerdown", 2, 231.72, 147.23));
    dom.window.dispatchEvent(at("pointerup", 1, 20, 20));
    scroller.scrollTop = 48;
    scroller.scrollTop = 0;
    dom.window.dispatchEvent(at("pointerup", 2, 231.72, 147.23));
  });
  assert.deepEqual(opened, [], "ending the label first still cancels the connector after the scroll returns");

  await act(async () => {
    liver.dispatchEvent(at("pointerdown", 2, 231.72, 147.23));
    label.dispatchEvent(at("pointerdown", 1, 250, 50));
    dom.window.dispatchEvent(at("pointerup", 2, 300, 125));
    scroller.scrollTop = 36;
    scroller.scrollTop = 0;
    dom.window.dispatchEvent(at("pointerup", 1, 250, 50));
    label.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, detail: 1, clientX: 250, clientY: 50 }));
  });
  assert.deepEqual(opened, [], "ending the connector first still cancels the label after the scroll returns");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a stationary connector release covered after a resize does not open it", async () => {
  const dom = installDom();
  let width = 480;
  let observer = null;
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: width, bottom: 400, width, height: 400, toJSON() { return this; },
  });
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 400, bottom: 400, width: 400, height: 400, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; observer = this; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />
      </ScrollAndVoice>,
    );
  });
  const vision = document.querySelector('line[data-connector-key="vision"]');
  useSvgCoordinates(vision.ownerSVGElement);
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const at = (type) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: 280, clientY: 39, pointerId: 1, isPrimary: true,
  });
  document.elementFromPoint = () => vision;
  await act(async () => {
    vision.dispatchEvent(at("pointerdown"));
    width = 320;
    observer.callback([{ target: vision.ownerSVGElement, contentRect: vision.ownerSVGElement.getBoundingClientRect() }]);
    document.elementFromPoint = () => voice;
    dom.window.dispatchEvent(at("pointerup"));
    vision.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 280, clientY: 39,
    }));
  });
  assert.deepEqual(opened, [], "a stationary release covered by Voice does not open the connector");

  const scroller = document.querySelector("[data-app-scroll]");
  const section = document.createElement("button");
  section.type = "button";
  section.textContent = "Visit log";
  scroller.appendChild(section);
  document.elementFromPoint = () => section;
  await act(async () => {
    vision.dispatchEvent(at("pointerdown"));
    dom.window.dispatchEvent(at("pointerup"));
    vision.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 280, clientY: 39,
    }));
  });
  assert.ok(scroller.contains(section) && !vision.ownerSVGElement.contains(section));
  assert.deepEqual(opened, [], "a stationary release on another section of the page does not open the connector");

  document.elementFromPoint = () => vision;
  await act(async () => {
    vision.dispatchEvent(at("pointerdown"));
  });
  assert.equal(Object.prototype.hasOwnProperty.call(scroller, "scrollTop"), true, "the press watches the scroller");
  await act(async () => {
    dom.window.dispatchEvent(new dom.window.Event("blur"));
  });
  assert.equal(Object.prototype.hasOwnProperty.call(scroller, "scrollTop"), false, "blurring releases the scroll watch");
  const voiceClicks = [];
  voice.addEventListener("click", () => voiceClicks.push("voice"));
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    dom.window.dispatchEvent(at("pointerup"));
    vision.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 280, clientY: 39,
    }));
  });
  assert.deepEqual(opened, [], "a delayed release after the window blurs does not open the connector");

  await act(async () => {
    vision.dispatchEvent(at("pointerdown"));
    dom.window.dispatchEvent(new dom.window.Event("blur"));
    await new Promise((resolve) => setTimeout(resolve, 0));
    dom.window.dispatchEvent(at("pointerup"));
    voice.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
  });
  assert.deepEqual(voiceClicks, ["voice"], "a click outside the diagram still lands after an interrupted press with no click");
  assert.deepEqual(opened, []);

  await act(async () => {
    vision.dispatchEvent(at("pointerdown"));
    dom.window.dispatchEvent(at("pointerup"));
    vision.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 280, clientY: 39,
    }));
  });
  assert.deepEqual(opened, ["vision"], "a fresh press after the interrupted gesture still opens the connector");
  opened.length = 0;
  await act(async () => {
    vision.dispatchEvent(at("pointerdown"));
    dom.window.dispatchEvent(new dom.window.Event("blur"));
    await new Promise((resolve) => setTimeout(resolve, 0));
    dom.window.dispatchEvent(at("pointerup"));
    vision.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 0, clientX: 280, clientY: 39,
    }));
    voice.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
  });
  assert.deepEqual(opened, ["vision"], "a keyboard activation still opens the connector after an interrupted press");
  assert.deepEqual(voiceClicks, ["voice", "voice"], "the keyboard activation does not swallow the next click");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("an interrupted press that never lifts drops its active state", async () => {
  const dom = installDom();
  let width = 480;
  let notify = () => {};
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: width, bottom: 400, width, height: 400, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) { notify = () => callback([]); }
    observe() { notify(); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 400, bottom: 400, width: 400, height: 400, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") === "vision") {
      return { x: 220, y: 40, top: 40, left: 220, right: 300, bottom: 64, width: 80, height: 24, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />
      </ScrollAndVoice>,
    );
  });
  const svg = document.querySelector("svg");
  useSvgCoordinates(svg);
  const connector = document.querySelector('line[data-connector-key="vision"]');
  const label = document.querySelector('button[data-system-key="vision"]');
  const scroller = document.querySelector("[data-app-scroll]");
  const at = (type, pointerId, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId, isPrimary: true,
  });
  const click = (node, x, y) => node.dispatchEvent(new dom.window.MouseEvent("click", {
    bubbles: true, cancelable: true, detail: 1, clientX: x, clientY: y,
  }));
  await act(async () => {
    connector.dispatchEvent(at("pointerdown", 1, 280, 39));
    label.dispatchEvent(at("pointerdown", 2, 250, 50));
    connector.dispatchEvent(at("pointerdown", 3, 280, 39));
    dom.window.dispatchEvent(new dom.window.Event("blur"));
    click(connector, 280, 39);
    click(label, 250, 50);
    width = 320;
    notify();
  });
  assert.equal(Object.prototype.hasOwnProperty.call(scroller, "scrollTop"), false, "blurring releases the scroll watch without a pointerup");
  assert.deepEqual(opened, [], "clicks after an abandoned press stay closed");

  await act(async () => {
    connector.dispatchEvent(at("pointerdown", 4, 280, 39));
    dom.window.dispatchEvent(at("pointerup", 4, 280, 39));
    click(connector, 280, 39);
  });
  assert.deepEqual(opened, ["vision"], "a later press still opens the connector");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a cancelled connector release does not swallow the next activation", async () => {
  const dom = installDom();
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: 480, bottom: 400, width: 480, height: 400, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  const opened = [];
  const voiceClicks = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => voiceClicks.push("voice")}>
        <BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />
      </ScrollAndVoice>,
    );
  });
  const liver = document.querySelector('line[data-connector-key="liver"]');
  useSvgCoordinates(liver.ownerSVGElement);
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const at = (type, x, y, pointerId = 1) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId, isPrimary: true,
  });
  await act(async () => {
    liver.dispatchEvent(at("pointerdown", 231.72, 147.23));
    dom.window.dispatchEvent(at("pointerup", 300, 125));
    voice.dispatchEvent(at("pointerdown", 270, 360, 8));
    voice.dispatchEvent(at("pointerup", 270, 360, 8));
    voice.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 270, clientY: 360,
    }));
  });
  assert.deepEqual(opened, [], "the off-stroke release does not open the connector");
  assert.deepEqual(voiceClicks, ["voice"], "a click outside the diagram still lands when the release emits none");

  await act(async () => {
    liver.dispatchEvent(at("pointerdown", 231.72, 147.23, 1));
    dom.window.dispatchEvent(at("pointerup", 300, 125, 1));
    liver.dispatchEvent(new dom.window.PointerEvent("click", {
      bubbles: true, cancelable: true, detail: 1, pointerId: 2, clientX: 231.72, clientY: 147.23,
    }));
  });
  assert.deepEqual(opened, ["liver"], "a click from another pointer still opens the connector");
  opened.length = 0;
  await act(async () => {
    liver.dispatchEvent(at("pointerdown", 231.72, 147.23));
    dom.window.dispatchEvent(at("pointerup", 300, 125));
    liver.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 0, clientX: 231.72, clientY: 147.23,
    }));
  });
  assert.deepEqual(opened, ["liver"], "a keyboard click still opens the connector");
  opened.length = 0;

  const vision = document.querySelector('line[data-connector-key="vision"]');
  await act(async () => {
    vision.dispatchEvent(at("pointerdown", 280, 39, 1));
    dom.window.dispatchEvent(new dom.window.Event("blur"));
    dom.window.dispatchEvent(at("pointerup", 280, 39, 1));
    voice.dispatchEvent(at("pointerdown", 270, 360, 8));
    voice.dispatchEvent(at("pointerup", 270, 360, 8));
    voice.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 270, clientY: 360,
    }));
    vision.dispatchEvent(new dom.window.PointerEvent("click", {
      bubbles: true, cancelable: true, detail: 1, pointerId: 2, clientX: 280, clientY: 39,
    }));
    vision.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 280, clientY: 39,
    }));
  });
  assert.deepEqual(voiceClicks, ["voice", "voice"], "Voice still receives its click before the interrupted gesture's click");
  assert.deepEqual(opened, ["vision"], "another pointer opens the connector, and the interrupted click stays cancelled");
  opened.length = 0;

  await act(async () => {
    vision.dispatchEvent(at("pointerdown", 280, 39, 1));
    liver.dispatchEvent(at("pointerdown", 231.72, 147.23, 2));
    dom.window.dispatchEvent(new dom.window.Event("blur"));
    dom.window.dispatchEvent(at("pointerup", 280, 39, 1));
    dom.window.dispatchEvent(at("pointerup", 231.72, 147.23, 2));
    vision.dispatchEvent(new dom.window.PointerEvent("click", {
      bubbles: true, cancelable: true, detail: 1, pointerId: 1, clientX: 280, clientY: 39,
    }));
    liver.dispatchEvent(new dom.window.PointerEvent("click", {
      bubbles: true, cancelable: true, detail: 1, pointerId: 2, clientX: 231.72, clientY: 147.23,
    }));
  });
  assert.deepEqual(opened, [], "two cancelled releases both stay closed when their clicks arrive together");

  await act(async () => {
    vision.dispatchEvent(at("pointerdown", 280, 39, 1));
    vision.dispatchEvent(at("pointerdown", 280, 39, 2));
    dom.window.dispatchEvent(new dom.window.Event("blur"));
    dom.window.dispatchEvent(at("pointerup", 280, 39, 1));
    dom.window.dispatchEvent(at("pointerup", 280, 39, 2));
    vision.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 280, clientY: 39,
    }));
    vision.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 280, clientY: 39,
    }));
  });
  assert.deepEqual(opened, [], "two cancelled releases on one connector stay closed when the clicks have no pointer id");

  await act(async () => {
    vision.dispatchEvent(at("pointerdown", 280, 39, 1));
    vision.dispatchEvent(at("pointerdown", 280, 39, 2));
    dom.window.dispatchEvent(new dom.window.Event("blur"));
    dom.window.dispatchEvent(at("pointerup", 280, 39, 1));
    dom.window.dispatchEvent(at("pointerup", 280, 39, 2));
    vision.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 280, clientY: 39,
    }));
    vision.dispatchEvent(new dom.window.PointerEvent("click", {
      bubbles: true, cancelable: true, detail: 1, pointerId: 1, clientX: 280, clientY: 39,
    }));
    vision.dispatchEvent(new dom.window.PointerEvent("click", {
      bubbles: true, cancelable: true, detail: 1, pointerId: 2, clientX: 280, clientY: 39,
    }));
  });
  assert.deepEqual(opened, [], "an anonymous click leaves the other pointer's cancelled connector closed");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a cancelled label press does not swallow another pointer", async () => {
  const dom = installDom();
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: 480, bottom: 300, width: 480, height: 300, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") === "vision") {
      return { x: 220, y: 40, top: 40, left: 220, right: 300, bottom: 64, width: 80, height: 24, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />
      </ScrollAndVoice>,
    );
  });
  const label = document.querySelector('button[data-system-key="vision"]');
  const at = (type, pointerId) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: 250, clientY: 50, pointerId, isPrimary: true,
  });
  await act(async () => {
    label.dispatchEvent(at("pointerdown", 1));
    dom.window.dispatchEvent(new dom.window.Event("blur"));
    dom.window.dispatchEvent(at("pointerup", 1));
    label.dispatchEvent(new dom.window.PointerEvent("click", {
      bubbles: true, cancelable: true, detail: 1, pointerId: 2, clientX: 250, clientY: 50,
    }));
    label.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 250, clientY: 50,
    }));
  });
  assert.deepEqual(opened, ["vision"], "another pointer opens the label, and the interrupted click stays cancelled");
  opened.length = 0;

  const liver = document.querySelector('button[data-system-key="liver"]');
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    const key = this.getAttribute?.("data-system-key");
    if (this.tagName === "BUTTON" && key === "vision") {
      return { x: 220, y: 40, top: 40, left: 220, right: 300, bottom: 64, width: 80, height: 24, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && key === "liver") {
      return { x: 220, y: 120, top: 120, left: 220, right: 300, bottom: 144, width: 80, height: 24, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const atLabel = (type, pointerId, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: 250, clientY: y, pointerId, isPrimary: true,
  });
  await act(async () => {
    label.dispatchEvent(atLabel("pointerdown", 1, 50));
    liver.dispatchEvent(atLabel("pointerdown", 2, 130));
    dom.window.dispatchEvent(new dom.window.Event("blur"));
    dom.window.dispatchEvent(atLabel("pointerup", 1, 50));
    dom.window.dispatchEvent(atLabel("pointerup", 2, 130));
    label.dispatchEvent(new dom.window.PointerEvent("click", {
      bubbles: true, cancelable: true, detail: 1, pointerId: 1, clientX: 250, clientY: 50,
    }));
    liver.dispatchEvent(new dom.window.PointerEvent("click", {
      bubbles: true, cancelable: true, detail: 1, pointerId: 2, clientX: 250, clientY: 130,
    }));
  });
  assert.deepEqual(opened, [], "two cancelled label releases both stay closed when their clicks arrive together");

  await act(async () => {
    label.dispatchEvent(atLabel("pointerdown", 1, 50));
    label.dispatchEvent(atLabel("pointerdown", 2, 50));
    dom.window.dispatchEvent(new dom.window.Event("blur"));
    dom.window.dispatchEvent(atLabel("pointerup", 1, 50));
    dom.window.dispatchEvent(atLabel("pointerup", 2, 50));
    label.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 250, clientY: 50,
    }));
    label.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 250, clientY: 50,
    }));
  });
  assert.deepEqual(opened, [], "two cancelled releases on one label stay closed when the clicks have no pointer id");

  await act(async () => {
    label.dispatchEvent(atLabel("pointerdown", 1, 50));
    label.dispatchEvent(atLabel("pointerdown", 2, 50));
    dom.window.dispatchEvent(new dom.window.Event("blur"));
    dom.window.dispatchEvent(atLabel("pointerup", 1, 50));
    dom.window.dispatchEvent(atLabel("pointerup", 2, 50));
    const unnamedDown = new dom.window.MouseEvent("pointerdown", {
      bubbles: true, button: 0, clientX: 250, clientY: 50,
    });
    label.dispatchEvent(unnamedDown);
    label.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 250, clientY: 50,
    }));
    label.dispatchEvent(new dom.window.PointerEvent("click", {
      bubbles: true, cancelable: true, detail: 1, pointerId: 1, clientX: 250, clientY: 50,
    }));
    label.dispatchEvent(new dom.window.PointerEvent("click", {
      bubbles: true, cancelable: true, detail: 1, pointerId: 2, clientX: 250, clientY: 50,
    }));
  });
  assert.deepEqual(opened, [], "an anonymous click leaves both cancelled label presses closed");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a reused pointer suppresses the interrupted label click and the new press opens once", async () => {
  const dom = installDom();
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: 480, bottom: 300, width: 480, height: 300, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") === "vision") {
      return { x: 220, y: 40, top: 40, left: 220, right: 300, bottom: 64, width: 80, height: 24, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />
      </ScrollAndVoice>,
    );
  });
  const label = document.querySelector('button[data-system-key="vision"]');
  const at = (type, pointerId) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: 250, clientY: 50, pointerId, isPrimary: true,
  });
  const unnamedClick = () => new dom.window.MouseEvent("click", {
    bubbles: true, cancelable: true, detail: 1, clientX: 250, clientY: 50,
  });
  await act(async () => {
    label.dispatchEvent(at("pointerdown", 1));
    dom.window.dispatchEvent(new dom.window.Event("blur"));
    label.dispatchEvent(at("pointerdown", 1));
    label.dispatchEvent(unnamedClick());
  });
  assert.deepEqual(opened, [], "the interrupted click stays closed when that pointer starts again");
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  await act(async () => {
    dom.window.dispatchEvent(at("pointerup", 1));
    label.dispatchEvent(unnamedClick());
  });
  assert.deepEqual(opened, ["vision"], "the new press on that pointer opens the label once");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a reused label pointer keeps the interrupted click closed after the timer", async () => {
  const dom = installDom();
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: 480, bottom: 300, width: 480, height: 300, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") === "vision") {
      return { x: 220, y: 40, top: 40, left: 220, right: 300, bottom: 64, width: 80, height: 24, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />
      </ScrollAndVoice>,
    );
  });
  const label = document.querySelector('button[data-system-key="vision"]');
  const at = (type) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: 250, clientY: 50, pointerId: 1, isPrimary: true,
  });
  const identifiedClick = () => new dom.window.PointerEvent("click", {
    bubbles: true, cancelable: true, detail: 1, pointerId: 1, clientX: 250, clientY: 50,
  });
  await act(async () => {
    label.dispatchEvent(at("pointerdown"));
    dom.window.dispatchEvent(new dom.window.Event("blur"));
    label.dispatchEvent(at("pointerdown"));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  await act(async () => {
    label.dispatchEvent(identifiedClick());
    label.dispatchEvent(identifiedClick());
  });
  assert.deepEqual(opened, [], "the interrupted click stays closed after the timer while the new press is held");
  await act(async () => {
    dom.window.dispatchEvent(at("pointerup"));
    label.dispatchEvent(identifiedClick());
  });
  assert.deepEqual(opened, ["vision"], "the new press opens the label once after it lifts");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a reused pointer on another control keeps the interrupted label click closed", async () => {
  const dom = installDom();
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: 480, bottom: 300, width: 480, height: 300, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") === "vision") {
      return { x: 220, y: 40, top: 40, left: 220, right: 300, bottom: 64, width: 80, height: 24, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />
      </ScrollAndVoice>,
    );
  });
  const label = document.querySelector('button[data-system-key="vision"]');
  const connector = document.querySelector('line[data-connector-key="vision"]');
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  useSvgCoordinates(connector.ownerSVGElement);
  const at = (type, pointerId = 1) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: 250, clientY: 50, pointerId, isPrimary: true,
  });
  const connectorAt = (type) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: 280, clientY: 39, pointerId: 1, isPrimary: true,
  });
  const staleClick = () => new dom.window.PointerEvent("click", {
    bubbles: true, cancelable: true, detail: 1, pointerId: 1, clientX: 250, clientY: 50,
  });
  await act(async () => {
    label.dispatchEvent(at("pointerdown"));
    dom.window.dispatchEvent(new dom.window.Event("blur"));
    voice.dispatchEvent(at("pointerdown"));
    label.dispatchEvent(staleClick());
    label.dispatchEvent(staleClick());
  });
  assert.deepEqual(opened, [], "repeated clicks stay closed while the footer press is held");
  await act(async () => {
    voice.dispatchEvent(at("pointerup"));
  });
  assert.deepEqual(opened, [], "lifting the footer press leaves the original label closed");
  await act(async () => {
    label.dispatchEvent(at("pointerdown"));
    dom.window.dispatchEvent(new dom.window.Event("blur"));
    connector.dispatchEvent(connectorAt("pointerdown"));
    label.dispatchEvent(staleClick());
    label.dispatchEvent(staleClick());
  });
  assert.deepEqual(opened, [], "repeated clicks stay closed while the connector press is held");
  await act(async () => {
    connector.dispatchEvent(connectorAt("pointercancel"));
  });
  assert.deepEqual(opened, [], "ending the connector press leaves the original label closed");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("releasing a different label keeps the interrupted label click closed", async () => {
  const dom = installDom();
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: 480, bottom: 300, width: 480, height: 300, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") === "vision") {
      return { x: 220, y: 40, top: 40, left: 220, right: 300, bottom: 64, width: 80, height: 24, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") === "hearing") {
      return { x: 40, y: 90, top: 90, left: 40, right: 140, bottom: 114, width: 100, height: 24, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />
      </ScrollAndVoice>,
    );
  });
  const vision = document.querySelector('button[data-system-key="vision"]');
  const hearing = document.querySelector('button[data-system-key="hearing"]');
  const at = (type, clientX, clientY) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX, clientY, pointerId: 1, isPrimary: true,
  });
  const clickAt = (clientX, clientY) => new dom.window.PointerEvent("click", {
    bubbles: true, cancelable: true, detail: 1, pointerId: 1, clientX, clientY,
  });
  await act(async () => {
    vision.dispatchEvent(at("pointerdown", 250, 50));
    dom.window.dispatchEvent(new dom.window.Event("blur"));
    hearing.dispatchEvent(at("pointerdown", 80, 100));
    hearing.dispatchEvent(at("pointerup", 80, 100));
    hearing.dispatchEvent(clickAt(80, 100));
    vision.dispatchEvent(clickAt(250, 50));
  });
  assert.deepEqual(opened, ["hearing"], "the released label opens once and the interrupted label stays closed");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("interrupting a second label keeps both interrupted clicks closed", async () => {
  const dom = installDom();
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: 480, bottom: 300, width: 480, height: 300, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") === "vision") {
      return { x: 220, y: 40, top: 40, left: 220, right: 300, bottom: 64, width: 80, height: 24, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") === "hearing") {
      return { x: 40, y: 90, top: 90, left: 40, right: 140, bottom: 114, width: 100, height: 24, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />
      </ScrollAndVoice>,
    );
  });
  const vision = document.querySelector('button[data-system-key="vision"]');
  const hearing = document.querySelector('button[data-system-key="hearing"]');
  const at = (type, clientX, clientY) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX, clientY, pointerId: 1, isPrimary: true,
  });
  const clickAt = (clientX, clientY) => new dom.window.PointerEvent("click", {
    bubbles: true, cancelable: true, detail: 1, pointerId: 1, clientX, clientY,
  });
  await act(async () => {
    vision.dispatchEvent(at("pointerdown", 250, 50));
    dom.window.dispatchEvent(new dom.window.Event("blur"));
    hearing.dispatchEvent(at("pointerdown", 80, 100));
    dom.window.dispatchEvent(new dom.window.Event("blur"));
    vision.dispatchEvent(clickAt(250, 50));
    hearing.dispatchEvent(clickAt(80, 100));
  });
  assert.deepEqual(opened, [], "both interrupted clicks stay closed");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a reused pointer's identified click opens the label without waiting", async () => {
  const dom = installDom();
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: 480, bottom: 300, width: 480, height: 300, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") === "vision") {
      return { x: 220, y: 40, top: 40, left: 220, right: 300, bottom: 64, width: 80, height: 24, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />
      </ScrollAndVoice>,
    );
  });
  const label = document.querySelector('button[data-system-key="vision"]');
  const at = (type) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: 250, clientY: 50, pointerId: 1, isPrimary: true,
  });
  const identifiedClick = () => new dom.window.PointerEvent("click", {
    bubbles: true, cancelable: true, detail: 1, pointerId: 1, clientX: 250, clientY: 50,
  });
  await act(async () => {
    label.dispatchEvent(at("pointerdown"));
    dom.window.dispatchEvent(new dom.window.Event("blur"));
    label.dispatchEvent(at("pointerdown"));
    label.dispatchEvent(identifiedClick());
    dom.window.dispatchEvent(at("pointerup"));
    label.dispatchEvent(identifiedClick());
  });
  assert.deepEqual(opened, ["vision"], "the click before the lift stays closed and the new pointer's click opens the label once");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a completed tap with another pointer opens the label from a click without a pointer id", async () => {
  const dom = installDom();
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: 480, bottom: 300, width: 480, height: 300, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") === "vision") {
      return { x: 220, y: 40, top: 40, left: 220, right: 300, bottom: 64, width: 80, height: 24, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />
      </ScrollAndVoice>,
    );
  });
  const label = document.querySelector('button[data-system-key="vision"]');
  const at = (type, pointerId) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: 250, clientY: 50, pointerId, isPrimary: true,
  });
  await act(async () => {
    label.dispatchEvent(at("pointerdown", 1));
    dom.window.dispatchEvent(new dom.window.Event("blur"));
    label.dispatchEvent(at("pointerdown", 2));
    dom.window.dispatchEvent(at("pointerup", 2));
    label.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 250, clientY: 50,
    }));
  });
  assert.deepEqual(opened, ["vision"], "the fresh tap opens the label once");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a reused pointer suppresses the interrupted connector click and the new press opens once", async () => {
  const dom = installDom();
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: 480, bottom: 400, width: 480, height: 400, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />
      </ScrollAndVoice>,
    );
  });
  const vision = document.querySelector('line[data-connector-key="vision"]');
  useSvgCoordinates(vision.ownerSVGElement);
  const at = (type) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: 280, clientY: 39, pointerId: 1, isPrimary: true,
  });
  const unnamedClick = () => new dom.window.MouseEvent("click", {
    bubbles: true, cancelable: true, detail: 1, clientX: 280, clientY: 39,
  });
  await act(async () => {
    vision.dispatchEvent(at("pointerdown"));
    dom.window.dispatchEvent(new dom.window.Event("blur"));
    vision.dispatchEvent(at("pointerdown"));
    vision.dispatchEvent(unnamedClick());
  });
  assert.deepEqual(opened, [], "the interrupted click stays closed when that pointer starts again");
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  await act(async () => {
    dom.window.dispatchEvent(at("pointerup"));
    vision.dispatchEvent(unnamedClick());
  });
  assert.deepEqual(opened, ["vision"], "the new press on that pointer opens the connector once");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a reused connector pointer keeps the interrupted click closed after the timer", async () => {
  const dom = installDom();
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: 480, bottom: 400, width: 480, height: 400, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />
      </ScrollAndVoice>,
    );
  });
  const vision = document.querySelector('line[data-connector-key="vision"]');
  useSvgCoordinates(vision.ownerSVGElement);
  const at = (type) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: 280, clientY: 39, pointerId: 1, isPrimary: true,
  });
  const identifiedClick = () => new dom.window.PointerEvent("click", {
    bubbles: true, cancelable: true, detail: 1, pointerId: 1, clientX: 280, clientY: 39,
  });
  await act(async () => {
    vision.dispatchEvent(at("pointerdown"));
    dom.window.dispatchEvent(new dom.window.Event("blur"));
    vision.dispatchEvent(at("pointerdown"));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  await act(async () => {
    vision.dispatchEvent(identifiedClick());
    vision.dispatchEvent(identifiedClick());
  });
  assert.deepEqual(opened, [], "the interrupted click stays closed after the timer while the new press is held");
  await act(async () => {
    dom.window.dispatchEvent(at("pointerup"));
    vision.dispatchEvent(identifiedClick());
  });
  assert.deepEqual(opened, ["vision"], "the new press opens the connector once after it lifts");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a completed connector keeps an interrupted connector's click closed after the release timer", async () => {
  const dom = installDom();
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: 480, bottom: 400, width: 480, height: 400, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />
      </ScrollAndVoice>,
    );
  });
  const vision = document.querySelector('line[data-connector-key="vision"]');
  const liver = document.querySelector('line[data-connector-key="liver"]');
  useSvgCoordinates(vision.ownerSVGElement);
  const at = (type, clientX, clientY) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX, clientY, pointerId: 1, isPrimary: true,
  });
  const clickAt = (clientX, clientY) => new dom.window.PointerEvent("click", {
    bubbles: true, cancelable: true, detail: 1, pointerId: 1, clientX, clientY,
  });
  await act(async () => {
    vision.dispatchEvent(at("pointerdown", 280, 39));
    dom.window.dispatchEvent(new dom.window.Event("blur"));
    liver.dispatchEvent(at("pointerdown", 210.3, 126.93));
    liver.dispatchEvent(at("pointerup", 210.3, 126.93));
  });
  assert.deepEqual(opened, ["liver"], "the completed connector opens once");
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  await act(async () => {
    vision.dispatchEvent(clickAt(280, 39));
  });
  assert.deepEqual(opened, ["liver"], "the interrupted connector stays closed after the release timer");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("an interrupted release and click after the old guard window stays closed", async () => {
  const dom = installDom();
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: 480, bottom: 400, width: 480, height: 400, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") === "vision") {
      return { x: 220, y: 40, top: 40, left: 220, right: 300, bottom: 64, width: 80, height: 24, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />
      </ScrollAndVoice>,
    );
  });
  const vision = document.querySelector('line[data-connector-key="vision"]');
  const label = document.querySelector('button[data-system-key="vision"]');
  useSvgCoordinates(vision.ownerSVGElement);
  const at = (type, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId: 1, isPrimary: true,
  });
  const clickAt = (x, y) => new dom.window.PointerEvent("click", {
    bubbles: true, cancelable: true, detail: 1, pointerId: 1, clientX: x, clientY: y,
  });
  await act(async () => {
    vision.dispatchEvent(at("pointerdown", 280, 39));
    dom.window.dispatchEvent(new dom.window.Event("blur"));
    await new Promise((resolve) => setTimeout(resolve, 1100));
    dom.window.dispatchEvent(at("pointerup", 280, 39));
    vision.dispatchEvent(clickAt(280, 39));
  });
  assert.deepEqual(opened, [], "a connector release and click after the old guard window stays closed");

  await act(async () => {
    vision.dispatchEvent(at("pointerdown", 280, 39));
    dom.window.dispatchEvent(at("pointerup", 280, 39));
    vision.dispatchEvent(clickAt(280, 39));
  });
  assert.deepEqual(opened, ["vision"], "a fresh connector press still opens after that late click");

  opened.length = 0;
  await act(async () => {
    label.dispatchEvent(at("pointerdown", 250, 50));
    dom.window.dispatchEvent(new dom.window.Event("blur"));
    await new Promise((resolve) => setTimeout(resolve, 1100));
    dom.window.dispatchEvent(at("pointerup", 250, 50));
    label.dispatchEvent(clickAt(250, 50));
  });
  assert.deepEqual(opened, [], "a label release and click after the old guard window stays closed");

  await act(async () => {
    label.dispatchEvent(at("pointerdown", 250, 50));
    dom.window.dispatchEvent(at("pointerup", 250, 50));
    label.dispatchEvent(clickAt(250, 50));
  });
  assert.deepEqual(opened, ["vision"], "a fresh label press still opens after that late click");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a stationary label release covered after a resize does not open it", async () => {
  const dom = installDom();
  let width = 480;
  let shifted = false;
  let notify = () => {};
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: width, bottom: 300, width, height: 300, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) { notify = () => callback([]); }
    observe() { notify(); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 300, width: 320, height: 300, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") === "vision") {
      const left = shifted ? 40 : 220;
      return { x: left, y: 40, top: 40, left, right: left + 80, bottom: 64, width: 80, height: 24, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />
      </ScrollAndVoice>,
    );
  });
  const label = document.querySelector('button[data-system-key="vision"]');
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const at = (type, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId: 1, isPrimary: true,
  });
  const click = new dom.window.MouseEvent("click", {
    bubbles: true, cancelable: true, detail: 1, clientX: 250, clientY: 50,
  });
  document.elementFromPoint = () => voice;
  await act(async () => {
    label.dispatchEvent(at("pointerdown", 250, 50));
    dom.window.dispatchEvent(at("pointerup", 250, 50));
    label.dispatchEvent(click);
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.deepEqual(opened, [], "a stationary label release covered by Voice does not open it");

  await act(async () => {
    label.dispatchEvent(at("pointerdown", 250, 50));
    width = 360;
    shifted = true;
    notify();
    document.elementFromPoint = () => voice;
    dom.window.dispatchEvent(at("pointerup", 250, 50));
    label.dispatchEvent(click);
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.deepEqual(opened, [], "a covered label does not open through the resize fallback");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a label resize under another dialog does not open the system", async () => {
  const dom = installDom();
  let width = 480;
  let shifted = false;
  let notify = () => {};
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: width, bottom: 300, width, height: 300, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) { notify = () => callback([]); }
    observe() { notify(); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 300, width: 320, height: 300, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") === "vision") {
      const left = shifted ? 40 : 220;
      return { x: left, y: 40, top: 40, left, right: left + 80, bottom: 64, width: 80, height: 24, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  document.body.innerHTML = "<div id=\"root\"></div><div id=\"nh-modal-root\"></div>";
  const opened = [];
  function MapWithDialog() {
    const [open, setOpen] = useState(false);
    useEffect(() => {
      window.__openOtherDialog = () => setOpen(true);
      return () => { delete window.__openOtherDialog; };
    }, []);
    return (
      <>
        <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
          <BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />
        </ScrollAndVoice>
        {open ? (
          <FrameLayer label="Records">
            <button type="button">Close</button>
          </FrameLayer>
        ) : null}
      </>
    );
  }
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(<MapWithDialog />);
  });
  const label = document.querySelector('button[data-system-key="vision"]');
  const at = (type, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId: 1, isPrimary: true,
  });
  await act(async () => {
    label.dispatchEvent(at("pointerdown", 250, 50));
    width = 360;
    shifted = true;
    notify();
    window.__openOtherDialog();
  });
  assert.ok(document.querySelector("[role='dialog'][aria-label='Records']"), "the other dialog is open");
  assert.equal(document.getElementById("root").inert, true, "the map sits in an inert layer");
  await act(async () => {
    dom.window.dispatchEvent(at("pointerup", 250, 50));
    label.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 250, clientY: 50,
    }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.deepEqual(opened, [], "releasing the resized label over another dialog does not open the system");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("an interrupted press lets the next keyboard focus reveal the row", async () => {
  const dom = installDom();
  const scrollHeight = 200;
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: scrollHeight, width: 320, height: scrollHeight, toJSON() { return this; } };
    }
    if (this.getAttribute("aria-label") === "Voice assistant") {
      const top = scrollHeight - 70;
      return { x: 250, y: top, top, left: 250, right: 304, bottom: top + 54, width: 54, height: 54, toJSON() { return this; } };
    }
    if (this.getAttribute("aria-label") === "Medical Expenses") {
      const scroller = this.closest("[data-app-scroll]");
      const top = 150 - (scroller?.scrollTop || 0);
      return { x: 220, y: top, top, left: 220, right: 300, bottom: top + 40, width: 80, height: 40, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const clicks = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="more" onVoice={() => {}}>
        <button type="button" aria-label="Medical Expenses" onClick={() => clicks.push("expenses")}>Medical Expenses</button>
      </ScrollAndVoice>,
    );
  });
  const row = document.querySelector('button[aria-label="Medical Expenses"]');
  const scroller = document.querySelector("[data-app-scroll]");
  await act(async () => {
    row.dispatchEvent(new dom.window.Event("pointerdown", { bubbles: true }));
    row.focus();
  });
  assert.equal(scroller.scrollTop, 0, "the row stays put while the pointer is down");
  await act(async () => {
    dom.window.dispatchEvent(new dom.window.Event("blur"));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.ok(scroller.scrollTop > 0, "keyboard focus reveals the row after the window blurs");
  assert.deepEqual(clicks, [], "blurring does not activate the pressed row");

  scroller.scrollTop = 0;
  await act(async () => {
    row.dispatchEvent(new dom.window.Event("pointerdown", { bubbles: true }));
    row.blur();
  });
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
  await act(async () => {
    document.dispatchEvent(new dom.window.Event("visibilitychange"));
    row.focus();
  });
  assert.ok(scroller.scrollTop > 0, "keyboard focus reveals the row after the page hides");
  assert.deepEqual(clicks, []);

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a blur with no held press still reveals the focused row", async () => {
  const dom = installDom();
  const scrollHeight = 200;
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: scrollHeight, width: 320, height: scrollHeight, toJSON() { return this; } };
    }
    if (this.getAttribute("aria-label") === "Voice assistant") {
      const top = scrollHeight - 70;
      return { x: 250, y: top, top, left: 250, right: 304, bottom: top + 54, width: 54, height: 54, toJSON() { return this; } };
    }
    if (this.getAttribute("aria-label") === "Medical Expenses") {
      const scroller = this.closest("[data-app-scroll]");
      const top = 150 - (scroller?.scrollTop || 0);
      return { x: 220, y: top, top, left: 220, right: 300, bottom: top + 40, width: 80, height: 40, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="more" onVoice={() => {}}>
        <button type="button" aria-label="Medical Expenses">Medical Expenses</button>
      </ScrollAndVoice>,
    );
  });
  const row = document.querySelector('button[aria-label="Medical Expenses"]');
  const scroller = document.querySelector("[data-app-scroll]");
  scroller.scrollTop = 36;
  await act(async () => {
    row.focus();
    dom.window.dispatchEvent(new dom.window.Event("blur"));
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
    document.dispatchEvent(new dom.window.Event("visibilitychange"));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.ok(scroller.scrollTop > 36, "keyboard focus still reveals the row when the window blurs with no press");

  await act(async () => { root.unmount(); });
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
  assert.equal(opened[0]?.opener?.getAttribute("data-system-key"), "hearing");
  assert.equal(opened[0]?.opener?.getAttribute("aria-label"), "Hear, Good");
  const vision = listButtons.find((button) => button.getAttribute("data-system-key") === "vision");
  assert.ok(vision, "expected the Vision list button");
  assert.equal(vision.getAttribute("aria-label"), "Vision, Needs attention");
  assert.match(vision.textContent, /Needs attention/);
  const visionName = [...svg.querySelectorAll("text")].find((node) => node.textContent === "Vision");
  const visionGroup = visionName?.parentElement;
  const visionPill = visionGroup?.querySelector("rect");
  const visionStatus = [...(visionGroup?.querySelectorAll("text") || [])].find((node) => node.textContent === "Needs attention");
  assert.equal(visionGroup?.getAttribute("aria-hidden"), "true");
  assert.ok(visionPill, "expected the Vision label on the map");
  assert.ok(visionStatus, "expected the Vision status on the map");
  assert.ok(contrast(visionName.getAttribute("fill"), visionPill.getAttribute("fill")) >= 4.5);
  assert.ok(contrast(visionStatus.getAttribute("fill"), visionPill.getAttribute("fill")) >= 4.5);
  const visionCenter = {
    x: BODY_MAP_LAYOUT.rightBoxX + BODY_MAP_LAYOUT.rightBoxW / 2,
    y: SYSTEM_DEFS.find((system) => system.key === "vision").ly + BODY_MAP_LAYOUT.boxH / 2,
  };
  await act(async () => {
    visionPill.dispatchEvent(new window.MouseEvent("click", {
      bubbles: true,
      cancelable: true,
      clientX: visionCenter.x,
      clientY: visionCenter.y,
    }));
  });
  assert.equal(opened[1]?.key, "vision");
  assert.equal(opened[1]?.opener?.getAttribute("data-system-key"), "vision");
  assert.equal(svg.contains(opened[1]?.opener), false);
  await act(async () => {
    vision.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  assert.equal(opened[2]?.key, "vision");
  for (const button of listButtons) {
    const accent = button.querySelector("[aria-hidden='true']");
    assert.ok(accent, "each system keeps its status color as an accent");
    assert.ok(contrast(button.style.color, button.style.backgroundColor) >= 4.5);
    assert.notEqual(button.style.color, accent.style.backgroundColor);
  }

  await act(async () => {
    root.unmount();
  });
  dom.window.close();
});

function channels(color) {
  const hex = color.trim().match(/^#([0-9a-f]{6})$/i);
  if (hex) {
    return [0, 2, 4].map((start) => parseInt(hex[1].slice(start, start + 2), 16));
  }
  const rgb = color.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i);
  if (!rgb) throw new Error(`unparsed color ${color}`);
  return [1, 2, 3].map((index) => Number(rgb[index]));
}

function contrast(foreground, background) {
  const luminance = (color) => {
    const [red, green, blue] = channels(color).map((value) => {
      const channel = value / 255;
      return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return (0.2126 * red) + (0.7152 * green) + (0.0722 * blue);
  };
  const lighter = Math.max(luminance(foreground), luminance(background));
  const darker = Math.min(luminance(foreground), luminance(background));
  return (lighter + 0.05) / (darker + 0.05);
}

test("closing a system after the map layout changes focuses the matching button", async () => {
  const dom = installDom();
  let width = 480;
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    right: width,
    bottom: 300,
    width,
    height: 300,
    toJSON() { return this; },
  });
  const observers = [];
  dom.window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe(target) {
      this.target = target;
      this.callback([{ target, contentRect: target.getBoundingClientRect() }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div><div data-app-scroll><div id=\"root\"></div></div><div id=\"nh-modal-root\"></div></div>";
  const rootElement = document.getElementById("root");
  const root = createRoot(rootElement);
  const member = MEMBERS.find((item) => item.id === "appa");
  await act(async () => {
    root.render(<MemberDetail member={member} onBack={() => {}} goRecords={() => {}} />);
  });

  const svg = [...rootElement.querySelectorAll("svg")].find((el) => el.getAttribute("viewBox") === "0 0 400 340");
  const vision = [...svg.querySelectorAll("button")].find((button) => button.getAttribute("data-system-key") === "vision");
  assert.ok(vision, "expected the Vision label on the wide map");
  await act(async () => {
    vision.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  assert.ok(document.querySelector("[role='dialog']"), "the system detail opens");

  width = 320;
  await act(async () => {
    observers.forEach((observer) => {
      const target = observer.target;
      observer.callback([{ target, contentRect: target?.getBoundingClientRect?.() || { width, height: 300 } }]);
    });
  });
  assert.equal(vision.isConnected, false);

  await act(async () => {
    document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  });
  const active = document.activeElement;
  assert.equal(active?.getAttribute("data-system-key"), "vision");
  assert.equal(active?.getAttribute("aria-label"), "Vision, Needs attention");
  assert.equal(svg.contains(active), false);

  await act(async () => {
    root.unmount();
  });
  dom.window.close();
});

function overlaps(first, second) {
  return first.top < second.bottom && first.bottom > second.top && first.left < second.right && first.right > second.left;
}

test("resizing the map moves focus to the same system without opening it", async () => {
  const dom = installDom();
  let width = 480;
  let scrollHeight = 300;
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    right: width,
    bottom: 300,
    width,
    height: 300,
    toJSON() { return this; },
  });
  const observers = [];
  dom.window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe(target) {
      this.target = target;
      this.callback([{ target, contentRect: target.getBoundingClientRect() }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: scrollHeight, width: 320, height: scrollHeight, toJSON() { return this; } };
    }
    if (this.getAttribute("aria-label") === "Voice assistant") {
      const top = this.getAttribute("data-voice-docked") === "true" ? scrollHeight : scrollHeight - 70;
      return { x: 250, y: top, top, left: 250, right: 304, bottom: top + 54, width: 54, height: 54, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") && this.closest("svg")) {
      return { x: 220, y: 40, top: 40, left: 220, right: 300, bottom: 64, width: 80, height: 24, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key")) {
      const scroller = this.closest("[data-app-scroll]");
      const top = 500 - (scroller?.scrollTop || 0);
      return { x: 220, y: top, top, left: 220, right: 300, bottom: top + 40, width: 80, height: 40, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const rootElement = document.getElementById("root");
  const opened = [];
  const root = createRoot(rootElement);
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />
      </ScrollAndVoice>,
    );
  });

  const svg = rootElement.querySelector("svg");
  const vision = [...svg.querySelectorAll("button")].find((button) => button.getAttribute("data-system-key") === "vision");
  assert.ok(vision, "expected the Vision label on the wide map");
  await act(async () => {
    vision.focus();
  });

  const resize = async () => {
    await act(async () => {
      observers.forEach((observer) => {
        const target = observer.target;
        observer.callback([{ target, contentRect: target?.getBoundingClientRect?.() || { width, height: 300 } }]);
      });
    });
  };

  const clearOfVoice = () => {
    const button = document.activeElement;
    const scroller = document.querySelector("[data-app-scroll]");
    const voice = document.querySelector('button[aria-label="Voice assistant"]');
    const box = button.getBoundingClientRect();
    const view = scroller.getBoundingClientRect();
    const voiceBox = voice.getBoundingClientRect();
    assert.equal(document.querySelector("[role='dialog']"), null);
    assert.deepEqual(opened, []);
    assert.equal(button?.getAttribute("data-system-key"), "vision");
    assert.ok(box.left < voiceBox.right && box.right > voiceBox.left, "the control shares the voice button's horizontal band");
    assert.ok(box.top >= view.top && box.bottom <= view.bottom, "the focused button stays inside the scrollport");
    assert.equal(overlaps(box, voiceBox), false);
    return { button, voice };
  };

  width = 320;
  await resize();
  let placed = clearOfVoice();
  const focused = placed.button;
  assert.equal(svg.contains(focused), false);
  assert.equal(placed.voice.getAttribute("data-voice-docked"), "false");

  const scroller = document.querySelector("[data-app-scroll]");
  scrollHeight = 220;
  const coveredWhileFloating = focused.getBoundingClientRect();
  const raisedMic = placed.voice.getBoundingClientRect();
  assert.equal(overlaps(coveredWhileFloating, raisedMic), true, "shrinking the floating layout moves the mic over the focused control");
  const floatingScroll = scroller.scrollTop;
  await resize();
  placed = clearOfVoice();
  assert.equal(placed.button, focused);
  assert.equal(placed.voice.getAttribute("data-voice-docked"), "false");
  assert.ok(scroller.scrollTop > floatingScroll, "the focused control is scrolled clear of the floating mic");

  scrollHeight = 100;
  await resize();
  placed = clearOfVoice();
  assert.equal(placed.button, focused);
  assert.equal(placed.voice.getAttribute("data-voice-docked"), "true");
  assert.ok(placed.voice.getBoundingClientRect().top >= scroller.getBoundingClientRect().bottom);

  scrollHeight = 130;
  const coveredOnUndock = {
    top: focused.getBoundingClientRect().top,
    bottom: focused.getBoundingClientRect().bottom,
    left: focused.getBoundingClientRect().left,
    right: focused.getBoundingClientRect().right,
  };
  const floatingOnUndock = { top: scrollHeight - 70, bottom: scrollHeight - 16, left: 250, right: 304 };
  assert.equal(overlaps(coveredOnUndock, floatingOnUndock), true, "undocking just above the threshold puts the mic over the focused control");
  const dockedScroll = scroller.scrollTop;
  await resize();
  placed = clearOfVoice();
  assert.equal(placed.button, focused);
  assert.equal(placed.voice.getAttribute("data-voice-docked"), "false");
  assert.ok(scroller.scrollTop > dockedScroll, "undocking scrolls the focused control clear of the mic");

  scrollHeight = 180;
  width = 480;
  await resize();
  placed = clearOfVoice();
  assert.equal(svg.contains(placed.button), true);
  assert.equal(placed.voice.getAttribute("data-voice-docked"), "false");

  await act(async () => {
    root.unmount();
  });
  dom.window.close();
});

test("two resize notifications for the same layout keep focus on that system", async () => {
  const dom = installDom();
  let width = 480;
  const observers = [];
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: width, bottom: 300, width, height: 300, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe(target) {
      this.target = target;
      this.callback([{ target, contentRect: target.getBoundingClientRect() }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 400, width: 320, height: 400, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key")) {
      return { x: 16, y: 80, top: 80, left: 16, right: 200, bottom: 120, width: 184, height: 40, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <BodySystemMap memberId="appa" onSystemClick={() => {}} />
      </ScrollAndVoice>,
    );
  });
  const svg = document.querySelector("svg");
  const vision = svg.querySelector('button[data-system-key="vision"]');
  assert.ok(vision, "the wide map draws the Vision label");
  await act(async () => { vision.focus(); });
  assert.equal(document.activeElement, vision);
  width = 320;
  await act(async () => {
    observers.forEach((observer) => {
      const entry = [{ target: observer.target, contentRect: observer.target.getBoundingClientRect() }];
      observer.callback(entry);
      observer.callback(entry);
    });
  });
  const focused = document.activeElement;
  assert.equal(focused?.getAttribute("data-system-key"), "vision", "focus stays on Vision");
  assert.equal(svg.contains(focused), false, "focus moves to the list button for Vision");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a breakpoint change leaves focus that moved outside the map", async () => {
  const dom = installDom();
  let width = 480;
  const observers = [];
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: width, bottom: 300, width, height: 300, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe(target) {
      this.target = target;
      this.callback([{ target, contentRect: target.getBoundingClientRect() }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 240, width: 320, height: 240, toJSON() { return this; } };
    }
    if (this.getAttribute("aria-label") === "Voice assistant") {
      return { x: 250, y: 400, top: 400, left: 250, right: 304, bottom: 454, width: 54, height: 54, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key")) {
      return { x: 16, y: 200, top: 200, left: 16, right: 200, bottom: 248, width: 184, height: 48, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <BodySystemMap memberId="appa" onSystemClick={() => {}} />
      </ScrollAndVoice>,
    );
  });
  const svg = document.querySelector("svg");
  const vision = svg.querySelector('button[data-system-key="vision"]');
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const scroller = document.querySelector("[data-app-scroll]");
  assert.ok(vision, "the wide map draws the Vision label");
  assert.ok(voice, "the page has a control outside the map");
  await act(async () => { vision.focus(); });
  const scrollBefore = scroller.scrollTop;
  width = 320;
  await act(async () => {
    observers.forEach((observer) => {
      observer.callback([{ target: observer.target, contentRect: observer.target.getBoundingClientRect() }]);
    });
    voice.focus();
  });
  assert.equal(document.activeElement, voice, "focus stays on the control chosen during the layout change");
  assert.equal(scroller.scrollTop, scrollBefore, "the page stays where it was");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a breakpoint change follows focus to the system chosen before commit", async () => {
  const dom = installDom();
  let width = 480;
  const observers = [];
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: width, bottom: 300, width, height: 300, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe(target) {
      this.target = target;
      this.callback([{ target, contentRect: target.getBoundingClientRect() }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 400, width: 320, height: 400, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key")) {
      return { x: 16, y: 80, top: 80, left: 16, right: 200, bottom: 120, width: 184, height: 40, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <BodySystemMap memberId="appa" onSystemClick={() => {}} />
      </ScrollAndVoice>,
    );
  });
  const svg = document.querySelector("svg");
  const vision = svg.querySelector('button[data-system-key="vision"]');
  const dental = svg.querySelector('button[data-system-key="dental"]');
  assert.ok(vision, "the wide map draws the Vision label");
  assert.ok(dental, "the wide map draws the Dental label");
  await act(async () => { vision.focus(); });
  width = 320;
  await act(async () => {
    observers.forEach((observer) => {
      observer.callback([{ target: observer.target, contentRect: observer.target.getBoundingClientRect() }]);
    });
    dental.focus();
  });
  const focused = document.activeElement;
  assert.equal(focused?.getAttribute("data-system-key"), "dental", "focus follows Dental");
  assert.equal(svg.contains(focused), false, "focus lands on Dental's list button");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a press started after a queued breakpoint change still opens that label", async () => {
  const dom = installDom();
  let width = 480;
  const observers = [];
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: width, bottom: 300, width, height: 300, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe(target) {
      this.target = target;
      this.callback([{ target, contentRect: target.getBoundingClientRect() }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 400, width: 320, height: 400, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key")) {
      return { x: 16, y: 80, top: 80, left: 16, right: 200, bottom: 120, width: 184, height: 40, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />
      </ScrollAndVoice>,
    );
  });
  const svg = document.querySelector("svg");
  const vision = svg.querySelector('button[data-system-key="vision"]');
  assert.ok(vision, "the wide map draws the Vision label");
  const at = (type) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: 40, clientY: 90, pointerId: 1, isPrimary: true,
  });
  await act(async () => { vision.focus(); });
  width = 320;
  await act(async () => {
    observers.forEach((observer) => {
      observer.callback([{ target: observer.target, contentRect: observer.target.getBoundingClientRect() }]);
    });
    vision.dispatchEvent(at("pointerdown"));
  });
  assert.equal(vision.isConnected, true, "the pressed label stays mounted");
  assert.equal(document.activeElement, vision, "focus stays on the pressed label");
  await act(async () => {
    dom.window.dispatchEvent(at("pointerup"));
    vision.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 40, clientY: 90,
    }));
  });
  assert.deepEqual(opened, ["vision"], "the press opens Vision");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a breakpoint press still opens when the layout can commit between pointerup and click", async () => {
  const dom = installDom();
  let width = 480;
  const observers = [];
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: width, bottom: 300, width, height: 300, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe(target) {
      this.target = target;
      this.callback([{ target, contentRect: target.getBoundingClientRect() }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 400, width: 320, height: 400, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key")) {
      return { x: 16, y: 80, top: 80, left: 16, right: 200, bottom: 120, width: 184, height: 40, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />
      </ScrollAndVoice>,
    );
  });
  const svg = document.querySelector("svg");
  const vision = svg.querySelector('button[data-system-key="vision"]');
  const at = (type) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: 40, clientY: 90, pointerId: 1, isPrimary: true,
  });
  width = 320;
  await act(async () => {
    observers.forEach((observer) => {
      observer.callback([{ target: observer.target, contentRect: observer.target.getBoundingClientRect() }]);
    });
    vision.dispatchEvent(at("pointerdown"));
  });
  await act(async () => {
    dom.window.dispatchEvent(at("pointerup"));
  });
  assert.equal(vision.isConnected, true, "the pressed label stays mounted until the click");
  await act(async () => {
    vision.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 40, clientY: 90,
    }));
  });
  assert.deepEqual(opened, ["vision"], "the click opens Vision");
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.ok(document.querySelector("button.body-system-label"), "the compact list appears after the tap");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a breakpoint queued before a status-bar press still shows the compact list", async () => {
  const dom = installDom();
  let width = 480;
  const observers = [];
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: width, bottom: 300, width, height: 300, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe(target) {
      this.target = target;
      this.callback([{ target, contentRect: target.getBoundingClientRect() }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 400, width: 320, height: 400, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <>
        <button type="button" aria-label="Status bar">Status</button>
        <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
          <BodySystemMap memberId="appa" onSystemClick={() => {}} />
        </ScrollAndVoice>
      </>,
    );
  });
  const svg = document.querySelector("svg");
  assert.ok(svg.querySelector('button[data-system-key="vision"]'), "the wide map draws the Vision label");
  const status = document.querySelector('button[aria-label="Status bar"]');
  const at = (type) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: 8, clientY: 8, pointerId: 1, isPrimary: true,
  });
  width = 320;
  await act(async () => {
    observers.forEach((observer) => {
      observer.callback([{ target: observer.target, contentRect: observer.target.getBoundingClientRect() }]);
    });
    status.dispatchEvent(at("pointerdown"));
    dom.window.dispatchEvent(at("pointerup"));
  });
  assert.equal(svg.querySelector("button[data-system-key]"), null, "the narrow map hides the diagram labels");
  assert.ok(document.querySelector("button.body-system-label"), "the compact list is available after the status-bar press");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a queued docking change leaves the floating voice button in place until the press ends", async () => {
  const dom = installDom();
  let scrollHeight = 200;
  const observers = [];
  dom.window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe(target) {
      this.target = target;
      this.callback([{ target, contentRect: target.getBoundingClientRect() }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: scrollHeight, width: 320, height: scrollHeight, toJSON() { return this; } };
    }
    if (this.getAttribute("aria-label") === "Voice assistant") {
      const top = this.getAttribute("data-voice-docked") === "true" ? scrollHeight : scrollHeight - 70;
      return { x: 250, y: top, top, left: 250, right: 304, bottom: top + 54, width: 54, height: 54, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
        <button type="button">Home</button>
      </ScrollAndVoice>,
    );
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  assert.equal(voice.getAttribute("data-voice-docked"), "false");
  const at = (type) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: 270, clientY: scrollHeight - 40, pointerId: 1, isPrimary: true,
  });
  scrollHeight = 100;
  await act(async () => {
    observers.forEach((observer) => observer.callback([{ target: observer.target }]));
    voice.dispatchEvent(at("pointerdown"));
  });
  assert.equal(voice.getAttribute("data-voice-docked"), "false", "the voice button stays floating through the press");
  await act(async () => {
    voice.dispatchEvent(at("pointerup"));
    voice.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 270, clientY: scrollHeight - 40,
    }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.deepEqual(opened, ["voice"], "releasing the voice button activates it");
  assert.equal(voice.getAttribute("data-voice-docked"), "true", "the queued docking applies after the press");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a keyboard tab switch releases a pinned voice dock before the original pointer lifts", async () => {
  const dom = installDom();
  let scrollHeight = 200;
  const observers = [];
  dom.window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe(target) {
      this.target = target;
      this.callback([{ target, contentRect: target.getBoundingClientRect() }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: scrollHeight, width: 320, height: scrollHeight, toJSON() { return this; } };
    }
    if (this.getAttribute("aria-label") === "Voice assistant") {
      const top = this.getAttribute("data-voice-docked") === "true" ? scrollHeight : scrollHeight - 70;
      return { x: 250, y: top, top, left: 250, right: 304, bottom: top + 54, width: 54, height: 54, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const root = createRoot(document.getElementById("root"));
  function Harness() {
    const [page, setPage] = useState("home");
    return (
      <>
        <button type="button" aria-label="Reports" onClick={() => setPage("reports")}>Reports</button>
        <ScrollAndVoice scrollKey={page} onVoice={() => {}}>
          <button type="button">{page}</button>
        </ScrollAndVoice>
      </>
    );
  }
  await act(async () => {
    root.render(<Harness />);
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const reports = document.querySelector('button[aria-label="Reports"]');
  assert.equal(voice.getAttribute("data-voice-docked"), "false");
  const at = (type) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: 270, clientY: scrollHeight - 40, pointerId: 1, isPrimary: true,
  });
  scrollHeight = 100;
  await act(async () => {
    observers.forEach((observer) => observer.callback([{ target: observer.target }]));
    voice.dispatchEvent(at("pointerdown"));
  });
  assert.equal(voice.getAttribute("data-voice-docked"), "false", "the press pins the floating voice button");
  await act(async () => {
    reports.focus();
    reports.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    reports.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, detail: 0 }));
  });
  assert.equal(document.activeElement, reports, "the keyboard moved to Reports");
  assert.equal(voice.getAttribute("data-voice-docked"), "true", "the new page uses the docked voice button");
  await act(async () => {
    dom.window.dispatchEvent(at("pointerup"));
  });
  assert.equal(voice.getAttribute("data-voice-docked"), "true", "lifting the original pointer leaves the docked voice button");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a keyboard move within the same tab releases a pinned voice dock before the pointer lifts", async () => {
  const dom = installDom();
  let scrollHeight = 200;
  const observers = [];
  dom.window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe(target) {
      this.target = target;
      this.callback([{ target, contentRect: target.getBoundingClientRect() }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: scrollHeight, width: 320, height: scrollHeight, toJSON() { return this; } };
    }
    if (this.getAttribute("aria-label") === "Voice assistant") {
      const top = this.getAttribute("data-voice-docked") === "true" ? scrollHeight : scrollHeight - 70;
      return { x: 250, y: top, top, left: 250, right: 304, bottom: top + 54, width: 54, height: 54, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const root = createRoot(document.getElementById("root"));
  function Harness() {
    const [page, setPage] = useState("home");
    return (
      <>
        <button type="button" aria-label="Open member" onClick={() => setPage("member")}>Open member</button>
        <ScrollAndVoice scrollKey="home" screenKey={page} onVoice={() => {}}>
          <button type="button">{page}</button>
        </ScrollAndVoice>
      </>
    );
  }
  await act(async () => {
    root.render(<Harness />);
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const opener = document.querySelector('button[aria-label="Open member"]');
  assert.equal(voice.getAttribute("data-voice-docked"), "false");
  const at = (type) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: 270, clientY: scrollHeight - 40, pointerId: 1, isPrimary: true,
  });
  scrollHeight = 100;
  await act(async () => {
    observers.forEach((observer) => observer.callback([{ target: observer.target }]));
    voice.dispatchEvent(at("pointerdown"));
  });
  assert.equal(voice.getAttribute("data-voice-docked"), "false", "the press pins the floating voice button");
  await act(async () => {
    opener.focus();
    opener.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    opener.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, detail: 0 }));
  });
  assert.equal(document.activeElement, opener, "the keyboard opened the member page");
  assert.equal(voice.getAttribute("data-voice-docked"), "true", "the member page uses the docked voice button");
  await act(async () => {
    dom.window.dispatchEvent(at("pointerup"));
  });
  assert.equal(voice.getAttribute("data-voice-docked"), "true", "lifting the original pointer leaves the docked voice button");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a keyboard member open during a held Voice press shows system buttons without ResizeObserver", async () => {
  const dom = installDom();
  delete dom.window.ResizeObserver;
  delete globalThis.ResizeObserver;
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 240, width: 320, height: 240, toJSON() { return this; },
  });
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 400, width: 320, height: 400, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const root = createRoot(document.getElementById("root"));
  function Harness() {
    const [page, setPage] = useState("home");
    return (
      <>
        <button type="button" aria-label="Open member" onClick={() => setPage("member")}>Open member</button>
        <ScrollAndVoice scrollKey="home" screenKey={page} onVoice={() => {}}>
          {page === "member"
            ? <BodySystemMap memberId="appa" onSystemClick={() => {}} />
            : <button type="button">Home</button>}
        </ScrollAndVoice>
      </>
    );
  }
  await act(async () => {
    root.render(<Harness />);
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const opener = document.querySelector('button[aria-label="Open member"]');
  const at = (type) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: 270, clientY: 360, pointerId: 4, isPrimary: true,
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerdown"));
  });
  await act(async () => {
    opener.focus();
    opener.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    opener.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, detail: 0 }));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  const vision = document.querySelector('button[data-system-key="vision"]');
  assert.ok(vision, "the member map shows a Vision button");
  vision.focus();
  assert.equal(document.activeElement, vision, "the Vision button accepts keyboard focus");
  assert.equal(document.querySelectorAll("button[data-system-key]").length, SYSTEM_DEFS.length, "every body system has a button");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a Voice press released after a keyboard move stays closed", async () => {
  const dom = installDom();
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  function Harness() {
    const [page, setPage] = useState("home");
    return (
      <>
        <button type="button" aria-label="Open member" onClick={() => setPage("member")}>Open member</button>
        <ScrollAndVoice scrollKey="home" screenKey={page} onVoice={() => opened.push("voice")}>
          <button type="button">{page}</button>
        </ScrollAndVoice>
      </>
    );
  }
  await act(async () => { root.render(<Harness />); });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const opener = document.querySelector('button[aria-label="Open member"]');
  const at = (type) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: 270, clientY: 360, pointerId: 4, isPrimary: true,
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerdown"));
  });
  await act(async () => {
    opener.focus();
    opener.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    opener.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, detail: 0 }));
  });
  assert.equal(document.querySelector("[data-app-scroll] button").textContent, "member", "the keyboard opened the member screen");
  await act(async () => {
    voice.dispatchEvent(at("pointerup"));
    voice.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 270, clientY: 360,
    }));
  });
  assert.deepEqual(opened, [], "releasing Voice on the member screen stays closed");
  await act(async () => {
    voice.dispatchEvent(at("pointerdown"));
    voice.dispatchEvent(at("pointerup"));
    voice.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 270, clientY: 360,
    }));
  });
  assert.deepEqual(opened, ["voice"], "a fresh tap still opens Voice");
  opened.length = 0;
  await act(async () => {
    voice.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, detail: 0 }));
  });
  assert.deepEqual(opened, ["voice"], "a keyboard activation still opens Voice");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a second Voice press keeps the original pointer closed after a keyboard move", async () => {
  const dom = installDom();
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  function Harness() {
    const [page, setPage] = useState("home");
    return (
      <>
        <button type="button" aria-label="Open member" onClick={() => setPage("member")}>Open member</button>
        <ScrollAndVoice scrollKey="home" screenKey={page} onVoice={() => opened.push("voice")}>
          <button type="button">{page}</button>
        </ScrollAndVoice>
      </>
    );
  }
  await act(async () => { root.render(<Harness />); });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const opener = document.querySelector('button[aria-label="Open member"]');
  const at = (type, pointerId) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: 270, clientY: 360, pointerId, isPrimary: true,
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 4));
  });
  await act(async () => {
    opener.focus();
    opener.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    opener.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, detail: 0 }));
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 5));
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerup", 4));
    voice.dispatchEvent(new dom.window.PointerEvent("click", {
      bubbles: true, cancelable: true, detail: 1, pointerId: 4, clientX: 270, clientY: 360,
    }));
  });
  assert.equal(document.querySelector("[data-app-scroll] button").textContent, "member", "the keyboard opened the member screen");
  assert.deepEqual(opened, [], "the original Voice pointer stays closed after the second press");
  await act(async () => {
    voice.dispatchEvent(at("pointerup", 5));
    voice.dispatchEvent(new dom.window.PointerEvent("click", {
      bubbles: true, cancelable: true, detail: 1, pointerId: 5, clientX: 270, clientY: 360,
    }));
  });
  assert.deepEqual(opened, ["voice"], "the second Voice press still opens the assistant");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a completed Voice press opens when its click has no pointer id", async () => {
  const dom = installDom();
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  function Harness() {
    const [page, setPage] = useState("home");
    return (
      <>
        <button type="button" aria-label="Open member" onClick={() => setPage("member")}>Open member</button>
        <button type="button" aria-label="Open home" onClick={() => setPage("home")}>Open home</button>
        <ScrollAndVoice scrollKey="home" screenKey={page} onVoice={() => opened.push("voice")}>
          <button type="button">{page}</button>
        </ScrollAndVoice>
      </>
    );
  }
  await act(async () => { root.render(<Harness />); });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const opener = document.querySelector('button[aria-label="Open member"]');
  const home = document.querySelector('button[aria-label="Open home"]');
  const at = (type, pointerId) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: 270, clientY: 360, pointerId, isPrimary: true,
  });
  const anonymousClick = () => new dom.window.MouseEvent("click", {
    bubbles: true, cancelable: true, detail: 1, clientX: 270, clientY: 360,
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 4));
  });
  await act(async () => {
    opener.focus();
    opener.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    opener.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, detail: 0 }));
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerup", 4));
    voice.dispatchEvent(anonymousClick());
  });
  assert.equal(document.querySelector("[data-app-scroll] button").textContent, "member", "the keyboard opened the member screen");
  assert.deepEqual(opened, [], "the interrupted Voice click stays closed");
  await act(async () => {
    voice.dispatchEvent(new dom.window.PointerEvent("click", {
      bubbles: true, cancelable: true, detail: 1, pointerId: 4, clientX: 270, clientY: 360,
    }));
  });
  assert.deepEqual(opened, [], "the consumed pointer leaves the next click closed");
  await act(async () => {
    voice.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 0, clientX: 270, clientY: 360,
    }));
  });
  assert.deepEqual(opened, ["voice"], "a keyboard activation still opens after the consumed pointer");
  opened.length = 0;
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 6));
  });
  await act(async () => {
    home.focus();
    home.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    home.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, detail: 0 }));
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 5));
    voice.dispatchEvent(at("pointerup", 5));
    voice.dispatchEvent(anonymousClick());
  });
  assert.equal(document.querySelector("[data-app-scroll] button").textContent, "home", "the keyboard returned home");
  assert.deepEqual(opened, ["voice"], "a completed press opens Voice while another cancelled pointer is still down");
  opened.length = 0;
  await act(async () => {
    voice.dispatchEvent(at("pointerup", 6));
    voice.dispatchEvent(anonymousClick());
  });
  assert.deepEqual(opened, [], "the delayed click from the other cancelled pointer stays closed");
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 7));
  });
  await act(async () => {
    opener.focus();
    opener.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    opener.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, detail: 0 }));
  });
  await act(async () => {
    opener.dispatchEvent(at("pointerup", 7));
    voice.dispatchEvent(anonymousClick());
  });
  assert.deepEqual(opened, [], "a Voice click stays closed after the cancelled pointer lifts away from the button");
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 9));
    voice.dispatchEvent(at("pointerup", 9));
    voice.dispatchEvent(anonymousClick());
  });
  assert.deepEqual(opened, ["voice"], "a fresh tap opens after the cancelled pointer lifts away");
  opened.length = 0;
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 8));
  });
  await act(async () => {
    home.focus();
    home.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    home.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, detail: 0 }));
  });
  await act(async () => {
    voice.dispatchEvent(at("pointercancel", 8));
    voice.dispatchEvent(new dom.window.PointerEvent("click", {
      bubbles: true, cancelable: true, detail: 1, pointerId: 8, clientX: 270, clientY: 360,
    }));
  });
  assert.equal(document.querySelector("[data-app-scroll] button").textContent, "home", "the keyboard returned home again");
  assert.deepEqual(opened, [], "a Voice click stays closed after the cancelled pointer is cancelled");
  await act(async () => {
    voice.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 0, clientX: 270, clientY: 360,
    }));
  });
  assert.deepEqual(opened, ["voice"], "a keyboard activation still opens after the cancelled pointer");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a reused Voice pointer keeps the interrupted click closed until the new press lifts", async () => {
  const dom = installDom();
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  function Harness() {
    const [page, setPage] = useState("home");
    return (
      <>
        <button type="button" aria-label="Open member" onClick={() => setPage("member")}>Open member</button>
        <button type="button" aria-label="Open home" onClick={() => setPage("home")}>Open home</button>
        <ScrollAndVoice scrollKey="home" screenKey={page} onVoice={() => opened.push("voice")}>
          <button type="button">{page}</button>
        </ScrollAndVoice>
      </>
    );
  }
  await act(async () => { root.render(<Harness />); });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const opener = document.querySelector('button[aria-label="Open member"]');
  const home = document.querySelector('button[aria-label="Open home"]');
  const at = (type, pointerId) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: 270, clientY: 360, pointerId, isPrimary: true,
  });
  const identifiedClick = (pointerId) => new dom.window.PointerEvent("click", {
    bubbles: true, cancelable: true, detail: 1, pointerId, clientX: 270, clientY: 360,
  });
  const anonymousClick = () => new dom.window.MouseEvent("click", {
    bubbles: true, cancelable: true, detail: 1, clientX: 270, clientY: 360,
  });
  const openScreen = async (button) => {
    await act(async () => {
      button.focus();
      button.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      button.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, detail: 0 }));
    });
  };
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 4));
  });
  await openScreen(opener);
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 4));
    voice.dispatchEvent(identifiedClick(4));
    voice.dispatchEvent(identifiedClick(4));
  });
  assert.equal(document.querySelector("[data-app-scroll] button").textContent, "member", "the keyboard opened the member screen");
  assert.deepEqual(opened, [], "both interrupted clicks with that pointer id stay closed while the new press is held");
  await act(async () => {
    voice.dispatchEvent(at("pointerup", 4));
    voice.dispatchEvent(identifiedClick(4));
  });
  assert.deepEqual(opened, ["voice"], "the replacement press opens Voice after it lifts");
  opened.length = 0;
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 4));
  });
  await openScreen(home);
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 4));
    voice.dispatchEvent(anonymousClick());
    voice.dispatchEvent(anonymousClick());
  });
  assert.equal(document.querySelector("[data-app-scroll] button").textContent, "home", "the keyboard returned home");
  assert.deepEqual(opened, [], "both interrupted clicks without a pointer id stay closed while the new press is held");
  await act(async () => {
    voice.dispatchEvent(at("pointerup", 4));
    voice.dispatchEvent(anonymousClick());
  });
  assert.deepEqual(opened, ["voice"], "the replacement press opens Voice from a click without a pointer id after it lifts");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("releasing another control keeps the interrupted Voice click closed", async () => {
  const dom = installDom();
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
        <button type="button">Choose row</button>
      </ScrollAndVoice>,
    );
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const row = document.querySelector("[data-app-scroll] button");
  const at = (type) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: 20, clientY: 20, pointerId: 1, isPrimary: true,
  });
  const voiceAt = (type) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: 270, clientY: 360, pointerId: 1, isPrimary: true,
  });
  const voiceClick = () => new dom.window.PointerEvent("click", {
    bubbles: true, cancelable: true, detail: 1, pointerId: 1, clientX: 270, clientY: 360,
  });
  const anonymousClick = () => new dom.window.MouseEvent("click", {
    bubbles: true, cancelable: true, detail: 1, clientX: 270, clientY: 360,
  });
  await act(async () => {
    voice.dispatchEvent(voiceAt("pointerdown"));
    dom.window.dispatchEvent(new dom.window.Event("blur"));
    row.dispatchEvent(at("pointerdown"));
    row.dispatchEvent(at("pointerup"));
    voice.dispatchEvent(voiceClick());
    voice.dispatchEvent(anonymousClick());
  });
  assert.deepEqual(opened, [], "the interrupted Voice click stays closed with a pointer id and without one");
  await act(async () => {
    voice.dispatchEvent(voiceAt("pointerdown"));
    voice.dispatchEvent(voiceAt("pointerup"));
    voice.dispatchEvent(voiceClick());
  });
  assert.deepEqual(opened, ["voice"], "a fresh Voice press opens the assistant once");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a Voice release that produces no click keeps the interrupted click closed", async () => {
  const dom = installDom();
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
        <button type="button">Choose row</button>
      </ScrollAndVoice>,
    );
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const row = document.querySelector("[data-app-scroll] button");
  const voiceAt = (type, pointerId) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: 270, clientY: 360, pointerId, isPrimary: true,
  });
  const rowAt = (type, pointerId) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: 20, clientY: 20, pointerId, isPrimary: true,
  });
  const anonymousClick = () => new dom.window.MouseEvent("click", {
    bubbles: true, cancelable: true, detail: 1, clientX: 270, clientY: 360,
  });
  await act(async () => {
    voice.dispatchEvent(voiceAt("pointerdown", 4));
    dom.window.dispatchEvent(new dom.window.Event("blur"));
  });
  await act(async () => {
    voice.dispatchEvent(voiceAt("pointerdown", 3));
    voice.dispatchEvent(voiceAt("pointerup", 3));
    voice.dispatchEvent(anonymousClick());
  });
  assert.deepEqual(opened, ["voice"], "the release's own click still opens Voice");
  opened.length = 0;
  await act(async () => {
    voice.dispatchEvent(voiceAt("pointerdown", 5));
    voice.dispatchEvent(voiceAt("pointerup", 5));
    row.dispatchEvent(rowAt("pointerdown", 9));
    voice.dispatchEvent(anonymousClick());
  });
  assert.deepEqual(opened, ["voice"], "an unrelated press leaves the successful Voice click, and that click opens the assistant");
  opened.length = 0;
  await act(async () => {
    voice.dispatchEvent(voiceAt("pointerdown", 8));
    voice.dispatchEvent(voiceAt("pointerdown", 7));
    voice.dispatchEvent(voiceAt("pointerup", 7));
    dom.window.dispatchEvent(new dom.window.Event("blur"));
    voice.dispatchEvent(anonymousClick());
  });
  assert.deepEqual(opened, [], "an interrupted press keeps the interrupted click closed after a Voice release with no click");
  await act(async () => {
    voice.dispatchEvent(voiceAt("pointerdown", 10));
    voice.dispatchEvent(voiceAt("pointerup", 10));
    voice.dispatchEvent(anonymousClick());
  });
  assert.deepEqual(opened, ["voice"], "a fresh Voice press opens the assistant once");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a clickless Voice release followed by a second blur keeps the interrupted click closed", async () => {
  const dom = installDom();
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
        <button type="button">Choose row</button>
      </ScrollAndVoice>,
    );
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const row = document.querySelector("[data-app-scroll] button");
  const voiceAt = (type, pointerId) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: 270, clientY: 360, pointerId, isPrimary: true,
  });
  const rowAt = (type) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: 20, clientY: 20, pointerId: 1, isPrimary: true,
  });
  const anonymousClick = () => new dom.window.MouseEvent("click", {
    bubbles: true, cancelable: true, detail: 1, clientX: 270, clientY: 360,
  });
  await act(async () => {
    voice.dispatchEvent(voiceAt("pointerdown", 1));
    voice.dispatchEvent(voiceAt("pointerup", 1));
  });
  await act(async () => {
    voice.dispatchEvent(voiceAt("pointerdown", 1));
    dom.window.dispatchEvent(new dom.window.Event("blur"));
    row.dispatchEvent(rowAt("pointerdown"));
    row.dispatchEvent(rowAt("pointerup"));
    voice.dispatchEvent(anonymousClick());
  });
  assert.deepEqual(opened, [], "the same pointer's row release keeps the interrupted Voice click closed");
  await act(async () => {
    voice.dispatchEvent(voiceAt("pointerdown", 3));
    voice.dispatchEvent(voiceAt("pointerup", 3));
    dom.window.dispatchEvent(new dom.window.Event("blur"));
    voice.dispatchEvent(anonymousClick());
  });
  assert.deepEqual(opened, [], "a second blur keeps the interrupted Voice click closed after a release with no click");
  await act(async () => {
    voice.dispatchEvent(voiceAt("pointerdown", 4));
    voice.dispatchEvent(voiceAt("pointerup", 4));
    voice.dispatchEvent(anonymousClick());
  });
  assert.deepEqual(opened, ["voice"], "that release's own click still opens the assistant");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a clickless Voice release stays closed after the interrupted press lifts from another row", async () => {
  const dom = installDom();
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
        <button type="button">Choose row</button>
      </ScrollAndVoice>,
    );
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const row = document.querySelector("[data-app-scroll] button");
  const voiceAt = (type, pointerId) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: 270, clientY: 360, pointerId, isPrimary: true,
  });
  const rowAt = (type, pointerId) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: 20, clientY: 20, pointerId, isPrimary: true,
  });
  const anonymousClick = () => new dom.window.MouseEvent("click", {
    bubbles: true, cancelable: true, detail: 1, clientX: 270, clientY: 360,
  });
  await act(async () => {
    voice.dispatchEvent(voiceAt("pointerdown", 5));
    voice.dispatchEvent(voiceAt("pointerup", 5));
  });
  await act(async () => {
    voice.dispatchEvent(voiceAt("pointerdown", 6));
    dom.window.dispatchEvent(new dom.window.Event("blur"));
    row.dispatchEvent(rowAt("pointerdown", 6));
    row.dispatchEvent(rowAt("pointerup", 6));
    voice.dispatchEvent(voiceAt("pointerdown", 1));
    voice.dispatchEvent(voiceAt("pointerup", 1));
    voice.dispatchEvent(voiceAt("pointerup", 6));
    voice.dispatchEvent(anonymousClick());
  });
  assert.deepEqual(opened, [], "the interrupted press keeps the clickless release from opening Voice");
  await act(async () => {
    voice.dispatchEvent(voiceAt("pointerdown", 4));
    voice.dispatchEvent(voiceAt("pointerup", 4));
    voice.dispatchEvent(anonymousClick());
  });
  assert.deepEqual(opened, ["voice"], "a later Voice press still opens the assistant");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("repeated clickless Voice releases retire their cancellation records", async () => {
  const dom = installDom();
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
        <button type="button">Choose row</button>
      </ScrollAndVoice>,
    );
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const box = { x: 243, y: 333, top: 333, left: 243, right: 297, bottom: 387, width: 54, height: 54, toJSON() { return this; } };
  voice.getBoundingClientRect = () => box;
  document.elementFromPoint = (x, y) => (x >= box.left && x <= box.right && y >= box.top && y <= box.bottom ? voice : document.body);
  const voiceAt = (type, pointerId) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: 270, clientY: 360, pointerId, isPrimary: true,
  });
  const anonymousClick = () => new dom.window.MouseEvent("click", {
    bubbles: true, cancelable: true, detail: 1, clientX: 270, clientY: 360,
  });
  await act(async () => {
    for (let pointerId = 1; pointerId <= 12; pointerId += 1) {
      voice.dispatchEvent(voiceAt("pointerdown", pointerId));
      dom.window.dispatchEvent(new dom.window.Event("blur"));
      voice.dispatchEvent(voiceAt("pointerup", pointerId));
    }
    const guards = Number(voice.getAttribute("data-voice-guards"));
    assert.ok(guards > 0 && guards <= 4, "distinct clickless releases keep a bounded cancellation set");
    voice.dispatchEvent(anonymousClick());
  });
  assert.deepEqual(opened, [], "the latest interrupted release still keeps its click closed");
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  const remaining = Number(voice.getAttribute("data-voice-guards"));
  assert.ok(remaining > 0 && remaining <= 4, "cancelled Voice pointers keep their records through the next turn");
  await act(async () => {
    voice.dispatchEvent(anonymousClick());
  });
  assert.deepEqual(opened, [], "a later click from a cancelled pointer stays closed");
  await act(async () => {
    voice.dispatchEvent(voiceAt("pointerdown", 20));
    voice.dispatchEvent(voiceAt("pointerup", 20));
    voice.dispatchEvent(anonymousClick());
  });
  assert.deepEqual(opened, ["voice"], "the fresh press opens from its click while older cancellations share that point");
  await act(async () => {
    voice.dispatchEvent(new dom.window.PointerEvent("click", {
      bubbles: true, cancelable: true, detail: 1, pointerId: 20, clientX: 270, clientY: 360,
    }));
  });
  assert.deepEqual(opened, ["voice"], "the fresh pointer's click stays with that tap");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a polite Voice status announces the result and the reminder while focus stays put", async () => {
  const dom = installDom();
  const modalRoot = document.createElement("div");
  modalRoot.id = "nh-modal-root";
  document.body.appendChild(modalRoot);
  const opener = document.createElement("button");
  opener.type = "button";
  opener.textContent = "Mic";
  document.body.appendChild(opener);
  opener.focus();
  const random = Math.random;
  Math.random = () => 0.99;
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(<VoiceModal onClose={() => {}} returnFocus={opener} />);
  });
  const status = document.querySelector("[role='status']");
  const region = document.querySelector("[aria-label='Voice result']");
  assert.equal(status.getAttribute("aria-live"), "polite");
  assert.equal(status.textContent, "Listening");
  assert.equal(region.getAttribute("aria-label"), "Voice result");
  const focused = document.activeElement;
  assert.ok(focused !== status, "the status stays out of the tab sequence");
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 1600));
  });
  assert.equal(status.textContent, "Voice result ready. Reminder set for Oct 15.");
  assert.equal(document.activeElement, focused, "the result announcement leaves focus where it was");
  assert.equal(status.isConnected, true, "the status stays mounted when the result appears");
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 2300));
  });
  assert.equal(status.textContent, "Blood test reminder. It's Oct 15 — time to get your blood tests done.");
  assert.equal(document.activeElement, focused, "the reminder announcement leaves focus where it was");
  assert.equal(region.getAttribute("aria-label"), "Voice result");
  Math.random = random;
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a zero-size Voice button keeps the fresh anonymous click closed while a cancellation is pending", async () => {
  const dom = installDom();
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
        <button type="button">Choose row</button>
      </ScrollAndVoice>,
    );
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const voiceAt = (type, pointerId) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: 270, clientY: 360, pointerId, isPrimary: true,
  });
  const anonymousClick = () => new dom.window.MouseEvent("click", {
    bubbles: true, cancelable: true, detail: 1, clientX: 270, clientY: 360,
  });
  await act(async () => {
    for (let pointerId = 1; pointerId <= 12; pointerId += 1) {
      voice.dispatchEvent(voiceAt("pointerdown", pointerId));
      dom.window.dispatchEvent(new dom.window.Event("blur"));
      voice.dispatchEvent(voiceAt("pointerup", pointerId));
    }
    voice.dispatchEvent(anonymousClick());
  });
  assert.deepEqual(opened, [], "the latest interrupted release still keeps its click closed");
  await act(async () => {
    voice.dispatchEvent(voiceAt("pointerdown", 20));
    voice.dispatchEvent(voiceAt("pointerup", 20));
    voice.dispatchEvent(anonymousClick());
  });
  assert.deepEqual(opened, [], "the fresh press stays closed while a cancellation is still pending");
  await act(async () => {
    voice.dispatchEvent(new dom.window.PointerEvent("click", {
      bubbles: true, cancelable: true, detail: 1, pointerId: 20, clientX: 270, clientY: 360,
    }));
  });
  assert.deepEqual(opened, ["voice"], "the fresh pointer's own click opens the assistant once");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a delayed corner click stays closed and the later tap still opens Voice", async () => {
  const dom = installDom();
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
        <button type="button">Choose row</button>
      </ScrollAndVoice>,
    );
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const box = { x: 200, y: 320, top: 320, left: 200, right: 320, bottom: 400, width: 120, height: 80, toJSON() { return this; } };
  voice.getBoundingClientRect = () => box;
  const corner = { x: 201, y: 321 };
  const center = { x: 260, y: 360 };
  document.elementFromPoint = (x, y) => (x < 220 || y < 340 ? document.body : voice);
  const at = (type, pointerId, point) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: point.x, clientY: point.y, pointerId, isPrimary: true, pointerType: "touch",
  });
  const anonymousClick = (point) => new dom.window.MouseEvent("click", {
    bubbles: true, cancelable: true, detail: 1, clientX: point.x, clientY: point.y,
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 4, center));
    voice.dispatchEvent(at("pointerup", 4, corner));
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 5, center));
    voice.dispatchEvent(at("pointerup", 5, center));
  });
  await act(async () => {
    voice.dispatchEvent(anonymousClick(corner));
  });
  assert.deepEqual(opened, [], "the delayed corner click stays closed after the other pointer's release");
  await act(async () => {
    voice.dispatchEvent(anonymousClick(center));
  });
  assert.deepEqual(opened, ["voice"], "the other pointer's click opens the assistant once");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("an older on-button Voice cancellation stays closed when a newer off-button click arrives first", async () => {
  const dom = installDom();
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
        <button type="button">Choose row</button>
      </ScrollAndVoice>,
    );
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const box = { x: 200, y: 320, top: 320, left: 200, right: 320, bottom: 400, width: 120, height: 80, toJSON() { return this; } };
  voice.getBoundingClientRect = () => box;
  const corner = { x: 201, y: 321 };
  const center = { x: 260, y: 360 };
  document.elementFromPoint = (x, y) => (x < 220 || y < 340 ? document.body : voice);
  const at = (type, pointerId, point) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: point.x, clientY: point.y, pointerId, isPrimary: true, pointerType: "touch",
  });
  const anonymousClick = (point) => new dom.window.MouseEvent("click", {
    bubbles: true, cancelable: true, detail: 1, clientX: point.x, clientY: point.y,
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 4, center));
    dom.window.dispatchEvent(new dom.window.Event("blur"));
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerup", 4, center));
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 5, center));
    voice.dispatchEvent(at("pointerup", 5, corner));
  });
  await act(async () => {
    voice.dispatchEvent(anonymousClick(corner));
  });
  assert.deepEqual(opened, [], "the newer off-button click stays closed");
  await act(async () => {
    voice.dispatchEvent(anonymousClick(center));
  });
  assert.deepEqual(opened, [], "the older on-button click stays closed after the off-button click");
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 6, center));
    voice.dispatchEvent(at("pointerup", 6, center));
    voice.dispatchEvent(anonymousClick(center));
  });
  assert.deepEqual(opened, ["voice"], "a later tap opens the assistant once");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("an on-button Voice click keeps the newer off-button cancellation closed", async () => {
  const dom = installDom();
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
        <button type="button">Choose row</button>
      </ScrollAndVoice>,
    );
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const box = { x: 200, y: 320, top: 320, left: 200, right: 320, bottom: 400, width: 120, height: 80, toJSON() { return this; } };
  voice.getBoundingClientRect = () => box;
  const corner = { x: 201, y: 321 };
  const center = { x: 260, y: 360 };
  document.elementFromPoint = (x, y) => (x < 220 || y < 340 ? document.body : voice);
  const at = (type, pointerId, point) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: point.x, clientY: point.y, pointerId, isPrimary: true, pointerType: "touch",
  });
  const anonymousClick = (point) => new dom.window.MouseEvent("click", {
    bubbles: true, cancelable: true, detail: 1, clientX: point.x, clientY: point.y,
  });
  const identifiedClick = (pointerId, point) => new dom.window.PointerEvent("click", {
    bubbles: true, cancelable: true, detail: 1, pointerId, clientX: point.x, clientY: point.y, pointerType: "touch",
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 4, center));
    dom.window.dispatchEvent(new dom.window.Event("blur"));
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerup", 4, center));
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 5, center));
    voice.dispatchEvent(at("pointerup", 5, corner));
  });
  await act(async () => {
    voice.dispatchEvent(anonymousClick(center));
  });
  assert.deepEqual(opened, [], "the older on-button click stays closed");
  await act(async () => {
    voice.dispatchEvent(identifiedClick(5, corner));
  });
  assert.deepEqual(opened, [], "the newer off-button click stays closed after the on-button click");
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 6, center));
    voice.dispatchEvent(at("pointerup", 6, center));
    voice.dispatchEvent(anonymousClick(center));
  });
  assert.deepEqual(opened, ["voice"], "a later tap opens the assistant once");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("an older on-button Voice cancellation stays closed beside a newer successful press", async () => {
  const dom = installDom();
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
        <button type="button">Choose row</button>
      </ScrollAndVoice>,
    );
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const box = { x: 200, y: 320, top: 320, left: 200, right: 320, bottom: 400, width: 120, height: 80, toJSON() { return this; } };
  voice.getBoundingClientRect = () => box;
  const cancelledAt = { x: 240, y: 350 };
  const succeededAt = { x: 300, y: 380 };
  document.elementFromPoint = (x, y) => (x < 220 || y < 340 ? document.body : voice);
  const at = (type, pointerId, point) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: point.x, clientY: point.y, pointerId, isPrimary: true, pointerType: "touch",
  });
  const anonymousClick = (point) => new dom.window.MouseEvent("click", {
    bubbles: true, cancelable: true, detail: 1, clientX: point.x, clientY: point.y,
  });
  const identifiedClick = (pointerId, point) => new dom.window.PointerEvent("click", {
    bubbles: true, cancelable: true, detail: 1, pointerId, clientX: point.x, clientY: point.y, pointerType: "touch",
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 4, cancelledAt));
    dom.window.dispatchEvent(new dom.window.Event("blur"));
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerup", 4, cancelledAt));
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 5, succeededAt));
    voice.dispatchEvent(at("pointerup", 5, succeededAt));
  });
  await act(async () => {
    voice.dispatchEvent(anonymousClick(cancelledAt));
  });
  assert.deepEqual(opened, [], "the older on-button click stays closed after the successful press");
  await act(async () => {
    voice.dispatchEvent(identifiedClick(5, succeededAt));
  });
  assert.deepEqual(opened, ["voice"], "the successful press opens from its identified click");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("anonymous Voice clicks follow the nearer on-button release in either order", async () => {
  const cancelledAt = { x: 240, y: 350 };
  const succeededAt = { x: 300, y: 380 };
  const run = async (successFirst) => {
    const dom = installDom();
    const opened = [];
    const root = createRoot(document.getElementById("root"));
    await act(async () => {
      root.render(
        <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
          <button type="button">Choose row</button>
        </ScrollAndVoice>,
      );
    });
    const voice = document.querySelector('button[aria-label="Voice assistant"]');
    const box = { x: 200, y: 320, top: 320, left: 200, right: 320, bottom: 400, width: 120, height: 80, toJSON() { return this; } };
    voice.getBoundingClientRect = () => box;
    document.elementFromPoint = (x, y) => (x < 220 || y < 340 ? document.body : voice);
    const at = (type, pointerId, point) => new dom.window.PointerEvent(type, {
      bubbles: true, button: 0, clientX: point.x, clientY: point.y, pointerId, isPrimary: true, pointerType: "touch",
    });
    const anonymousClick = (point) => new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: point.x, clientY: point.y,
    });
    await act(async () => {
      voice.dispatchEvent(at("pointerdown", 4, cancelledAt));
      dom.window.dispatchEvent(new dom.window.Event("blur"));
    });
    await act(async () => {
      voice.dispatchEvent(at("pointerup", 4, cancelledAt));
    });
    await act(async () => {
      voice.dispatchEvent(at("pointerdown", 5, succeededAt));
      voice.dispatchEvent(at("pointerup", 5, succeededAt));
    });
    const first = successFirst ? succeededAt : cancelledAt;
    const second = successFirst ? cancelledAt : succeededAt;
    await act(async () => {
      voice.dispatchEvent(anonymousClick(first));
    });
    assert.deepEqual(opened, successFirst ? ["voice"] : [], successFirst
      ? "the successful click opens the assistant"
      : "the cancelled click stays closed");
    await act(async () => {
      voice.dispatchEvent(anonymousClick(second));
    });
    assert.deepEqual(opened, ["voice"], successFirst
      ? "the delayed cancelled click stays closed"
      : "the successful click opens the assistant");
    await act(async () => { root.unmount(); });
    dom.window.close();
  };
  await run(false);
  await run(true);
});

test("anonymous Voice clicks keep the successful tap when the interrupted release lands later", async () => {
  const cancelledAt = { x: 240, y: 350 };
  const succeededAt = { x: 300, y: 380 };
  const run = async (successReleasesFirst, successClickFirst) => {
    const dom = installDom();
    const opened = [];
    const root = createRoot(document.getElementById("root"));
    await act(async () => {
      root.render(
        <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
          <button type="button">Choose row</button>
        </ScrollAndVoice>,
      );
    });
    const voice = document.querySelector('button[aria-label="Voice assistant"]');
    const box = { x: 200, y: 320, top: 320, left: 200, right: 320, bottom: 400, width: 120, height: 80, toJSON() { return this; } };
    voice.getBoundingClientRect = () => box;
    document.elementFromPoint = (x, y) => (x < 220 || y < 340 ? document.body : voice);
    const at = (type, pointerId, point) => new dom.window.PointerEvent(type, {
      bubbles: true, button: 0, clientX: point.x, clientY: point.y, pointerId, isPrimary: true, pointerType: "touch",
    });
    const anonymousClick = (point) => new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: point.x, clientY: point.y,
    });
    const releaseInterrupted = async () => {
      await act(async () => {
        voice.dispatchEvent(at("pointerup", 4, cancelledAt));
      });
    };
    const releaseSuccess = async () => {
      await act(async () => {
        voice.dispatchEvent(at("pointerdown", 5, succeededAt));
        voice.dispatchEvent(at("pointerup", 5, succeededAt));
      });
    };
    await act(async () => {
      voice.dispatchEvent(at("pointerdown", 4, cancelledAt));
      dom.window.dispatchEvent(new dom.window.Event("blur"));
    });
    if (successReleasesFirst) {
      await releaseSuccess();
      await releaseInterrupted();
    } else {
      await releaseInterrupted();
      await releaseSuccess();
    }
    const first = successClickFirst ? succeededAt : cancelledAt;
    const second = successClickFirst ? cancelledAt : succeededAt;
    await act(async () => {
      voice.dispatchEvent(anonymousClick(first));
    });
    assert.deepEqual(opened, successClickFirst ? ["voice"] : [], successClickFirst
      ? "the successful click opens the assistant"
      : "the cancelled click stays closed");
    await act(async () => {
      voice.dispatchEvent(anonymousClick(second));
    });
    assert.deepEqual(opened, ["voice"], successClickFirst
      ? "the delayed cancelled click stays closed"
      : "the successful click opens the assistant");
    await act(async () => { root.unmount(); });
    dom.window.close();
  };
  await run(false, false);
  await run(false, true);
  await run(true, false);
  await run(true, true);
});

test("an unrelated pointerup keeps the successful Voice tap", async () => {
  const cancelledAt = { x: 240, y: 350 };
  const succeededAt = { x: 300, y: 380 };
  const elsewhere = { x: 20, y: 20 };
  const run = async (successClickFirst) => {
    const dom = installDom();
    const opened = [];
    const root = createRoot(document.getElementById("root"));
    await act(async () => {
      root.render(
        <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
          <button type="button">Choose row</button>
        </ScrollAndVoice>,
      );
    });
    const voice = document.querySelector('button[aria-label="Voice assistant"]');
    const row = [...document.querySelectorAll("button")].find((button) => button.textContent === "Choose row");
    const box = { x: 200, y: 320, top: 320, left: 200, right: 320, bottom: 400, width: 120, height: 80, toJSON() { return this; } };
    voice.getBoundingClientRect = () => box;
    document.elementFromPoint = (x, y) => (x < 220 || y < 340 ? document.body : voice);
    const at = (type, pointerId, point) => new dom.window.PointerEvent(type, {
      bubbles: true, button: 0, clientX: point.x, clientY: point.y, pointerId, isPrimary: true, pointerType: "touch",
    });
    const anonymousClick = (point) => new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: point.x, clientY: point.y,
    });
    await act(async () => {
      row.dispatchEvent(at("pointerdown", 9, elsewhere));
    });
    await act(async () => {
      voice.dispatchEvent(at("pointerdown", 4, cancelledAt));
      dom.window.dispatchEvent(new dom.window.Event("blur"));
    });
    await act(async () => {
      voice.dispatchEvent(at("pointerdown", 5, succeededAt));
      voice.dispatchEvent(at("pointerup", 5, succeededAt));
    });
    await act(async () => {
      voice.dispatchEvent(at("pointerup", 4, cancelledAt));
    });
    await act(async () => {
      row.dispatchEvent(at("pointerup", 9, elsewhere));
    });
    const first = successClickFirst ? succeededAt : cancelledAt;
    const second = successClickFirst ? cancelledAt : succeededAt;
    await act(async () => {
      voice.dispatchEvent(anonymousClick(first));
    });
    assert.deepEqual(opened, successClickFirst ? ["voice"] : [], successClickFirst
      ? "the successful click opens the assistant"
      : "the cancelled click stays closed");
    await act(async () => {
      voice.dispatchEvent(anonymousClick(second));
    });
    assert.deepEqual(opened, ["voice"], successClickFirst
      ? "the delayed cancelled click stays closed"
      : "the successful click opens the assistant");
    await act(async () => { root.unmount(); });
    dom.window.close();
  };
  await run(false);
  await run(true);
});

test("a delayed Voice click stays open after another pointer presses", async () => {
  const dom = installDom();
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
        <button type="button">Choose row</button>
      </ScrollAndVoice>,
    );
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const row = [...document.querySelectorAll("button")].find((button) => button.textContent === "Choose row");
  const box = { x: 200, y: 320, top: 320, left: 200, right: 360, bottom: 400, width: 160, height: 80, toJSON() { return this; } };
  voice.getBoundingClientRect = () => box;
  document.elementFromPoint = (x, y) => (x >= 200 && x <= 360 && y >= 320 && y <= 400 ? voice : document.body);
  const at = (type, pointerId, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId, isPrimary: true, pointerType: "touch",
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 5, 260, 360));
    voice.dispatchEvent(at("pointerup", 5, 260, 360));
  });
  await act(async () => {
    row.dispatchEvent(at("pointerdown", 9, 20, 20));
  });
  await act(async () => {
    voice.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 260, clientY: 360,
    }));
  });
  assert.deepEqual(opened, ["voice"], "the successful pointer's delayed click opens the assistant");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("repeated clickless Voice releases keep a bounded success set", async () => {
  const dom = installDom();
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
        <button type="button">Choose row</button>
      </ScrollAndVoice>,
    );
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const box = { x: 200, y: 320, top: 320, left: 200, right: 420, bottom: 400, width: 220, height: 80, toJSON() { return this; } };
  voice.getBoundingClientRect = () => box;
  document.elementFromPoint = (x, y) => (x >= 200 && x <= 420 && y >= 320 && y <= 400 ? voice : document.body);
  const at = (type, pointerId, x) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: 360, pointerId, isPrimary: true, pointerType: "touch",
  });
  const clickAt = (x) => new dom.window.MouseEvent("click", {
    bubbles: true, cancelable: true, detail: 1, clientX: x, clientY: 360,
  });
  await act(async () => {
    for (let pointerId = 1; pointerId <= 6; pointerId += 1) {
      const x = 200 + pointerId * 20;
      voice.dispatchEvent(at("pointerdown", pointerId, x));
      voice.dispatchEvent(at("pointerup", pointerId, x));
    }
  });
  await act(async () => {
    voice.dispatchEvent(clickAt(220));
  });
  assert.deepEqual(opened, [], "the retired clickless release stays closed");
  await act(async () => {
    voice.dispatchEvent(clickAt(320));
  });
  assert.deepEqual(opened, ["voice"], "a recent clickless release opens the assistant");
  opened.length = 0;
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 8, 300));
    voice.dispatchEvent(at("pointerup", 8, 300));
    await new Promise((resolve) => setTimeout(resolve, 1100));
    voice.dispatchEvent(clickAt(300));
  });
  assert.deepEqual(opened, [], "an expired Voice release stays closed");
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 9, 340));
    voice.dispatchEvent(at("pointerup", 9, 340));
    voice.dispatchEvent(clickAt(340));
  });
  assert.deepEqual(opened, ["voice"], "a fresh Voice press opens the assistant");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("coincident Voice releases stay closed until the successful pointer's click", async () => {
  const point = { x: 260, y: 360 };
  const run = async (successReleasesFirst, successClickFirst) => {
    const dom = installDom();
    const opened = [];
    const root = createRoot(document.getElementById("root"));
    await act(async () => {
      root.render(
        <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
          <button type="button">Choose row</button>
        </ScrollAndVoice>,
      );
    });
    const voice = document.querySelector('button[aria-label="Voice assistant"]');
    const box = { x: 200, y: 320, top: 320, left: 200, right: 320, bottom: 400, width: 120, height: 80, toJSON() { return this; } };
    voice.getBoundingClientRect = () => box;
    document.elementFromPoint = (x, y) => (x < 220 || y < 340 ? document.body : voice);
    const at = (type, pointerId, atPoint) => new dom.window.PointerEvent(type, {
      bubbles: true, button: 0, clientX: atPoint.x, clientY: atPoint.y, pointerId, isPrimary: true, pointerType: "touch",
    });
    const anonymousClick = () => new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: point.x, clientY: point.y,
    });
    const identifiedClick = (pointerId) => new dom.window.PointerEvent("click", {
      bubbles: true, cancelable: true, detail: 1, pointerId, clientX: point.x, clientY: point.y, pointerType: "touch",
    });
    const releaseInterrupted = async () => {
      await act(async () => {
        voice.dispatchEvent(at("pointerup", 4, point));
      });
    };
    const releaseSuccess = async () => {
      await act(async () => {
        voice.dispatchEvent(at("pointerdown", 5, point));
        voice.dispatchEvent(at("pointerup", 5, point));
      });
    };
    await act(async () => {
      voice.dispatchEvent(at("pointerdown", 4, point));
      dom.window.dispatchEvent(new dom.window.Event("blur"));
    });
    if (successReleasesFirst) {
      await releaseSuccess();
      await releaseInterrupted();
    } else {
      await releaseInterrupted();
      await releaseSuccess();
    }
    await act(async () => {
      voice.dispatchEvent(anonymousClick());
    });
    if (successReleasesFirst) {
      assert.deepEqual(opened, [], "the newer cancellation keeps the anonymous click closed");
      const openedBeforeIdentified = opened.length;
      await act(async () => {
        voice.dispatchEvent(identifiedClick(successClickFirst ? 5 : 4));
        voice.dispatchEvent(identifiedClick(successClickFirst ? 4 : 5));
      });
      assert.equal(opened.length, openedBeforeIdentified + 1, "the successful pointer opens the assistant once");
    } else {
      assert.deepEqual(opened, ["voice"], "the newer press opens from the anonymous click");
      const openedBeforeIdentified = opened.length;
      await act(async () => {
        voice.dispatchEvent(identifiedClick(successClickFirst ? 5 : 4));
        voice.dispatchEvent(identifiedClick(successClickFirst ? 4 : 5));
      });
      assert.equal(opened.length, openedBeforeIdentified, "the anonymous click is the single open");
    }
    await act(async () => { root.unmount(); });
    dom.window.close();
  };
  await run(false, false);
  await run(false, true);
  await run(true, false);
  await run(true, true);
});

test("a Voice click away from its successful release stays closed", async () => {
  const dom = installDom();
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
        <button type="button">Choose row</button>
      </ScrollAndVoice>,
    );
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const box = { x: 200, y: 320, top: 320, left: 200, right: 360, bottom: 400, width: 160, height: 80, toJSON() { return this; } };
  voice.getBoundingClientRect = () => box;
  document.elementFromPoint = (x, y) => (x >= 200 && x <= 360 && y >= 320 && y <= 400 ? voice : document.body);
  const at = (type, pointerId, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId, isPrimary: true, pointerType: "touch",
  });
  const identifiedClick = (x, y) => new dom.window.PointerEvent("click", {
    bubbles: true, cancelable: true, detail: 1, pointerId: 5, clientX: x, clientY: y, pointerType: "touch",
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 5, 260, 360));
    voice.dispatchEvent(at("pointerup", 5, 260, 360));
  });
  await act(async () => {
    voice.dispatchEvent(identifiedClick(300, 360));
  });
  assert.deepEqual(opened, [], "a click away from the successful release stays closed");
  await act(async () => {
    voice.dispatchEvent(identifiedClick(260, 360));
  });
  assert.deepEqual(opened, ["voice"], "the click at the successful release still opens the assistant");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("an equidistant click between two Voice releases stays closed", async () => {
  const dom = installDom();
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
        <button type="button">Choose row</button>
      </ScrollAndVoice>,
    );
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const box = { x: 200, y: 320, top: 320, left: 200, right: 360, bottom: 400, width: 160, height: 80, toJSON() { return this; } };
  voice.getBoundingClientRect = () => box;
  document.elementFromPoint = (x, y) => (x >= 200 && x <= 360 && y >= 320 && y <= 400 ? voice : document.body);
  const at = (type, pointerId, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId, isPrimary: true, pointerType: "touch",
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 4, 300, 360));
    dom.window.dispatchEvent(new dom.window.Event("blur"));
    voice.dispatchEvent(at("pointerup", 4, 300, 360));
    voice.dispatchEvent(at("pointerdown", 5, 260, 360));
    voice.dispatchEvent(at("pointerup", 5, 260, 360));
  });
  await act(async () => {
    voice.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 280, clientY: 360,
    }));
  });
  assert.deepEqual(opened, [], "a click between the two releases stays closed");
  await act(async () => {
    voice.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 260, clientY: 360,
    }));
  });
  assert.deepEqual(opened, ["voice"], "the successful release still opens from its own click");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("an unrelated lift over Voice keeps the successful tap", async () => {
  const dom = installDom();
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
        <button type="button">Choose row</button>
      </ScrollAndVoice>,
    );
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const row = [...document.querySelectorAll("button")].find((button) => button.textContent === "Choose row");
  const box = { x: 200, y: 320, top: 320, left: 200, right: 320, bottom: 400, width: 120, height: 80, toJSON() { return this; } };
  voice.getBoundingClientRect = () => box;
  const succeededAt = { x: 240, y: 350 };
  const liftedAt = { x: 300, y: 380 };
  document.elementFromPoint = (x, y) => (x < 220 || y < 340 ? document.body : voice);
  const at = (type, pointerId, point) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: point.x, clientY: point.y, pointerId, isPrimary: true, pointerType: "touch",
  });
  await act(async () => {
    row.dispatchEvent(at("pointerdown", 9, { x: 20, y: 20 }));
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 5, succeededAt));
    voice.dispatchEvent(at("pointerup", 5, succeededAt));
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerup", 9, liftedAt));
  });
  await act(async () => {
    voice.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: succeededAt.x, clientY: succeededAt.y,
    }));
  });
  assert.deepEqual(opened, ["voice"], "the successful click opens after an unrelated lift over Voice");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("an unrelated lift at the same Voice point keeps the successful tap", async () => {
  const dom = installDom();
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
        <button type="button">Choose row</button>
      </ScrollAndVoice>,
    );
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const row = [...document.querySelectorAll("button")].find((button) => button.textContent === "Choose row");
  const box = { x: 200, y: 320, top: 320, left: 200, right: 320, bottom: 400, width: 120, height: 80, toJSON() { return this; } };
  voice.getBoundingClientRect = () => box;
  const point = { x: 260, y: 360 };
  document.elementFromPoint = (x, y) => (x < 220 || y < 340 ? document.body : voice);
  const at = (type, pointerId, place) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: place.x, clientY: place.y, pointerId, isPrimary: true, pointerType: "touch",
  });
  await act(async () => {
    row.dispatchEvent(at("pointerdown", 9, { x: 20, y: 20 }));
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 5, point));
    voice.dispatchEvent(at("pointerup", 5, point));
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerup", 9, point));
  });
  await act(async () => {
    voice.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: point.x, clientY: point.y,
    }));
  });
  assert.deepEqual(opened, ["voice"], "the successful click opens after an unrelated lift at the same point");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a reused pointer that lifts over Voice keeps the other pointer's tap", async () => {
  const dom = installDom();
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
        <button type="button">Choose row</button>
      </ScrollAndVoice>,
    );
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const row = [...document.querySelectorAll("button")].find((button) => button.textContent === "Choose row");
  const box = { x: 200, y: 320, top: 320, left: 200, right: 320, bottom: 400, width: 120, height: 80, toJSON() { return this; } };
  voice.getBoundingClientRect = () => box;
  const point = { x: 260, y: 360 };
  document.elementFromPoint = (x, y) => (x < 220 || y < 340 ? document.body : voice);
  const at = (type, pointerId, place) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: place.x, clientY: place.y, pointerId, isPrimary: true, pointerType: "touch",
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 5, point));
    dom.window.dispatchEvent(new dom.window.Event("blur"));
    row.dispatchEvent(at("pointerdown", 5, { x: 20, y: 20 }));
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 9, point));
    voice.dispatchEvent(at("pointerup", 9, point));
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerup", 5, point));
  });
  await act(async () => {
    voice.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: point.x, clientY: point.y,
    }));
  });
  assert.deepEqual(opened, ["voice"], "the other pointer's anonymous click opens after the reused pointer lifts over Voice");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("an interrupted Voice press stays closed after four ordinary presses", async () => {
  const dom = installDom();
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
        <button type="button">Choose row</button>
      </ScrollAndVoice>,
    );
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const row = [...document.querySelectorAll("button")].find((button) => button.textContent === "Choose row");
  const box = { x: 200, y: 320, top: 320, left: 200, right: 320, bottom: 400, width: 120, height: 80, toJSON() { return this; } };
  voice.getBoundingClientRect = () => box;
  const point = { x: 260, y: 360 };
  document.elementFromPoint = (x, y) => (x < 220 || y < 340 ? document.body : voice);
  const at = (type, pointerId, place) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: place.x, clientY: place.y, pointerId, isPrimary: true, pointerType: "touch",
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 5, point));
    dom.window.dispatchEvent(new dom.window.Event("blur"));
    for (let pointerId = 6; pointerId <= 9; pointerId += 1) {
      row.dispatchEvent(at("pointerdown", pointerId, { x: 20, y: 20 }));
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  });
  assert.equal(voice.getAttribute("data-voice-guards"), null, "the interrupted Voice guard expires while ordinary presses are down");
  assert.equal(voice.getAttribute("data-voice-origins"), "1", "ordinary presses leave the interrupted Voice origin in place");
  await act(async () => {
    voice.dispatchEvent(at("pointerup", 5, point));
    voice.dispatchEvent(new dom.window.PointerEvent("click", {
      bubbles: true, cancelable: true, detail: 1, pointerId: 5, clientX: point.x, clientY: point.y, pointerType: "touch",
    }));
  });
  assert.deepEqual(opened, [], "the original pointer stays closed after the guard expires");
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 20, point));
    voice.dispatchEvent(at("pointerup", 20, point));
    voice.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: point.x, clientY: point.y,
    }));
  });
  assert.deepEqual(opened, ["voice"], "a fresh tap opens the assistant");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a reused pointer after an expired Voice guard keeps the later tap", async () => {
  const dom = installDom();
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
        <button type="button">Choose row</button>
      </ScrollAndVoice>,
    );
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const row = [...document.querySelectorAll("button")].find((button) => button.textContent === "Choose row");
  const box = { x: 200, y: 320, top: 320, left: 200, right: 320, bottom: 400, width: 120, height: 80, toJSON() { return this; } };
  voice.getBoundingClientRect = () => box;
  const point = { x: 260, y: 360 };
  document.elementFromPoint = (x, y) => (x < 220 || y < 340 ? document.body : voice);
  const at = (type, pointerId, place) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: place.x, clientY: place.y, pointerId, isPrimary: true, pointerType: "touch",
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 5, point));
    dom.window.dispatchEvent(new dom.window.Event("blur"));
    await new Promise((resolve) => setTimeout(resolve, 1000));
  });
  await act(async () => {
    row.dispatchEvent(at("pointerdown", 5, { x: 20, y: 20 }));
    voice.dispatchEvent(at("pointerdown", 9, point));
    voice.dispatchEvent(at("pointerup", 9, point));
    voice.dispatchEvent(at("pointerup", 5, point));
    voice.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: point.x, clientY: point.y,
    }));
  });
  assert.deepEqual(opened, ["voice"], "reusing the pointer after the guard expires leaves the later tap open");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a different Voice pointer opens before the cancellation expires", async () => {
  const dom = installDom();
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
        <button type="button">Choose row</button>
      </ScrollAndVoice>,
    );
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const box = { x: 200, y: 320, top: 320, left: 200, right: 320, bottom: 400, width: 120, height: 80, toJSON() { return this; } };
  voice.getBoundingClientRect = () => box;
  const point = { x: 260, y: 360 };
  document.elementFromPoint = (x, y) => (x < 220 || y < 340 ? document.body : voice);
  const at = (type, pointerId) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: point.x, clientY: point.y, pointerId, isPrimary: true, pointerType: "touch",
  });
  const anonymousClick = () => new dom.window.MouseEvent("click", {
    bubbles: true, cancelable: true, detail: 1, clientX: point.x, clientY: point.y,
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 4));
    dom.window.dispatchEvent(new dom.window.Event("blur"));
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerup", 4));
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 5));
    voice.dispatchEvent(at("pointerup", 5));
  });
  await act(async () => {
    voice.dispatchEvent(anonymousClick());
  });
  assert.deepEqual(opened, ["voice"], "the different pointer's anonymous click opens the assistant");
  await act(async () => {
    voice.dispatchEvent(new dom.window.PointerEvent("click", {
      bubbles: true, cancelable: true, detail: 1, pointerId: 4, clientX: point.x, clientY: point.y, pointerType: "touch",
    }));
  });
  assert.deepEqual(opened, ["voice"], "the interrupted gesture stays closed");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("two older Voice cancellations leave the fresh anonymous click", async () => {
  const dom = installDom();
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
        <button type="button">Choose row</button>
      </ScrollAndVoice>,
    );
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const box = { x: 200, y: 320, top: 320, left: 200, right: 320, bottom: 400, width: 120, height: 80, toJSON() { return this; } };
  voice.getBoundingClientRect = () => box;
  const point = { x: 260, y: 360 };
  document.elementFromPoint = (x, y) => (x < 220 || y < 340 ? document.body : voice);
  const at = (type, pointerId) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: point.x, clientY: point.y, pointerId, isPrimary: true, pointerType: "touch",
  });
  const anonymousClick = () => new dom.window.MouseEvent("click", {
    bubbles: true, cancelable: true, detail: 1, clientX: point.x, clientY: point.y,
  });
  const interrupt = async (pointerId) => {
    await act(async () => {
      voice.dispatchEvent(at("pointerdown", pointerId));
      dom.window.dispatchEvent(new dom.window.Event("blur"));
    });
    await act(async () => {
      voice.dispatchEvent(at("pointerup", pointerId));
    });
  };
  await interrupt(4);
  await interrupt(5);
  await act(async () => {
    voice.dispatchEvent(anonymousClick());
  });
  assert.deepEqual(opened, [], "the consumed anonymous click stays closed");
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 6));
    voice.dispatchEvent(at("pointerup", 6));
    voice.dispatchEvent(anonymousClick());
  });
  assert.deepEqual(opened, ["voice"], "the fresh tap opens from a single anonymous click");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("two older off-button Voice cancellations leave the click after Voice moves", async () => {
  const dom = installDom();
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
        <button type="button">Choose row</button>
      </ScrollAndVoice>,
    );
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const home = { x: 200, y: 320, top: 320, left: 200, right: 320, bottom: 400, width: 120, height: 80, toJSON() { return this; } };
  const overPoint = { x: 0, y: 0, top: 0, left: 0, right: 80, bottom: 80, width: 80, height: 80, toJSON() { return this; } };
  voice.getBoundingClientRect = () => home;
  document.elementFromPoint = (x, y) => (x >= 200 && x <= 320 && y >= 320 && y <= 400 ? voice : document.body);
  const at = (type, pointerId, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId, isPrimary: true, pointerType: "touch",
  });
  const anonymousClick = () => new dom.window.MouseEvent("click", {
    bubbles: true, cancelable: true, detail: 1, clientX: 20, clientY: 20,
  });
  const cancelOffButton = async (pointerId) => {
    await act(async () => {
      voice.dispatchEvent(at("pointerdown", pointerId, 260, 360));
      voice.dispatchEvent(at("pointerup", pointerId, 20, 20));
    });
  };
  await cancelOffButton(4);
  await cancelOffButton(5);
  await act(async () => {
    voice.dispatchEvent(anonymousClick());
  });
  assert.deepEqual(opened, [], "the consumed click stays closed");
  voice.getBoundingClientRect = () => overPoint;
  document.elementFromPoint = (x, y) => (x >= 0 && x <= 80 && y >= 0 && y <= 80 ? voice : document.body);
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 6, 20, 20));
    voice.dispatchEvent(at("pointerup", 6, 20, 20));
  });
  voice.getBoundingClientRect = () => home;
  document.elementFromPoint = (x, y) => (x >= 200 && x <= 320 && y >= 320 && y <= 400 ? voice : document.body);
  await act(async () => {
    voice.dispatchEvent(anonymousClick());
  });
  assert.deepEqual(opened, ["voice"], "the newer press opens from its single click after Voice moves away");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a Voice cancellation that lands after the tap expires and a later tap opens", async () => {
  const dom = installDom();
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
        <button type="button">Choose row</button>
      </ScrollAndVoice>,
    );
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const box = { x: 200, y: 320, top: 320, left: 200, right: 320, bottom: 400, width: 120, height: 80, toJSON() { return this; } };
  voice.getBoundingClientRect = () => box;
  const point = { x: 260, y: 360 };
  document.elementFromPoint = (x, y) => (x < 220 || y < 340 ? document.body : voice);
  const at = (type, pointerId) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: point.x, clientY: point.y, pointerId, isPrimary: true, pointerType: "touch",
  });
  const anonymousClick = () => new dom.window.MouseEvent("click", {
    bubbles: true, cancelable: true, detail: 1, clientX: point.x, clientY: point.y,
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 4));
    dom.window.dispatchEvent(new dom.window.Event("blur"));
    voice.dispatchEvent(at("pointerdown", 5));
    voice.dispatchEvent(at("pointerup", 5));
    voice.dispatchEvent(at("pointerup", 4));
    voice.dispatchEvent(anonymousClick());
  });
  assert.deepEqual(opened, [], "the interrupted release keeps the anonymous click closed");
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    voice.dispatchEvent(at("pointerdown", 6));
    voice.dispatchEvent(at("pointerup", 6));
    voice.dispatchEvent(anonymousClick());
  });
  assert.deepEqual(opened, ["voice"], "the cancellation expires and a later tap at that point opens");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a cancelled Voice pointer stays closed after a different pointer starts", async () => {
  const dom = installDom();
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
        <button type="button">Choose row</button>
      </ScrollAndVoice>,
    );
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const box = { x: 200, y: 320, top: 320, left: 200, right: 320, bottom: 400, width: 120, height: 80, toJSON() { return this; } };
  voice.getBoundingClientRect = () => box;
  const at = (type, pointerId, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId, isPrimary: true, pointerType: "touch",
  });
  const click = (pointerId, x, y) => new dom.window.PointerEvent("click", {
    bubbles: true, cancelable: true, detail: 1, pointerId, clientX: x, clientY: y, pointerType: "touch",
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 4, 260, 360));
    voice.dispatchEvent(at("pointerup", 4, 20, 20));
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 5, 260, 360));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  await act(async () => {
    voice.dispatchEvent(click(4, 20, 20));
  });
  assert.deepEqual(opened, [], "the cancelled pointer stays closed while a different pointer is held");
  await act(async () => {
    voice.dispatchEvent(at("pointerup", 5, 260, 360));
    voice.dispatchEvent(click(5, 260, 360));
  });
  assert.deepEqual(opened, ["voice"], "the other Voice pointer opens the assistant once");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("an interrupted Voice release stays closed on the next turn and outside the button", async () => {
  const dom = installDom();
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
        <button type="button">Choose row</button>
      </ScrollAndVoice>,
    );
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const box = { x: 200, y: 320, top: 320, left: 200, right: 320, bottom: 400, width: 120, height: 80, toJSON() { return this; } };
  voice.getBoundingClientRect = () => box;
  const press = (pointerId, x, y) => new dom.window.PointerEvent("pointerdown", {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId, isPrimary: true, pointerType: "touch",
  });
  const release = (pointerId, x, y) => new dom.window.PointerEvent("pointerup", {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId, isPrimary: true, pointerType: "touch",
  });
  const identifiedClick = (pointerId, x, y) => new dom.window.PointerEvent("click", {
    bubbles: true, cancelable: true, detail: 1, pointerId, clientX: x, clientY: y, pointerType: "touch",
  });
  const anonymousClick = (x, y) => new dom.window.MouseEvent("click", {
    bubbles: true, cancelable: true, detail: 1, clientX: x, clientY: y,
  });
  const interrupt = async (pointerId, x, y) => {
    await act(async () => {
      voice.dispatchEvent(press(pointerId, 260, 360));
      dom.window.dispatchEvent(new dom.window.Event("blur"));
    });
    await act(async () => {
      voice.dispatchEvent(release(pointerId, x, y));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  };
  await interrupt(4, 260, 360);
  await act(async () => {
    voice.dispatchEvent(identifiedClick(4, 260, 360));
  });
  assert.deepEqual(opened, [], "an interrupted Voice release stays closed when its click arrives on the next turn");
  await interrupt(5, 260, 360);
  await act(async () => {
    voice.dispatchEvent(anonymousClick(260, 360));
  });
  assert.deepEqual(opened, [], "an interrupted Voice release stays closed when the next-turn click has no pointer id");
  await interrupt(6, 20, 20);
  await act(async () => {
    voice.dispatchEvent(identifiedClick(6, 20, 20));
  });
  assert.deepEqual(opened, [], "a captured release outside Voice stays closed when its click carries the pointer id");
  await interrupt(7, 20, 20);
  await act(async () => {
    voice.dispatchEvent(anonymousClick(20, 20));
  });
  assert.deepEqual(opened, [], "a captured release outside Voice stays closed when its click has no pointer id");
  await act(async () => {
    voice.dispatchEvent(press(8, 260, 360));
    voice.dispatchEvent(release(8, 260, 360));
    voice.dispatchEvent(identifiedClick(8, 260, 360));
  });
  assert.deepEqual(opened, ["voice"], "a fresh Voice press opens the assistant once");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("an expired Voice guard stays closed when the captured release lands outside", async () => {
  const dom = installDom();
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
        <button type="button">Choose row</button>
      </ScrollAndVoice>,
    );
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const box = { x: 200, y: 320, top: 320, left: 200, right: 320, bottom: 400, width: 120, height: 80, toJSON() { return this; } };
  voice.getBoundingClientRect = () => box;
  const press = (pointerId) => new dom.window.PointerEvent("pointerdown", {
    bubbles: true, button: 0, clientX: 260, clientY: 360, pointerId, isPrimary: true, pointerType: "touch",
  });
  const releaseOutside = (pointerId) => new dom.window.PointerEvent("pointerup", {
    bubbles: true, button: 0, clientX: 20, clientY: 20, pointerId, isPrimary: true, pointerType: "touch",
  });
  const identifiedClick = (pointerId) => new dom.window.PointerEvent("click", {
    bubbles: true, cancelable: true, detail: 1, pointerId, clientX: 20, clientY: 20, pointerType: "touch",
  });
  const anonymousClick = () => new dom.window.MouseEvent("click", {
    bubbles: true, cancelable: true, detail: 1, clientX: 20, clientY: 20,
  });
  const expireOutside = async (pointerId) => {
    await act(async () => {
      voice.dispatchEvent(press(pointerId));
      dom.window.dispatchEvent(new dom.window.Event("blur"));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 1000));
    });
    assert.equal(voice.getAttribute("data-voice-guards"), null, "the interrupted Voice press leaves no cancellation record behind");
    await act(async () => {
      voice.dispatchEvent(releaseOutside(pointerId));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  };
  await expireOutside(4);
  await act(async () => {
    voice.dispatchEvent(identifiedClick(4));
  });
  assert.deepEqual(opened, [], "a captured release outside Voice stays closed after the guard expires");
  await expireOutside(5);
  await act(async () => {
    voice.dispatchEvent(anonymousClick());
  });
  assert.deepEqual(opened, [], "a captured release outside Voice stays closed when the next-turn click has no pointer id");
  await act(async () => {
    voice.dispatchEvent(press(6));
    voice.dispatchEvent(new dom.window.PointerEvent("pointerup", {
      bubbles: true, button: 0, clientX: 260, clientY: 360, pointerId: 6, isPrimary: true, pointerType: "touch",
    }));
    voice.dispatchEvent(new dom.window.PointerEvent("click", {
      bubbles: true, cancelable: true, detail: 1, pointerId: 6, clientX: 260, clientY: 360, pointerType: "touch",
    }));
  });
  assert.deepEqual(opened, ["voice"], "a fresh Voice press opens the assistant once");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a moved Voice button leaves the successful click after an off-button cancellation", async () => {
  const dom = installDom();
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
        <button type="button">Choose row</button>
      </ScrollAndVoice>,
    );
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const home = { x: 200, y: 320, top: 320, left: 200, right: 320, bottom: 400, width: 120, height: 80, toJSON() { return this; } };
  const moved = { x: 0, y: 0, top: 0, left: 0, right: 80, bottom: 80, width: 80, height: 80, toJSON() { return this; } };
  voice.getBoundingClientRect = () => home;
  document.elementFromPoint = (x, y) => (x >= 200 && x <= 320 && y >= 320 && y <= 400 ? voice : document.body);
  const at = (type, pointerId, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId, isPrimary: true, pointerType: "touch",
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 4, 260, 360));
    voice.dispatchEvent(at("pointerup", 4, 20, 20));
  });
  voice.getBoundingClientRect = () => moved;
  document.elementFromPoint = (x, y) => (x >= 0 && x <= 80 && y >= 0 && y <= 80 ? voice : document.body);
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 5, 20, 20));
    voice.dispatchEvent(at("pointerup", 5, 20, 20));
  });
  await act(async () => {
    voice.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 20, clientY: 20,
    }));
  });
  assert.deepEqual(opened, ["voice"], "the different pointer's anonymous click opens the assistant");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a stale Voice click stays closed after an off-button cancellation expires", async () => {
  const dom = installDom();
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
        <button type="button">Choose row</button>
      </ScrollAndVoice>,
    );
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const home = { x: 200, y: 320, top: 320, left: 200, right: 320, bottom: 400, width: 120, height: 80, toJSON() { return this; } };
  const moved = { x: 0, y: 0, top: 0, left: 0, right: 80, bottom: 80, width: 80, height: 80, toJSON() { return this; } };
  voice.getBoundingClientRect = () => home;
  document.elementFromPoint = (x, y) => (x >= 200 && x <= 320 && y >= 320 && y <= 400 ? voice : document.body);
  const at = (type, pointerId, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId, isPrimary: true, pointerType: "touch",
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 4, 260, 360));
    voice.dispatchEvent(at("pointerup", 4, 20, 20));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 1100));
  });
  voice.getBoundingClientRect = () => moved;
  document.elementFromPoint = (x, y) => (x >= 0 && x <= 80 && y >= 0 && y <= 80 ? voice : document.body);
  await act(async () => {
    voice.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 20, clientY: 20,
    }));
  });
  assert.deepEqual(opened, [], "a late click with no new press stays closed after the off-button cancellation expires");
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 5, 20, 20));
    voice.dispatchEvent(at("pointerup", 5, 20, 20));
    voice.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 20, clientY: 20,
    }));
  });
  assert.deepEqual(opened, ["voice"], "the first fresh click opens the assistant");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a fresh Voice press opens after the same pointer's cancellation expires", async () => {
  const dom = installDom();
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
        <button type="button">Choose row</button>
      </ScrollAndVoice>,
    );
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const box = { x: 200, y: 320, top: 320, left: 200, right: 320, bottom: 400, width: 120, height: 80, toJSON() { return this; } };
  voice.getBoundingClientRect = () => box;
  const point = { x: 260, y: 360 };
  document.elementFromPoint = (x, y) => (x < 220 || y < 340 ? document.body : voice);
  const at = (type) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: point.x, clientY: point.y, pointerId: 4, isPrimary: true, pointerType: "touch",
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerdown"));
    dom.window.dispatchEvent(new dom.window.Event("blur"));
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerup"));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 1100));
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerdown"));
    voice.dispatchEvent(at("pointerup"));
    voice.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: point.x, clientY: point.y,
    }));
  });
  assert.deepEqual(opened, ["voice"], "the first fresh click opens the assistant");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a fresh anonymous Voice retry opens after an off-button cancellation", async () => {
  const dom = installDom();
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
        <button type="button">Choose row</button>
      </ScrollAndVoice>,
    );
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const home = { x: 200, y: 320, top: 320, left: 200, right: 320, bottom: 400, width: 120, height: 80, toJSON() { return this; } };
  const moved = { x: 0, y: 0, top: 0, left: 0, right: 80, bottom: 80, width: 80, height: 80, toJSON() { return this; } };
  voice.getBoundingClientRect = () => home;
  document.elementFromPoint = (x, y) => (x >= 200 && x <= 320 && y >= 320 && y <= 400 ? voice : document.body);
  const at = (type, pointerId, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId, isPrimary: true, pointerType: "touch",
  });
  const anonymousClick = (x, y) => new dom.window.MouseEvent("click", {
    bubbles: true, cancelable: true, detail: 1, clientX: x, clientY: y,
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 4, 260, 360));
    voice.dispatchEvent(at("pointerup", 4, 20, 20));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 1100));
  });
  voice.getBoundingClientRect = () => moved;
  document.elementFromPoint = (x, y) => (x >= 0 && x <= 80 && y >= 0 && y <= 80 ? voice : document.body);
  await act(async () => {
    voice.dispatchEvent(anonymousClick(20, 20));
  });
  assert.deepEqual(opened, [], "a late click with no new press stays closed");
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 5, 20, 20));
    voice.dispatchEvent(at("pointerup", 5, 20, 20));
    voice.dispatchEvent(anonymousClick(20, 20));
  });
  assert.deepEqual(opened, ["voice"], "the first fresh click opens the assistant");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("an expired on-button Voice cancellation leaves the fresh pointer's click", async () => {
  const dom = installDom();
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
        <button type="button">Choose row</button>
      </ScrollAndVoice>,
    );
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const box = { x: 200, y: 320, top: 320, left: 200, right: 320, bottom: 400, width: 120, height: 80, toJSON() { return this; } };
  voice.getBoundingClientRect = () => box;
  const point = { x: 260, y: 360 };
  document.elementFromPoint = (x, y) => (x < 220 || y < 340 ? document.body : voice);
  const at = (type, pointerId) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: point.x, clientY: point.y, pointerId, isPrimary: true, pointerType: "touch",
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 4));
    dom.window.dispatchEvent(new dom.window.Event("blur"));
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerup", 4));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 1100));
  });
  await act(async () => {
    voice.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: point.x, clientY: point.y,
    }));
  });
  assert.deepEqual(opened, [], "a late click with no new press stays closed after the on-button cancellation expires");
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 5));
    voice.dispatchEvent(at("pointerup", 5));
    voice.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: point.x, clientY: point.y,
    }));
  });
  assert.deepEqual(opened, ["voice"], "the first fresh click opens the assistant");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a delayed anonymous click stays closed after an outside Voice release expires", async () => {
  const dom = installDom();
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
        <button type="button">Choose row</button>
      </ScrollAndVoice>,
    );
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const box = { x: 200, y: 320, top: 320, left: 200, right: 320, bottom: 400, width: 120, height: 80, toJSON() { return this; } };
  voice.getBoundingClientRect = () => box;
  document.elementFromPoint = (x, y) => (x < 220 || y < 340 ? document.body : voice);
  const at = (type, pointerId, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId, isPrimary: true, pointerType: "touch",
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 4, 260, 360));
    voice.dispatchEvent(at("pointerup", 4, 20, 20));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 1000));
  });
  await act(async () => {
    voice.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 20, clientY: 20,
    }));
  });
  assert.deepEqual(opened, [], "the expired outside release keeps the anonymous click closed");
  await act(async () => {
    voice.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 0, clientX: 20, clientY: 20,
    }));
  });
  assert.deepEqual(opened, ["voice"], "a keyboard activation still opens the assistant");
  opened.length = 0;
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 5, 260, 360));
    voice.dispatchEvent(at("pointerup", 5, 260, 360));
    voice.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 260, clientY: 360,
    }));
  });
  assert.deepEqual(opened, ["voice"], "a fresh tap opens the assistant after the expired outside release");

  opened.length = 0;
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 6, 260, 360));
    voice.dispatchEvent(at("pointerup", 6, 20, 20));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 1000));
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 7, 260, 360));
    voice.dispatchEvent(at("pointerup", 7, 260, 360));
  });
  await act(async () => {
    voice.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 20, clientY: 20,
    }));
  });
  assert.deepEqual(opened, [], "the expired outside click stays closed after another pointer releases on Voice");
  await act(async () => {
    voice.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 260, clientY: 360,
    }));
  });
  assert.deepEqual(opened, ["voice"], "the successful release still opens from its own click");

  opened.length = 0;
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 8, 260, 360));
    voice.dispatchEvent(at("pointerup", 8, 20, 20));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 1000));
  });
  const moved = { x: 0, y: 0, top: 0, left: 0, right: 80, bottom: 80, width: 80, height: 80, toJSON() { return this; } };
  voice.getBoundingClientRect = () => moved;
  document.elementFromPoint = () => voice;
  await act(async () => {
    voice.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 20, clientY: 20,
    }));
  });
  assert.deepEqual(opened, [], "the expired outside click stays closed when the button moves over that point");
  await act(async () => {
    voice.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 0, clientX: 20, clientY: 20,
    }));
  });
  assert.deepEqual(opened, ["voice"], "a keyboard activation still opens after the button moves");
  opened.length = 0;
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 10, 20, 20));
    voice.dispatchEvent(at("pointerup", 10, 20, 20));
    voice.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 20, clientY: 20,
    }));
  });
  assert.deepEqual(opened, ["voice"], "a fresh tap opens after the button moves over the old release");

  opened.length = 0;
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 11, 20, 20));
    dom.window.dispatchEvent(new dom.window.Event("blur"));
    voice.dispatchEvent(at("pointerup", 11, 20, 20));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 1000));
  });
  await act(async () => {
    voice.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 20, clientY: 20,
    }));
  });
  assert.deepEqual(opened, [], "a delayed click after an interrupted Voice release stays closed");
  await act(async () => {
    voice.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 0, clientX: 20, clientY: 20,
    }));
  });
  assert.deepEqual(opened, ["voice"], "a keyboard activation still opens after the interrupted release expires");
  opened.length = 0;
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 12, 20, 20));
    voice.dispatchEvent(at("pointerup", 12, 20, 20));
    voice.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 20, clientY: 20,
    }));
  });
  assert.deepEqual(opened, ["voice"], "a fresh tap opens after the interrupted release expires");

  opened.length = 0;
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 13, 20.5, 20.5));
    voice.dispatchEvent(at("pointerup", 13, 20.5, 20.5));
    voice.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 20, clientY: 20,
    }));
  });
  assert.deepEqual(opened, ["voice"], "an integer click opens after a fractional Voice release");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("repeated abandoned Voice presses retire their cancellation records", async () => {
  const dom = installDom();
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
        <button type="button">Choose row</button>
      </ScrollAndVoice>,
    );
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const voiceAt = (type, pointerId) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: 270, clientY: 360, pointerId, isPrimary: true,
  });
  const anonymousClick = () => new dom.window.MouseEvent("click", {
    bubbles: true, cancelable: true, detail: 1, clientX: 270, clientY: 360,
  });
  await act(async () => {
    for (let pointerId = 1; pointerId <= 12; pointerId += 1) {
      voice.dispatchEvent(voiceAt("pointerdown", pointerId));
      dom.window.dispatchEvent(new dom.window.Event("blur"));
    }
    const guards = Number(voice.getAttribute("data-voice-guards"));
    const origins = Number(voice.getAttribute("data-voice-origins"));
    assert.ok(guards > 0 && guards <= 4, "abandoned Voice presses keep a bounded cancellation set");
    assert.ok(origins > 0 && origins <= 4, "abandoned Voice presses keep a bounded origin set");
    voice.dispatchEvent(anonymousClick());
  });
  assert.deepEqual(opened, [], "an abandoned Voice press keeps the assistant closed");
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 1000));
  });
  const retained = Number(voice.getAttribute("data-voice-origins"));
  assert.equal(voice.getAttribute("data-voice-guards"), null, "abandoned Voice presses leave no cancellation records behind");
  assert.ok(retained > 0 && retained <= 4, "expired Voice guards leave a bounded origin set");
  await act(async () => {
    voice.dispatchEvent(voiceAt("pointerdown", 20));
    voice.dispatchEvent(voiceAt("pointerup", 20));
    voice.dispatchEvent(anonymousClick());
  });
  assert.deepEqual(opened, ["voice"], "a later Voice press opens the assistant once");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("an evicted Voice press past both retention limits leaves the valid tap", async () => {
  const dom = installDom();
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
        <button type="button">Choose row</button>
      </ScrollAndVoice>,
    );
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const box = { x: 200, y: 320, top: 320, left: 200, right: 360, bottom: 400, width: 160, height: 80, toJSON() { return this; } };
  voice.getBoundingClientRect = () => box;
  document.elementFromPoint = () => voice;
  const at = (type, pointerId) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: 260, clientY: 360, pointerId, isPrimary: true, pointerType: "touch",
  });
  await act(async () => {
    for (let pointerId = 1; pointerId <= 9; pointerId += 1) voice.dispatchEvent(at("pointerdown", pointerId));
  });
  assert.ok(Number(voice.getAttribute("data-voice-origins")) <= 4, "nine held Voice presses keep a bounded origin set");
  await act(async () => {
    voice.dispatchEvent(at("pointerup", 9));
    voice.dispatchEvent(at("pointerup", 1));
    voice.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 260, clientY: 360,
    }));
  });
  assert.deepEqual(opened, [], "the evicted press stays closed and leaves the valid release");
  await act(async () => {
    voice.dispatchEvent(new dom.window.PointerEvent("click", {
      bubbles: true, cancelable: true, detail: 1, pointerId: 9, clientX: 260, clientY: 360, pointerType: "touch",
    }));
  });
  assert.deepEqual(opened, ["voice"], "the valid pointer still opens the assistant");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("an evicted Voice epoch retires after blur and the guard timer", async () => {
  const dom = installDom();
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
        <button type="button">Choose row</button>
      </ScrollAndVoice>,
    );
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const at = (pointerId) => new dom.window.PointerEvent("pointerdown", {
    bubbles: true, button: 0, clientX: 270, clientY: 360, pointerId, isPrimary: true,
  });
  await act(async () => {
    for (let pointerId = 1; pointerId <= 9; pointerId += 1) voice.dispatchEvent(at(pointerId));
    dom.window.dispatchEvent(new dom.window.Event("blur"));
  });
  assert.ok(Number(voice.getAttribute("data-voice-epochs")) <= 4, "evicted Voice presses leave a bounded epoch set");
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 1000));
  });
  assert.equal(voice.getAttribute("data-voice-epochs"), null, "blur and the guard timer retire every Voice epoch without pointerup");
  assert.equal(voice.getAttribute("data-voice-guards"), null, "the interrupted presses leave no cancellation records behind");
  assert.deepEqual(opened, [], "the retired presses stay closed");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("repeated interrupted Voice batches keep a bounded eviction set", async () => {
  const dom = installDom();
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
        <button type="button">Choose row</button>
      </ScrollAndVoice>,
    );
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const at = (pointerId) => new dom.window.PointerEvent("pointerdown", {
    bubbles: true, button: 0, clientX: 270, clientY: 360, pointerId, isPrimary: true,
  });
  for (let batch = 0; batch < 3; batch += 1) {
    await act(async () => {
      for (let offset = 1; offset <= 9; offset += 1) voice.dispatchEvent(at(batch * 10 + offset));
    });
    assert.ok(Number(voice.getAttribute("data-voice-evicted")) > 0, "a held batch records the evicted Voice presses");
    assert.ok(Number(voice.getAttribute("data-voice-origins")) <= 4, "a held batch keeps a bounded origin set");
    await act(async () => {
      dom.window.dispatchEvent(new dom.window.Event("blur"));
    });
    assert.equal(voice.getAttribute("data-voice-evicted"), null, "blur retires the eviction records");
  }
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 1000));
  });
  assert.equal(voice.getAttribute("data-voice-evicted"), null, "the guard timer leaves the eviction set empty");
  assert.equal(voice.getAttribute("data-voice-guards"), null, "the interrupted batches leave no cancellation records behind");
  await act(async () => {
    voice.dispatchEvent(new dom.window.PointerEvent("click", {
      bubbles: true, cancelable: true, detail: 1, pointerId: 1, clientX: 270, clientY: 360,
    }));
  });
  assert.deepEqual(opened, [], "a late click from an evicted pointer stays closed");
  await act(async () => {
    voice.dispatchEvent(new dom.window.PointerEvent("pointerdown", {
      bubbles: true, button: 0, clientX: 270, clientY: 360, pointerId: 40, isPrimary: true,
    }));
    voice.dispatchEvent(new dom.window.PointerEvent("pointerup", {
      bubbles: true, button: 0, clientX: 270, clientY: 360, pointerId: 40, isPrimary: true,
    }));
    voice.dispatchEvent(new dom.window.PointerEvent("click", {
      bubbles: true, cancelable: true, detail: 1, pointerId: 40, clientX: 270, clientY: 360,
    }));
  });
  assert.deepEqual(opened, ["voice"], "a fresh tap opens the assistant after the interrupted batches");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a retired evicted Voice release leaves the fresh pointer's click", async () => {
  const dom = installDom();
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
        <button type="button">Choose row</button>
      </ScrollAndVoice>,
    );
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const box = { x: 200, y: 320, top: 320, left: 200, right: 360, bottom: 400, width: 160, height: 80, toJSON() { return this; } };
  voice.getBoundingClientRect = () => box;
  document.elementFromPoint = () => voice;
  const at = (type, pointerId) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: 260, clientY: 360, pointerId, isPrimary: true, pointerType: "touch",
  });
  await act(async () => {
    for (let pointerId = 1; pointerId <= 9; pointerId += 1) voice.dispatchEvent(at("pointerdown", pointerId));
    dom.window.dispatchEvent(new dom.window.Event("blur"));
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 40));
    voice.dispatchEvent(at("pointerup", 40));
    voice.dispatchEvent(at("pointerup", 1));
    voice.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 260, clientY: 360,
    }));
  });
  assert.deepEqual(opened, [], "the retired release stays closed and leaves the fresh tap");
  await act(async () => {
    voice.dispatchEvent(new dom.window.PointerEvent("click", {
      bubbles: true, cancelable: true, detail: 1, pointerId: 40, clientX: 260, clientY: 360, pointerType: "touch",
    }));
  });
  assert.deepEqual(opened, ["voice"], "the fresh pointer's own click opens the assistant");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a fractional retired Voice release leaves the fresh pointer's click", async () => {
  const dom = installDom();
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
        <button type="button">Choose row</button>
      </ScrollAndVoice>,
    );
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const box = { x: 200, y: 320, top: 320, left: 200, right: 360, bottom: 400, width: 160, height: 80, toJSON() { return this; } };
  voice.getBoundingClientRect = () => box;
  document.elementFromPoint = () => voice;
  const at = (type, pointerId, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId, isPrimary: true, pointerType: "touch",
  });
  await act(async () => {
    for (let pointerId = 1; pointerId <= 9; pointerId += 1) voice.dispatchEvent(at("pointerdown", pointerId, 260, 360));
    dom.window.dispatchEvent(new dom.window.Event("blur"));
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 40, 260, 360));
    voice.dispatchEvent(at("pointerup", 40, 260, 360));
    voice.dispatchEvent(at("pointerup", 1, 260.8, 360));
    voice.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 260, clientY: 360,
    }));
  });
  assert.deepEqual(opened, ["voice"], "the fresh tap opens from its exact click");
  await act(async () => {
    voice.dispatchEvent(new dom.window.PointerEvent("click", {
      bubbles: true, cancelable: true, detail: 1, pointerId: 40, clientX: 260, clientY: 360, pointerType: "touch",
    }));
  });
  assert.deepEqual(opened, ["voice"], "the fresh pointer's click stays with that tap");
  await act(async () => {
    voice.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 260.8, clientY: 360,
    }));
  });
  assert.deepEqual(opened, ["voice"], "the fractional retired release stays closed");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("an unrelated pointer that starts outside Voice leaves the valid tap", async () => {
  const dom = installDom();
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
        <button type="button">Choose row</button>
      </ScrollAndVoice>,
    );
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const box = { x: 200, y: 320, top: 320, left: 200, right: 320, bottom: 400, width: 120, height: 80, toJSON() { return this; } };
  voice.getBoundingClientRect = () => box;
  const point = { x: 260, y: 360 };
  document.elementFromPoint = (x, y) => (x >= 200 && x <= 320 && y >= 320 && y <= 400 ? voice : document.body);
  const at = (type, pointerId, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId, isPrimary: true, pointerType: "touch",
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 5, point.x, point.y));
    voice.dispatchEvent(at("pointerup", 5, point.x, point.y));
  });
  await act(async () => {
    document.documentElement.dispatchEvent(at("pointerdown", 9, 8, 8));
    voice.dispatchEvent(at("pointerup", 9, point.x, point.y));
  });
  await act(async () => {
    voice.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: point.x, clientY: point.y,
    }));
  });
  assert.deepEqual(opened, ["voice"], "the valid tap opens from its single click");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("an exact cancelled Voice click stays closed and leaves the successful click", async () => {
  const dom = installDom();
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
        <button type="button">Choose row</button>
      </ScrollAndVoice>,
    );
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const box = { x: 200, y: 320, top: 320, left: 200, right: 360, bottom: 400, width: 160, height: 80, toJSON() { return this; } };
  voice.getBoundingClientRect = () => box;
  document.elementFromPoint = () => voice;
  const at = (type, pointerId, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId, isPrimary: true, pointerType: "touch",
  });
  const anonymousClick = (x, y) => new dom.window.MouseEvent("click", {
    bubbles: true, cancelable: true, detail: 1, clientX: x, clientY: y,
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 4, 260, 360));
    dom.window.dispatchEvent(new dom.window.Event("blur"));
    voice.dispatchEvent(at("pointerup", 4, 260, 360));
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 5, 260.4, 360.4));
    voice.dispatchEvent(at("pointerup", 5, 260.4, 360.4));
  });
  await act(async () => {
    voice.dispatchEvent(anonymousClick(260, 360));
  });
  assert.deepEqual(opened, [], "the click that matches the cancellation stays closed");
  await act(async () => {
    voice.dispatchEvent(anonymousClick(260.4, 360.4));
  });
  assert.deepEqual(opened, ["voice"], "the successful click opens the assistant");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a click between a Voice cancellation and a success leaves both exact clicks", async () => {
  const successAt = { x: 260.6, y: 360.6 };
  const cancelledAt = { x: 260, y: 360 };
  const between = { x: 260.3, y: 360.3 };
  const run = async (clickSuccessFirst) => {
    const dom = installDom();
    const opened = [];
    const root = createRoot(document.getElementById("root"));
    await act(async () => {
      root.render(
        <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
          <button type="button">Choose row</button>
        </ScrollAndVoice>,
      );
    });
    const voice = document.querySelector('button[aria-label="Voice assistant"]');
    const box = { x: 200, y: 320, top: 320, left: 200, right: 360, bottom: 400, width: 160, height: 80, toJSON() { return this; } };
    voice.getBoundingClientRect = () => box;
    document.elementFromPoint = () => voice;
    const at = (type, pointerId, point) => new dom.window.PointerEvent(type, {
      bubbles: true, button: 0, clientX: point.x, clientY: point.y, pointerId, isPrimary: true, pointerType: "touch",
    });
    const anonymousClick = (point) => new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: point.x, clientY: point.y,
    });
    await act(async () => {
      voice.dispatchEvent(at("pointerdown", 4, cancelledAt));
      dom.window.dispatchEvent(new dom.window.Event("blur"));
      voice.dispatchEvent(at("pointerup", 4, cancelledAt));
      voice.dispatchEvent(at("pointerdown", 5, successAt));
      voice.dispatchEvent(at("pointerup", 5, successAt));
    });
    await act(async () => {
      voice.dispatchEvent(anonymousClick(between));
    });
    assert.deepEqual(opened, [], "a click between the two releases stays closed");
    const first = clickSuccessFirst ? successAt : cancelledAt;
    const second = clickSuccessFirst ? cancelledAt : successAt;
    await act(async () => {
      voice.dispatchEvent(anonymousClick(first));
    });
    assert.deepEqual(opened, clickSuccessFirst ? ["voice"] : [], clickSuccessFirst
      ? "the exact successful click opens the assistant"
      : "the exact cancelled click stays closed");
    await act(async () => {
      voice.dispatchEvent(anonymousClick(second));
    });
    assert.deepEqual(opened, ["voice"], clickSuccessFirst
      ? "the exact cancelled click stays closed after the successful click"
      : "the exact successful click opens after the cancelled click");
    await act(async () => { root.unmount(); });
    dom.window.close();
  };
  await run(true);
  await run(false);
});

test("an identified in-between Voice success leaves both exact clicks", async () => {
  const successAt = { x: 260.6, y: 360.6 };
  const cancelledAt = { x: 260, y: 360 };
  const between = { x: 260.3, y: 360.3 };
  const run = async (clickSuccessFirst) => {
    const dom = installDom();
    const opened = [];
    const root = createRoot(document.getElementById("root"));
    await act(async () => {
      root.render(
        <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
          <button type="button">Choose row</button>
        </ScrollAndVoice>,
      );
    });
    const voice = document.querySelector('button[aria-label="Voice assistant"]');
    const box = { x: 200, y: 320, top: 320, left: 200, right: 360, bottom: 400, width: 160, height: 80, toJSON() { return this; } };
    voice.getBoundingClientRect = () => box;
    document.elementFromPoint = () => voice;
    const at = (type, pointerId, point) => new dom.window.PointerEvent(type, {
      bubbles: true, button: 0, clientX: point.x, clientY: point.y, pointerId, isPrimary: true, pointerType: "touch",
    });
    const anonymousClick = (point) => new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: point.x, clientY: point.y,
    });
    await act(async () => {
      voice.dispatchEvent(at("pointerdown", 4, cancelledAt));
      dom.window.dispatchEvent(new dom.window.Event("blur"));
      voice.dispatchEvent(at("pointerup", 4, cancelledAt));
      voice.dispatchEvent(at("pointerdown", 5, successAt));
      voice.dispatchEvent(at("pointerup", 5, successAt));
    });
    await act(async () => {
      voice.dispatchEvent(new dom.window.PointerEvent("click", {
        bubbles: true, cancelable: true, detail: 1, pointerId: 5, clientX: between.x, clientY: between.y, pointerType: "touch",
      }));
    });
    assert.deepEqual(opened, [], "the identified click between the two releases stays closed");
    const first = clickSuccessFirst ? successAt : cancelledAt;
    const second = clickSuccessFirst ? cancelledAt : successAt;
    await act(async () => {
      voice.dispatchEvent(anonymousClick(first));
    });
    assert.deepEqual(opened, clickSuccessFirst ? ["voice"] : [], clickSuccessFirst
      ? "the exact successful click opens the assistant"
      : "the exact cancelled click stays closed");
    await act(async () => {
      voice.dispatchEvent(anonymousClick(second));
    });
    assert.deepEqual(opened, ["voice"], clickSuccessFirst
      ? "the exact cancelled click stays closed after the successful click"
      : "the exact successful click opens after the cancelled click");
    await act(async () => { root.unmount(); });
    dom.window.close();
  };
  await run(true);
  await run(false);
});

test("an anonymous Voice click that matches two successes equally leaves both releases", async () => {
  const point = { x: 270, y: 360 };
  const run = async (olderClickFirst) => {
    const dom = installDom();
    const opened = [];
    const root = createRoot(document.getElementById("root"));
    await act(async () => {
      root.render(
        <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
          <button type="button">Choose row</button>
        </ScrollAndVoice>,
      );
    });
    const voice = document.querySelector('button[aria-label="Voice assistant"]');
    const box = { x: 200, y: 320, top: 320, left: 200, right: 360, bottom: 400, width: 160, height: 80, toJSON() { return this; } };
    voice.getBoundingClientRect = () => box;
    document.elementFromPoint = () => voice;
    const at = (type, pointerId) => new dom.window.PointerEvent(type, {
      bubbles: true, button: 0, clientX: point.x, clientY: point.y, pointerId, isPrimary: true, pointerType: "touch",
    });
    const anonymousClick = () => new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: point.x, clientY: point.y,
    });
    const identifiedClick = (pointerId) => new dom.window.PointerEvent("click", {
      bubbles: true, cancelable: true, detail: 1, pointerId, clientX: point.x, clientY: point.y, pointerType: "touch",
    });
    await act(async () => {
      voice.dispatchEvent(at("pointerdown", 4));
      voice.dispatchEvent(at("pointerup", 4));
      voice.dispatchEvent(at("pointerdown", 5));
      voice.dispatchEvent(at("pointerup", 5));
      voice.dispatchEvent(anonymousClick());
    });
    assert.deepEqual(opened, [], "the anonymous click stays closed while both successes match equally");
    const first = olderClickFirst ? 4 : 5;
    const second = olderClickFirst ? 5 : 4;
    await act(async () => {
      voice.dispatchEvent(identifiedClick(first));
    });
    assert.deepEqual(opened, ["voice"], "the first pointer's own click opens the assistant");
    await act(async () => {
      voice.dispatchEvent(identifiedClick(second));
    });
    assert.deepEqual(opened, ["voice", "voice"], "the other pointer's own click opens the assistant");
    await act(async () => { root.unmount(); });
    dom.window.close();
  };
  await run(true);
  await run(false);
});

test("an identified Voice click at its truncated pixel opens beside another pointer's cancellation", async () => {
  const successAt = { x: 260.6, y: 360.6 };
  const cancelledAt = { x: 260, y: 360 };
  const dom = installDom();
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
        <button type="button">Choose row</button>
      </ScrollAndVoice>,
    );
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const box = { x: 200, y: 320, top: 320, left: 200, right: 360, bottom: 400, width: 160, height: 80, toJSON() { return this; } };
  voice.getBoundingClientRect = () => box;
  document.elementFromPoint = () => voice;
  const at = (type, pointerId, point) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: point.x, clientY: point.y, pointerId, isPrimary: true, pointerType: "touch",
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 4, cancelledAt));
    dom.window.dispatchEvent(new dom.window.Event("blur"));
    voice.dispatchEvent(at("pointerup", 4, cancelledAt));
    voice.dispatchEvent(at("pointerdown", 5, successAt));
    voice.dispatchEvent(at("pointerup", 5, successAt));
  });
  await act(async () => {
    voice.dispatchEvent(new dom.window.PointerEvent("click", {
      bubbles: true, cancelable: true, detail: 1, pointerId: 5, clientX: cancelledAt.x, clientY: cancelledAt.y, pointerType: "touch",
    }));
  });
  assert.deepEqual(opened, ["voice"], "the successful pointer's truncated click opens the assistant");
  await act(async () => {
    voice.dispatchEvent(new dom.window.PointerEvent("click", {
      bubbles: true, cancelable: true, detail: 1, pointerId: 4, clientX: cancelledAt.x, clientY: cancelledAt.y, pointerType: "touch",
    }));
  });
  assert.deepEqual(opened, ["voice"], "the cancelled pointer's exact click stays closed");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("an anonymous Voice click equidistant from two fractional successes leaves both releases", async () => {
  const older = { x: 270.3, y: 360.4 };
  const newer = { x: 270.5, y: 360 };
  const click = { x: 270, y: 360 };
  const run = async (olderClickFirst) => {
    const dom = installDom();
    const opened = [];
    const root = createRoot(document.getElementById("root"));
    await act(async () => {
      root.render(
        <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
          <button type="button">Choose row</button>
        </ScrollAndVoice>,
      );
    });
    const voice = document.querySelector('button[aria-label="Voice assistant"]');
    const box = { x: 200, y: 320, top: 320, left: 200, right: 360, bottom: 400, width: 160, height: 80, toJSON() { return this; } };
    voice.getBoundingClientRect = () => box;
    document.elementFromPoint = () => voice;
    const at = (type, pointerId, point) => new dom.window.PointerEvent(type, {
      bubbles: true, button: 0, clientX: point.x, clientY: point.y, pointerId, isPrimary: true, pointerType: "touch",
    });
    const anonymousClick = () => new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: click.x, clientY: click.y,
    });
    const identifiedClick = (pointerId) => new dom.window.PointerEvent("click", {
      bubbles: true, cancelable: true, detail: 1, pointerId, clientX: click.x, clientY: click.y, pointerType: "touch",
    });
    await act(async () => {
      voice.dispatchEvent(at("pointerdown", 4, older));
      voice.dispatchEvent(at("pointerup", 4, older));
      voice.dispatchEvent(at("pointerdown", 5, newer));
      voice.dispatchEvent(at("pointerup", 5, newer));
      voice.dispatchEvent(anonymousClick());
    });
    assert.deepEqual(opened, [], "the anonymous click stays closed while both fractional successes match equally");
    const first = olderClickFirst ? 4 : 5;
    const second = olderClickFirst ? 5 : 4;
    await act(async () => {
      voice.dispatchEvent(identifiedClick(first));
    });
    assert.deepEqual(opened, ["voice"], "the first pointer's own click opens the assistant");
    await act(async () => {
      voice.dispatchEvent(identifiedClick(second));
    });
    assert.deepEqual(opened, ["voice", "voice"], "the other pointer's own click opens the assistant");
    await act(async () => { root.unmount(); });
    dom.window.close();
  };
  await run(true);
  await run(false);
});

test("an identified in-between Voice click leaves both exact clicks", async () => {
  const successAt = { x: 260.6, y: 360.6 };
  const cancelledAt = { x: 260, y: 360 };
  const between = { x: 260.3, y: 360.3 };
  const run = async (clickSuccessFirst) => {
    const dom = installDom();
    const opened = [];
    const root = createRoot(document.getElementById("root"));
    await act(async () => {
      root.render(
        <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
          <button type="button">Choose row</button>
        </ScrollAndVoice>,
      );
    });
    const voice = document.querySelector('button[aria-label="Voice assistant"]');
    const box = { x: 200, y: 320, top: 320, left: 200, right: 360, bottom: 400, width: 160, height: 80, toJSON() { return this; } };
    voice.getBoundingClientRect = () => box;
    document.elementFromPoint = () => voice;
    const at = (type, pointerId, point) => new dom.window.PointerEvent(type, {
      bubbles: true, button: 0, clientX: point.x, clientY: point.y, pointerId, isPrimary: true, pointerType: "touch",
    });
    const anonymousClick = (point) => new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: point.x, clientY: point.y,
    });
    await act(async () => {
      voice.dispatchEvent(at("pointerdown", 4, cancelledAt));
      dom.window.dispatchEvent(new dom.window.Event("blur"));
      voice.dispatchEvent(at("pointerup", 4, cancelledAt));
      voice.dispatchEvent(at("pointerdown", 5, successAt));
      voice.dispatchEvent(at("pointerup", 5, successAt));
    });
    await act(async () => {
      voice.dispatchEvent(new dom.window.PointerEvent("click", {
        bubbles: true, cancelable: true, detail: 1, pointerId: 4, clientX: between.x, clientY: between.y, pointerType: "touch",
      }));
    });
    assert.deepEqual(opened, [], "the identified click between the two releases stays closed");
    const first = clickSuccessFirst ? successAt : cancelledAt;
    const second = clickSuccessFirst ? cancelledAt : successAt;
    await act(async () => {
      voice.dispatchEvent(anonymousClick(first));
    });
    assert.deepEqual(opened, clickSuccessFirst ? ["voice"] : [], clickSuccessFirst
      ? "the exact successful click opens the assistant"
      : "the exact cancelled click stays closed");
    await act(async () => {
      voice.dispatchEvent(anonymousClick(second));
    });
    assert.deepEqual(opened, ["voice"], clickSuccessFirst
      ? "the exact cancelled click stays closed after the successful click"
      : "the exact successful click opens after the cancelled click");
    await act(async () => { root.unmount(); });
    dom.window.close();
  };
  await run(true);
  await run(false);
});

test("an identified Voice click away from its cancellation leaves both exact clicks", async () => {
  const successAt = { x: 260.4, y: 360.4 };
  const cancelledAt = { x: 260, y: 360 };
  const run = async (clickSuccessFirst) => {
    const dom = installDom();
    const opened = [];
    const root = createRoot(document.getElementById("root"));
    await act(async () => {
      root.render(
        <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
          <button type="button">Choose row</button>
        </ScrollAndVoice>,
      );
    });
    const voice = document.querySelector('button[aria-label="Voice assistant"]');
    const box = { x: 200, y: 320, top: 320, left: 200, right: 360, bottom: 400, width: 160, height: 80, toJSON() { return this; } };
    voice.getBoundingClientRect = () => box;
    document.elementFromPoint = () => voice;
    const at = (type, pointerId, x, y) => new dom.window.PointerEvent(type, {
      bubbles: true, button: 0, clientX: x, clientY: y, pointerId, isPrimary: true, pointerType: "touch",
    });
    const anonymousClick = (x, y) => new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: x, clientY: y,
    });
    await act(async () => {
      voice.dispatchEvent(at("pointerdown", 4, cancelledAt.x, cancelledAt.y));
      dom.window.dispatchEvent(new dom.window.Event("blur"));
      voice.dispatchEvent(at("pointerup", 4, cancelledAt.x, cancelledAt.y));
      voice.dispatchEvent(at("pointerdown", 5, successAt.x, successAt.y));
      voice.dispatchEvent(at("pointerup", 5, successAt.x, successAt.y));
    });
    await act(async () => {
      voice.dispatchEvent(new dom.window.PointerEvent("click", {
        bubbles: true, cancelable: true, detail: 1, pointerId: 4, clientX: 300, clientY: 380, pointerType: "touch",
      }));
    });
    assert.deepEqual(opened, [], "the identified click away from the cancellation stays closed");
    const first = clickSuccessFirst ? successAt : cancelledAt;
    const second = clickSuccessFirst ? cancelledAt : successAt;
    await act(async () => {
      voice.dispatchEvent(anonymousClick(first.x, first.y));
    });
    assert.deepEqual(opened, clickSuccessFirst ? ["voice"] : [], clickSuccessFirst
      ? "the exact successful click opens the assistant"
      : "the exact cancelled click stays closed");
    await act(async () => {
      voice.dispatchEvent(anonymousClick(second.x, second.y));
    });
    assert.deepEqual(opened, ["voice"], clickSuccessFirst
      ? "the exact cancelled click stays closed after the successful click"
      : "the exact successful click opens after the cancelled click");
    await act(async () => { root.unmount(); });
    dom.window.close();
  };
  await run(true);
  await run(false);
});

test("an unmatched Voice click leaves both exact releases in place", async () => {
  const successAt = { x: 260.4, y: 360.4 };
  const cancelledAt = { x: 260, y: 360 };
  const run = async (clickSuccessFirst) => {
    const dom = installDom();
    const opened = [];
    const root = createRoot(document.getElementById("root"));
    await act(async () => {
      root.render(
        <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
          <button type="button">Choose row</button>
        </ScrollAndVoice>,
      );
    });
    const voice = document.querySelector('button[aria-label="Voice assistant"]');
    const box = { x: 200, y: 320, top: 320, left: 200, right: 360, bottom: 400, width: 160, height: 80, toJSON() { return this; } };
    voice.getBoundingClientRect = () => box;
    document.elementFromPoint = () => voice;
    const at = (type, pointerId, x, y) => new dom.window.PointerEvent(type, {
      bubbles: true, button: 0, clientX: x, clientY: y, pointerId, isPrimary: true, pointerType: "touch",
    });
    const anonymousClick = (x, y) => new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: x, clientY: y,
    });
    await act(async () => {
      voice.dispatchEvent(at("pointerdown", 4, cancelledAt.x, cancelledAt.y));
      dom.window.dispatchEvent(new dom.window.Event("blur"));
      voice.dispatchEvent(at("pointerup", 4, cancelledAt.x, cancelledAt.y));
      voice.dispatchEvent(at("pointerdown", 5, successAt.x, successAt.y));
      voice.dispatchEvent(at("pointerup", 5, successAt.x, successAt.y));
    });
    await act(async () => {
      voice.dispatchEvent(anonymousClick(300, 380));
    });
    assert.deepEqual(opened, [], "an unmatched click on Voice stays closed");
    const first = clickSuccessFirst ? successAt : cancelledAt;
    const second = clickSuccessFirst ? cancelledAt : successAt;
    await act(async () => {
      voice.dispatchEvent(anonymousClick(first.x, first.y));
    });
    assert.deepEqual(opened, clickSuccessFirst ? ["voice"] : [], clickSuccessFirst
      ? "the exact successful click opens the assistant"
      : "the exact cancelled click stays closed");
    await act(async () => {
      voice.dispatchEvent(anonymousClick(second.x, second.y));
    });
    assert.deepEqual(opened, ["voice"], clickSuccessFirst
      ? "the exact cancelled click stays closed after the successful click"
      : "the exact successful click opens after the cancelled click");
    await act(async () => { root.unmount(); });
    dom.window.close();
  };
  await run(true);
  await run(false);
});

test("exact Voice clicks follow their own release in either order", async () => {
  const successAt = { x: 260.4, y: 360.4 };
  const cancelledAt = { x: 260, y: 360 };
  const run = async (successFirst, clickSuccessFirst) => {
    const dom = installDom();
    const opened = [];
    const root = createRoot(document.getElementById("root"));
    await act(async () => {
      root.render(
        <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
          <button type="button">Choose row</button>
        </ScrollAndVoice>,
      );
    });
    const voice = document.querySelector('button[aria-label="Voice assistant"]');
    const box = { x: 200, y: 320, top: 320, left: 200, right: 360, bottom: 400, width: 160, height: 80, toJSON() { return this; } };
    voice.getBoundingClientRect = () => box;
    document.elementFromPoint = (x, y) => (x === cancelledAt.x && y === cancelledAt.y ? document.body : voice);
    const at = (type, pointerId, point) => new dom.window.PointerEvent(type, {
      bubbles: true, button: 0, clientX: point.x, clientY: point.y, pointerId, isPrimary: true, pointerType: "touch",
    });
    const anonymousClick = (point) => new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: point.x, clientY: point.y,
    });
    const succeed = async () => {
      await act(async () => {
        voice.dispatchEvent(at("pointerdown", 5, successAt));
        voice.dispatchEvent(at("pointerup", 5, successAt));
      });
    };
    const cancel = async () => {
      await act(async () => {
        voice.dispatchEvent(at("pointerdown", 4, successAt));
        voice.dispatchEvent(at("pointerup", 4, cancelledAt));
      });
    };
    if (successFirst) {
      await succeed();
      await cancel();
    } else {
      await cancel();
      await succeed();
    }
    const first = clickSuccessFirst ? successAt : cancelledAt;
    const second = clickSuccessFirst ? cancelledAt : successAt;
    await act(async () => {
      voice.dispatchEvent(anonymousClick(first));
    });
    assert.deepEqual(opened, clickSuccessFirst ? ["voice"] : [], clickSuccessFirst
      ? "the exact successful click opens the assistant"
      : "the exact cancelled click stays closed");
    await act(async () => {
      voice.dispatchEvent(anonymousClick(second));
    });
    assert.deepEqual(opened, ["voice"], clickSuccessFirst
      ? "the exact cancelled click stays closed after the successful click"
      : "the exact successful click opens after the cancelled click");
    await act(async () => { root.unmount(); });
    dom.window.close();
  };
  await run(true, true);
  await run(true, false);
  await run(false, true);
  await run(false, false);
});

test("an exact Voice success in a shared pixel opens beside the other success and the cancellation", async () => {
  const dom = installDom();
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
        <button type="button">Choose row</button>
      </ScrollAndVoice>,
    );
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const box = { x: 200, y: 320, top: 320, left: 200, right: 360, bottom: 400, width: 160, height: 80, toJSON() { return this; } };
  voice.getBoundingClientRect = () => box;
  const cancelledAt = { x: 260.6, y: 360.6 };
  document.elementFromPoint = (x, y) => (x === cancelledAt.x && y === cancelledAt.y ? document.body : voice);
  const at = (type, pointerId, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId, isPrimary: true, pointerType: "touch",
  });
  const anonymousClick = (x, y) => new dom.window.MouseEvent("click", {
    bubbles: true, cancelable: true, detail: 1, clientX: x, clientY: y,
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 3, 260, 360));
    voice.dispatchEvent(at("pointerup", 3, 260, 360));
    voice.dispatchEvent(at("pointerdown", 5, 260.4, 360.4));
    voice.dispatchEvent(at("pointerup", 5, 260.4, 360.4));
    voice.dispatchEvent(at("pointerdown", 4, 260.4, 360.4));
    voice.dispatchEvent(at("pointerup", 4, cancelledAt.x, cancelledAt.y));
  });
  await act(async () => {
    voice.dispatchEvent(anonymousClick(260.1, 360.1));
  });
  assert.deepEqual(opened, [], "a nearby click in the same pixel stays closed");
  await act(async () => {
    voice.dispatchEvent(anonymousClick(260.4, 360.4));
  });
  assert.deepEqual(opened, ["voice"], "the exact successful click opens the assistant");
  await act(async () => {
    voice.dispatchEvent(anonymousClick(cancelledAt.x, cancelledAt.y));
  });
  assert.deepEqual(opened, ["voice"], "the cancelled click in that pixel stays closed");
  await act(async () => {
    voice.dispatchEvent(anonymousClick(260, 360));
  });
  assert.deepEqual(opened, ["voice", "voice"], "the other successful click opens the assistant");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a fractional cancelled Voice release leaves the later successful click", async () => {
  const dom = installDom();
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
        <button type="button">Choose row</button>
      </ScrollAndVoice>,
    );
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const box = { x: 200, y: 320, top: 320, left: 200, right: 360, bottom: 400, width: 160, height: 80, toJSON() { return this; } };
  voice.getBoundingClientRect = () => box;
  document.elementFromPoint = () => voice;
  const at = (type, pointerId, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId, isPrimary: true, pointerType: "touch",
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 4, 260.8, 360));
    dom.window.dispatchEvent(new dom.window.Event("blur"));
    voice.dispatchEvent(at("pointerup", 4, 260.8, 360));
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 40, 260, 360));
    voice.dispatchEvent(at("pointerup", 40, 260, 360));
  });
  await act(async () => {
    voice.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 260.8, clientY: 360,
    }));
  });
  assert.deepEqual(opened, [], "the click that matches the cancellation stays closed");
  await act(async () => {
    voice.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 260, clientY: 360,
    }));
  });
  assert.deepEqual(opened, ["voice"], "the later press opens from the anonymous click");
  await act(async () => {
    voice.dispatchEvent(new dom.window.PointerEvent("click", {
      bubbles: true, cancelable: true, detail: 1, pointerId: 4, clientX: 260.8, clientY: 360, pointerType: "touch",
    }));
  });
  assert.deepEqual(opened, ["voice"], "the cancelled release stays closed");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("an evicted Voice press stays closed when its release arrives", async () => {
  const dom = installDom();
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
        <button type="button">Choose row</button>
      </ScrollAndVoice>,
    );
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const at = (type, pointerId) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: 270, clientY: 360, pointerId, isPrimary: true,
  });
  const identifiedClick = (pointerId) => new dom.window.PointerEvent("click", {
    bubbles: true, cancelable: true, detail: 1, pointerId, clientX: 270, clientY: 360,
  });
  await act(async () => {
    for (let pointerId = 1; pointerId <= 5; pointerId += 1) {
      voice.dispatchEvent(at("pointerdown", pointerId));
      dom.window.dispatchEvent(new dom.window.Event("blur"));
    }
  });
  assert.ok(Number(voice.getAttribute("data-voice-origins")) <= 4, "five interrupted Voice presses keep a bounded origin set");
  await act(async () => {
    voice.dispatchEvent(at("pointerup", 1));
    voice.dispatchEvent(identifiedClick(1));
  });
  assert.deepEqual(opened, [], "the evicted Voice press stays closed when its release arrives");
  await act(async () => {
    for (let pointerId = 31; pointerId <= 35; pointerId += 1) {
      voice.dispatchEvent(at("pointerdown", pointerId));
    }
    dom.window.dispatchEvent(new dom.window.Event("blur"));
    voice.dispatchEvent(at("pointerup", 31));
    voice.dispatchEvent(identifiedClick(31));
  });
  assert.deepEqual(opened, [], "an evicted Voice press stays closed when newer presses replace it before the release");
  await act(async () => {
    voice.dispatchEvent(identifiedClick(5));
  });
  assert.deepEqual(opened, [], "the newest interrupted Voice press stays closed");
  await act(async () => {
    for (let pointerId = 11; pointerId <= 15; pointerId += 1) {
      voice.dispatchEvent(at("pointerdown", pointerId));
      dom.window.dispatchEvent(new dom.window.Event("blur"));
    }
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerup", 11));
  });
  await act(async () => {
    voice.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 270, clientY: 360,
    }));
  });
  assert.deepEqual(opened, [], "a delayed release from an evicted pointer stays closed");
  await act(async () => {
    voice.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 0, clientX: 270, clientY: 360,
    }));
  });
  assert.deepEqual(opened, ["voice"], "a keyboard activation still opens after the evicted release");
  opened.length = 0;
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 20));
    voice.dispatchEvent(at("pointerup", 20));
    voice.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 270, clientY: 360,
    }));
  });
  assert.deepEqual(opened, [], "the fresh press stays closed while the evicted cancellation is pending");
  await act(async () => {
    voice.dispatchEvent(identifiedClick(20));
  });
  assert.deepEqual(opened, ["voice"], "the fresh pointer's own click opens the assistant after the evicted release");

  opened.length = 0;
  const box = { x: 200, y: 320, top: 320, left: 200, right: 320, bottom: 400, width: 120, height: 80, toJSON() { return this; } };
  voice.getBoundingClientRect = () => box;
  document.elementFromPoint = (x, y) => (x < 220 || y < 340 ? document.body : voice);
  const outside = (type, pointerId) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: 20, clientY: 20, pointerId, isPrimary: true, pointerType: "touch",
  });
  await act(async () => {
    for (let pointerId = 6; pointerId <= 10; pointerId += 1) {
      voice.dispatchEvent(at("pointerdown", pointerId));
      dom.window.dispatchEvent(new dom.window.Event("blur"));
    }
  });
  await act(async () => {
    voice.dispatchEvent(outside("pointerup", 6));
    voice.dispatchEvent(identifiedClick(6));
  });
  assert.deepEqual(opened, [], "the evicted Voice press stays closed when its captured release lands outside the button");
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 21));
    voice.dispatchEvent(at("pointerup", 21));
    voice.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 270, clientY: 360,
    }));
  });
  assert.deepEqual(opened, ["voice"], "a fresh tap opens the assistant after the outside release");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a Voice press released after its cancellation retires stays closed", async () => {
  const dom = installDom();
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  function Harness() {
    const [page, setPage] = useState("home");
    return (
      <>
        <button type="button" aria-label="Open member" onClick={() => setPage("member")}>Open member</button>
        <ScrollAndVoice scrollKey="home" screenKey={page} onVoice={() => opened.push("voice")}>
          <button type="button">{page}</button>
        </ScrollAndVoice>
      </>
    );
  }
  await act(async () => { root.render(<Harness />); });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const opener = document.querySelector('button[aria-label="Open member"]');
  const at = (type) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: 270, clientY: 360, pointerId: 4, isPrimary: true,
  });
  const identifiedClick = () => new dom.window.PointerEvent("click", {
    bubbles: true, cancelable: true, detail: 1, pointerId: 4, clientX: 270, clientY: 360,
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerdown"));
  });
  await act(async () => {
    opener.focus();
    opener.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    opener.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, detail: 0 }));
  });
  assert.equal(document.querySelector("[data-app-scroll] button").textContent, "member", "the keyboard opened the member screen");
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 1000));
  });
  assert.equal(voice.getAttribute("data-voice-guards"), null, "the interrupted Voice press leaves no cancellation record behind");
  await act(async () => {
    voice.dispatchEvent(at("pointerup"));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  await act(async () => {
    voice.dispatchEvent(identifiedClick());
  });
  assert.deepEqual(opened, [], "releasing Voice after the cancellation retires stays closed when the click carries the pointer id");
  opened.length = 0;
  const later = (type) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: 270, clientY: 360, pointerId: 5, isPrimary: true,
  });
  await act(async () => {
    voice.dispatchEvent(later("pointerdown"));
    dom.window.dispatchEvent(new dom.window.Event("blur"));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 1000));
  });
  await act(async () => {
    voice.dispatchEvent(later("pointerup"));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  await act(async () => {
    voice.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 270, clientY: 360,
    }));
  });
  assert.deepEqual(opened, [], "releasing Voice after the cancellation retires stays closed when the click has no pointer id");
  await act(async () => {
    voice.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, detail: 0 }));
  });
  assert.deepEqual(opened, ["voice"], "a keyboard activation still opens Voice");
  opened.length = 0;
  await act(async () => {
    voice.dispatchEvent(at("pointerdown"));
    voice.dispatchEvent(at("pointerup"));
    voice.dispatchEvent(identifiedClick());
  });
  assert.deepEqual(opened, ["voice"], "a new Voice press opens the assistant once");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a touch that leaves Voice before release keeps the assistant closed", async () => {
  const dom = installDom();
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
        <button type="button">Choose row</button>
      </ScrollAndVoice>,
    );
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const box = { x: 200, y: 320, top: 320, left: 200, right: 320, bottom: 400, width: 120, height: 80, toJSON() { return this; } };
  voice.getBoundingClientRect = () => box;
  const touchAt = (type, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId: 1, isPrimary: true, pointerType: "touch",
  });
  const identifiedClick = (x, y) => new dom.window.PointerEvent("click", {
    bubbles: true, cancelable: true, detail: 1, pointerId: 1, clientX: x, clientY: y, pointerType: "touch",
  });
  const anonymousClick = (x, y) => new dom.window.MouseEvent("click", {
    bubbles: true, cancelable: true, detail: 1, clientX: x, clientY: y,
  });
  await act(async () => {
    voice.dispatchEvent(touchAt("pointerdown", 260, 360));
    voice.dispatchEvent(touchAt("pointerup", 20, 20));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  await act(async () => {
    voice.dispatchEvent(identifiedClick(20, 20));
  });
  assert.deepEqual(opened, [], "a touch released outside Voice stays closed when the click carries the pointer id");
  await act(async () => {
    voice.dispatchEvent(touchAt("pointerdown", 260, 360));
    voice.dispatchEvent(touchAt("pointerup", 20, 20));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  await act(async () => {
    voice.dispatchEvent(anonymousClick(20, 20));
  });
  assert.deepEqual(opened, [], "a touch released outside Voice stays closed when the click has no pointer id");
  await act(async () => {
    voice.dispatchEvent(touchAt("pointerdown", 260, 360));
    voice.dispatchEvent(touchAt("pointerup", 260, 360));
    voice.dispatchEvent(identifiedClick(260, 360));
  });
  assert.deepEqual(opened, ["voice"], "a touch that stays on Voice opens the assistant once");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("an interrupted press on a label's text does not open that system", async () => {
  const dom = installDom();
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: 480, bottom: 300, width: 480, height: 300, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 480, bottom: 400, width: 480, height: 400, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") === "vision") {
      return { x: 16, y: 80, top: 80, left: 16, right: 200, bottom: 120, width: 184, height: 40, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />
      </ScrollAndVoice>,
    );
  });
  const svg = document.querySelector("svg");
  const vision = svg.querySelector('button[data-system-key="vision"]');
  const text = vision.querySelector("span");
  assert.ok(text, "the Vision label shows its name");
  const at = (type) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: 40, clientY: 90, pointerId: 1, isPrimary: true,
  });
  await act(async () => {
    svg.dispatchEvent(at("pointerdown"));
    dom.window.dispatchEvent(new dom.window.Event("blur"));
  });
  await act(async () => {
    text.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 40, clientY: 90,
    }));
  });
  assert.deepEqual(opened, [], "the interrupted press does not open Vision");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("More lists Review categories", async () => {
  const dom = installDom();
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe() {}
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const more = [...document.querySelectorAll("button")].find((button) => button.textContent.trim() === "More");
  await act(async () => {
    more.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const review = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Review categories"));
  assert.ok(review, "More lists Review categories");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("opening Review categories focuses the heading and keeps the page at the top", async () => {
  const dom = installDom();
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe() {}
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const more = [...document.querySelectorAll("button")].find((button) => button.textContent.trim() === "More");
  await act(async () => {
    more.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const review = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Review categories"));
  assert.ok(review, "More lists Review categories");
  const scroller = document.querySelector("[data-app-scroll]");
  scroller.scrollTop = 240;
  const box = (left, top, width, height) => ({
    x: left, y: top, left, right: left + width, top, bottom: top + height, width, height, toJSON() { return this; },
  });
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this === scroller) return box(0, 0, 390, 160);
    if (this.tagName === "H1" && (this.textContent || "").includes("Review categories")) return box(16, 24, 300, 40);
    if (voice && this === voice) return box(200, 40, 120, 54);
    return originalRect.call(this);
  };
  const originalFocus = dom.window.HTMLElement.prototype.focus;
  dom.window.HTMLElement.prototype.focus = function focus(options) {
    const heading = this.tagName === "H1" && (this.textContent || "").includes("Review categories");
    if (heading && !(options && options.preventScroll === true)) scroller.scrollTop = 80;
    return originalFocus.call(this, options);
  };
  await act(async () => {
    review.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const heading = [...document.querySelectorAll("h1")].find((node) => (node.textContent || "").includes("Review categories"));
  assert.ok(heading, "Review categories has a heading");
  assert.equal(document.activeElement === heading, true, "opening Review categories focuses its heading");
  assert.equal(scroller.scrollTop, 0, "opening Review categories leaves the page at the top");
  dom.window.HTMLElement.prototype.focus = originalFocus;
  dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("dragging the Home scrollbar keeps the daily tip closed until the drag settles", async () => {
  const dom = installDom();
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe() {}
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  assert.ok(scroller, "Home has a scroll region");
  let openedDuringDrag = false;
  const pulse = setInterval(() => {
    if (document.querySelector("[aria-label=\"Today's Health Tip\"]")) {
      openedDuringDrag = true;
      clearInterval(pulse);
      return;
    }
    scroller.scrollTop = (scroller.scrollTop || 0) + 4;
    scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
  }, 40);
  await new Promise((resolve) => setTimeout(resolve, 700));
  clearInterval(pulse);
  assert.equal(openedDuringDrag, false, "the daily tip stays closed while the Home scrollbar is dragging");
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), false, "the daily tip is still closed at the end of the drag");
  await act(async () => {
    scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), true, "the daily tip opens once the scrollbar drag settles");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a paused Home scrollbar thumb keeps the daily tip closed until the thumb is released", async () => {
  const dom = installDom();
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe() {}
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  assert.ok(scroller, "Home has a scroll region");
  document.body.dispatchEvent(new dom.window.PointerEvent("pointerdown", {
    bubbles: true, button: 0, buttons: 1, pointerId: 4, pointerType: "mouse",
  }));
  scroller.scrollTop = (scroller.scrollTop || 0) + 12;
  scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
  scroller.scrollTop = (scroller.scrollTop || 0) + 12;
  scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
  await new Promise((resolve) => setTimeout(resolve, 700));
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), false, "the daily tip stays closed while the scrollbar thumb is held still");
  await act(async () => {
    document.body.dispatchEvent(new dom.window.PointerEvent("pointerup", {
      bubbles: true, button: 0, buttons: 0, pointerId: 4, pointerType: "mouse",
    }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), true, "the daily tip opens once the scrollbar thumb is released");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a short Home scrollbar drag keeps the daily tip closed after a single scroll", async () => {
  const dom = installDom();
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe() {}
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  assert.ok(scroller, "Home has a scroll region");
  document.body.dispatchEvent(new dom.window.PointerEvent("pointerdown", {
    bubbles: true, button: 0, buttons: 1, pointerId: 6, pointerType: "mouse",
  }));
  scroller.scrollTop = (scroller.scrollTop || 0) + 16;
  scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
  await new Promise((resolve) => setTimeout(resolve, 700));
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), false, "the daily tip stays closed after one scrollbar movement");
  await act(async () => {
    document.body.dispatchEvent(new dom.window.PointerEvent("pointerup", {
      bubbles: true, button: 0, buttons: 0, pointerId: 6, pointerType: "mouse",
    }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), true, "the daily tip opens once the short scrollbar drag is released");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a programmatic Home scroll leaves the open daily tip in place", async () => {
  const dom = installDom();
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe() {}
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  assert.ok(scroller, "Home has a scroll region");
  await new Promise((resolve) => setTimeout(resolve, 700));
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), true, "the daily tip opens before the programmatic scroll");
  const settled = scroller.scrollTop;
  document.body.dispatchEvent(new dom.window.PointerEvent("pointerdown", {
    bubbles: true, button: 0, buttons: 1, pointerId: 13, pointerType: "mouse", clientX: 40, clientY: 40,
  }));
  scroller.scrollTop = (scroller.scrollTop || 0) + 80;
  scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
  scroller.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 40, clientX: 40, clientY: 80 }));
  scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), true, "a programmatic scroll and a wheel leave the daily tip open");
  assert.equal(scroller.scrollTop, settled + 80, "the programmatic scroll keeps the offset it applied");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a motionless Home scrollbar press keeps the daily tip closed until the thumb is released", async () => {
  const dom = installDom();
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe() {}
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  assert.ok(scroller, "Home has a scroll region");
  const gutterBox = { x: 0, y: 80, left: 0, right: 400, top: 80, bottom: 720, width: 400, height: 640, toJSON() { return this; } };
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this === scroller) return gutterBox;
    return originalRect.call(this);
  };
  Object.defineProperty(scroller, "offsetWidth", { configurable: true, get: () => 400 });
  Object.defineProperty(scroller, "clientWidth", { configurable: true, get: () => 385 });
  scroller.dispatchEvent(new dom.window.PointerEvent("pointerdown", {
    bubbles: true, button: 0, buttons: 1, pointerId: 17, pointerType: "mouse", clientX: 392, clientY: 200,
  }));
  await new Promise((resolve) => setTimeout(resolve, 700));
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), false, "the daily tip stays closed while the thumb is held still");
  await act(async () => {
    scroller.dispatchEvent(new dom.window.PointerEvent("pointerup", {
      bubbles: true, button: 0, buttons: 0, pointerId: 17, pointerType: "mouse", clientX: 392, clientY: 200,
    }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), true, "the daily tip opens once the still thumb is released");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("an edge press with no scrollbar gutter leaves the daily tip open", async () => {
  const dom = installDom();
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe() {}
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  assert.ok(scroller, "Home has a scroll region");
  await new Promise((resolve) => setTimeout(resolve, 700));
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), true, "the daily tip opens before the overlay press");
  const settled = scroller.scrollTop;
  const overlayBox = { x: 0, y: 80, left: 0, right: 400, top: 80, bottom: 720, width: 400, height: 640, toJSON() { return this; } };
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this === scroller) return overlayBox;
    return originalRect.call(this);
  };
  Object.defineProperty(scroller, "offsetWidth", { configurable: true, get: () => 400 });
  Object.defineProperty(scroller, "clientWidth", { configurable: true, get: () => 400 });
  Object.defineProperty(scroller, "clientHeight", { configurable: true, get: () => 640 });
  Object.defineProperty(scroller, "scrollHeight", { configurable: true, get: () => 1600 });
  await act(async () => {
    scroller.dispatchEvent(new dom.window.PointerEvent("pointerdown", {
      bubbles: true, button: 0, buttons: 1, pointerId: 18, pointerType: "mouse", clientX: 392, clientY: 680,
    }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), true, "a press on the bottom padding near the edge leaves the daily tip open");
  assert.equal(scroller.scrollTop, settled, "the edge press keeps the offset");
  const child = scroller.querySelector("button");
  assert.ok(child, "Home has a control inside the scroller");
  await act(async () => {
    scroller.dispatchEvent(new dom.window.PointerEvent("pointerup", {
      bubbles: true, button: 0, buttons: 0, pointerId: 18, pointerType: "mouse", clientX: 392, clientY: 680,
    }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), true, "releasing that edge press leaves the daily tip open");
  await act(async () => {
    scroller.dispatchEvent(new dom.window.PointerEvent("pointerdown", {
      bubbles: true, button: 0, buttons: 1, pointerId: 21, pointerType: "mouse", clientX: 200, clientY: 240,
    }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), true, "a press on open scrollport padding leaves the daily tip open");
  await act(async () => {
    scroller.dispatchEvent(new dom.window.PointerEvent("pointerup", {
      bubbles: true, button: 0, buttons: 0, pointerId: 21, pointerType: "mouse", clientX: 200, clientY: 240,
    }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  Object.defineProperty(scroller, "scrollHeight", { configurable: true, get: () => 640 });
  await act(async () => {
    scroller.dispatchEvent(new dom.window.PointerEvent("pointerdown", {
      bubbles: true, button: 0, buttons: 1, pointerId: 22, pointerType: "mouse", clientX: 392, clientY: 200,
    }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), true, "an edge press on a scroller with nothing to scroll leaves the daily tip open");
  scroller.dispatchEvent(new dom.window.PointerEvent("pointerup", {
    bubbles: true, button: 0, buttons: 0, pointerId: 22, pointerType: "mouse", clientX: 392, clientY: 200,
  }));
  await act(async () => {
    child.dispatchEvent(new dom.window.PointerEvent("pointerdown", {
      bubbles: true, button: 0, buttons: 1, pointerId: 19, pointerType: "mouse", clientX: 40, clientY: 200,
    }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), true, "a press on Home content leaves the open daily tip in place");
  child.dispatchEvent(new dom.window.PointerEvent("pointerup", {
    bubbles: true, button: 0, buttons: 0, pointerId: 19, pointerType: "mouse", clientX: 40, clientY: 200,
  }));
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a programmatic scroll keeps a queued focus reveal and runs it once the scroll settles", async () => {
  const dom = installDom();
  const scrollHeight = 200;
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe() {}
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: scrollHeight, width: 320, height: scrollHeight, toJSON() { return this; } };
    }
    if (this.getAttribute("aria-label") === "Voice assistant") {
      const top = scrollHeight - 70;
      return { x: 250, y: top, top, left: 250, right: 304, bottom: top + 54, width: 54, height: 54, toJSON() { return this; } };
    }
    if (this.getAttribute("aria-label") === "Medical Expenses") {
      const scroller = this.closest("[data-app-scroll]");
      const top = 150 - (scroller?.scrollTop || 0);
      return { x: 220, y: top, top, left: 220, right: 300, bottom: top + 40, width: 80, height: 40, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="more" onVoice={() => {}}>
        <button type="button" aria-label="Medical Expenses">Medical Expenses</button>
      </ScrollAndVoice>,
    );
  });
  const row = document.querySelector('button[aria-label="Medical Expenses"]');
  const scroller = document.querySelector("[data-app-scroll]");
  assert.ok(row, "the row is on the page");
  assert.ok(scroller, "the page has a scroll region");
  const releaseScrollListeners = bindAppScrollListeners();
  scroller.scrollTop = 0;
  scroller.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: -40 }));
  scroller.scrollTop = 0;
  scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
  await act(async () => {
    row.focus();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(document.activeElement, row, "the programmatic scroll leaves focus on the row");
  assert.equal(scroller.scrollTop, 0, "the focus reveal waits while the programmatic scroll is held");
  await act(async () => {
    scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 160));
  });
  assert.ok(scroller.scrollTop > 0, "the focus reveal runs after the programmatic scroll settles");
  assert.equal(overlaps(row.getBoundingClientRect(), document.querySelector('button[aria-label="Voice assistant"]').getBoundingClientRect()), false, "the settled reveal clears the floating Voice button");
  releaseScrollListeners();
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a trusted scroll from a scripted offset keeps the queued focus reveal", async () => {
  const dom = installDom();
  const scrollHeight = 200;
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe() {}
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: scrollHeight, width: 320, height: scrollHeight, toJSON() { return this; } };
    }
    if (this.getAttribute("aria-label") === "Voice assistant") {
      const top = scrollHeight - 70;
      return { x: 250, y: top, top, left: 250, right: 304, bottom: top + 54, width: 54, height: 54, toJSON() { return this; } };
    }
    if (this.getAttribute("aria-label") === "Medical Expenses") {
      const scroller = this.closest("[data-app-scroll]");
      const top = 150 - (scroller?.scrollTop || 0);
      return { x: 220, y: top, top, left: 220, right: 300, bottom: top + 40, width: 80, height: 40, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const originalAdd = dom.window.document.addEventListener.bind(dom.window.document);
  dom.window.document.addEventListener = function addEventListener(type, listener, options) {
    if (type !== "scroll") return originalAdd(type, listener, options);
    return originalAdd(type, function onScroll(event) {
      const seen = event?.detail === "scripted" ? new Proxy(event, {
        get(target, prop) {
          if (prop === "isTrusted") return true;
          const value = Reflect.get(target, prop, target);
          return typeof value === "function" ? value.bind(target) : value;
        },
      }) : event;
      return listener.call(this, seen);
    }, options);
  };
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="more" onVoice={() => {}}>
        <button type="button" aria-label="Medical Expenses">Medical Expenses</button>
      </ScrollAndVoice>,
    );
  });
  const row = document.querySelector('button[aria-label="Medical Expenses"]');
  const scroller = document.querySelector("[data-app-scroll]");
  assert.ok(row, "the row is on the page");
  assert.ok(scroller, "the page has a scroll region");
  const releaseScrollListeners = bindAppScrollListeners();
  await act(async () => {
    scroller.scrollTop = 0;
    scroller.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: -40 }));
    row.focus();
    scroller.scrollTop = 48;
    scroller.dispatchEvent(new dom.window.CustomEvent("scroll", { bubbles: true, detail: "scripted" }));
    await new Promise((resolve) => setTimeout(resolve, 200));
  });
  assert.equal(document.activeElement === row, true, "the scripted scroll leaves focus on the row");
  assert.equal(scroller.scrollTop > 48, true, "the queued reveal runs once the wheel settles");
  assert.equal(overlaps(row.getBoundingClientRect(), document.querySelector('button[aria-label="Voice assistant"]').getBoundingClientRect()), false, "the settled reveal clears the floating Voice button");
  releaseScrollListeners();
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("an open daily tip keeps Home inert and a backdrop click dismisses it", async () => {
  const dom = installDom();
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe() {}
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  assert.ok(scroller, "Home has a scroll region");
  await new Promise((resolve) => setTimeout(resolve, 700));
  const dialog = document.querySelector("[aria-label=\"Today's Health Tip\"]");
  assert.ok(dialog, "the daily tip is open");
  const backdrop = dialog.firstElementChild;
  assert.ok(backdrop, "the daily tip has a backdrop");
  const background = [...document.getElementById("nh-modal-root").parentElement.children].find((el) => el.id !== "nh-modal-root" && el.contains(scroller));
  assert.equal(!!background && background.inert === true, true, "the open daily tip keeps the Home background inert");
  const returnedBackdrop = backdrop;
  const card = returnedBackdrop.firstElementChild;
  assert.ok(card, "the daily tip has a card");
  await act(async () => {
    card.dispatchEvent(new dom.window.PointerEvent("pointerdown", {
      bubbles: true, button: 0, buttons: 1, pointerId: 24, pointerType: "mouse", clientX: 392, clientY: 200,
    }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), true, "a press on the tip card leaves the daily tip open");
  document.dispatchEvent(new dom.window.PointerEvent("pointerup", {
    bubbles: true, button: 0, buttons: 0, pointerId: 24, pointerType: "mouse", clientX: 392, clientY: 200,
  }));
  const backdropDown = new dom.window.PointerEvent("pointerdown", {
    bubbles: true, cancelable: true, button: 0, buttons: 1, pointerId: 25, pointerType: "mouse", clientX: 392, clientY: 200,
  });
  const backdropClick = new dom.window.MouseEvent("click", {
    bubbles: true, cancelable: true, clientX: 392, clientY: 200,
  });
  await act(async () => {
    returnedBackdrop.dispatchEvent(backdropDown);
    returnedBackdrop.dispatchEvent(backdropClick);
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(!!backdropDown.defaultPrevented, false, "a backdrop press at the scrollbar edge stays on the backdrop");
  assert.equal(!!backdropClick.defaultPrevented, false, "a backdrop click at the scrollbar edge stays on the backdrop");
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), false, "a press on the tip backdrop closes the daily tip");
  await act(async () => {
    document.dispatchEvent(new dom.window.PointerEvent("pointerup", {
      bubbles: true, button: 0, buttons: 0, pointerId: 25, pointerType: "mouse", clientX: 392, clientY: 200,
    }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), false, "the backdrop press keeps the daily tip closed");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a paused browser-owned scrollbar opens the daily tip without covering Home", async () => {
  const dom = installDom();
  delete dom.window.onscrollend;
  const originalAdd = dom.window.document.addEventListener.bind(dom.window.document);
  dom.window.document.addEventListener = function addEventListener(type, listener, options) {
    if (type !== "scroll") return originalAdd(type, listener, options);
    return originalAdd(type, function onScroll(event) {
      const seen = event?.detail === "scrollbar" ? new Proxy(event, {
        get(target, prop) {
          if (prop === "isTrusted") return true;
          const value = Reflect.get(target, prop, target);
          return typeof value === "function" ? value.bind(target) : value;
        },
      }) : event;
      return listener.call(this, seen);
    }, options);
  };
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe() {}
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  assert.ok(scroller, "Home has a scroll region");
  scroller.dispatchEvent(new dom.window.CustomEvent("scroll", { bubbles: true, detail: "scrollbar" }));
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 800));
  });
  const dialog = document.querySelector("[aria-label=\"Today's Health Tip\"]");
  assert.equal(!!dialog, true, "the daily tip opens after the browser-owned scrollbar pauses");
  const background = [...document.getElementById("nh-modal-root").parentElement.children].find((el) => el.id !== "nh-modal-root" && el.contains(scroller));
  assert.equal(!!background && background.inert === true, false, "the paused browser-owned scrollbar leaves Home active");
  assert.equal(dialog.contains(document.activeElement), false, "the paused browser-owned scrollbar leaves focus on the page");
  scroller.dispatchEvent(new dom.window.CustomEvent("scroll", { bubbles: true, detail: "scrollbar" }));
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 40));
  });
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), false, "the daily tip closes while the browser-owned scrollbar moves again");
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 800));
  });
  const reopened = document.querySelector("[aria-label=\"Today's Health Tip\"]");
  assert.equal(!!reopened, true, "the daily tip opens again after the browser-owned scrollbar pauses");
  const resting = [...document.getElementById("nh-modal-root").parentElement.children].find((el) => el.id !== "nh-modal-root" && el.contains(scroller));
  assert.equal(!!resting && resting.inert === true, false, "the later pause leaves Home active");
  const card = reopened.querySelector(".nh-modal-card");
  assert.equal(!!card && card.style.pointerEvents === "auto", true, "the paused tip card accepts a press");
  const gotIt = [...reopened.querySelectorAll("button")].find((button) => (button.textContent || "").includes("Got it"));
  assert.equal(!!gotIt, true, "the paused tip has a Got it button");
  const homeButton = [...scroller.querySelectorAll("button")].find((button) => (button.textContent || "").includes("steps"));
  assert.equal(!!homeButton, true, "Home has a steps button");
  let homePressed = false;
  homeButton.addEventListener("click", () => { homePressed = true; });
  homeButton.dispatchEvent(new dom.window.PointerEvent("pointerdown", {
    bubbles: true, button: 0, buttons: 1, pointerId: 41, pointerType: "mouse", clientX: 24, clientY: 120,
  }));
  document.dispatchEvent(new dom.window.PointerEvent("pointerup", {
    bubbles: true, button: 0, buttons: 0, pointerId: 41, pointerType: "mouse", clientX: 24, clientY: 120,
  }));
  assert.equal(reopened.getAttribute("aria-modal") === "true", false, "an unrelated pointer release leaves the paused tip modeless");
  assert.equal(!!resting && resting.inert === true, false, "an unrelated pointer release leaves Home active");
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), true, "an unrelated pointer release leaves the paused tip open");
  scroller.dispatchEvent(new dom.window.CustomEvent("scroll", { bubbles: true, detail: "scrollbar" }));
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 40));
  });
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), false, "the scrollbar hold survives the unrelated pointer release");
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 800));
  });
  const heldOpen = document.querySelector("[aria-label=\"Today's Health Tip\"]");
  assert.equal(!!heldOpen, true, "the daily tip opens again after the unrelated pointer release");
  dom.window.dispatchEvent(new dom.window.Event("blur"));
  const task = [...scroller.querySelectorAll("button")].find((button) => (button.textContent || "").includes("Book cardiology"));
  assert.equal(!!task, true, "Home has a task button");
  await act(async () => {
    task.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  const afterBlur = document.querySelector("[aria-label=\"Today's Health Tip\"]");
  const blurredBackground = [...document.getElementById("nh-modal-root").parentElement.children].find((el) => el.id !== "nh-modal-root" && el.contains(scroller));
  assert.equal(!!afterBlur, true, "losing the window leaves the paused tip open");
  assert.equal(!!afterBlur && afterBlur.getAttribute("aria-modal") === "true", false, "losing the window leaves the paused tip modeless");
  assert.equal(!!blurredBackground && blurredBackground.inert === true, false, "losing the window leaves Home active");
  const liveGotIt = [...afterBlur.querySelectorAll("button")].find((button) => (button.textContent || "").includes("Got it"));
  await act(async () => {
    liveGotIt.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), false, "Got it dismisses the paused tip");
  assert.equal(homePressed, false, "Got it leaves the Home button alone");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a focus reveal keeps the daily tip modal", async () => {
  const dom = installDom();
  delete dom.window.onscrollend;
  const originalAdd = dom.window.document.addEventListener.bind(dom.window.document);
  dom.window.document.addEventListener = function addEventListener(type, listener, options) {
    if (type !== "scroll") return originalAdd(type, listener, options);
    return originalAdd(type, function onScroll(event) {
      const seen = event?.detail === "app" ? new Proxy(event, {
        get(target, prop) {
          if (prop === "isTrusted") return true;
          const value = Reflect.get(target, prop, target);
          return typeof value === "function" ? value.bind(target) : value;
        },
      }) : event;
      return listener.call(this, seen);
    }, options);
  };
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe() {}
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  const activity = [...scroller.querySelectorAll("button")].find((button) => (button.textContent || "").includes("steps"));
  assert.equal(!!scroller && !!activity, true, "Home has a steps button in the scroll region");
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this === scroller) return { x: 0, y: 80, top: 80, left: 0, right: 390, bottom: 720, width: 390, height: 640, toJSON() { return this; } };
    if (this === activity) return { x: 16, y: 900, top: 900, left: 16, right: 200, bottom: 940, width: 184, height: 40, toJSON() { return this; } };
    return originalRect.call(this);
  };
  await act(async () => { activity.focus(); });
  assert.equal(scroller.scrollTop > 0, true, "focusing the steps button reveals it");
  dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
  scroller.dispatchEvent(new dom.window.CustomEvent("scroll", { bubbles: true, detail: "app" }));
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 800));
  });
  const dialog = document.querySelector("[aria-label=\"Today's Health Tip\"]");
  assert.equal(!!dialog, true, "the daily tip opens after the focus reveal");
  const background = [...document.getElementById("nh-modal-root").parentElement.children].find((el) => el.id !== "nh-modal-root" && el.contains(scroller));
  assert.equal(!!background && background.inert === true, true, "the focus reveal leaves the daily tip modal");
  assert.equal(dialog.getAttribute("aria-modal") === "true", true, "the focus reveal leaves the daily tip advertised as modal");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a clamped focus reveal keeps the daily tip modal", async () => {
  const dom = installDom();
  delete dom.window.onscrollend;
  const originalAdd = dom.window.document.addEventListener.bind(dom.window.document);
  dom.window.document.addEventListener = function addEventListener(type, listener, options) {
    if (type !== "scroll") return originalAdd(type, listener, options);
    return originalAdd(type, function onScroll(event) {
      const seen = event?.detail === "app" ? new Proxy(event, {
        get(target, prop) {
          if (prop === "isTrusted") return true;
          const value = Reflect.get(target, prop, target);
          return typeof value === "function" ? value.bind(target) : value;
        },
      }) : event;
      return listener.call(this, seen);
    }, options);
  };
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe() {}
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  const activity = [...scroller.querySelectorAll("button")].find((button) => (button.textContent || "").includes("steps"));
  assert.equal(!!scroller && !!activity, true, "Home has a steps button in the scroll region");
  let storedTop = 0;
  Object.defineProperty(scroller, "scrollTop", {
    configurable: true,
    get() { return storedTop; },
    set(value) { storedTop = Math.max(0, Math.round(Number(value) || 0)); },
  });
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this === scroller) return { x: 0, y: 80, top: 80, left: 0, right: 390, bottom: 720, width: 390, height: 640, toJSON() { return this; } };
    if (this === activity) return { x: 16, y: -400, top: -400, left: 16, right: 200, bottom: -360, width: 184, height: 40, toJSON() { return this; } };
    return originalRect.call(this);
  };
  await act(async () => { activity.focus(); });
  assert.equal(scroller.scrollTop === 0, true, "the clamped reveal keeps the page at the top");
  dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
  scroller.dispatchEvent(new dom.window.CustomEvent("scroll", { bubbles: true, detail: "app" }));
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 800));
  });
  const dialog = document.querySelector("[aria-label=\"Today's Health Tip\"]");
  assert.equal(!!dialog, true, "the daily tip opens after the clamped reveal");
  const background = [...document.getElementById("nh-modal-root").parentElement.children].find((el) => el.id !== "nh-modal-root" && el.contains(scroller));
  assert.equal(!!background && background.inert === true, true, "the clamped reveal leaves the daily tip modal");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("keyboard dismissal of a modeless daily tip returns focus to Home", async () => {
  const dom = installDom();
  delete dom.window.onscrollend;
  const originalAdd = dom.window.document.addEventListener.bind(dom.window.document);
  dom.window.document.addEventListener = function addEventListener(type, listener, options) {
    if (type !== "scroll") return originalAdd(type, listener, options);
    return originalAdd(type, function onScroll(event) {
      const seen = event?.detail === "scrollbar" ? new Proxy(event, {
        get(target, prop) {
          if (prop === "isTrusted") return true;
          const value = Reflect.get(target, prop, target);
          return typeof value === "function" ? value.bind(target) : value;
        },
      }) : event;
      return listener.call(this, seen);
    }, options);
  };
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe() {}
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  scroller.dispatchEvent(new dom.window.CustomEvent("scroll", { bubbles: true, detail: "scrollbar" }));
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 800));
  });
  const dialog = document.querySelector("[aria-label=\"Today's Health Tip\"]");
  const gotIt = [...dialog.querySelectorAll("button")].find((button) => (button.textContent || "").includes("Got it"));
  const homeButton = [...scroller.querySelectorAll("button")].find((button) => (button.textContent || "").includes("steps"));
  assert.equal(!!dialog && !!gotIt && !!homeButton, true, "the modeless tip and Home are both on the page");
  const parked = scroller.scrollTop;
  gotIt.focus();
  await act(async () => {
    gotIt.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  });
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), false, "Enter dismisses the modeless tip");
  assert.equal(!!scroller.contains(document.activeElement) || document.activeElement === scroller, true, "Enter returns focus to Home");
  assert.equal(scroller.scrollTop === parked, true, "returning focus leaves the page still");
  scroller.dispatchEvent(new dom.window.CustomEvent("scroll", { bubbles: true, detail: "scrollbar" }));
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 800));
  });
  const again = document.querySelector("[aria-label=\"Today's Health Tip\"]");
  assert.equal(!!again, false, "the dismissed tip stays closed");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("Escape on a modeless daily tip leaves focus on Home", async () => {
  const dom = installDom();
  delete dom.window.onscrollend;
  const originalAdd = dom.window.document.addEventListener.bind(dom.window.document);
  dom.window.document.addEventListener = function addEventListener(type, listener, options) {
    if (type !== "scroll") return originalAdd(type, listener, options);
    return originalAdd(type, function onScroll(event) {
      const seen = event?.detail === "scrollbar" ? new Proxy(event, {
        get(target, prop) {
          if (prop === "isTrusted") return true;
          const value = Reflect.get(target, prop, target);
          return typeof value === "function" ? value.bind(target) : value;
        },
      }) : event;
      return listener.call(this, seen);
    }, options);
  };
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe() {}
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  scroller.dispatchEvent(new dom.window.CustomEvent("scroll", { bubbles: true, detail: "scrollbar" }));
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 800));
  });
  const homeButton = [...scroller.querySelectorAll("button")].find((button) => (button.textContent || "").includes("steps"));
  homeButton.focus();
  const parked = scroller.scrollTop;
  await act(async () => {
    document.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  });
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), false, "Escape dismisses the modeless tip");
  assert.equal(document.activeElement === homeButton, true, "Escape leaves focus on the Home button");
  assert.equal(scroller.scrollTop === parked, true, "Escape leaves the page still");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a modeless daily tip stays clear of the Voice button", async () => {
  const dom = installDom();
  delete dom.window.onscrollend;
  const originalAdd = dom.window.document.addEventListener.bind(dom.window.document);
  dom.window.document.addEventListener = function addEventListener(type, listener, options) {
    if (type !== "scroll") return originalAdd(type, listener, options);
    return originalAdd(type, function onScroll(event) {
      const seen = event?.detail === "scrollbar" ? new Proxy(event, {
        get(target, prop) {
          if (prop === "isTrusted") return true;
          const value = Reflect.get(target, prop, target);
          return typeof value === "function" ? value.bind(target) : value;
        },
      }) : event;
      return listener.call(this, seen);
    }, options);
  };
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe() {}
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  let voiceTop = 620;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.getAttribute && this.getAttribute("aria-label") === "Voice assistant" && this.tagName === "BUTTON") {
      return { x: 300, y: voiceTop, top: voiceTop, left: 300, right: 354, bottom: voiceTop + 54, width: 54, height: 54, toJSON() { return this; } };
    }
    if (this.id === "nh-modal-root") {
      return { x: 0, y: 0, top: 0, left: 0, right: 390, bottom: 800, width: 390, height: 800, toJSON() { return this; } };
    }
    return originalRect.call(this);
  };
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  scroller.dispatchEvent(new dom.window.CustomEvent("scroll", { bubbles: true, detail: "scrollbar" }));
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 800));
  });
  const card = document.querySelector("[aria-label=\"Today's Health Tip\"] .nh-modal-card");
  assert.equal(!!card, true, "the modeless tip card is open");
  const floatingClear = 800 - voiceTop + 16;
  assert.equal(Number.parseFloat(card.style.marginBottom) >= floatingClear, true, "the floating Voice button stays above the modeless tip");
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  voice.setAttribute("data-voice-docked", "true");
  voiceTop = 700;
  await act(async () => {
    dom.window.dispatchEvent(new dom.window.Event("resize"));
  });
  const dockedClear = 800 - voiceTop + 16;
  assert.equal(Number.parseFloat(card.style.marginBottom) >= dockedClear, true, "the docked Voice button stays above the modeless tip");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("an idle scrollbar lets a focused Home control clear the modeless tip", async () => {
  const dom = installDom();
  delete dom.window.onscrollend;
  const originalAdd = dom.window.document.addEventListener.bind(dom.window.document);
  dom.window.document.addEventListener = function addEventListener(type, listener, options) {
    if (type !== "scroll") return originalAdd(type, listener, options);
    return originalAdd(type, function onScroll(event) {
      const seen = event?.detail === "scrollbar" ? new Proxy(event, {
        get(target, prop) {
          if (prop === "isTrusted") return true;
          const value = Reflect.get(target, prop, target);
          return typeof value === "function" ? value.bind(target) : value;
        },
      }) : event;
      return listener.call(this, seen);
    }, options);
  };
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe() {}
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  const appeared = new Promise((resolve) => {
    const observer = new dom.window.MutationObserver(() => {
      const card = document.querySelector("[aria-label=\"Today's Health Tip\"] .nh-modal-card");
      if (card) resolve(card);
    });
    observer.observe(document.body, { childList: true, subtree: true });
  });
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  const steps = [...scroller.querySelectorAll("button")].find((button) => (button.textContent || "").includes("steps"));
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  let stepsTop = 900;
  let cardTop = 560;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this === scroller) return { x: 0, y: 80, top: 80, left: 0, right: 390, bottom: 720, width: 390, height: 640, toJSON() { return this; } };
    if (this === steps) return { x: 16, y: stepsTop, top: stepsTop, left: 16, right: 200, bottom: stepsTop + 40, width: 184, height: 40, toJSON() { return this; } };
    if (this.classList && this.classList.contains("nh-modal-card")) return { x: 0, y: cardTop, top: cardTop, left: 0, right: 390, bottom: cardTop + 140, width: 390, height: 140, toJSON() { return this; } };
    return originalRect.call(this);
  };
  scroller.dispatchEvent(new dom.window.CustomEvent("scroll", { bubbles: true, detail: "scrollbar" }));
  steps.focus();
  const entering = await Promise.race([
    appeared,
    new Promise((resolve) => setTimeout(() => resolve(null), 2000)),
  ]);
  assert.equal(!!entering, true, "the modeless tip fades in above Voice");
  assert.equal(entering.style.transform.indexOf("24") === -1, true, "the modeless tip fades in above Voice");
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 800));
  });
  const dialog = document.querySelector("[aria-label=\"Today's Health Tip\"]");
  assert.equal(!!dialog && dialog.getAttribute("aria-modal") !== "true", true, "the idle scrollbar leaves the daily tip modeless");
  assert.equal(scroller.scrollTop > 0, true, "focus during the scrollbar pause reveals the Home control");
  const parked = scroller.scrollTop;
  stepsTop = 640;
  steps.blur();
  await act(async () => { steps.focus(); });
  assert.equal(scroller.scrollTop > parked, true, "a focused Home control clears the modeless tip card");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a focused Home control stays above a modeless tip at the scroll limit", async () => {
  const dom = installDom();
  delete dom.window.onscrollend;
  const originalAdd = dom.window.document.addEventListener.bind(dom.window.document);
  dom.window.document.addEventListener = function addEventListener(type, listener, options) {
    if (type !== "scroll") return originalAdd(type, listener, options);
    return originalAdd(type, function onScroll(event) {
      const seen = event?.detail === "scrollbar" ? new Proxy(event, {
        get(target, prop) {
          if (prop === "isTrusted") return true;
          const value = Reflect.get(target, prop, target);
          return typeof value === "function" ? value.bind(target) : value;
        },
      }) : event;
      return listener.call(this, seen);
    }, options);
  };
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe() {}
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  const steps = [...scroller.querySelectorAll("button")].find((button) => (button.textContent || "").includes("steps"));
  const baseSpan = 200;
  let storedTop = 0;
  Object.defineProperty(scroller, "clientHeight", { configurable: true, get() { return 640; } });
  Object.defineProperty(scroller, "scrollHeight", {
    configurable: true,
    get() {
      const pad = Number.parseFloat(scroller.style.paddingBottom) || 96;
      return 640 + baseSpan + Math.max(0, pad - 96);
    },
  });
  Object.defineProperty(scroller, "scrollTop", {
    configurable: true,
    get() { return storedTop; },
    set(value) {
      const span = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
      const next = Number(value);
      const floor = Number.isFinite(next) ? Math.max(0, next) : 0;
      storedTop = Math.min(span, floor);
    },
  });
  const padStyle = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(scroller.style), "paddingBottom");
  Object.defineProperty(scroller.style, "paddingBottom", {
    configurable: true,
    enumerable: true,
    get() { return padStyle.get.call(this); },
    set(value) {
      padStyle.set.call(this, value);
      const span = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
      if (storedTop > span) storedTop = span;
    },
  });
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  let cardTop = 400;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this === scroller) return { x: 0, y: 0, top: 0, left: 0, right: 390, bottom: 640, width: 390, height: 640, toJSON() { return this; } };
    if (this === steps) {
      const top = 700 - storedTop;
      return { x: 16, y: top, top, left: 16, right: 200, bottom: top + 40, width: 184, height: 40, toJSON() { return this; } };
    }
    if (this.classList && this.classList.contains("nh-modal-card")) return { x: 0, y: cardTop, top: cardTop, left: 0, right: 390, bottom: 640, width: 390, height: 240, toJSON() { return this; } };
    return originalRect.call(this);
  };
  scroller.dispatchEvent(new dom.window.CustomEvent("scroll", { bubbles: true, detail: "scrollbar" }));
  steps.focus();
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 800));
  });
  const dialog = document.querySelector("[aria-label=\"Today's Health Tip\"]");
  const card = dialog?.querySelector(".nh-modal-card");
  const box = steps.getBoundingClientRect();
  const view = scroller.getBoundingClientRect();
  const cardBox = card?.getBoundingClientRect();
  const limit = cardBox ? view.bottom - Math.max(0, view.bottom - cardBox.top + 8) : view.bottom;
  const pad = Number.parseFloat(scroller.style.paddingBottom) || 0;
  assert.equal(!!dialog && dialog.getAttribute("aria-modal") !== "true", true, "the idle scrollbar leaves the daily tip modeless");
  assert.equal(document.activeElement === steps, true, "the Home control keeps focus while the tip is open");
  assert.equal(pad + 0.5 >= view.bottom - cardBox.top + 8, true, "Home reserves scroll space for the modeless tip");
  assert.equal(box.height > 0 && box.bottom <= limit, true, "the focused Home control stays above the modeless tip");
  cardTop = 280;
  await act(async () => {
    window.dispatchEvent(new dom.window.Event("resize"));
  });
  const grown = steps.getBoundingClientRect();
  const grownCard = card.getBoundingClientRect();
  const grownLimit = view.bottom - Math.max(0, view.bottom - grownCard.top + 8);
  const grownPad = Number.parseFloat(scroller.style.paddingBottom) || 0;
  assert.equal(grownPad + 0.5 >= view.bottom - grownCard.top + 8, true, "Home reserves scroll space when the modeless tip grows");
  assert.equal(document.activeElement === steps, true, "the Home control keeps focus while the taller tip is open");
  assert.equal(grown.height > 0 && grown.bottom <= grownLimit, true, "the focused Home control stays above the taller modeless tip");
  const limitTop = scroller.scrollTop;
  scroller.scrollTop = 0;
  await act(async () => {
    scroller.dispatchEvent(new dom.window.Event("focusin", { bubbles: true }));
  });
  scroller.scrollTop = limitTop;
  const renderedPad = Number.parseFloat(scroller.style.paddingBottom) || 0;
  const rendered = steps.getBoundingClientRect();
  assert.equal(renderedPad + 0.5 >= view.bottom - grownCard.top + 8, true, "Home keeps the modeless tip scroll room after a render");
  assert.equal(document.activeElement === steps, true, "the Home control keeps focus after Home renders");
  assert.equal(rendered.height > 0 && rendered.bottom <= grownLimit, true, "the focused Home control stays above the modeless tip after Home renders");
  const parked = scroller.scrollTop;
  const gotIt = [...dialog.querySelectorAll("button")].find((button) => (button.textContent || "").includes("Got it"));
  gotIt.focus();
  await act(async () => {
    gotIt.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  });
  const heldPad = Number.parseFloat(scroller.style.paddingBottom);
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), false, "Got it dismisses the modeless tip");
  assert.equal(scroller.scrollTop === parked, true, "dismissing the tip keeps the reserved scroll offset");
  assert.equal(Number.isFinite(heldPad) && heldPad + 0.5 >= 96 + Math.max(0, parked - baseSpan), true, "dismissing the tip keeps the scroll room that holds the page");
  await act(async () => {
    scroller.dispatchEvent(new dom.window.Event("focusin", { bubbles: true }));
  });
  const heldAfterRender = Number.parseFloat(scroller.style.paddingBottom);
  assert.equal(Number.isFinite(heldAfterRender) && heldAfterRender + 0.5 >= heldPad, true, "Home keeps that scroll room after the page renders");
  assert.equal(scroller.scrollTop === parked, true, "rendering after the tip closes leaves the page where the reader left it");
  scroller.scrollTop = Math.min(scroller.scrollTop, 80);
  scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  const releasedPad = scroller.style.paddingBottom;
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const docked = voice.getAttribute("data-voice-docked") === "true";
  assert.equal(scroller.scrollTop === 80, true, "scrolling back within the page keeps that offset");
  assert.equal(docked ? releasedPad === "0px" : releasedPad === "" || Number.parseFloat(releasedPad) === 96, true, "Home restores the current scroll room after the page returns");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("Tab focus scrolling leaves the modeless daily tip open", async () => {
  const dom = installDom();
  delete dom.window.onscrollend;
  const originalAdd = dom.window.document.addEventListener.bind(dom.window.document);
  dom.window.document.addEventListener = function addEventListener(type, listener, options) {
    if (type !== "scroll") return originalAdd(type, listener, options);
    return originalAdd(type, function onScroll(event) {
      const trusted = event?.detail === "scrollbar" || event?.detail === "focus";
      const seen = trusted ? new Proxy(event, {
        get(target, prop) {
          if (prop === "isTrusted") return true;
          const value = Reflect.get(target, prop, target);
          return typeof value === "function" ? value.bind(target) : value;
        },
      }) : event;
      return listener.call(this, seen);
    }, options);
  };
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe() {}
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  const steps = [...scroller.querySelectorAll("button")].find((button) => (button.textContent || "").includes("steps"));
  scroller.dispatchEvent(new dom.window.CustomEvent("scroll", { bubbles: true, detail: "scrollbar" }));
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 800));
  });
  const dialog = document.querySelector("[aria-label=\"Today's Health Tip\"]");
  assert.equal(!!dialog && dialog.getAttribute("aria-modal") !== "true", true, "the idle scrollbar leaves the daily tip modeless");
  steps.focus({ preventScroll: true });
  await act(async () => {
    steps.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }));
    delete scroller.scrollTop;
    scroller.scrollTop = (scroller.scrollTop || 0) + 24;
    scroller.dispatchEvent(new dom.window.CustomEvent("scroll", { bubbles: true, detail: "focus" }));
  });
  const still = document.querySelector("[aria-label=\"Today's Health Tip\"]");
  assert.equal(!!still && still.getAttribute("aria-modal") !== "true", true, "Tab focus scrolling leaves the modeless daily tip open");
  assert.equal(document.activeElement === steps, true, "Tab leaves focus on the Home control");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a fresh focus reserves scroll room for a modeless tip that overlaps Home", async () => {
  const dom = installDom();
  delete dom.window.onscrollend;
  const originalAdd = dom.window.document.addEventListener.bind(dom.window.document);
  dom.window.document.addEventListener = function addEventListener(type, listener, options) {
    if (type !== "scroll") return originalAdd(type, listener, options);
    return originalAdd(type, function onScroll(event) {
      const seen = event?.detail === "scrollbar" ? new Proxy(event, {
        get(target, prop) {
          if (prop === "isTrusted") return true;
          const value = Reflect.get(target, prop, target);
          return typeof value === "function" ? value.bind(target) : value;
        },
      }) : event;
      return listener.call(this, seen);
    }, options);
  };
  dom.window.ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  const steps = [...scroller.querySelectorAll("button")].find((button) => (button.textContent || "").includes("steps"));
  scroller.dispatchEvent(new dom.window.CustomEvent("scroll", { bubbles: true, detail: "scrollbar" }));
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 800));
  });
  const dialog = document.querySelector("[aria-label=\"Today's Health Tip\"]");
  assert.equal(!!dialog && dialog.getAttribute("aria-modal") !== "true", true, "the idle scrollbar leaves the daily tip modeless");
  let storedTop = 0;
  Object.defineProperty(scroller, "clientHeight", { configurable: true, get() { return 640; } });
  Object.defineProperty(scroller, "scrollHeight", {
    configurable: true,
    get() {
      const pad = Number.parseFloat(scroller.style.paddingBottom) || 96;
      return 640 + 200 + Math.max(0, pad - 96);
    },
  });
  Object.defineProperty(scroller, "scrollTop", {
    configurable: true,
    get() { return storedTop; },
    set(value) {
      const span = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
      const next = Number(value);
      const floor = Number.isFinite(next) ? Math.max(0, next) : 0;
      storedTop = Math.min(span, floor);
    },
  });
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this === scroller) return { x: 0, y: 0, top: 0, left: 0, right: 390, bottom: 640, width: 390, height: 640, toJSON() { return this; } };
    if (this === steps) {
      const top = 700 - storedTop;
      return { x: 16, y: top, top, left: 16, right: 200, bottom: top + 40, width: 184, height: 40, toJSON() { return this; } };
    }
    if (this.classList && this.classList.contains("nh-modal-card")) return { x: 0, y: 280, top: 280, left: 0, right: 390, bottom: 640, width: 390, height: 360, toJSON() { return this; } };
    return originalRect.call(this);
  };
  steps.focus();
  await act(async () => {
    scroller.dispatchEvent(new dom.window.Event("focusin", { bubbles: true }));
  });
  const card = dialog.querySelector(".nh-modal-card");
  const view = scroller.getBoundingClientRect();
  const cardBox = card.getBoundingClientRect();
  const box = steps.getBoundingClientRect();
  const limit = view.bottom - Math.max(0, view.bottom - cardBox.top + 8);
  const pad = Number.parseFloat(scroller.style.paddingBottom) || 0;
  assert.equal(pad + 0.5 >= view.bottom - cardBox.top + 8, true, "a fresh focus reserves scroll room for the modeless tip");
  assert.equal(box.height > 0 && box.bottom <= limit, true, "the focused Home control clears the modeless tip at the maximum scroll");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a dismissed tip keeps its scroll room on Home", async () => {
  const dom = installDom();
  delete dom.window.onscrollend;
  const originalAdd = dom.window.document.addEventListener.bind(dom.window.document);
  dom.window.document.addEventListener = function addEventListener(type, listener, options) {
    if (type !== "scroll") return originalAdd(type, listener, options);
    return originalAdd(type, function onScroll(event) {
      const seen = event?.detail === "scrollbar" ? new Proxy(event, {
        get(target, prop) {
          if (prop === "isTrusted") return true;
          const value = Reflect.get(target, prop, target);
          return typeof value === "function" ? value.bind(target) : value;
        },
      }) : event;
      return listener.call(this, seen);
    }, options);
  };
  dom.window.ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  const steps = [...scroller.querySelectorAll("button")].find((button) => (button.textContent || "").includes("steps"));
  const baseSpan = 200;
  let storedTop = 0;
  let keepOffset = false;
  Object.defineProperty(scroller, "clientHeight", { configurable: true, get() { return 640; } });
  Object.defineProperty(scroller, "scrollHeight", {
    configurable: true,
    get() {
      const pad = Number.parseFloat(scroller.style.paddingBottom) || 96;
      return 640 + baseSpan + Math.max(0, pad - 96);
    },
  });
  Object.defineProperty(scroller, "scrollTop", {
    configurable: true,
    get() { return storedTop; },
    set(value) {
      if (keepOffset) return;
      const span = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
      const next = Number(value);
      const floor = Number.isFinite(next) ? Math.max(0, next) : 0;
      storedTop = Math.min(span, floor);
    },
  });
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this === scroller || this === scroller.parentElement) return { x: 0, y: 0, top: 0, left: 0, right: 390, bottom: 800, width: 390, height: 800, toJSON() { return this; } };
    if (this === steps) {
      const top = 700 - storedTop;
      return { x: 16, y: top, top, left: 16, right: 200, bottom: top + 40, width: 184, height: 40, toJSON() { return this; } };
    }
    if (this.classList && this.classList.contains("nh-modal-card")) return { x: 0, y: 280, top: 280, left: 0, right: 390, bottom: 640, width: 390, height: 360, toJSON() { return this; } };
    return originalRect.call(this);
  };
  scroller.dispatchEvent(new dom.window.CustomEvent("scroll", { bubbles: true, detail: "scrollbar" }));
  steps.focus();
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 800));
  });
  const dialog = document.querySelector("[aria-label=\"Today's Health Tip\"]");
  const parked = scroller.scrollTop;
  const gotIt = [...dialog.querySelectorAll("button")].find((button) => (button.textContent || "").includes("Got it"));
  gotIt.focus();
  await act(async () => {
    gotIt.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  });
  const heldPad = Number.parseFloat(scroller.style.paddingBottom);
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), false, "Got it dismisses the modeless tip");
  assert.equal(scroller.scrollTop === parked && parked > baseSpan, true, "Home keeps the offset after the tip closes");
  assert.equal(Number.isFinite(heldPad) && heldPad > 96, true, "Home keeps the scroll room that holds that offset");
  keepOffset = true;
  const reports = [...document.querySelectorAll("button")].find((button) => (button.textContent || "").trim() === "Reports");
  await act(async () => {
    reports.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const next = document.querySelector("[data-app-scroll]");
  const nextPad = Number.parseFloat(next.style.paddingBottom);
  assert.equal(next !== scroller, true, "Reports uses its own scroll region");
  assert.equal(!Number.isFinite(nextPad) || nextPad <= 96, true, "Reports opens with its own scroll room");
  next.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  const afterScroll = Number.parseFloat(next.style.paddingBottom);
  assert.equal(!Number.isFinite(afterScroll) || afterScroll <= 96, true, "scrolling Reports keeps its own scroll room");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a short Home page places a focused control in the open band above a modeless daily tip", async () => {
  const dom = installDom();
  delete dom.window.onscrollend;
  const originalAdd = dom.window.document.addEventListener.bind(dom.window.document);
  dom.window.document.addEventListener = function addEventListener(type, listener, options) {
    if (type !== "scroll") return originalAdd(type, listener, options);
    return originalAdd(type, function onScroll(event) {
      const seen = event?.detail === "scrollbar" ? new Proxy(event, {
        get(target, prop) {
          if (prop === "isTrusted") return true;
          const value = Reflect.get(target, prop, target);
          return typeof value === "function" ? value.bind(target) : value;
        },
      }) : event;
      return listener.call(this, seen);
    }, options);
  };
  dom.window.ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  const steps = [...scroller.querySelectorAll("button")].find((button) => (button.textContent || "").includes("steps"));
  scroller.dispatchEvent(new dom.window.CustomEvent("scroll", { bubbles: true, detail: "scrollbar" }));
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 800));
  });
  const dialog = document.querySelector("[aria-label=\"Today's Health Tip\"]");
  assert.equal(!!dialog && dialog.getAttribute("aria-modal") !== "true", true, "the idle scrollbar leaves the daily tip modeless");
  const viewHeight = 160;
  let storedTop = 0;
  Object.defineProperty(scroller, "clientHeight", { configurable: true, get() { return viewHeight; } });
  Object.defineProperty(scroller, "scrollHeight", {
    configurable: true,
    get() {
      const pad = Number.parseFloat(scroller.style.paddingBottom) || 96;
      return viewHeight + 500 + Math.max(0, pad - 96);
    },
  });
  Object.defineProperty(scroller, "scrollTop", {
    configurable: true,
    get() { return storedTop; },
    set(value) {
      const span = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
      const next = Number(value);
      const floor = Number.isFinite(next) ? Math.max(0, next) : 0;
      storedTop = Math.min(span, floor);
    },
  });
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this === scroller) return { x: 0, y: 0, top: 0, left: 0, right: 390, bottom: viewHeight, width: 390, height: viewHeight, toJSON() { return this; } };
    if (this === steps) {
      const top = 400 - storedTop;
      return { x: 16, y: top, top, left: 16, right: 200, bottom: top + 48, width: 184, height: 48, toJSON() { return this; } };
    }
    if (this.classList && this.classList.contains("nh-modal-card")) {
      const cap = Number.parseFloat(this.style.maxHeight);
      const height = Number.isFinite(cap) ? cap : 124;
      const top = viewHeight - height;
      return { x: 0, y: top, top, left: 0, right: 390, bottom: viewHeight, width: 390, height, toJSON() { return this; } };
    }
    return originalRect.call(this);
  };
  steps.focus();
  await act(async () => {
    scroller.dispatchEvent(new dom.window.Event("focusin", { bubbles: true }));
  });
  const card = dialog.querySelector(".nh-modal-card");
  const view = scroller.getBoundingClientRect();
  const cardBox = card.getBoundingClientRect();
  const box = steps.getBoundingClientRect();
  assert.equal(box.height > 0 && box.bottom <= cardBox.top - 8, true, "a short Home page places the focused control above the modeless tip");
  assert.equal(box.top + 0.5 >= view.top + 8, true, "a short Home page keeps the focused control inside the open band");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("Home's extra scroll room returns with the page after a same-tab detail", async () => {
  const dom = installDom();
  delete dom.window.onscrollend;
  const originalAdd = dom.window.document.addEventListener.bind(dom.window.document);
  dom.window.document.addEventListener = function addEventListener(type, listener, options) {
    if (type !== "scroll") return originalAdd(type, listener, options);
    return originalAdd(type, function onScroll(event) {
      const seen = event?.detail === "scrollbar" ? new Proxy(event, {
        get(target, prop) {
          if (prop === "isTrusted") return true;
          const value = Reflect.get(target, prop, target);
          return typeof value === "function" ? value.bind(target) : value;
        },
      }) : event;
      return listener.call(this, seen);
    }, options);
  };
  dom.window.ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  const steps = [...scroller.querySelectorAll("button")].find((button) => (button.textContent || "").includes("steps"));
  const baseSpan = 200;
  let storedTop = 0;
  let scrollEvent = false;
  const emitScroll = () => {
    if (scrollEvent) return;
    scrollEvent = true;
    scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
    scrollEvent = false;
  };
  Object.defineProperty(scroller, "clientHeight", { configurable: true, get() { return 640; } });
  Object.defineProperty(scroller, "scrollHeight", {
    configurable: true,
    get() {
      const pad = Number.parseFloat(scroller.style.paddingBottom) || 96;
      return 640 + baseSpan + Math.max(0, pad - 96);
    },
  });
  Object.defineProperty(scroller, "scrollTop", {
    configurable: true,
    get() { return storedTop; },
    set(value) {
      const previous = storedTop;
      const span = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
      const next = Number(value);
      const floor = Number.isFinite(next) ? Math.max(0, next) : 0;
      storedTop = Math.min(span, floor);
      if (storedTop !== previous) emitScroll();
    },
  });
  const padStyle = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(scroller.style), "paddingBottom");
  Object.defineProperty(scroller.style, "paddingBottom", {
    configurable: true,
    enumerable: true,
    get() { return padStyle.get.call(this); },
    set(value) {
      padStyle.set.call(this, value);
      const previous = storedTop;
      const span = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
      if (storedTop > span) storedTop = span;
      if (storedTop !== previous) emitScroll();
    },
  });
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this === scroller || this === scroller.parentElement) return { x: 0, y: 0, top: 0, left: 0, right: 390, bottom: 800, width: 390, height: 800, toJSON() { return this; } };
    if (this === steps) {
      const top = 700 - storedTop;
      return { x: 16, y: top, top, left: 16, right: 200, bottom: top + 40, width: 184, height: 40, toJSON() { return this; } };
    }
    if (this.classList && this.classList.contains("nh-modal-card")) return { x: 0, y: 280, top: 280, left: 0, right: 390, bottom: 640, width: 390, height: 360, toJSON() { return this; } };
    return originalRect.call(this);
  };
  scroller.dispatchEvent(new dom.window.CustomEvent("scroll", { bubbles: true, detail: "scrollbar" }));
  steps.focus();
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 800));
  });
  const dialog = document.querySelector("[aria-label=\"Today's Health Tip\"]");
  const parked = scroller.scrollTop;
  const gotIt = [...dialog.querySelectorAll("button")].find((button) => (button.textContent || "").includes("Got it"));
  gotIt.focus();
  await act(async () => {
    gotIt.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  });
  assert.equal(scroller.scrollTop === parked && parked > baseSpan, true, "Home keeps the offset after the tip closes");
  await act(async () => {
    steps.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const activity = [...document.querySelectorAll("h1")].some((heading) => (heading.textContent || "").includes("Steps"));
  const during = Number.parseFloat(document.querySelector("[data-app-scroll]").style.paddingBottom);
  assert.equal(activity, true, "the family activity page opens from Home");
  assert.equal(!Number.isFinite(during) || during <= 96, true, "the activity page uses its own scroll room");
  const back = [...document.querySelectorAll("h1")].find((heading) => (heading.textContent || "").includes("Steps"))?.parentElement?.querySelector("button");
  await act(async () => {
    back.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const home = document.querySelector("[data-app-scroll]");
  const restoredPad = Number.parseFloat(home.style.paddingBottom);
  assert.equal(home.scrollTop === parked, true, "Home's extra scroll room returns with the page");
  assert.equal(Number.isFinite(restoredPad) && restoredPad > 96, true, "Home's extra scroll room returns with the page");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("closing Voice returns focus while a modeless daily tip is open", async () => {
  const dom = installDom();
  delete dom.window.onscrollend;
  const originalAdd = dom.window.document.addEventListener.bind(dom.window.document);
  dom.window.document.addEventListener = function addEventListener(type, listener, options) {
    if (type !== "scroll") return originalAdd(type, listener, options);
    return originalAdd(type, function onScroll(event) {
      const seen = event?.detail === "scrollbar" ? new Proxy(event, {
        get(target, prop) {
          if (prop === "isTrusted") return true;
          const value = Reflect.get(target, prop, target);
          return typeof value === "function" ? value.bind(target) : value;
        },
      }) : event;
      return listener.call(this, seen);
    }, options);
  };
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe() {}
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  scroller.dispatchEvent(new dom.window.CustomEvent("scroll", { bubbles: true, detail: "scrollbar" }));
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 800));
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]") && !!voice, true, "the modeless tip and Voice button are on the page");
  await act(async () => {
    voice.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  assert.equal(!!document.querySelector("[role='dialog'][aria-label='Voice assistant']"), true, "Voice opens over the modeless tip");
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), false, "Voice hides the daily tip");
  await act(async () => {
    document.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  });
  assert.equal(!!document.querySelector("[role='dialog'][aria-label='Voice assistant']"), false, "Escape closes Voice");
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), true, "the modeless tip returns after Voice closes");
  assert.equal(document.activeElement === voice, true, "closing Voice returns focus to the Voice button");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("dismissing a modeless daily tip keeps a scrolled Home page still", async () => {
  const dom = installDom();
  delete dom.window.onscrollend;
  const originalAdd = dom.window.document.addEventListener.bind(dom.window.document);
  dom.window.document.addEventListener = function addEventListener(type, listener, options) {
    if (type !== "scroll") return originalAdd(type, listener, options);
    return originalAdd(type, function onScroll(event) {
      const seen = event?.detail === "scrollbar" ? new Proxy(event, {
        get(target, prop) {
          if (prop === "isTrusted") return true;
          const value = Reflect.get(target, prop, target);
          return typeof value === "function" ? value.bind(target) : value;
        },
      }) : event;
      return listener.call(this, seen);
    }, options);
  };
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe() {}
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  const steps = [...scroller.querySelectorAll("button")].find((button) => (button.textContent || "").includes("steps"));
  steps.focus();
  scroller.dispatchEvent(new dom.window.CustomEvent("scroll", { bubbles: true, detail: "scrollbar" }));
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 800));
  });
  const dialog = document.querySelector("[aria-label=\"Today's Health Tip\"]");
  const gotIt = [...dialog.querySelectorAll("button")].find((button) => (button.textContent || "").includes("Got it"));
  assert.equal(!!dialog && !!gotIt, true, "the modeless tip is open");
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this === scroller) return { x: 0, y: 80, top: 80, left: 0, right: 390, bottom: 720, width: 390, height: 640, toJSON() { return this; } };
    if (this === steps) return { x: 16, y: -400, top: -400, left: 16, right: 200, bottom: -360, width: 184, height: 40, toJSON() { return this; } };
    return originalRect.call(this);
  };
  scroller.scrollTop = 240;
  await act(async () => {
    dom.window.dispatchEvent(new dom.window.Event("blur"));
  });
  const liveTip = document.querySelector("[aria-label=\"Today's Health Tip\"]");
  const liveGotIt = [...(liveTip?.querySelectorAll("button") || [])].find((button) => (button.textContent || "").includes("Got it"));
  assert.equal(!!liveGotIt, true, "the modeless tip stays open after the scrollbar hold clears");
  liveGotIt.focus();
  await act(async () => {
    liveGotIt.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  });
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), false, "Enter dismisses the modeless tip");
  assert.equal(scroller.scrollTop === 240, true, "dismissing the modeless tip leaves the scrolled page still");
  assert.equal(document.activeElement === scroller || (!!scroller.contains(document.activeElement) && document.activeElement !== steps), true, "focus lands on the Home scroll region");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a scrollbar scrollend opens the daily tip while the pointer stays down and the next scroll closes it", async () => {
  const dom = installDom();
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe() {}
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  assert.ok(scroller, "Home has a scroll region");
  const homeControl = scroller.querySelector("button, a, [tabindex]");
  assert.ok(homeControl, "Home has a control inside the scroller");
  const gutterBox = { x: 0, y: 80, left: 0, right: 400, top: 80, bottom: 720, width: 400, height: 640, toJSON() { return this; } };
  const openerBox = { x: 16, y: -180, left: 16, right: 16, top: -180, bottom: -180, width: 0, height: 0, toJSON() { return this; } };
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this === scroller) return gutterBox;
    if (this === homeControl) return openerBox;
    return originalRect.call(this);
  };
  Object.defineProperty(scroller, "offsetWidth", { configurable: true, get: () => 400 });
  Object.defineProperty(scroller, "clientWidth", { configurable: true, get: () => 385 });
  homeControl.focus();
  scroller.dispatchEvent(new dom.window.PointerEvent("pointerdown", {
    bubbles: true, button: 0, buttons: 1, pointerId: 11, pointerType: "mouse", clientX: 392, clientY: 200,
  }));
  scroller.scrollTop = (scroller.scrollTop || 0) + 16;
  scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
  await new Promise((resolve) => setTimeout(resolve, 700));
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), false, "the daily tip stays closed while the scrollbar scroll is underway");
  await act(async () => {
    scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), true, "the daily tip opens when the scrollbar scroll ends while the pointer stays down");
  scroller.scrollTop = 320;
  await act(async () => {
    scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), false, "the next scrollbar movement closes the daily tip");
  assert.equal(scroller.scrollTop, 320, "closing the tip from the scrollbar keeps the dragged offset");
  dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
  await act(async () => {
    scroller.dispatchEvent(new dom.window.PointerEvent("pointerup", {
      bubbles: true, button: 0, buttons: 0, pointerId: 11, pointerType: "mouse", clientX: 392, clientY: 200,
    }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("losing the window during a scrollbar drag lets the daily tip open without a pointerup", async () => {
  const dom = installDom();
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe() {}
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  assert.ok(scroller, "Home has a scroll region");
  document.body.dispatchEvent(new dom.window.PointerEvent("pointerdown", {
    bubbles: true, button: 0, buttons: 1, pointerId: 8, pointerType: "mouse",
  }));
  scroller.scrollTop = (scroller.scrollTop || 0) + 16;
  scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
  dom.window.dispatchEvent(new dom.window.Event("blur"));
  await new Promise((resolve) => setTimeout(resolve, 700));
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), true, "the daily tip opens after the window loses the scrollbar pointer");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a focused row taller than 48 pixels docks the voice button when it cannot sit above the mic", async () => {
  const dom = installDom();
  let scrollHeight = 200;
  const observers = [];
  dom.window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe(target) {
      this.target = target;
      this.callback([{ target, contentRect: target.getBoundingClientRect() }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: scrollHeight, width: 320, height: scrollHeight, toJSON() { return this; } };
    }
    if (this.getAttribute("aria-label") === "Voice assistant") {
      const top = this.getAttribute("data-voice-docked") === "true" ? scrollHeight : scrollHeight - 70;
      return { x: 250, y: top, top, left: 250, right: 304, bottom: top + 54, width: 54, height: 54, toJSON() { return this; } };
    }
    if (this.getAttribute("aria-label") === "Insurance Planner") {
      const scroller = this.closest("[data-app-scroll]");
      const top = 420 - (scroller?.scrollTop || 0);
      return { x: 180, y: top, top, left: 180, right: 310, bottom: top + 74, width: 130, height: 74, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const rootElement = document.getElementById("root");
  const root = createRoot(rootElement);
  function Harness() {
    const [open, setOpen] = useState(false);
    return (
      <>
        <ScrollAndVoice scrollKey="more" onVoice={() => setOpen(true)}>
          <button type="button" aria-label="Insurance Planner">Insurance Planner</button>
        </ScrollAndVoice>
        {open ? <div role="dialog" aria-label="Voice assistant dialog">Listening</div> : null}
      </>
    );
  }
  await act(async () => {
    root.render(<Harness />);
  });
  const row = document.querySelector('button[aria-label="Insurance Planner"]');
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const scroller = document.querySelector("[data-app-scroll]");
  assert.ok(row.getBoundingClientRect().height > 48);
  await act(async () => {
    row.focus();
  });
  assert.equal(document.querySelector("[role='dialog']"), null);
  assert.equal(document.activeElement, row);
  assert.equal(voice.getAttribute("data-voice-docked"), "false");
  let box = row.getBoundingClientRect();
  let view = scroller.getBoundingClientRect();
  let mic = voice.getBoundingClientRect();
  assert.equal(overlaps(box, mic), false);
  assert.ok(box.top >= view.top && box.bottom <= view.bottom);

  scrollHeight = 140;
  await act(async () => {
    observers.forEach((observer) => observer.callback([{ target: observer.target }]));
  });
  assert.equal(document.querySelector("[role='dialog']"), null);
  assert.equal(document.activeElement, row);
  assert.equal(voice.getAttribute("data-voice-docked"), "true");
  box = row.getBoundingClientRect();
  view = scroller.getBoundingClientRect();
  mic = voice.getBoundingClientRect();
  assert.ok(box.left < mic.right && box.right > mic.left);
  assert.ok(box.top >= view.top && box.bottom <= view.bottom, "the tall row stays inside the scrollport");
  assert.equal(overlaps(box, mic), false);
  assert.ok(mic.top >= view.bottom, "the mic leaves the scrollport");

  await act(async () => {
    voice.dispatchEvent(new dom.window.MouseEvent("mousedown", { bubbles: true, cancelable: true }));
    voice.focus();
  });
  assert.equal(document.activeElement, voice);
  assert.equal(voice.getAttribute("data-voice-docked"), "true", "pressing the mic keeps it docked");
  await act(async () => {
    voice.dispatchEvent(new dom.window.MouseEvent("mouseup", { bubbles: true, cancelable: true }));
    voice.click();
  });
  assert.equal(voice.getAttribute("data-voice-docked"), "true");
  assert.ok(document.querySelector("[role='dialog']"), "releasing the mic opens the voice dialog");

  await act(async () => {
    root.unmount();
  });
  dom.window.close();
});

test("a press on a visible row near the floating mic stays on that row until release", async () => {
  const dom = installDom();
  const scrollHeight = 200;
  dom.window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
    }
    observe(target) {
      this.callback([{ target, contentRect: target.getBoundingClientRect() }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: scrollHeight, width: 320, height: scrollHeight, toJSON() { return this; } };
    }
    if (this.getAttribute("aria-label") === "Voice assistant") {
      const top = scrollHeight - 70;
      return { x: 250, y: top, top, left: 250, right: 304, bottom: top + 54, width: 54, height: 54, toJSON() { return this; } };
    }
    if (this.getAttribute("aria-label") === "Medical Expenses") {
      const scroller = this.closest("[data-app-scroll]");
      const top = 150 - (scroller?.scrollTop || 0);
      return { x: 220, y: top, top, left: 220, right: 300, bottom: top + 40, width: 80, height: 40, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const rootElement = document.getElementById("root");
  const root = createRoot(rootElement);
  const clicks = [];
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="more" onVoice={() => {}}>
        <button type="button" aria-label="Medical Expenses" onClick={() => clicks.push("expenses")}>Medical Expenses</button>
      </ScrollAndVoice>,
    );
  });
  const row = document.querySelector('button[aria-label="Medical Expenses"]');
  const scroller = document.querySelector("[data-app-scroll]");
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const resting = row.getBoundingClientRect();
  const mic = voice.getBoundingClientRect();
  const view = scroller.getBoundingClientRect();
  assert.equal(voice.getAttribute("data-voice-docked"), "false");
  assert.ok(resting.top >= view.top && resting.bottom <= view.bottom, "the row starts fully visible");
  assert.equal(overlaps(resting, mic), true, "the row sits in the floating mic's band");

  await act(async () => {
    row.focus();
  });
  assert.ok(scroller.scrollTop > 0, "keyboard focus reveals the row immediately");
  assert.equal(overlaps(row.getBoundingClientRect(), voice.getBoundingClientRect()), false);

  scroller.scrollTop = 0;
  await act(async () => {
    document.querySelector("body").blur?.();
    row.blur();
  });
  const pointerDown = new dom.window.Event("pointerdown", { bubbles: true });
  const pointerUp = new dom.window.Event("pointerup", { bubbles: true });
  await act(async () => {
    row.dispatchEvent(pointerDown);
    row.focus();
  });
  assert.equal(scroller.scrollTop, 0, "the row stays put while the pointer is down");
  assert.equal(row.getBoundingClientRect().top, resting.top);
  await act(async () => {
    row.dispatchEvent(pointerUp);
    row.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.deepEqual(clicks, ["expenses"]);
  assert.ok(scroller.scrollTop > 0, "the row reveals after the press is released");
  assert.equal(document.querySelector("[role='dialog']"), null);

  scroller.scrollTop = 180;
  await act(async () => {
    row.dispatchEvent(new dom.window.Event("pointerdown", { bubbles: true }));
    row.dispatchEvent(new dom.window.Event("pointerup", { bubbles: true }));
  });
  assert.equal(scroller.scrollTop, 180, "releasing a scroll leaves the focused row where the user parked it");

  await act(async () => {
    root.unmount();
  });
  dom.window.close();
});

test("pressing a tall row keeps the mic floating until the pointer is released", async () => {
  const dom = installDom();
  const scrollHeight = 140;
  dom.window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
    }
    observe(target) {
      this.callback([{ target, contentRect: target.getBoundingClientRect() }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: scrollHeight, width: 320, height: scrollHeight, toJSON() { return this; } };
    }
    if (this.getAttribute("aria-label") === "Voice assistant") {
      const top = this.getAttribute("data-voice-docked") === "true" ? scrollHeight : scrollHeight - 70;
      return { x: 250, y: top, top, left: 250, right: 304, bottom: top + 54, width: 54, height: 54, toJSON() { return this; } };
    }
    if (this.getAttribute("aria-label") === "Insurance Planner") {
      const scroller = this.closest("[data-app-scroll]");
      const top = 40 - (scroller?.scrollTop || 0);
      return { x: 180, y: top, top, left: 180, right: 310, bottom: top + 74, width: 130, height: 74, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const rootElement = document.getElementById("root");
  const root = createRoot(rootElement);
  const clicks = [];
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="more" onVoice={() => {}}>
        <button type="button" aria-label="Insurance Planner" onClick={() => clicks.push("insurance")}>Insurance Planner</button>
      </ScrollAndVoice>,
    );
  });
  const row = document.querySelector('button[aria-label="Insurance Planner"]');
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const scroller = document.querySelector("[data-app-scroll]");
  assert.ok(row.getBoundingClientRect().height > 48);
  assert.equal(voice.getAttribute("data-voice-docked"), "false");
  const top = row.getBoundingClientRect().top;
  await act(async () => {
    row.dispatchEvent(new dom.window.Event("pointerdown", { bubbles: true }));
    row.focus();
  });
  assert.equal(voice.getAttribute("data-voice-docked"), "false", "the mic stays floating while the row is pressed");
  assert.equal(scroller.style.paddingBottom, "");
  assert.equal(scroller.scrollTop, 0);
  assert.equal(row.getBoundingClientRect().top, top);
  await act(async () => {
    row.dispatchEvent(new dom.window.Event("pointerup", { bubbles: true }));
    row.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.deepEqual(clicks, ["insurance"]);
  assert.equal(voice.getAttribute("data-voice-docked"), "true");
  assert.equal(document.querySelector("[role='dialog']"), null);

  await act(async () => {
    root.unmount();
  });
  dom.window.close();
});

function pointerEvent(dom, type, pointerId) {
  const event = new dom.window.Event(type, { bubbles: true });
  Object.defineProperty(event, "pointerId", { value: pointerId });
  return event;
}

test("lifting a second finger keeps a pressed row still", async () => {
  const dom = installDom();
  const scrollHeight = 140;
  dom.window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
    }
    observe(target) {
      this.callback([{ target, contentRect: target.getBoundingClientRect() }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: scrollHeight, width: 320, height: scrollHeight, toJSON() { return this; } };
    }
    if (this.getAttribute("aria-label") === "Voice assistant") {
      const top = this.getAttribute("data-voice-docked") === "true" ? scrollHeight : scrollHeight - 70;
      return { x: 250, y: top, top, left: 250, right: 304, bottom: top + 54, width: 54, height: 54, toJSON() { return this; } };
    }
    if (this.getAttribute("aria-label") === "Insurance Planner") {
      const scroller = this.closest("[data-app-scroll]");
      const top = 40 - (scroller?.scrollTop || 0);
      return { x: 180, y: top, top, left: 180, right: 310, bottom: top + 74, width: 130, height: 74, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const rootElement = document.getElementById("root");
  const root = createRoot(rootElement);
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="more" onVoice={() => {}}>
        <button type="button" aria-label="Insurance Planner">Insurance Planner</button>
      </ScrollAndVoice>,
    );
  });
  const row = document.querySelector('button[aria-label="Insurance Planner"]');
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const scroller = document.querySelector("[data-app-scroll]");
  await act(async () => {
    row.dispatchEvent(pointerEvent(dom, "pointerdown", 1));
    row.focus();
    row.dispatchEvent(pointerEvent(dom, "pointerdown", 2));
  });
  assert.equal(voice.getAttribute("data-voice-docked"), "false");
  assert.equal(scroller.scrollTop, 0);
  await act(async () => {
    dom.window.dispatchEvent(pointerEvent(dom, "pointerup", 2));
    dom.window.dispatchEvent(pointerEvent(dom, "pointerup", 99));
  });
  assert.equal(voice.getAttribute("data-voice-docked"), "false", "the other finger does not dock the mic");
  assert.equal(scroller.scrollTop, 0);
  assert.equal(scroller.style.paddingBottom, "");
  await act(async () => {
    dom.window.dispatchEvent(pointerEvent(dom, "pointerup", 1));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(voice.getAttribute("data-voice-docked"), "true");

  await act(async () => {
    root.unmount();
  });
  dom.window.close();
});

test("a second press before the release callback keeps the mic floating and still reveals the row", async () => {
  const dom = installDom();
  const scrollHeight = 140;
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: scrollHeight, width: 320, height: scrollHeight, toJSON() { return this; } };
    }
    if (this.getAttribute("aria-label") === "Voice assistant") {
      const top = this.getAttribute("data-voice-docked") === "true" ? scrollHeight : scrollHeight - 70;
      return { x: 250, y: top, top, left: 250, right: 304, bottom: top + 54, width: 54, height: 54, toJSON() { return this; } };
    }
    if (this.getAttribute("aria-label") === "Insurance Planner") {
      const scroller = this.closest("[data-app-scroll]");
      const top = 40 - (scroller?.scrollTop || 0);
      return { x: 180, y: top, top, left: 180, right: 310, bottom: top + 74, width: 130, height: 74, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="more" onVoice={() => {}}>
        <button type="button" aria-label="Insurance Planner">Insurance Planner</button>
      </ScrollAndVoice>,
    );
  });
  const row = document.querySelector('button[aria-label="Insurance Planner"]');
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const scroller = document.querySelector("[data-app-scroll]");
  await act(async () => {
    row.dispatchEvent(pointerEvent(dom, "pointerdown", 1));
    row.focus();
  });
  assert.equal(voice.getAttribute("data-voice-docked"), "false");
  await act(async () => {
    dom.window.dispatchEvent(pointerEvent(dom, "pointerup", 1));
    scroller.dispatchEvent(pointerEvent(dom, "pointerdown", 2));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(voice.getAttribute("data-voice-docked"), "false", "the first release does not dock the mic under the next press");
  assert.equal(scroller.scrollTop, 0, "the queued reveal waits for the next press");
  await act(async () => {
    dom.window.dispatchEvent(pointerEvent(dom, "pointerup", 2));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(voice.getAttribute("data-voice-docked"), "true", "the mic docks when the later press ends");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a same-size resize during a press still lets the next keyboard focus reveal", async () => {
  const dom = installDom();
  const scrollHeight = 200;
  const observers = [];
  dom.window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe(target) {
      this.target = target;
      this.callback([{ target, contentRect: target.getBoundingClientRect() }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: scrollHeight, width: 320, height: scrollHeight, toJSON() { return this; } };
    }
    if (this.getAttribute("aria-label") === "Voice assistant") {
      const top = scrollHeight - 70;
      return { x: 250, y: top, top, left: 250, right: 304, bottom: top + 54, width: 54, height: 54, toJSON() { return this; } };
    }
    if (this.getAttribute("aria-label") === "Kept") {
      return { x: 20, y: 20, top: 20, left: 20, right: 140, bottom: 60, width: 120, height: 40, toJSON() { return this; } };
    }
    if (this.getAttribute("aria-label") === "Medical Expenses") {
      const scroller = this.closest("[data-app-scroll]");
      const top = 150 - (scroller?.scrollTop || 0);
      return { x: 220, y: top, top, left: 220, right: 300, bottom: top + 40, width: 80, height: 40, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const rootElement = document.getElementById("root");
  const root = createRoot(rootElement);
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="more" onVoice={() => {}}>
        <button type="button" aria-label="Kept">Kept</button>
        <button type="button" aria-label="Medical Expenses">Medical Expenses</button>
      </ScrollAndVoice>,
    );
  });
  const kept = document.querySelector('button[aria-label="Kept"]');
  const row = document.querySelector('button[aria-label="Medical Expenses"]');
  const scroller = document.querySelector("[data-app-scroll]");
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  await act(async () => {
    kept.dispatchEvent(new dom.window.Event("pointerdown", { bubbles: true }));
    observers.forEach((observer) => observer.callback([{ target: observer.target, contentRect: observer.target.getBoundingClientRect() }]));
    kept.dispatchEvent(new dom.window.Event("pointerup", { bubbles: true }));
  });
  await act(async () => {
    row.focus();
  });
  assert.ok(scroller.scrollTop > 0, "keyboard focus reveals the row after the press");
  assert.equal(overlaps(row.getBoundingClientRect(), voice.getBoundingClientRect()), false);

  await act(async () => {
    root.unmount();
  });
  dom.window.close();
});

test("a press holds the map layout across the 400 pixel breakpoint", async () => {
  const dom = installDom();
  let width = 480;
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: width, bottom: 300, width, height: 300, toJSON() { return this; },
  });
  const observers = [];
  dom.window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe(target) {
      this.target = target;
      this.callback([{ target, contentRect: target.getBoundingClientRect() }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 300, width: 320, height: 300, toJSON() { return this; } };
    }
    if (this.getAttribute("aria-label") === "Voice assistant") {
      return { x: 250, y: 230, top: 230, left: 250, right: 304, bottom: 284, width: 54, height: 54, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") && this.closest("svg")) {
      return { x: 220, y: 40, top: 40, left: 220, right: 300, bottom: 64, width: 80, height: 24, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key")) {
      const scroller = this.closest("[data-app-scroll]");
      const top = 500 - (scroller?.scrollTop || 0);
      return { x: 220, y: top, top, left: 220, right: 300, bottom: top + 40, width: 80, height: 40, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const rootElement = document.getElementById("root");
  const opened = [];
  const root = createRoot(rootElement);
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />
      </ScrollAndVoice>,
    );
  });
  const svg = rootElement.querySelector("svg");
  const vision = [...svg.querySelectorAll("button")].find((button) => button.getAttribute("data-system-key") === "vision");
  const scroller = document.querySelector("[data-app-scroll]");
  await act(async () => {
    vision.focus();
  });
  const scrollBefore = scroller.scrollTop;
  await act(async () => {
    vision.dispatchEvent(new dom.window.Event("pointerdown", { bubbles: true }));
  });
  width = 320;
  await act(async () => {
    observers.forEach((observer) => observer.callback([{ target: observer.target, contentRect: observer.target.getBoundingClientRect() }]));
  });
  assert.equal(svg.contains(vision), true, "the pressed label stays on the map");
  assert.equal(document.activeElement, vision);
  assert.equal(scroller.scrollTop, scrollBefore);
  assert.deepEqual(opened, []);
  await act(async () => {
    vision.dispatchEvent(new dom.window.Event("pointerup", { bubbles: true }));
    vision.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.deepEqual(opened, ["vision"]);
  assert.equal(document.activeElement?.getAttribute("data-system-key"), "vision");
  assert.equal(svg.contains(document.activeElement), false);
  assert.equal(document.querySelector("[role='dialog']"), null);

  await act(async () => {
    root.unmount();
  });
  dom.window.close();
});

test("a scrolled press across the 400 pixel breakpoint keeps the user's scroll", async () => {
  const dom = installDom();
  let width = 480;
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: width, bottom: 300, width, height: 300, toJSON() { return this; },
  });
  const observers = [];
  dom.window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe(target) {
      this.target = target;
      this.callback([{ target, contentRect: target.getBoundingClientRect() }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 300, width: 320, height: 300, toJSON() { return this; } };
    }
    if (this.getAttribute("aria-label") === "Voice assistant") {
      return { x: 250, y: 230, top: 230, left: 250, right: 304, bottom: 284, width: 54, height: 54, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key")) {
      const scroller = this.closest("[data-app-scroll]");
      const top = 40 - (scroller?.scrollTop || 0);
      return { x: 16, y: top, top, left: 16, right: 200, bottom: top + 40, width: 184, height: 40, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const rootElement = document.getElementById("root");
  const root = createRoot(rootElement);
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <BodySystemMap memberId="appa" onSystemClick={() => {}} />
      </ScrollAndVoice>,
    );
  });
  const svg = rootElement.querySelector("svg");
  const vision = [...svg.querySelectorAll("button")].find((button) => button.getAttribute("data-system-key") === "vision");
  const scroller = document.querySelector("[data-app-scroll]");
  await act(async () => { vision.focus(); });
  await act(async () => {
    vision.dispatchEvent(new dom.window.PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 4, isPrimary: true }));
    width = 320;
    observers.forEach((observer) => observer.callback([{ target: observer.target, contentRect: observer.target.getBoundingClientRect() }]));
    scroller.scrollTop = 400;
    vision.dispatchEvent(new dom.window.PointerEvent("pointerup", { bubbles: true, button: 0, pointerId: 4, isPrimary: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(scroller.scrollTop, 400, "crossing 400 pixels after a scroll keeps the page where the user left it");
  assert.equal(svg.querySelector('button[data-system-key="vision"]'), null);
  assert.equal(document.querySelector("[role='dialog']"), null);

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a resize after the pointer lifts and before its callback keeps the user's scroll", async () => {
  const dom = installDom();
  let width = 480;
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: width, bottom: 300, width, height: 300, toJSON() { return this; },
  });
  const observers = [];
  dom.window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe(target) {
      this.target = target;
      this.callback([{ target, contentRect: target.getBoundingClientRect() }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 300, width: 320, height: 300, toJSON() { return this; } };
    }
    if (this.getAttribute("aria-label") === "Voice assistant") {
      return { x: 250, y: 230, top: 230, left: 250, right: 304, bottom: 284, width: 54, height: 54, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key")) {
      const scroller = this.closest("[data-app-scroll]");
      const top = 40 - (scroller?.scrollTop || 0);
      return { x: 16, y: top, top, left: 16, right: 200, bottom: top + 40, width: 184, height: 40, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const rootElement = document.getElementById("root");
  const root = createRoot(rootElement);
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <BodySystemMap memberId="appa" onSystemClick={() => {}} />
      </ScrollAndVoice>,
    );
  });
  const svg = rootElement.querySelector("svg");
  const vision = [...svg.querySelectorAll("button")].find((button) => button.getAttribute("data-system-key") === "vision");
  const scroller = document.querySelector("[data-app-scroll]");
  await act(async () => { vision.focus(); });
  await act(async () => {
    vision.dispatchEvent(new dom.window.PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 5, isPrimary: true }));
    scroller.scrollTop = 400;
    vision.dispatchEvent(new dom.window.PointerEvent("pointerup", { bubbles: true, button: 0, pointerId: 5, isPrimary: true }));
    width = 320;
    observers.forEach((observer) => observer.callback([{ target: observer.target, contentRect: observer.target.getBoundingClientRect() }]));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(scroller.scrollTop, 400, "a resize after release keeps the page where the user left it");
  assert.equal(svg.querySelector('button[data-system-key="vision"]'), null);
  assert.equal(document.querySelector("[role='dialog']"), null);

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a resize of the map and the scrollport after release keeps the user's scroll", async () => {
  const dom = installDom();
  let width = 480;
  let scrollHeight = 300;
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: width, bottom: 300, width, height: 300, toJSON() { return this; },
  });
  const observers = [];
  dom.window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe(target) {
      this.target = target;
      this.callback([{ target, contentRect: target.getBoundingClientRect() }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: scrollHeight, width: 320, height: scrollHeight, toJSON() { return this; } };
    }
    if (this.getAttribute("aria-label") === "Voice assistant") {
      return { x: 250, y: 230, top: 230, left: 250, right: 304, bottom: 284, width: 54, height: 54, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key")) {
      const scroller = this.closest("[data-app-scroll]");
      const top = 40 - (scroller?.scrollTop || 0);
      return { x: 16, y: top, top, left: 16, right: 200, bottom: top + 40, width: 184, height: 40, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const rootElement = document.getElementById("root");
  const root = createRoot(rootElement);
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <BodySystemMap memberId="appa" onSystemClick={() => {}} />
      </ScrollAndVoice>,
    );
  });
  const svg = rootElement.querySelector("svg");
  const vision = [...svg.querySelectorAll("button")].find((button) => button.getAttribute("data-system-key") === "vision");
  const scroller = document.querySelector("[data-app-scroll]");
  await act(async () => { vision.focus(); });
  await act(async () => {
    vision.dispatchEvent(new dom.window.PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 6, isPrimary: true }));
    scroller.scrollTop = 400;
    vision.dispatchEvent(new dom.window.PointerEvent("pointerup", { bubbles: true, button: 0, pointerId: 6, isPrimary: true }));
    width = 320;
    scrollHeight = 140;
    observers.forEach((observer) => observer.callback([{ target: observer.target, contentRect: observer.target.getBoundingClientRect() }]));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(scroller.scrollTop, 400, "a resize of both the map and the page keeps the scrolled position");
  assert.equal(svg.querySelector('button[data-system-key="vision"]'), null);
  assert.equal(document.querySelector("[role='dialog']"), null);

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a breakpoint reversal before the release commits keeps the user's scroll", async () => {
  const dom = installDom();
  let width = 480;
  let releaseReads = 0;
  let capture = false;
  dom.window.SVGElement.prototype.getBoundingClientRect = () => {
    let measured = width;
    if (capture) {
      releaseReads += 1;
      if (releaseReads >= 2) measured = 480;
    }
    return { x: 0, y: 0, top: 0, left: 0, right: measured, bottom: 300, width: measured, height: 300, toJSON() { return this; } };
  };
  const observers = [];
  dom.window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe(target) {
      this.target = target;
      this.callback([{ target, contentRect: target.getBoundingClientRect() }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 300, width: 320, height: 300, toJSON() { return this; } };
    }
    if (this.getAttribute("aria-label") === "Voice assistant") {
      return { x: 250, y: 230, top: 230, left: 250, right: 304, bottom: 284, width: 54, height: 54, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key")) {
      const scroller = this.closest("[data-app-scroll]");
      const top = 40 - (scroller?.scrollTop || 0);
      return { x: 16, y: top, top, left: 16, right: 200, bottom: top + 40, width: 184, height: 40, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const rootElement = document.getElementById("root");
  const root = createRoot(rootElement);
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <BodySystemMap memberId="appa" onSystemClick={() => {}} />
      </ScrollAndVoice>,
    );
  });
  const svg = rootElement.querySelector("svg");
  const vision = [...svg.querySelectorAll("button")].find((button) => button.getAttribute("data-system-key") === "vision");
  const scroller = document.querySelector("[data-app-scroll]");
  await act(async () => { vision.focus(); });
  await act(async () => {
    vision.dispatchEvent(new dom.window.PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 7, isPrimary: true }));
    scroller.scrollTop = 400;
    vision.dispatchEvent(new dom.window.PointerEvent("pointerup", { bubbles: true, button: 0, pointerId: 7, isPrimary: true }));
    width = 320;
    observers.forEach((observer) => observer.callback([{ target: observer.target, contentRect: observer.target.getBoundingClientRect() }]));
    capture = true;
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(scroller.scrollTop, 400, "reversing the breakpoint before commit keeps the scrolled position");
  assert.ok(svg.querySelector('button[data-system-key="vision"]'), "the later wide measurement is the one that commits");
  assert.equal(document.querySelector("[role='dialog']"), null);

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a stationary press opens a label that moved before the resize notification", async () => {
  const dom = installDom();
  let width = 480;
  let shifted = false;
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: width, bottom: 300, width, height: 300, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe() {}
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 300, width: 320, height: 300, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") === "vision") {
      const left = shifted ? 40 : 220;
      return { x: left, y: 40, top: 40, left, right: left + 80, bottom: 64, width: 80, height: 24, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  document.body.innerHTML = "<div id=\"root\"></div>";
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />
      </ScrollAndVoice>,
    );
  });
  const vision = document.querySelector('button[data-system-key="vision"]');
  const at = (type, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId: 1, isPrimary: true,
  });
  await act(async () => {
    vision.dispatchEvent(at("pointerdown", 250, 50));
    width = 360;
    shifted = true;
    dom.window.dispatchEvent(at("pointerup", 250, 50));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.deepEqual(opened, ["vision"], "the release compares the live map width when the resize notice has not arrived");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a scrollport with no room stays docked after the floating padding drops away", async () => {
  const dom = installDom();
  const style = document.createElement("style");
  style.textContent = ".nh-app-scroll { box-sizing: border-box; padding-bottom: 96px; }";
  document.head.appendChild(style);
  const observers = [];
  dom.window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe(target) {
      this.target = target;
      this.callback([{ target, contentRect: target.getBoundingClientRect() }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      const padding = parseFloat(getComputedStyle(this).paddingBottom) || 0;
      const height = padding > 0 ? padding : 0;
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: height, width: 320, height, toJSON() { return this; } };
    }
    if (this.querySelector("[data-app-scroll]")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 0, width: 320, height: 0, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="home" className="nh-app-scroll" onVoice={() => {}}>
        <button type="button">Home row</button>
      </ScrollAndVoice>,
    );
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const scroller = document.querySelector("[data-app-scroll]");
  assert.equal(voice.getAttribute("data-voice-docked"), "true", "no room in the wrapper docks the voice button");
  assert.equal(scroller.style.paddingBottom, "0px", "docking clears the floating padding");
  await act(async () => {
    observers.forEach((observer) => {
      observer.callback([{ target: observer.target, contentRect: observer.target.getBoundingClientRect() }]);
    });
  });
  assert.equal(voice.getAttribute("data-voice-docked"), "true", "the zero height left after the padding drops stays docked");
  assert.equal(scroller.style.paddingBottom, "0px");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a tab press on a short screen keeps the voice button docked without ResizeObserver", async () => {
  const dom = installDom();
  delete dom.window.ResizeObserver;
  delete globalThis.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      if (!this.isConnected) return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 120, width: 320, height: 120, toJSON() { return this; } };
    }
    if (this.getAttribute("aria-label") === "Voice assistant") {
      const docked = this.getAttribute("data-voice-docked") === "true";
      const top = docked ? 120 : 50;
      return { x: 250, y: top, top, left: 250, right: 304, bottom: top + 54, width: 54, height: 54, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  document.body.innerHTML = "<div id=\"root\"></div>";
  function Tabs() {
    const [tab, setTab] = useState("home");
    return (
      <ScrollAndVoice
        scrollKey={tab}
        onVoice={() => {}}
        footer={<button type="button" onClick={() => setTab("more")}>More</button>}
      >
        <button type="button">Home row</button>
      </ScrollAndVoice>
    );
  }
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<Tabs />); });
  const more = [...document.querySelectorAll("button")].find((button) => button.textContent === "More");
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  assert.equal(voice.getAttribute("data-voice-docked"), "true", "a short screen starts with the voice button docked");
  await act(async () => {
    more.dispatchEvent(new dom.window.PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 4, isPrimary: true }));
    more.dispatchEvent(new dom.window.PointerEvent("pointerup", { bubbles: true, button: 0, pointerId: 4, isPrimary: true }));
    more.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(voice.getAttribute("data-voice-docked"), "true", "switching tabs on a short screen keeps the voice button docked");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("two unchanged releases still let the next resize dock the voice button", async () => {
  const dom = installDom();
  let scrollHeight = 400;
  const observers = [];
  dom.window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe(target) {
      this.target = target;
      this.callback([{ target, contentRect: target.getBoundingClientRect() }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: scrollHeight, width: 320, height: scrollHeight, toJSON() { return this; } };
    }
    if (this.getAttribute("aria-label") === "Voice assistant") {
      const top = this.getAttribute("data-voice-docked") === "true" ? scrollHeight : scrollHeight - 70;
      return { x: 250, y: top, top, left: 250, right: 304, bottom: top + 54, width: 54, height: 54, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="more" onVoice={() => {}}>
        <button type="button">Records</button>
      </ScrollAndVoice>,
    );
  });
  const row = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Records"));
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const press = async () => {
    row.dispatchEvent(new dom.window.PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 3, isPrimary: true }));
    row.dispatchEvent(new dom.window.PointerEvent("pointerup", { bubbles: true, button: 0, pointerId: 3, isPrimary: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  };
  await act(async () => { await press(); });
  await act(async () => { await press(); });
  assert.equal(voice.getAttribute("data-voice-docked"), "false");
  scrollHeight = 120;
  await act(async () => {
    observers.forEach((observer) => observer.callback([{ target: observer.target, contentRect: observer.target.getBoundingClientRect() }]));
  });
  assert.equal(voice.getAttribute("data-voice-docked"), "true", "a resize after two quiet releases docks the voice button");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a release before the scroll notice keeps the user's scroll", async () => {
  const dom = installDom();
  dom.window.ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 300, width: 320, height: 300, toJSON() { return this; } };
    }
    if (this.getAttribute("aria-label") === "Voice assistant") {
      return { x: 250, y: 230, top: 230, left: 250, right: 304, bottom: 284, width: 54, height: 54, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON") {
      const scroller = this.closest("[data-app-scroll]");
      const top = 40 - (scroller?.scrollTop || 0);
      return { x: 180, y: top, top, left: 180, right: 310, bottom: top + 40, width: 130, height: 40, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="more" onVoice={() => {}}>
        <button type="button">Insurance Planner</button>
      </ScrollAndVoice>,
    );
  });
  const row = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Insurance Planner"));
  const scroller = document.querySelector("[data-app-scroll]");
  const writeScroll = (value) => {
    let host = Object.getPrototypeOf(scroller);
    let desc;
    while (host) {
      desc = Object.getOwnPropertyDescriptor(host, "scrollTop");
      if (desc?.set) break;
      host = Object.getPrototypeOf(host);
    }
    desc.set.call(scroller, value);
  };
  await act(async () => { row.focus(); });
  await act(async () => {
    row.dispatchEvent(new dom.window.PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 9, isPrimary: true }));
    writeScroll(400);
    row.dispatchEvent(new dom.window.PointerEvent("pointerup", { bubbles: true, button: 0, pointerId: 9, isPrimary: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(scroller.scrollTop, 400, "a release before the scroll notice keeps the page where the user left it");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a breakpoint reversal keeps focus on the same system", async () => {
  const dom = installDom();
  let width = 480;
  let releaseReads = 0;
  let capture = false;
  dom.window.SVGElement.prototype.getBoundingClientRect = () => {
    let measured = width;
    if (capture) {
      releaseReads += 1;
      if (releaseReads >= 3) measured = 480;
    }
    return { x: 0, y: 0, top: 0, left: 0, right: measured, bottom: 300, width: measured, height: 300, toJSON() { return this; } };
  };
  const observers = [];
  dom.window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe(target) {
      this.target = target;
      this.callback([{ target, contentRect: target.getBoundingClientRect() }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 300, width: 320, height: 300, toJSON() { return this; } };
    }
    if (this.getAttribute("aria-label") === "Voice assistant") {
      return { x: 250, y: 230, top: 230, left: 250, right: 304, bottom: 284, width: 54, height: 54, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key")) {
      return { x: 16, y: 40, top: 40, left: 16, right: 200, bottom: 80, width: 184, height: 40, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const rootElement = document.getElementById("root");
  const root = createRoot(rootElement);
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <BodySystemMap memberId="appa" onSystemClick={() => {}} />
      </ScrollAndVoice>,
    );
  });
  const svg = rootElement.querySelector("svg");
  const vision = [...svg.querySelectorAll("button")].find((button) => button.getAttribute("data-system-key") === "vision");
  await act(async () => { vision.focus(); });
  await act(async () => {
    vision.dispatchEvent(new dom.window.PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 11, isPrimary: true }));
    vision.dispatchEvent(new dom.window.PointerEvent("pointerup", { bubbles: true, button: 0, pointerId: 11, isPrimary: true }));
    width = 320;
    observers.forEach((observer) => observer.callback([{ target: observer.target, contentRect: observer.target.getBoundingClientRect() }]));
    capture = true;
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(document.activeElement?.getAttribute("data-system-key"), "vision", "the corrected layout returns focus to Vision");
  assert.ok(svg.contains(document.activeElement), "Vision is back on the diagram");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a resize between pointer release and its callback keeps the latest map width", async () => {
  const dom = installDom();
  let width = 480;
  const observers = [];
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: width, bottom: 300, width, height: 300, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe(target) {
      this.target = target;
      this.callback([{ target, contentRect: target.getBoundingClientRect() }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.closest("svg")) {
      return { x: 220, y: 40, top: 40, left: 220, right: 300, bottom: 64, width: 80, height: 24, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <BodySystemMap memberId="appa" onSystemClick={() => {}} />
      </ScrollAndVoice>,
    );
  });
  const svg = document.querySelector("svg");
  const vision = svg.querySelector('button[data-system-key="vision"]');
  const notify = () => observers.forEach((observer) => observer.callback([{ target: observer.target, contentRect: observer.target.getBoundingClientRect() }]));
  await act(async () => {
    vision.dispatchEvent(new dom.window.Event("pointerdown", { bubbles: true }));
    width = 320;
    notify();
    vision.dispatchEvent(new dom.window.Event("pointerup", { bubbles: true }));
    width = 480;
    notify();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.ok(svg.querySelector('button[data-system-key="vision"]'), "the later wide measurement stays on the map");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a resize between pointer release and its callback keeps the latest mic position", async () => {
  const dom = installDom();
  let scrollHeight = 140;
  const observers = [];
  dom.window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe(target) {
      this.target = target;
      this.callback([{ target, contentRect: target.getBoundingClientRect() }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: scrollHeight, width: 320, height: scrollHeight, toJSON() { return this; } };
    }
    if (this.getAttribute("aria-label") === "Voice assistant") {
      const top = this.getAttribute("data-voice-docked") === "true" ? scrollHeight : scrollHeight - 70;
      return { x: 250, y: top, top, left: 250, right: 304, bottom: top + 54, width: 54, height: 54, toJSON() { return this; } };
    }
    if (this.getAttribute("aria-label") === "Insurance Planner") {
      return { x: 180, y: 40, top: 40, left: 180, right: 310, bottom: 114, width: 130, height: 74, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="more" onVoice={() => {}}>
        <button type="button" aria-label="Insurance Planner">Insurance Planner</button>
      </ScrollAndVoice>,
    );
  });
  const row = document.querySelector('button[aria-label="Insurance Planner"]');
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const notify = () => observers.forEach((observer) => observer.callback([{ target: observer.target, contentRect: observer.target.getBoundingClientRect() }]));
  await act(async () => {
    row.dispatchEvent(new dom.window.Event("pointerdown", { bubbles: true }));
    row.focus();
    row.dispatchEvent(new dom.window.Event("pointerup", { bubbles: true }));
    scrollHeight = 400;
    notify();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(voice.getAttribute("data-voice-docked"), "false", "the later tall screen keeps the mic floating");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a resize during a press reveals the focused row when the pointer lifts", async () => {
  const dom = installDom();
  let scrollHeight = 300;
  const observers = [];
  dom.window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe(target) {
      this.target = target;
      this.callback([{ target, contentRect: target.getBoundingClientRect() }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: scrollHeight, width: 320, height: scrollHeight, toJSON() { return this; } };
    }
    if (this.getAttribute("aria-label") === "Voice assistant") {
      const top = scrollHeight - 70;
      return { x: 250, y: top, top, left: 250, right: 304, bottom: top + 54, width: 54, height: 54, toJSON() { return this; } };
    }
    if (this.getAttribute("aria-label") === "Medical Expenses") {
      const scroller = this.closest("[data-app-scroll]");
      const top = 180 - (scroller?.scrollTop || 0);
      return { x: 220, y: top, top, left: 220, right: 300, bottom: top + 40, width: 80, height: 40, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const rootElement = document.getElementById("root");
  const root = createRoot(rootElement);
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="more" onVoice={() => {}}>
        <button type="button" aria-label="Medical Expenses">Medical Expenses</button>
      </ScrollAndVoice>,
    );
  });
  const row = document.querySelector('button[aria-label="Medical Expenses"]');
  const scroller = document.querySelector("[data-app-scroll]");
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  await act(async () => {
    row.focus();
  });
  assert.equal(scroller.scrollTop, 0);
  assert.equal(overlaps(row.getBoundingClientRect(), voice.getBoundingClientRect()), false);
  await act(async () => {
    row.dispatchEvent(new dom.window.Event("pointerdown", { bubbles: true }));
  });
  scrollHeight = 200;
  await act(async () => {
    observers.forEach((observer) => observer.callback([{ target: observer.target, contentRect: observer.target.getBoundingClientRect() }]));
  });
  assert.equal(scroller.scrollTop, 0, "the focused row stays put while the pointer is down");
  assert.equal(overlaps(row.getBoundingClientRect(), voice.getBoundingClientRect()), true);
  await act(async () => {
    row.dispatchEvent(new dom.window.Event("pointerup", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.ok(scroller.scrollTop > 0, "lifting the pointer reveals the focused row");
  assert.equal(overlaps(row.getBoundingClientRect(), voice.getBoundingClientRect()), false);
  assert.equal(voice.getAttribute("data-voice-docked"), "false");

  await act(async () => {
    root.unmount();
  });
  dom.window.close();
});

test("a second finger in the page holds the map layout after the map finger lifts", async () => {
  const dom = installDom();
  let width = 480;
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: width, bottom: 300, width, height: 300, toJSON() { return this; },
  });
  const observers = [];
  dom.window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe(target) {
      this.target = target;
      this.callback([{ target, contentRect: target.getBoundingClientRect() }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 300, width: 320, height: 300, toJSON() { return this; } };
    }
    if (this.getAttribute("aria-label") === "Voice assistant") {
      return { x: 250, y: 230, top: 230, left: 250, right: 304, bottom: 284, width: 54, height: 54, toJSON() { return this; } };
    }
    if (this.getAttribute("aria-label") === "Elsewhere") {
      return { x: 20, y: 20, top: 20, left: 20, right: 120, bottom: 60, width: 100, height: 40, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") && this.closest("svg")) {
      return { x: 220, y: 40, top: 40, left: 220, right: 300, bottom: 64, width: 80, height: 24, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key")) {
      const scroller = this.closest("[data-app-scroll]");
      const top = 500 - (scroller?.scrollTop || 0);
      return { x: 220, y: top, top, left: 220, right: 300, bottom: top + 40, width: 80, height: 40, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const rootElement = document.getElementById("root");
  const opened = [];
  const root = createRoot(rootElement);
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />
        <button type="button" aria-label="Elsewhere">Elsewhere</button>
      </ScrollAndVoice>,
    );
  });
  const svg = rootElement.querySelector("svg");
  const vision = [...svg.querySelectorAll("button")].find((button) => button.getAttribute("data-system-key") === "vision");
  const elsewhere = document.querySelector('button[aria-label="Elsewhere"]');
  const scroller = document.querySelector("[data-app-scroll]");
  await act(async () => {
    vision.focus();
    vision.dispatchEvent(pointerEvent(dom, "pointerdown", 1));
    elsewhere.dispatchEvent(pointerEvent(dom, "pointerdown", 2));
  });
  const scrollBefore = scroller.scrollTop;
  width = 320;
  await act(async () => {
    observers.forEach((observer) => observer.callback([{ target: observer.target, contentRect: observer.target.getBoundingClientRect() }]));
  });
  await act(async () => {
    dom.window.dispatchEvent(pointerEvent(dom, "pointerup", 1));
  });
  assert.equal(svg.contains(vision), true, "the map stays wide while the other finger is down");
  assert.equal(document.activeElement, vision);
  assert.equal(scroller.scrollTop, scrollBefore);
  assert.deepEqual(opened, []);
  await act(async () => {
    dom.window.dispatchEvent(pointerEvent(dom, "pointerup", 2));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(document.activeElement?.getAttribute("data-system-key"), "vision");
  assert.equal(svg.contains(document.activeElement), false);
  assert.equal(document.querySelector("[role='dialog']"), null);

  await act(async () => {
    root.unmount();
  });
  dom.window.close();
});

test("Space across the map breakpoint opens the original system once", async () => {
  const dom = installDom();
  let width = 480;
  const observers = [];
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: width, bottom: 300, width, height: 300, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe(target) {
      this.target = target;
      this.callback([{ target, contentRect: target.getBoundingClientRect() }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />
      </ScrollAndVoice>,
    );
  });
  const svg = document.querySelector("svg");
  const vision = [...svg.querySelectorAll("button")].find((button) => button.getAttribute("data-system-key") === "vision");
  assert.ok(vision, "the wide map shows the Vision button");
  vision.focus();
  await act(async () => {
    vision.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: " ", bubbles: true }));
  });
  width = 320;
  await act(async () => {
    observers.forEach((observer) => observer.callback([{ target: observer.target, contentRect: observer.target.getBoundingClientRect() }]));
  });
  assert.equal(svg.contains(vision), true, "Space keeps the original Vision button mounted across the breakpoint");
  await act(async () => {
    vision.dispatchEvent(new dom.window.KeyboardEvent("keyup", { key: " ", bubbles: true }));
    vision.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, detail: 0 }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.deepEqual(opened, ["vision"], "releasing Space opens the original system once");
  assert.equal(svg.contains(vision), false, "the breakpoint applies after Space opens Vision");
  const listVision = [...document.querySelectorAll("button")].find((button) => button.getAttribute("data-system-key") === "vision" && !button.closest("svg"));
  assert.ok(listVision, "the compact list shows Vision after Space is released");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a pointer release while Space is held keeps the original system button", async () => {
  const dom = installDom();
  let width = 480;
  const observers = [];
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: width, bottom: 300, width, height: 300, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe(target) {
      this.target = target;
      this.callback([{ target, contentRect: target.getBoundingClientRect() }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />
      </ScrollAndVoice>,
    );
  });
  const svg = document.querySelector("svg");
  const scroller = document.querySelector("[data-app-scroll]");
  const vision = [...svg.querySelectorAll("button")].find((button) => button.getAttribute("data-system-key") === "vision");
  assert.ok(vision, "the wide map shows the Vision button");
  vision.focus();
  await act(async () => {
    vision.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: " ", bubbles: true }));
    scroller.dispatchEvent(pointerEvent(dom, "pointerdown", 4));
  });
  width = 320;
  await act(async () => {
    observers.forEach((observer) => observer.callback([{ target: observer.target, contentRect: observer.target.getBoundingClientRect() }]));
  });
  assert.equal(svg.contains(vision), true, "the wide Vision button stays mounted while Space and the pointer are held");
  await act(async () => {
    dom.window.dispatchEvent(pointerEvent(dom, "pointerup", 4));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(svg.contains(vision), true, "releasing the pointer while Space is held keeps the original Vision button");
  assert.equal(document.activeElement, vision);
  assert.deepEqual(opened, []);
  await act(async () => {
    vision.dispatchEvent(new dom.window.KeyboardEvent("keyup", { key: " ", bubbles: true }));
    vision.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, detail: 0 }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.deepEqual(opened, ["vision"], "releasing Space after the pointer opens the original system once");
  assert.equal(svg.contains(vision), false, "the breakpoint applies after Space opens Vision");
  const listVision = [...document.querySelectorAll("button")].find((button) => button.getAttribute("data-system-key") === "vision" && !button.closest("svg"));
  assert.ok(listVision, "the compact list shows Vision after both inputs settle");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a queued resize stays pinned until Space is released after the pointer", async () => {
  const dom = installDom();
  let width = 480;
  const observers = [];
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: width, bottom: 300, width, height: 300, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe(target) {
      this.target = target;
      this.callback([{ target, contentRect: target.getBoundingClientRect() }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />
      </ScrollAndVoice>,
    );
  });
  const svg = document.querySelector("svg");
  const scroller = document.querySelector("[data-app-scroll]");
  const vision = svg.querySelector('button[data-system-key="vision"]');
  assert.ok(vision, "the wide map shows the Vision button");
  vision.focus();
  const notify = () => {
    observers.forEach((observer) => observer.callback([{ target: observer.target, contentRect: observer.target.getBoundingClientRect() }]));
  };
  width = 320;
  await act(async () => {
    notify();
    vision.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: " ", bubbles: true }));
    scroller.dispatchEvent(pointerEvent(dom, "pointerdown", 4));
  });
  assert.equal(svg.contains(vision), true, "the queued resize stays on the wide Vision button once the pointer is down");
  await act(async () => {
    dom.window.dispatchEvent(pointerEvent(dom, "pointerup", 4));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(svg.contains(vision), true, "releasing the pointer while Space is held keeps the pinned Vision button");
  assert.deepEqual(opened, []);
  await act(async () => {
    vision.dispatchEvent(new dom.window.KeyboardEvent("keyup", { key: " ", bubbles: true }));
    vision.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, detail: 0 }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.deepEqual(opened, ["vision"], "releasing Space opens the original system once");
  assert.equal(svg.contains(vision), false, "the compact breakpoint applies once Space and the pointer are both released");
  const listVision = [...document.querySelectorAll("button")].find((button) => button.getAttribute("data-system-key") === "vision" && !button.closest("svg"));
  assert.ok(listVision, "the compact list shows Vision after the pin clears");
  width = 480;
  await act(async () => { notify(); });
  const wideVision = document.querySelector("svg")?.querySelector('button[data-system-key="vision"]');
  assert.ok(wideVision, "a later resize clears the pin and shows the wide Vision button");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a keyboard-only Space press keeps the original button across a queued resize", async () => {
  const dom = installDom();
  let width = 480;
  const observers = [];
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: width, bottom: 300, width, height: 300, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe(target) {
      this.target = target;
      this.callback([{ target, contentRect: target.getBoundingClientRect() }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />
      </ScrollAndVoice>,
    );
  });
  const svg = document.querySelector("svg");
  const vision = svg.querySelector('button[data-system-key="vision"]');
  assert.ok(vision, "the wide map shows the Vision button");
  vision.focus();
  width = 320;
  await act(async () => {
    observers.forEach((observer) => observer.callback([{ target: observer.target, contentRect: observer.target.getBoundingClientRect() }]));
    vision.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: " ", bubbles: true }));
  });
  assert.equal(svg.contains(vision), true, "Space keeps the original Vision button mounted when the resize was already queued");
  assert.equal(document.activeElement, vision);
  assert.deepEqual(opened, []);
  await act(async () => {
    vision.dispatchEvent(new dom.window.KeyboardEvent("keyup", { key: " ", bubbles: true }));
    vision.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, detail: 0 }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.deepEqual(opened, ["vision"], "releasing Space opens the original system once");
  assert.equal(svg.contains(vision), false, "the compact list applies after Space activation completes");
  const listVision = [...document.querySelectorAll("button")].find((button) => button.getAttribute("data-system-key") === "vision" && !button.closest("svg"));
  assert.ok(listVision, "the compact list shows Vision after the keyboard activation");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("Space during an uncommitted resize keeps the mounted system button", async () => {
  const dom = installDom();
  let width = 480;
  const observers = [];
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: width, bottom: 300, width, height: 300, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe(target) {
      this.target = target;
      this.callback([{ target, contentRect: target.getBoundingClientRect() }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />
      </ScrollAndVoice>,
    );
  });
  const svg = document.querySelector("svg");
  const vision = svg.querySelector('button[data-system-key="vision"]');
  assert.ok(vision, "the wide map shows the Vision button");
  vision.focus();
  let pressedDuringRender = false;
  const stopObserving = observeMapRender(() => {
    if (pressedDuringRender || !vision.isConnected) return;
    pressedDuringRender = true;
    vision.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: " ", bubbles: true }));
  });
  width = 320;
  try {
    await act(async () => {
      observers.forEach((observer) => observer.callback([{ target: observer.target, contentRect: observer.target.getBoundingClientRect() }]));
    });
  } finally {
    stopObserving();
  }
  assert.equal(pressedDuringRender, true, "Space is pressed while the resize render is still uncommitted");
  assert.equal(vision.isConnected, true, "the original Vision button stays mounted through the uncommitted resize");
  assert.equal(document.activeElement, vision);
  assert.deepEqual(opened, []);
  await act(async () => {
    vision.dispatchEvent(new dom.window.KeyboardEvent("keyup", { key: " ", bubbles: true }));
    vision.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, detail: 0 }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.deepEqual(opened, ["vision"], "releasing Space opens the original system once");
  assert.equal(vision.isConnected, false, "the compact list applies after Space activation completes");
  const listVision = [...document.querySelectorAll("button")].find((button) => button.getAttribute("data-system-key") === "vision" && !button.closest("svg"));
  assert.ok(listVision, "the compact list shows Vision after the uncommitted resize settles");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a settled Space press leaves the next breakpoint free to reveal the replacement button", async () => {
  const dom = installDom();
  let width = 480;
  const observers = [];
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: width, bottom: 300, width, height: 300, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe(target) {
      this.target = target;
      this.callback([{ target, contentRect: target.getBoundingClientRect() }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 200, width: 320, height: 200, toJSON() { return this; } };
    }
    if (this.getAttribute("aria-label") === "Voice assistant") {
      return { x: 250, y: 10, top: 10, left: 250, right: 304, bottom: 64, width: 54, height: 54, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") && !this.closest("svg")) {
      const scroller = this.closest("[data-app-scroll]");
      const top = 420 - (scroller?.scrollTop || 0);
      return { x: 20, y: top, top, left: 20, right: 200, bottom: top + 40, width: 180, height: 40, toJSON() { return this; } };
    }
    return { x: 16, y: 16, top: 16, left: 16, right: 120, bottom: 48, width: 104, height: 32, toJSON() { return this; } };
  };
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <BodySystemMap memberId="appa" onSystemClick={() => {}} />
      </ScrollAndVoice>,
    );
  });
  const svg = document.querySelector("svg");
  const scroller = document.querySelector("[data-app-scroll]");
  const vision = svg.querySelector('button[data-system-key="vision"]');
  assert.ok(vision, "the wide map shows the Vision button");
  const notify = () => {
    observers.forEach((observer) => observer.callback([{ target: observer.target, contentRect: observer.target.getBoundingClientRect() }]));
  };
  await act(async () => {
    vision.focus();
    vision.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: " ", bubbles: true }));
    scroller.dispatchEvent(pointerEvent(dom, "pointerdown", 4));
    scroller.scrollTop = 48;
  });
  assert.equal(scroller.scrollTop, 48, "the pointer scrolls while Space is held");
  await act(async () => {
    dom.window.dispatchEvent(pointerEvent(dom, "pointerup", 4));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  scroller.scrollTop = 0;
  await act(async () => {
    vision.dispatchEvent(new dom.window.KeyboardEvent("keyup", { key: " ", bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(svg.contains(vision), true, "releasing Space without a breakpoint keeps the wide Vision button");
  assert.equal(scroller.scrollTop, 0, "the settled Space press leaves the page where it is");
  width = 320;
  await act(async () => { notify(); });
  const listVision = [...document.querySelectorAll("button")].find((button) => button.getAttribute("data-system-key") === "vision" && !button.closest("svg"));
  assert.ok(listVision, "the later breakpoint shows Vision in the compact list");
  assert.equal(document.activeElement, listVision, "the later breakpoint moves the keyboard to the replacement Vision button");
  assert.ok(scroller.scrollTop > 0, "the later breakpoint reveals the replacement Vision button");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a queued breakpoint keeps the offset when the page moves after pointerup", async () => {
  const dom = installDom();
  let width = 480;
  const observers = [];
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: width, bottom: 300, width, height: 300, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe(target) {
      this.target = target;
      this.callback([{ target, contentRect: target.getBoundingClientRect() }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 200, width: 320, height: 200, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") && !this.closest("svg")) {
      const scroller = this.closest("[data-app-scroll]");
      const top = 420 - (scroller?.scrollTop || 0);
      return { x: 20, y: top, top, left: 20, right: 200, bottom: top + 40, width: 180, height: 40, toJSON() { return this; } };
    }
    return { x: 16, y: 16, top: 16, left: 16, right: 120, bottom: 48, width: 104, height: 32, toJSON() { return this; } };
  };
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <BodySystemMap memberId="appa" onSystemClick={() => {}} />
      </ScrollAndVoice>,
    );
  });
  const svg = document.querySelector("svg");
  const scroller = document.querySelector("[data-app-scroll]");
  const vision = svg.querySelector('button[data-system-key="vision"]');
  const notify = () => {
    observers.forEach((observer) => observer.callback([{ target: observer.target, contentRect: observer.target.getBoundingClientRect() }]));
  };
  await act(async () => { vision.focus(); });
  scroller.scrollTop = 0;
  await act(async () => {
    scroller.dispatchEvent(pointerEvent(dom, "pointerdown", 6));
    width = 320;
    notify();
  });
  assert.equal(svg.contains(vision), true, "the queued breakpoint keeps the wide Vision button while the pointer is down");
  await act(async () => {
    dom.window.dispatchEvent(pointerEvent(dom, "pointerup", 6));
    scroller.scrollTop = 80;
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  const listVision = [...document.querySelectorAll("button")].find((button) => button.getAttribute("data-system-key") === "vision" && !button.closest("svg"));
  assert.ok(listVision, "the queued breakpoint shows Vision in the compact list");
  assert.equal(document.activeElement, listVision, "the queued breakpoint moves the keyboard to the replacement Vision button");
  assert.equal(scroller.scrollTop, 80, "the queued breakpoint keeps the offset from after pointerup");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("Space held at pointerup keeps a later offset when the breakpoint settles", async () => {
  const dom = installDom();
  let width = 480;
  const observers = [];
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: width, bottom: 300, width, height: 300, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe(target) {
      this.target = target;
      this.callback([{ target, contentRect: target.getBoundingClientRect() }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 200, width: 320, height: 200, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") && !this.closest("svg")) {
      const scroller = this.closest("[data-app-scroll]");
      const top = 420 - (scroller?.scrollTop || 0);
      return { x: 20, y: top, top, left: 20, right: 200, bottom: top + 40, width: 180, height: 40, toJSON() { return this; } };
    }
    return { x: 16, y: 16, top: 16, left: 16, right: 120, bottom: 48, width: 104, height: 32, toJSON() { return this; } };
  };
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <BodySystemMap memberId="appa" onSystemClick={() => {}} />
      </ScrollAndVoice>,
    );
  });
  const svg = document.querySelector("svg");
  const scroller = document.querySelector("[data-app-scroll]");
  const vision = svg.querySelector('button[data-system-key="vision"]');
  const notify = () => {
    observers.forEach((observer) => observer.callback([{ target: observer.target, contentRect: observer.target.getBoundingClientRect() }]));
  };
  await act(async () => {
    vision.focus();
    vision.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: " ", bubbles: true }));
    scroller.dispatchEvent(pointerEvent(dom, "pointerdown", 8));
    width = 320;
    notify();
  });
  assert.equal(svg.contains(vision), true, "Space and the pointer keep the wide Vision button mounted");
  await act(async () => {
    dom.window.dispatchEvent(pointerEvent(dom, "pointerup", 8));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(svg.contains(vision), true, "Space keeps the wide Vision button after the pointer lifts");
  scroller.scrollTop = 80;
  await act(async () => {
    vision.dispatchEvent(new dom.window.KeyboardEvent("keyup", { key: " ", bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  const listVision = [...document.querySelectorAll("button")].find((button) => button.getAttribute("data-system-key") === "vision" && !button.closest("svg"));
  assert.ok(listVision, "releasing Space shows Vision in the compact list");
  assert.equal(document.activeElement, listVision, "releasing Space moves the keyboard to the replacement Vision button");
  assert.equal(scroller.scrollTop, 80, "releasing Space keeps the offset from after pointerup");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a keyboard-only Space press reveals the replacement button after a scrolled pointer release", async () => {
  const dom = installDom();
  let width = 480;
  const observers = [];
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: width, bottom: 300, width, height: 300, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe(target) {
      this.target = target;
      this.callback([{ target, contentRect: target.getBoundingClientRect() }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 200, width: 320, height: 200, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") && !this.closest("svg")) {
      const scroller = this.closest("[data-app-scroll]");
      const top = 420 - (scroller?.scrollTop || 0);
      return { x: 20, y: top, top, left: 20, right: 200, bottom: top + 40, width: 180, height: 40, toJSON() { return this; } };
    }
    return { x: 16, y: 16, top: 16, left: 16, right: 120, bottom: 48, width: 104, height: 32, toJSON() { return this; } };
  };
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <BodySystemMap memberId="appa" onSystemClick={() => {}} />
      </ScrollAndVoice>,
    );
  });
  const svg = document.querySelector("svg");
  const scroller = document.querySelector("[data-app-scroll]");
  const vision = svg.querySelector('button[data-system-key="vision"]');
  const notify = () => {
    observers.forEach((observer) => observer.callback([{ target: observer.target, contentRect: observer.target.getBoundingClientRect() }]));
  };
  await act(async () => { vision.focus(); });
  scroller.scrollTop = 0;
  await act(async () => {
    scroller.dispatchEvent(pointerEvent(dom, "pointerdown", 9));
    scroller.scrollTop = 80;
  });
  await act(async () => {
    dom.window.dispatchEvent(pointerEvent(dom, "pointerup", 9));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(svg.contains(vision), true, "the scrolled pointer release keeps the wide Vision button");
  assert.equal(scroller.scrollTop, 80, "the scrolled pointer release leaves the page at that offset");
  await act(async () => {
    vision.focus();
    vision.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: " ", bubbles: true }));
    width = 320;
    notify();
  });
  assert.equal(svg.contains(vision), true, "Space keeps the wide Vision button while the breakpoint is queued");
  await act(async () => {
    vision.dispatchEvent(new dom.window.KeyboardEvent("keyup", { key: " ", bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  const listVision = [...document.querySelectorAll("button")].find((button) => button.getAttribute("data-system-key") === "vision" && !button.closest("svg"));
  assert.ok(listVision, "releasing Space shows Vision in the compact list");
  assert.equal(document.activeElement, listVision, "releasing Space moves the keyboard to the replacement Vision button");
  assert.ok(scroller.scrollTop > 80, "releasing Space reveals the replacement Vision button");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a swipe whose finger lifts before scrollend lets a later Space release reveal the replacement", async () => {
  const dom = installDom();
  let width = 480;
  const observers = [];
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: width, bottom: 300, width, height: 300, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe(target) {
      this.target = target;
      this.callback([{ target, contentRect: target.getBoundingClientRect() }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 200, width: 320, height: 200, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") && !this.closest("svg")) {
      const scroller = this.closest("[data-app-scroll]");
      const top = 420 - (scroller?.scrollTop || 0);
      return { x: 20, y: top, top, left: 20, right: 200, bottom: top + 40, width: 180, height: 40, toJSON() { return this; } };
    }
    return { x: 16, y: 16, top: 16, left: 16, right: 120, bottom: 48, width: 104, height: 32, toJSON() { return this; } };
  };
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  const click = (el) => el.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  try {
    await act(async () => { root.render(<App />); });
    const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
    await act(async () => { click(start); });
    const appa = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Appa"));
    await act(async () => { click(appa); });
    const scroller = document.querySelector("[data-app-scroll]");
    const vision = document.querySelector('svg button[data-system-key="vision"]');
    assert.ok(vision, "the wide map shows the Vision button");
    const svg = vision.closest("svg");
    const notify = () => {
      observers.forEach((observer) => observer.callback([{ target: observer.target, contentRect: observer.target.getBoundingClientRect() }]));
    };
    await act(async () => { vision.focus(); });
    scroller.scrollTop = 0;
    const dispatchEvent = dom.window.EventTarget.prototype.dispatchEvent;
    let allowScrollEnd = false;
    dom.window.EventTarget.prototype.dispatchEvent = function dispatch(event) {
      if (!allowScrollEnd && event && event.type === "scrollend") return true;
      return dispatchEvent.call(this, event);
    };
    await act(async () => {
      scroller.dispatchEvent(pointerEvent(dom, "pointerdown", 9));
      scroller.dispatchEvent(touch("touchstart", [{ identifier: 9 }]));
      scroller.scrollTop = 80;
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      scroller.dispatchEvent(touch("touchend", [], [{ identifier: 9 }]));
      dom.window.dispatchEvent(pointerEvent(dom, "pointerup", 9));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    assert.equal(scroller.scrollTop, 80, "the finger lifts while the swipe is still settling");
    allowScrollEnd = true;
    await act(async () => {
      scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    assert.equal(scroller.scrollTop, 80, "momentum settling leaves the swipe offset");
    assert.equal(svg.contains(vision), true, "the wide Vision button stays mounted after the swipe");
    await act(async () => {
      vision.focus();
      vision.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: " ", bubbles: true }));
      width = 320;
      notify();
    });
    assert.equal(svg.contains(vision), true, "Space keeps the wide Vision button while the breakpoint is queued");
    await act(async () => {
      vision.dispatchEvent(new dom.window.KeyboardEvent("keyup", { key: " ", bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const listVision = [...document.querySelectorAll("button")].find((button) => button.getAttribute("data-system-key") === "vision" && !button.closest("svg"));
    assert.ok(listVision, "releasing Space shows Vision in the compact list");
    assert.equal(document.activeElement, listVision, "releasing Space moves the keyboard to the replacement Vision button");
    assert.ok(scroller.scrollTop > 80, "releasing Space reveals the replacement Vision button");
    await act(async () => { root.unmount(); });
  } finally {
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    delete dom.window.SVGElement.prototype.getBoundingClientRect;
    dom.window.close();
  }
});

test("a cancelled touch retired after scrollend lets a later Space release reveal the replacement", async () => {
  const dom = installDom();
  let width = 480;
  const observers = [];
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: width, bottom: 300, width, height: 300, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe(target) {
      this.target = target;
      this.callback([{ target, contentRect: target.getBoundingClientRect() }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 200, width: 320, height: 200, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") && !this.closest("svg")) {
      const scroller = this.closest("[data-app-scroll]");
      const top = 420 - (scroller?.scrollTop || 0);
      return { x: 20, y: top, top, left: 20, right: 200, bottom: top + 40, width: 180, height: 40, toJSON() { return this; } };
    }
    return { x: 16, y: 16, top: 16, left: 16, right: 120, bottom: 48, width: 104, height: 32, toJSON() { return this; } };
  };
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  const click = (el) => el.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  try {
    await act(async () => { root.render(<App />); });
    const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
    await act(async () => { click(start); });
    const appa = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Appa"));
    await act(async () => { click(appa); });
    const scroller = document.querySelector("[data-app-scroll]");
    const vision = document.querySelector('svg button[data-system-key="vision"]');
    assert.ok(vision, "the wide map shows the Vision button");
    const svg = vision.closest("svg");
    const notify = () => {
      observers.forEach((observer) => observer.callback([{ target: observer.target, contentRect: observer.target.getBoundingClientRect() }]));
    };
    await act(async () => { vision.focus(); });
    scroller.scrollTop = 0;
    const dispatchEvent = dom.window.EventTarget.prototype.dispatchEvent;
    let allowScrollEnd = false;
    dom.window.EventTarget.prototype.dispatchEvent = function dispatch(event) {
      if (!allowScrollEnd && event && event.type === "scrollend") return true;
      return dispatchEvent.call(this, event);
    };
    await act(async () => {
      scroller.dispatchEvent(pointerEvent(dom, "pointerdown", 9));
      scroller.dispatchEvent(touch("touchstart", [{ identifier: 9 }]));
      scroller.scrollTop = 80;
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      scroller.dispatchEvent(touch("touchcancel", [], [{ identifier: 9 }]));
      dom.window.dispatchEvent(pointerEvent(dom, "pointerup", 9));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    assert.equal(scroller.scrollTop, 80, "the cancelled touch leaves the swipe offset in place");
    allowScrollEnd = true;
    await act(async () => {
      scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 850));
    });
    assert.equal(scroller.scrollTop, 80, "the contact fallback leaves the swipe offset");
    assert.equal(svg.contains(vision), true, "the wide Vision button stays mounted after the cancelled touch");
    await act(async () => {
      vision.focus();
      vision.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: " ", bubbles: true }));
      width = 320;
      notify();
    });
    assert.equal(svg.contains(vision), true, "Space keeps the wide Vision button while the breakpoint is queued");
    await act(async () => {
      vision.dispatchEvent(new dom.window.KeyboardEvent("keyup", { key: " ", bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const listVision = [...document.querySelectorAll("button")].find((button) => button.getAttribute("data-system-key") === "vision" && !button.closest("svg"));
    assert.ok(listVision, "releasing Space shows Vision in the compact list");
    assert.equal(document.activeElement, listVision, "releasing Space moves the keyboard to the replacement Vision button");
    assert.ok(scroller.scrollTop > 80, "releasing Space reveals the replacement Vision button");
    await act(async () => { root.unmount(); });
  } finally {
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    delete dom.window.SVGElement.prototype.getBoundingClientRect;
    dom.window.close();
  }
});

test("Space held across a cancelled-touch fallback after scrollend reveals the replacement", async () => {
  const dom = installDom();
  let width = 480;
  const observers = [];
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: width, bottom: 300, width, height: 300, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe(target) {
      this.target = target;
      this.callback([{ target, contentRect: target.getBoundingClientRect() }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 200, width: 320, height: 200, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") && !this.closest("svg")) {
      const scroller = this.closest("[data-app-scroll]");
      const top = 420 - (scroller?.scrollTop || 0);
      return { x: 20, y: top, top, left: 20, right: 200, bottom: top + 40, width: 180, height: 40, toJSON() { return this; } };
    }
    return { x: 16, y: 16, top: 16, left: 16, right: 120, bottom: 48, width: 104, height: 32, toJSON() { return this; } };
  };
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  const click = (el) => el.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  try {
    await act(async () => { root.render(<App />); });
    const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
    await act(async () => { click(start); });
    const appa = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Appa"));
    await act(async () => { click(appa); });
    const scroller = document.querySelector("[data-app-scroll]");
    const vision = document.querySelector('svg button[data-system-key="vision"]');
    assert.ok(vision, "the wide map shows the Vision button");
    const svg = vision.closest("svg");
    const notify = () => {
      observers.forEach((observer) => observer.callback([{ target: observer.target, contentRect: observer.target.getBoundingClientRect() }]));
    };
    await act(async () => { vision.focus(); });
    scroller.scrollTop = 0;
    const dispatchEvent = dom.window.EventTarget.prototype.dispatchEvent;
    let allowScrollEnd = false;
    dom.window.EventTarget.prototype.dispatchEvent = function dispatch(event) {
      if (!allowScrollEnd && event && event.type === "scrollend") return true;
      return dispatchEvent.call(this, event);
    };
    await act(async () => {
      scroller.dispatchEvent(pointerEvent(dom, "pointerdown", 9));
      scroller.dispatchEvent(touch("touchstart", [{ identifier: 9 }]));
      scroller.scrollTop = 80;
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      scroller.dispatchEvent(touch("touchcancel", [], [{ identifier: 9 }]));
      dom.window.dispatchEvent(pointerEvent(dom, "pointerup", 9));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    allowScrollEnd = true;
    await act(async () => {
      scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
      vision.focus();
      vision.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: " ", bubbles: true }));
      width = 320;
      notify();
      await new Promise((resolve) => setTimeout(resolve, 850));
    });
    assert.equal(svg.contains(vision), true, "Space keeps the wide Vision button while the cancelled touch retires");
    await act(async () => {
      vision.dispatchEvent(new dom.window.KeyboardEvent("keyup", { key: " ", bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const listVision = [...document.querySelectorAll("button")].find((button) => button.getAttribute("data-system-key") === "vision" && !button.closest("svg"));
    assert.ok(listVision, "releasing Space shows Vision in the compact list");
    assert.equal(document.activeElement, listVision, "releasing Space moves the keyboard to the replacement Vision button");
    assert.ok(scroller.scrollTop > 80, "releasing Space reveals the replacement Vision button");
    await act(async () => { root.unmount(); });
  } finally {
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    delete dom.window.SVGElement.prototype.getBoundingClientRect;
    dom.window.close();
  }
});

test("a Space release after scrollend and before the cancelled-contact fallback reveals the replacement", async () => {
  const dom = installDom();
  let width = 480;
  const observers = [];
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: width, bottom: 300, width, height: 300, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe(target) {
      this.target = target;
      this.callback([{ target, contentRect: target.getBoundingClientRect() }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 200, width: 320, height: 200, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") && !this.closest("svg")) {
      const scroller = this.closest("[data-app-scroll]");
      const top = 420 - (scroller?.scrollTop || 0);
      return { x: 20, y: top, top, left: 20, right: 200, bottom: top + 40, width: 180, height: 40, toJSON() { return this; } };
    }
    return { x: 16, y: 16, top: 16, left: 16, right: 120, bottom: 48, width: 104, height: 32, toJSON() { return this; } };
  };
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  const click = (el) => el.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  try {
    await act(async () => { root.render(<App />); });
    const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
    await act(async () => { click(start); });
    const appa = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Appa"));
    await act(async () => { click(appa); });
    const scroller = document.querySelector("[data-app-scroll]");
    const vision = document.querySelector('svg button[data-system-key="vision"]');
    assert.ok(vision, "the wide map shows the Vision button");
    const notify = () => {
      observers.forEach((observer) => observer.callback([{ target: observer.target, contentRect: observer.target.getBoundingClientRect() }]));
    };
    await act(async () => { vision.focus(); });
    scroller.scrollTop = 0;
    const dispatchEvent = dom.window.EventTarget.prototype.dispatchEvent;
    let allowScrollEnd = false;
    dom.window.EventTarget.prototype.dispatchEvent = function dispatch(event) {
      if (!allowScrollEnd && event && event.type === "scrollend") return true;
      return dispatchEvent.call(this, event);
    };
    await act(async () => {
      scroller.dispatchEvent(pointerEvent(dom, "pointerdown", 9));
      scroller.dispatchEvent(touch("touchstart", [{ identifier: 9 }]));
      scroller.scrollTop = 80;
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      scroller.dispatchEvent(touch("touchcancel", [], [{ identifier: 9 }]));
      dom.window.dispatchEvent(pointerEvent(dom, "pointerup", 9));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    allowScrollEnd = true;
    await act(async () => {
      scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
      vision.focus();
      vision.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: " ", bubbles: true }));
      width = 320;
      notify();
      vision.dispatchEvent(new dom.window.KeyboardEvent("keyup", { key: " ", bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const listVision = [...document.querySelectorAll("button")].find((button) => button.getAttribute("data-system-key") === "vision" && !button.closest("svg"));
    assert.ok(listVision, "releasing Space shows Vision in the compact list");
    assert.equal(document.activeElement, listVision, "releasing Space moves the keyboard to the replacement Vision button");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 850));
    });
    assert.ok(scroller.scrollTop > 80, "the cancelled-contact fallback reveals the replacement Vision button");
    await act(async () => { root.unmount(); });
  } finally {
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    delete dom.window.SVGElement.prototype.getBoundingClientRect;
    dom.window.close();
  }
});

test("a pointer cancel that settles during its takeover lets a later Space hold reveal the replacement", async () => {
  const dom = installDom();
  let width = 480;
  const observers = [];
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: width, bottom: 300, width, height: 300, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe(target) {
      this.target = target;
      this.callback([{ target, contentRect: target.getBoundingClientRect() }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 200, width: 320, height: 200, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") && !this.closest("svg")) {
      const scroller = this.closest("[data-app-scroll]");
      const top = 420 - (scroller?.scrollTop || 0);
      return { x: 20, y: top, top, left: 20, right: 200, bottom: top + 40, width: 180, height: 40, toJSON() { return this; } };
    }
    return { x: 16, y: 16, top: 16, left: 16, right: 120, bottom: 48, width: 104, height: 32, toJSON() { return this; } };
  };
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  const click = (el) => el.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  try {
    await act(async () => { root.render(<App />); });
    const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
    await act(async () => { click(start); });
    const appa = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Appa"));
    await act(async () => { click(appa); });
    const scroller = document.querySelector("[data-app-scroll]");
    const vision = document.querySelector('svg button[data-system-key="vision"]');
    assert.ok(vision, "the wide map shows the Vision button");
    const svg = vision.closest("svg");
    const notify = () => {
      observers.forEach((observer) => observer.callback([{ target: observer.target, contentRect: observer.target.getBoundingClientRect() }]));
    };
    await act(async () => { vision.focus(); });
    scroller.scrollTop = 0;
    const dispatchEvent = dom.window.EventTarget.prototype.dispatchEvent;
    let allowScrollEnd = false;
    dom.window.EventTarget.prototype.dispatchEvent = function dispatch(event) {
      if (!allowScrollEnd && event && event.type === "scrollend") return true;
      return dispatchEvent.call(this, event);
    };
    await act(async () => {
      scroller.dispatchEvent(pointerEvent(dom, "pointerdown", 9));
      scroller.dispatchEvent(touch("touchstart", [{ identifier: 9 }]));
      scroller.scrollTop = 80;
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      scroller.dispatchEvent(pointerEvent(dom, "pointercancel", 9));
      scroller.dispatchEvent(touch("touchcancel", [], [{ identifier: 9 }]));
      allowScrollEnd = true;
      scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
      vision.focus();
      vision.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: " ", bubbles: true }));
      width = 320;
      notify();
      await new Promise((resolve) => setTimeout(resolve, 850));
    });
    assert.equal(svg.contains(vision), true, "Space keeps the wide Vision button while the cancelled swipe settles");
    await act(async () => {
      vision.dispatchEvent(new dom.window.KeyboardEvent("keyup", { key: " ", bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const listVision = [...document.querySelectorAll("button")].find((button) => button.getAttribute("data-system-key") === "vision" && !button.closest("svg"));
    assert.ok(listVision, "releasing Space shows Vision in the compact list");
    assert.equal(document.activeElement, listVision, "releasing Space moves the keyboard to the replacement Vision button");
    assert.ok(scroller.scrollTop > 80, "releasing Space reveals the replacement Vision button");
    await act(async () => { root.unmount(); });
  } finally {
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    delete dom.window.SVGElement.prototype.getBoundingClientRect;
    dom.window.close();
  }
});

test("Space held through the scroll fallback reveals the replacement when scrollend is unavailable", async () => {
  const dom = installDom();
  delete dom.window.onscrollend;
  let width = 480;
  const observers = [];
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: width, bottom: 300, width, height: 300, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe(target) {
      this.target = target;
      this.callback([{ target, contentRect: target.getBoundingClientRect() }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 200, width: 320, height: 200, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") && !this.closest("svg")) {
      const scroller = this.closest("[data-app-scroll]");
      const top = 420 - (scroller?.scrollTop || 0);
      return { x: 20, y: top, top, left: 20, right: 200, bottom: top + 40, width: 180, height: 40, toJSON() { return this; } };
    }
    return { x: 16, y: 16, top: 16, left: 16, right: 120, bottom: 48, width: 104, height: 32, toJSON() { return this; } };
  };
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  const click = (el) => el.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  try {
    await act(async () => { root.render(<App />); });
    const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
    await act(async () => { click(start); });
    const appa = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Appa"));
    await act(async () => { click(appa); });
    const scroller = document.querySelector("[data-app-scroll]");
    const vision = document.querySelector('svg button[data-system-key="vision"]');
    assert.ok(vision, "the wide map shows the Vision button");
    const svg = vision.closest("svg");
    const notify = () => {
      observers.forEach((observer) => observer.callback([{ target: observer.target, contentRect: observer.target.getBoundingClientRect() }]));
    };
    await act(async () => { vision.focus(); });
    scroller.scrollTop = 0;
    const dispatchEvent = dom.window.EventTarget.prototype.dispatchEvent;
    dom.window.EventTarget.prototype.dispatchEvent = function dispatch(event) {
      if (event && event.type === "scrollend") return true;
      return dispatchEvent.call(this, event);
    };
    await act(async () => {
      scroller.dispatchEvent(pointerEvent(dom, "pointerdown", 9));
      scroller.dispatchEvent(touch("touchstart", [{ identifier: 9 }]));
      scroller.scrollTop = 80;
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      scroller.dispatchEvent(pointerEvent(dom, "pointercancel", 9));
      scroller.dispatchEvent(touch("touchcancel", [], [{ identifier: 9 }]));
      vision.focus();
      vision.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: " ", bubbles: true }));
      width = 320;
      notify();
      await new Promise((resolve) => setTimeout(resolve, 200));
    });
    dom.window.EventTarget.prototype.dispatchEvent = dispatchEvent;
    assert.equal(svg.contains(vision), true, "Space keeps the wide Vision button while the scroll fallback finishes");
    assert.equal(scroller.scrollTop, 80, "the scroll fallback leaves the swipe offset");
    await act(async () => {
      vision.dispatchEvent(new dom.window.KeyboardEvent("keyup", { key: " ", bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const listVision = [...document.querySelectorAll("button")].find((button) => button.getAttribute("data-system-key") === "vision" && !button.closest("svg"));
    assert.ok(listVision, "releasing Space shows Vision in the compact list");
    assert.equal(document.activeElement, listVision, "releasing Space moves the keyboard to the replacement Vision button");
    assert.ok(scroller.scrollTop > 80, "releasing Space reveals the replacement Vision button");
    await act(async () => { root.unmount(); });
  } finally {
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    delete dom.window.SVGElement.prototype.getBoundingClientRect;
    dom.window.close();
  }
});

test("Space pressed before scrollend reveals the replacement after the cancelled-contact fallback", async () => {
  const dom = installDom();
  let width = 480;
  const observers = [];
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: width, bottom: 300, width, height: 300, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe(target) {
      this.target = target;
      this.callback([{ target, contentRect: target.getBoundingClientRect() }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 200, width: 320, height: 200, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") && !this.closest("svg")) {
      const scroller = this.closest("[data-app-scroll]");
      const top = 420 - (scroller?.scrollTop || 0);
      return { x: 20, y: top, top, left: 20, right: 200, bottom: top + 40, width: 180, height: 40, toJSON() { return this; } };
    }
    return { x: 16, y: 16, top: 16, left: 16, right: 120, bottom: 48, width: 104, height: 32, toJSON() { return this; } };
  };
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  const click = (el) => el.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  try {
    await act(async () => { root.render(<App />); });
    const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
    await act(async () => { click(start); });
    const appa = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Appa"));
    await act(async () => { click(appa); });
    const scroller = document.querySelector("[data-app-scroll]");
    const vision = document.querySelector('svg button[data-system-key="vision"]');
    assert.ok(vision, "the wide map shows the Vision button");
    const svg = vision.closest("svg");
    const notify = () => {
      observers.forEach((observer) => observer.callback([{ target: observer.target, contentRect: observer.target.getBoundingClientRect() }]));
    };
    await act(async () => { vision.focus(); });
    scroller.scrollTop = 0;
    const dispatchEvent = dom.window.EventTarget.prototype.dispatchEvent;
    let allowScrollEnd = false;
    dom.window.EventTarget.prototype.dispatchEvent = function dispatch(event) {
      if (!allowScrollEnd && event && event.type === "scrollend") return true;
      return dispatchEvent.call(this, event);
    };
    await act(async () => {
      scroller.dispatchEvent(pointerEvent(dom, "pointerdown", 9));
      scroller.dispatchEvent(touch("touchstart", [{ identifier: 9 }]));
      scroller.scrollTop = 80;
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      scroller.dispatchEvent(pointerEvent(dom, "pointercancel", 9));
      scroller.dispatchEvent(touch("touchcancel", [], [{ identifier: 9 }]));
      vision.focus();
      vision.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: " ", bubbles: true }));
      width = 320;
      notify();
      allowScrollEnd = true;
      scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 850));
    });
    assert.equal(svg.contains(vision), true, "Space keeps the wide Vision button while the cancelled touch retires");
    assert.equal(scroller.scrollTop, 80, "the cancelled-contact fallback leaves the swipe offset");
    await act(async () => {
      vision.dispatchEvent(new dom.window.KeyboardEvent("keyup", { key: " ", bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const listVision = [...document.querySelectorAll("button")].find((button) => button.getAttribute("data-system-key") === "vision" && !button.closest("svg"));
    assert.ok(listVision, "releasing Space shows Vision in the compact list");
    assert.equal(document.activeElement, listVision, "releasing Space moves the keyboard to the replacement Vision button");
    assert.ok(scroller.scrollTop > 80, "releasing Space reveals the replacement Vision button");
    await act(async () => { root.unmount(); });
  } finally {
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    delete dom.window.SVGElement.prototype.getBoundingClientRect;
    dom.window.close();
  }
});

test("a scrolled pointer cancel with no later scroll lets a later Space release reveal the replacement", async () => {
  const dom = installDom();
  let width = 480;
  const observers = [];
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: width, bottom: 300, width, height: 300, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe(target) {
      this.target = target;
      this.callback([{ target, contentRect: target.getBoundingClientRect() }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 200, width: 320, height: 200, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") && !this.closest("svg")) {
      const scroller = this.closest("[data-app-scroll]");
      const top = 420 - (scroller?.scrollTop || 0);
      return { x: 20, y: top, top, left: 20, right: 200, bottom: top + 40, width: 180, height: 40, toJSON() { return this; } };
    }
    return { x: 16, y: 16, top: 16, left: 16, right: 120, bottom: 48, width: 104, height: 32, toJSON() { return this; } };
  };
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  const click = (el) => el.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  try {
    await act(async () => { root.render(<App />); });
    const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
    await act(async () => { click(start); });
    const appa = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Appa"));
    await act(async () => { click(appa); });
    const scroller = document.querySelector("[data-app-scroll]");
    const vision = document.querySelector('svg button[data-system-key="vision"]');
    assert.ok(vision, "the wide map shows the Vision button");
    const notify = () => {
      observers.forEach((observer) => observer.callback([{ target: observer.target, contentRect: observer.target.getBoundingClientRect() }]));
    };
    await act(async () => { vision.focus(); });
    scroller.scrollTop = 0;
    const dispatchEvent = dom.window.EventTarget.prototype.dispatchEvent;
    dom.window.EventTarget.prototype.dispatchEvent = function dispatch(event) {
      if (event && (event.type === "scroll" || event.type === "scrollend")) return true;
      return dispatchEvent.call(this, event);
    };
    await act(async () => {
      scroller.dispatchEvent(pointerEvent(dom, "pointerdown", 9));
      scroller.scrollTop = 80;
      scroller.dispatchEvent(pointerEvent(dom, "pointercancel", 9));
      await new Promise((resolve) => setTimeout(resolve, 150));
    });
    dom.window.EventTarget.prototype.dispatchEvent = dispatchEvent;
    assert.equal(scroller.scrollTop, 80, "the pointer cancel leaves the scrolled offset in place");
    await act(async () => {
      vision.focus();
      vision.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: " ", bubbles: true }));
      width = 320;
      notify();
    });
    await act(async () => {
      vision.dispatchEvent(new dom.window.KeyboardEvent("keyup", { key: " ", bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const listVision = [...document.querySelectorAll("button")].find((button) => button.getAttribute("data-system-key") === "vision" && !button.closest("svg"));
    assert.ok(listVision, "releasing Space shows Vision in the compact list");
    assert.equal(document.activeElement, listVision, "releasing Space moves the keyboard to the replacement Vision button");
    assert.ok(scroller.scrollTop > 80, "releasing Space reveals the replacement Vision button");
    await act(async () => { root.unmount(); });
  } finally {
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    delete dom.window.SVGElement.prototype.getBoundingClientRect;
    dom.window.close();
  }
});

test("Space held across a scrolled pointer cancel lets the later Space release reveal the replacement", async () => {
  const dom = installDom();
  let width = 480;
  const observers = [];
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: width, bottom: 300, width, height: 300, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe(target) {
      this.target = target;
      this.callback([{ target, contentRect: target.getBoundingClientRect() }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 200, width: 320, height: 200, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") && !this.closest("svg")) {
      const scroller = this.closest("[data-app-scroll]");
      const top = 420 - (scroller?.scrollTop || 0);
      return { x: 20, y: top, top, left: 20, right: 200, bottom: top + 40, width: 180, height: 40, toJSON() { return this; } };
    }
    return { x: 16, y: 16, top: 16, left: 16, right: 120, bottom: 48, width: 104, height: 32, toJSON() { return this; } };
  };
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  const click = (el) => el.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  try {
    await act(async () => { root.render(<App />); });
    const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
    await act(async () => { click(start); });
    const appa = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Appa"));
    await act(async () => { click(appa); });
    const scroller = document.querySelector("[data-app-scroll]");
    const vision = document.querySelector('svg button[data-system-key="vision"]');
    assert.ok(vision, "the wide map shows the Vision button");
    const svg = vision.closest("svg");
    const notify = () => {
      observers.forEach((observer) => observer.callback([{ target: observer.target, contentRect: observer.target.getBoundingClientRect() }]));
    };
    await act(async () => { vision.focus(); });
    scroller.scrollTop = 0;
    const dispatchEvent = dom.window.EventTarget.prototype.dispatchEvent;
    dom.window.EventTarget.prototype.dispatchEvent = function dispatch(event) {
      if (event && (event.type === "scroll" || event.type === "scrollend")) return true;
      return dispatchEvent.call(this, event);
    };
    await act(async () => {
      scroller.dispatchEvent(pointerEvent(dom, "pointerdown", 9));
      scroller.scrollTop = 80;
      vision.focus();
      vision.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: " ", bubbles: true }));
      width = 320;
      notify();
      scroller.dispatchEvent(pointerEvent(dom, "pointercancel", 9));
      await new Promise((resolve) => setTimeout(resolve, 150));
    });
    dom.window.EventTarget.prototype.dispatchEvent = dispatchEvent;
    assert.equal(svg.contains(vision), true, "Space keeps the wide Vision button after the takeover expires");
    assert.equal(scroller.scrollTop, 80, "the pointer cancel leaves the scrolled offset in place");
    await act(async () => {
      vision.dispatchEvent(new dom.window.KeyboardEvent("keyup", { key: " ", bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const listVision = [...document.querySelectorAll("button")].find((button) => button.getAttribute("data-system-key") === "vision" && !button.closest("svg"));
    assert.ok(listVision, "releasing Space shows Vision in the compact list");
    assert.equal(document.activeElement, listVision, "releasing Space moves the keyboard to the replacement Vision button");
    assert.ok(scroller.scrollTop > 80, "releasing Space reveals the replacement Vision button");
    await act(async () => { root.unmount(); });
  } finally {
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    delete dom.window.SVGElement.prototype.getBoundingClientRect;
    dom.window.close();
  }
});

test("a focus reveal queued before a touch moves stays at the swipe offset when that touch settles while Space is held", async () => {
  const dom = installDom();
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 300, width: 320, height: 300, toJSON() { return this; },
  });
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 300, width: 320, height: 300, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") && !this.closest("svg")) {
      return { x: 20, y: 500, top: 500, left: 20, right: 200, bottom: 540, width: 180, height: 40, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  const at = (type) => new dom.window.PointerEvent(type, { bubbles: true, button: 0, pointerId: 4, isPrimary: true, pointerType: "touch" });
  const click = (el) => el.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  try {
    await act(async () => { root.render(<App />); });
    const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
    await act(async () => { click(start); });
    const appa = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Appa"));
    await act(async () => { click(appa); });
    const scroller = document.querySelector("[data-app-scroll]");
    const vision = [...document.querySelectorAll("button")].find((button) => button.getAttribute("data-system-key") === "vision" && !button.closest("svg"));
    assert.ok(vision, "Vision is on the member page");
    await act(async () => {
      vision.focus();
      click(vision);
    });
    assert.ok(document.querySelector("[role='dialog']"), "the system detail opens");
    scroller.scrollTop = 0;
    await act(async () => {
      scroller.dispatchEvent(at("pointerdown"));
      scroller.dispatchEvent(touch("touchstart", [{ identifier: 4 }]));
      document.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    assert.equal(document.querySelector("[role='dialog']"), null, "Escape closes the detail while the finger is down");
    assert.equal(scroller.scrollTop, 0, "the opener reveal waits before the touch moves");
    await act(async () => {
      vision.focus();
      vision.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: " ", bubbles: true }));
      dom.window.dispatchEvent(at("pointerup"));
      scroller.scrollTop = 80;
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      scroller.dispatchEvent(touch("touchend", [], [{ identifier: 4 }]));
      scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
    });
    assert.equal(document.activeElement, vision, "Space keeps the keyboard on the opener");
    assert.equal(scroller.scrollTop, 80, "the queued opener reveal stays at the swipe offset while Space is held");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    assert.equal(scroller.scrollTop, 80, "the queued opener reveal stays at the swipe offset after the release settles");
    await act(async () => { root.unmount(); });
  } finally {
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    delete dom.window.SVGElement.prototype.getBoundingClientRect;
    dom.window.close();
  }
});

test("a focus reveal queued before a cancelled touch stays at the swipe offset when the contact fallback settles while Space is held", async () => {
  const dom = installDom();
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 300, width: 320, height: 300, toJSON() { return this; },
  });
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 300, width: 320, height: 300, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") && !this.closest("svg")) {
      return { x: 20, y: 500, top: 500, left: 20, right: 200, bottom: 540, width: 180, height: 40, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  const at = (type) => new dom.window.PointerEvent(type, { bubbles: true, button: 0, pointerId: 4, isPrimary: true, pointerType: "touch" });
  const click = (el) => el.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  try {
    await act(async () => { root.render(<App />); });
    const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
    await act(async () => { click(start); });
    const appa = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Appa"));
    await act(async () => { click(appa); });
    const scroller = document.querySelector("[data-app-scroll]");
    const vision = [...document.querySelectorAll("button")].find((button) => button.getAttribute("data-system-key") === "vision" && !button.closest("svg"));
    assert.ok(vision, "Vision is on the member page");
    await act(async () => {
      vision.focus();
      click(vision);
    });
    assert.ok(document.querySelector("[role='dialog']"), "the system detail opens");
    scroller.scrollTop = 0;
    await act(async () => {
      scroller.dispatchEvent(at("pointerdown"));
      scroller.dispatchEvent(touch("touchstart", [{ identifier: 4 }]));
      document.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    assert.equal(document.querySelector("[role='dialog']"), null, "Escape closes the detail while the finger is down");
    assert.equal(scroller.scrollTop, 0, "the opener reveal waits before the touch moves");
    await act(async () => {
      vision.focus();
      vision.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: " ", bubbles: true }));
      scroller.dispatchEvent(at("pointercancel"));
      await new Promise((resolve) => setTimeout(resolve, 0));
      scroller.scrollTop = 80;
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      scroller.dispatchEvent(touch("touchcancel", [], [{ identifier: 4 }]));
      scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 850));
    });
    assert.equal(document.activeElement, vision, "Space keeps the keyboard on the opener");
    assert.equal(scroller.scrollTop, 80, "the queued opener reveal stays at the swipe offset while Space is held");
    await act(async () => { root.unmount(); });
  } finally {
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    delete dom.window.SVGElement.prototype.getBoundingClientRect;
    dom.window.close();
  }
});

test("a focus reveal queued after the pointer-release retry stays at the swipe offset when the cancelled-contact fallback settles", async () => {
  const dom = installDom();
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 300, width: 320, height: 300, toJSON() { return this; },
  });
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 300, width: 320, height: 300, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") && !this.closest("svg")) {
      return { x: 20, y: 500, top: 500, left: 20, right: 200, bottom: 540, width: 180, height: 40, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  const at = (type) => new dom.window.PointerEvent(type, { bubbles: true, button: 0, pointerId: 4, isPrimary: true, pointerType: "touch" });
  const click = (el) => el.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  try {
    await act(async () => { root.render(<App />); });
    const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
    await act(async () => { click(start); });
    const appa = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Appa"));
    await act(async () => { click(appa); });
    const scroller = document.querySelector("[data-app-scroll]");
    const vision = [...document.querySelectorAll("button")].find((button) => button.getAttribute("data-system-key") === "vision" && !button.closest("svg"));
    assert.ok(vision, "Vision is on the member page");
    await act(async () => {
      vision.focus();
      click(vision);
    });
    assert.ok(document.querySelector("[role='dialog']"), "the system detail opens");
    scroller.scrollTop = 0;
    await act(async () => {
      scroller.dispatchEvent(at("pointerdown"));
      scroller.dispatchEvent(touch("touchstart", [{ identifier: 4 }]));
      scroller.dispatchEvent(at("pointercancel"));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      document.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    assert.equal(document.querySelector("[role='dialog']"), null, "Escape closes the detail after the pointer release settles");
    assert.equal(scroller.scrollTop, 0, "the opener reveal waits while the cancelled touch is still tracked");
    await act(async () => {
      scroller.scrollTop = 80;
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      scroller.dispatchEvent(touch("touchcancel", [], [{ identifier: 4 }]));
      scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 850));
    });
    assert.equal(document.activeElement, vision, "focus returns to the opener");
    assert.equal(scroller.scrollTop, 80, "the queued opener reveal stays at the swipe offset when the cancelled touch settles");
    await act(async () => { root.unmount(); });
  } finally {
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    delete dom.window.SVGElement.prototype.getBoundingClientRect;
    dom.window.close();
  }
});

test("a focus queued during a press stays at the swipe offset when the pointer is cancelled before the swipe moves", async () => {
  const dom = installDom();
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 300, width: 320, height: 300, toJSON() { return this; },
  });
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 300, width: 320, height: 300, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") && !this.closest("svg")) {
      return { x: 20, y: 500, top: 500, left: 20, right: 200, bottom: 540, width: 180, height: 40, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  const at = (type) => new dom.window.PointerEvent(type, { bubbles: true, button: 0, pointerId: 4, isPrimary: true, pointerType: "touch" });
  const click = (el) => el.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  try {
    await act(async () => { root.render(<App />); });
    const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
    await act(async () => { click(start); });
    const appa = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Appa"));
    await act(async () => { click(appa); });
    const scroller = document.querySelector("[data-app-scroll]");
    const vision = [...document.querySelectorAll("button")].find((button) => button.getAttribute("data-system-key") === "vision" && !button.closest("svg"));
    assert.ok(vision, "Vision is on the member page");
    scroller.scrollTop = 0;
    await act(async () => {
      scroller.dispatchEvent(at("pointerdown"));
      scroller.dispatchEvent(touch("touchstart", [{ identifier: 4 }]));
      vision.focus();
    });
    assert.equal(document.activeElement, vision, "focus lands on Vision during the press");
    assert.equal(scroller.scrollTop, 0, "the focus reveal waits while the press is held");
    await act(async () => {
      scroller.dispatchEvent(at("pointercancel"));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    assert.equal(scroller.scrollTop, 0, "the cancelled pointer leaves the page still before the swipe moves");
    await act(async () => {
      scroller.scrollTop = 80;
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      scroller.dispatchEvent(touch("touchcancel", [], [{ identifier: 4 }]));
      scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 850));
    });
    assert.equal(document.activeElement, vision, "Vision keeps focus after the cancelled touch settles");
    assert.equal(scroller.scrollTop, 80, "the focus queued during the press stays at the swipe offset");
    await act(async () => { root.unmount(); });
  } finally {
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    delete dom.window.SVGElement.prototype.getBoundingClientRect;
    dom.window.close();
  }
});

test("a scrollport resize during a press stays at the swipe offset when the pointer is cancelled before the swipe moves", async () => {
  const dom = installDom();
  let scrollportHeight = 300;
  const observers = [];
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: 320, bottom: scrollportHeight, width: 320, height: scrollportHeight, toJSON() { return this; },
  });
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: scrollportHeight, width: 320, height: scrollportHeight, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") && !this.closest("svg")) {
      return { x: 20, y: 500, top: 500, left: 20, right: 200, bottom: 540, width: 180, height: 40, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; observers.push(this); }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  const at = (type) => new dom.window.PointerEvent(type, { bubbles: true, button: 0, pointerId: 4, isPrimary: true, pointerType: "touch" });
  const click = (el) => el.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  try {
    await act(async () => { root.render(<App />); });
    const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
    await act(async () => { click(start); });
    const appa = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Appa"));
    await act(async () => { click(appa); });
    const scroller = document.querySelector("[data-app-scroll]");
    const vision = [...document.querySelectorAll("button")].find((button) => button.getAttribute("data-system-key") === "vision" && !button.closest("svg"));
    assert.ok(vision, "Vision is on the member page");
    scroller.scrollTop = 0;
    await act(async () => {
      scroller.dispatchEvent(at("pointerdown"));
      scroller.dispatchEvent(touch("touchstart", [{ identifier: 4 }]));
      vision.focus();
      scrollportHeight = 240;
      observers.forEach((observer) => observer.callback([{ target: scroller, contentRect: scroller.getBoundingClientRect() }]));
    });
    assert.equal(document.activeElement, vision, "focus lands on Vision during the press");
    assert.equal(scroller.scrollTop, 0, "the resize reveal waits while the press is held");
    await act(async () => {
      scroller.dispatchEvent(at("pointercancel"));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    assert.equal(scroller.scrollTop, 0, "the cancelled pointer leaves the page still before the swipe moves");
    await act(async () => {
      scroller.scrollTop = 80;
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      scroller.dispatchEvent(touch("touchcancel", [], [{ identifier: 4 }]));
      scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 850));
    });
    assert.equal(document.activeElement, vision, "Vision keeps focus after the cancelled touch settles");
    assert.equal(scroller.scrollTop, 80, "the resize during the press stays at the swipe offset");
    await act(async () => { root.unmount(); });
  } finally {
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    delete dom.window.SVGElement.prototype.getBoundingClientRect;
    dom.window.close();
  }
});

test("a moving swipe keeps the floating clearance until the touch settles and a later Voice tap stays there", async () => {
  const dom = installDom();
  const style = document.createElement("style");
  style.textContent = ".nh-app-scroll { box-sizing: border-box; padding-bottom: 96px; scroll-padding-bottom: 96px; }";
  document.head.appendChild(style);
  let frameHeight = 400;
  const observers = [];
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; observers.push(this); }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll") || this.querySelector?.("[data-app-scroll]")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: frameHeight, width: 320, height: frameHeight, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const releaseListeners = bindAppScrollListeners();
  const root = createRoot(document.getElementById("root"));
  function Harness() {
    const [screen, setScreen] = useState("member");
    window.__setScreen = setScreen;
    return (
      <div style={{ height: frameHeight, display: "flex", flexDirection: "column" }}>
        <ScrollAndVoice className="nh-app-scroll" scrollKey="member" screenKey={screen} onVoice={() => {}}>
          <button type="button" aria-label="Member row">Member</button>
          <div style={{ height: 1800 }} />
        </ScrollAndVoice>
      </div>
    );
  }
  const notify = () => {
    observers.forEach((observer) => observer.callback([{ target: document.querySelector("[data-app-scroll]"), contentRect: {} }]));
  };
  const at = (type, pointerId) => new dom.window.PointerEvent(type, {
    bubbles: true, cancelable: true, button: 0, pointerId, isPrimary: true, pointerType: "touch", clientX: 40, clientY: 40,
  });
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  try {
    await act(async () => { root.render(<Harness />); });
    const scroller = document.querySelector("[data-app-scroll]");
    const voice = document.querySelector('button[aria-label="Voice assistant"]');
    Object.defineProperty(scroller, "clientHeight", { configurable: true, get() { return frameHeight; } });
    Object.defineProperty(scroller, "scrollHeight", { configurable: true, get() { return 2000; } });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the tall screen starts with the voice button floating");
    await act(async () => {
      scroller.dispatchEvent(at("pointerdown", 7));
      scroller.dispatchEvent(touch("touchstart", [{ identifier: 7, target: scroller }]));
      scroller.scrollTop = 48;
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      scroller.dispatchEvent(at("pointerup", 7));
      frameHeight = 80;
      notify();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the moving swipe keeps the voice button floating across the docking line");
    assert.notEqual(scroller.style.paddingBottom, "0px", "the queued dock leaves the floating clearance in place");
    const padding = parseFloat(getComputedStyle(scroller).paddingBottom) || 0;
    const unpaddedMax = Math.max(0, scroller.scrollHeight - padding - scroller.clientHeight);
    scroller.scrollTop = scroller.scrollHeight - scroller.clientHeight;
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "Voice is still floating when the swipe reaches the clearance");
    assert.ok(scroller.scrollTop > unpaddedMax, "the saved offset exceeds the unpadded maximum");
    const beforeSettle = scroller.scrollTop;
    await act(async () => {
      scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
      scroller.dispatchEvent(touch("touchend", [], [{ identifier: 7, target: scroller }]));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "true", "the dock applies when the touch settles");
    assert.equal(scroller.style.paddingBottom, "96px", "the settled dock keeps the clearance under the swipe");
    assert.equal(scroller.scrollTop, beforeSettle, "settling keeps the swipe offset");
    await act(async () => {
      voice.dispatchEvent(at("pointerdown", 8));
      voice.dispatchEvent(at("pointerup", 8));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    assert.equal(scroller.style.paddingBottom, "96px", "the Voice tap keeps the retained clearance");
    assert.equal(scroller.scrollTop, beforeSettle, "the Voice tap keeps the swipe offset");
    await act(async () => { window.__setScreen("records"); });
    assert.equal(scroller.style.paddingBottom, "0px", "the next screen clears the retained clearance");
    await act(async () => {
      frameHeight = 400;
      notify();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the taller screen lets the voice button float");
    await act(async () => {
      scroller.dispatchEvent(at("pointerdown", 9));
      scroller.dispatchEvent(touch("touchstart", [{ identifier: 9, target: scroller }]));
      scroller.scrollTop = 48;
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      scroller.dispatchEvent(at("pointerup", 9));
      frameHeight = 80;
      notify();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    scroller.scrollTop = scroller.scrollHeight - scroller.clientHeight;
    await act(async () => {
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
      scroller.dispatchEvent(touch("touchend", [], [{ identifier: 9, target: scroller }]));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    assert.equal(scroller.style.paddingBottom, "96px", "a later swipe retains the clearance when it settles");
    await act(async () => {
      scroller.scrollTop = 0;
      frameHeight = 400;
      notify();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      frameHeight = 80;
      notify();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "true", "the short screen docks the voice button again");
    assert.equal(scroller.style.paddingBottom, "0px", "the redock at the top of the page drops the empty clearance");
    await act(async () => { root.unmount(); });
  } finally {
    releaseListeners();
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    dom.window.close();
  }
});

test("a tall focused row keeps the voice button docked through a Voice press and the assistant dialog", async () => {
  const dom = installDom();
  const modalRoot = document.createElement("div");
  modalRoot.id = "nh-modal-root";
  document.body.appendChild(modalRoot);
  const style = document.createElement("style");
  style.textContent = ".nh-app-scroll { box-sizing: border-box; padding-bottom: 96px; scroll-padding-bottom: 96px; }";
  document.head.appendChild(style);
  const frameHeight = 150;
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    const label = this.getAttribute?.("aria-label") || "";
    if (label === "Tall row") {
      return { x: 200, y: 20, top: 20, left: 200, right: 320, bottom: 100, width: 120, height: 80, toJSON() { return this; } };
    }
    if (label === "Voice assistant") {
      return { x: 250, y: 360, top: 360, left: 250, right: 304, bottom: 414, width: 54, height: 54, toJSON() { return this; } };
    }
    if (this.hasAttribute("data-app-scroll") || this.querySelector?.("[data-app-scroll]")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: frameHeight, width: 320, height: frameHeight, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  document.elementFromPoint = (x, y) => {
    const voice = document.querySelector('button[aria-label="Voice assistant"]');
    if (voice && x >= 250 && x <= 304 && y >= 360 && y <= 414) return voice;
    return null;
  };
  const root = createRoot(document.getElementById("root"));
  function Harness() {
    const [open, setOpen] = useState(false);
    const opener = useRef(null);
    return (
      <div style={{ height: frameHeight, display: "flex", flexDirection: "column" }}>
        <ScrollAndVoice
          className="nh-app-scroll"
          scrollKey="member"
          onVoice={(event) => {
            opener.current = event.currentTarget;
            setOpen(true);
          }}
        >
          <button type="button" aria-label="Tall row">Records</button>
          <div style={{ height: 1800 }} />
        </ScrollAndVoice>
        {open ? <VoiceModal onClose={() => setOpen(false)} returnFocus={opener.current} /> : null}
      </div>
    );
  }
  const point = { bubbles: true, cancelable: true, button: 0, pointerId: 4, isPrimary: true, pointerType: "mouse", clientX: 277, clientY: 387 };
  try {
    await act(async () => { root.render(<Harness />); });
    const scroller = document.querySelector("[data-app-scroll]");
    const voice = document.querySelector('button[aria-label="Voice assistant"]');
    const row = document.querySelector('button[aria-label="Tall row"]');
    Object.defineProperty(scroller, "clientHeight", { configurable: true, get() { return frameHeight; } });
    Object.defineProperty(scroller, "scrollHeight", { configurable: true, get() { return 2200; } });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the screen starts with the voice button floating");
    scroller.scrollTop = 2000;
    await act(async () => { row.focus({ preventScroll: true }); });
    const placed = scroller.scrollTop;
    assert.equal(voice.getAttribute("data-voice-docked"), "true", "the tall row docks the voice button");
    assert.equal(scroller.style.paddingBottom, "96px", "the tall row keeps the clearance under its offset");
    assert.ok(placed > 0, "the tall row keeps a nonzero offset");
    await act(async () => {
      voice.dispatchEvent(new dom.window.PointerEvent("pointerdown", point));
      voice.dispatchEvent(new dom.window.PointerEvent("pointerup", point));
      voice.focus({ preventScroll: true });
      voice.dispatchEvent(new dom.window.MouseEvent("click", { ...point, detail: 1 }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const dialog = document.querySelector('[role="dialog"][aria-label="Voice assistant"]');
    assert.ok(dialog, "the Voice press opens the assistant dialog");
    assert.equal(voice.getAttribute("data-voice-docked"), "true", "the voice button stays docked through the Voice press");
    assert.equal(scroller.style.paddingBottom, "96px", "the Voice press keeps the retained clearance");
    assert.equal(scroller.scrollTop, placed, "the Voice press keeps the tall row offset");
    await act(async () => {
      document.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    assert.equal(document.querySelector('[role="dialog"][aria-label="Voice assistant"]'), null, "Escape closes the assistant dialog");
    assert.equal(voice.getAttribute("data-voice-docked"), "true", "the voice button stays docked after the assistant closes");
    assert.equal(scroller.style.paddingBottom, "96px", "closing the assistant keeps the retained clearance");
    assert.equal(scroller.scrollTop, placed, "closing the assistant keeps the tall row offset");
    await act(async () => { root.unmount(); });
  } finally {
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    dom.window.close();
  }
});

test("a wheel scroll keeps the queued dock while focus moves to a tall row and docks the voice button when the wheel settles", async () => {
  const dom = installDom();
  const style = document.createElement("style");
  style.textContent = ".nh-app-scroll { box-sizing: border-box; padding-bottom: 96px; scroll-padding-bottom: 96px; }";
  document.head.appendChild(style);
  let frameHeight = 400;
  const observers = [];
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; observers.push(this); }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    const label = this.getAttribute?.("aria-label") || "";
    if (label === "Tall row") {
      return { x: 200, y: 20, top: 20, left: 200, right: 320, bottom: 100, width: 120, height: 80, toJSON() { return this; } };
    }
    if (this.hasAttribute("data-app-scroll") || this.querySelector?.("[data-app-scroll]")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: frameHeight, width: 320, height: frameHeight, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const releaseListeners = bindAppScrollListeners();
  const root = createRoot(document.getElementById("root"));
  try {
    await act(async () => {
      root.render(
        <div style={{ height: 400, display: "flex", flexDirection: "column" }}>
          <ScrollAndVoice className="nh-app-scroll" scrollKey="member" onVoice={() => {}}>
            <button type="button" aria-label="Tall row">Records</button>
            <div style={{ height: 1800 }} />
          </ScrollAndVoice>
        </div>,
      );
    });
    const scroller = document.querySelector("[data-app-scroll]");
    const voice = document.querySelector('button[aria-label="Voice assistant"]');
    const row = document.querySelector('button[aria-label="Tall row"]');
    const notify = () => {
      observers.forEach((observer) => observer.callback([{ target: scroller, contentRect: scroller.getBoundingClientRect() }]));
    };
    Object.defineProperty(scroller, "clientHeight", { configurable: true, get() { return frameHeight; } });
    Object.defineProperty(scroller, "scrollHeight", { configurable: true, get() { return 2200; } });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the tall screen starts with the voice button floating");
    await act(async () => {
      scroller.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 40 }));
      frameHeight = 150;
      scroller.scrollTop = 2000;
      notify();
      row.focus({ preventScroll: true });
    });
    const placed = scroller.scrollTop;
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the voice button stays floating while the wheel holds the tall-row dock");
    assert.equal(scroller.style.paddingBottom, "", "the wheel holds the clearance until the scroll settles");
    assert.ok(placed > 0, "the wheel scroll reaches a nonzero offset");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 200));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "true", "the voice button docks when the wheel scroll settles");
    assert.equal(scroller.style.paddingBottom, "96px", "the settled wheel dock keeps the clearance");
    assert.equal(scroller.scrollTop, placed, "the settled wheel dock keeps the offset");
    await act(async () => { root.unmount(); });
  } finally {
    releaseListeners();
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    dom.window.close();
  }
});

test("a wheel scroll keeps the voice button floating when focus moves from a tall row to a footer control", async () => {
  const dom = installDom();
  let frameHeight = 400;
  const observers = [];
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; observers.push(this); }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    const label = this.getAttribute?.("aria-label") || "";
    if (label === "Tall row") {
      return { x: 200, y: 20, top: 20, left: 200, right: 320, bottom: 100, width: 120, height: 80, toJSON() { return this; } };
    }
    if (this.hasAttribute("data-app-scroll") || this.querySelector?.("[data-app-scroll]")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: frameHeight, width: 320, height: frameHeight, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const releaseListeners = bindAppScrollListeners();
  const root = createRoot(document.getElementById("root"));
  try {
    await act(async () => {
      root.render(
        <div style={{ height: 400, display: "flex", flexDirection: "column" }}>
          <ScrollAndVoice
            className="nh-app-scroll"
            scrollKey="member"
            onVoice={() => {}}
            footer={<button type="button" aria-label="Page menu">Menu</button>}
          >
            <button type="button" aria-label="Tall row">Records</button>
            <div style={{ height: 1800 }} />
          </ScrollAndVoice>
        </div>,
      );
    });
    const scroller = document.querySelector("[data-app-scroll]");
    const voice = document.querySelector('button[aria-label="Voice assistant"]');
    const row = document.querySelector('button[aria-label="Tall row"]');
    const menu = document.querySelector('button[aria-label="Page menu"]');
    const notify = () => {
      observers.forEach((observer) => observer.callback([{ target: scroller, contentRect: scroller.getBoundingClientRect() }]));
    };
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the tall screen starts with the voice button floating");
    await act(async () => {
      frameHeight = 150;
      notify();
      row.focus({ preventScroll: true });
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "true", "the tall row docks the voice button");
    await act(async () => { menu.focus({ preventScroll: true }); });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "a footer control lets the voice button float");
    await act(async () => {
      frameHeight = 400;
      notify();
      row.focus({ preventScroll: true });
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the tall screen lets the voice button float again");
    await act(async () => {
      scroller.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 40 }));
      frameHeight = 150;
      notify();
      row.focus({ preventScroll: true });
      menu.focus({ preventScroll: true });
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the wheel holds the dock while focus rests on the footer control");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 200));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the settled wheel keeps the voice button floating for the footer control");
    assert.equal(document.activeElement, menu, "the footer control keeps focus when the wheel settles");
    await act(async () => { root.unmount(); });
  } finally {
    releaseListeners();
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    dom.window.close();
  }
});

test("a clamped wheel overlapping a programmatic scrollend still reveals the focused row", async () => {
  const dom = installDom();
  const frameHeight = 400;
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    const label = this.getAttribute?.("aria-label") || "";
    if (label === "Clipped row") {
      return { x: 16, y: 520, top: 520, left: 16, right: 220, bottom: 560, width: 204, height: 40, toJSON() { return this; } };
    }
    if (this.hasAttribute("data-app-scroll") || this.querySelector?.("[data-app-scroll]")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: frameHeight, width: 320, height: frameHeight, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const releaseListeners = bindAppScrollListeners();
  const root = createRoot(document.getElementById("root"));
  try {
    await act(async () => {
      root.render(
        <div style={{ height: frameHeight, display: "flex", flexDirection: "column" }}>
          <ScrollAndVoice className="nh-app-scroll" scrollKey="member" onVoice={() => {}}>
            <button type="button" aria-label="Clipped row">Records</button>
            <div style={{ height: 1800 }} />
          </ScrollAndVoice>
        </div>,
      );
    });
    const scroller = document.querySelector("[data-app-scroll]");
    const row = document.querySelector('button[aria-label="Clipped row"]');
    Object.defineProperty(scroller, "clientHeight", { configurable: true, get() { return frameHeight; } });
    Object.defineProperty(scroller, "scrollHeight", { configurable: true, get() { return 2200; } });
    await act(async () => {
      scroller.scrollTop = 0;
      scroller.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: -40 }));
      row.focus({ preventScroll: true });
      scroller.scrollTop = 48;
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
    });
    assert.equal(document.activeElement, row, "the overlapping scroll leaves focus on the clipped row");
    assert.equal(scroller.scrollTop, 48, "the queued reveal stays at the programmatic offset");
    await act(async () => {
      scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 200));
    });
    assert.equal(document.activeElement, row, "the settled overlap keeps focus on the clipped row");
    assert.ok(scroller.scrollTop > 48, "the reveal runs after the programmatic offset and both holds settle");
    await act(async () => { root.unmount(); });
  } finally {
    releaseListeners();
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    dom.window.close();
  }
});

test("a programmatic scroll after a claimed wheel keeps the queued reveal", async () => {
  const dom = installDom();
  const frameHeight = 400;
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    const label = this.getAttribute?.("aria-label") || "";
    if (label === "Clipped row") {
      return { x: 16, y: 520, top: 520, left: 16, right: 220, bottom: 560, width: 204, height: 40, toJSON() { return this; } };
    }
    if (this.hasAttribute("data-app-scroll") || this.querySelector?.("[data-app-scroll]")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: frameHeight, width: 320, height: frameHeight, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const releaseListeners = bindAppScrollListeners();
  const root = createRoot(document.getElementById("root"));
  try {
    await act(async () => {
      root.render(
        <div style={{ height: frameHeight, display: "flex", flexDirection: "column" }}>
          <ScrollAndVoice className="nh-app-scroll" scrollKey="member" onVoice={() => {}}>
            <button type="button" aria-label="Clipped row">Records</button>
            <div style={{ height: 1800 }} />
          </ScrollAndVoice>
        </div>,
      );
    });
    const scroller = document.querySelector("[data-app-scroll]");
    const row = document.querySelector('button[aria-label="Clipped row"]');
    Object.defineProperty(scroller, "clientHeight", { configurable: true, get() { return frameHeight; } });
    Object.defineProperty(scroller, "scrollHeight", { configurable: true, get() { return 2200; } });
    await act(async () => {
      scroller.scrollTop = 0;
      scroller.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 40 }));
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      row.focus({ preventScroll: true });
      scroller.scrollTop = 48;
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
    });
    assert.equal(document.activeElement, row, "the later programmatic scroll leaves focus on the clipped row");
    assert.equal(scroller.scrollTop, 48, "the queued reveal stays at the offset written after the claimed wheel");
    await act(async () => {
      scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 200));
    });
    assert.equal(document.activeElement, row, "the settled wheel keeps focus on the clipped row");
    assert.ok(scroller.scrollTop > 48, "the reveal runs after the claimed wheel and the programmatic write settle");
    await act(async () => { root.unmount(); });
  } finally {
    releaseListeners();
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    dom.window.close();
  }
});

test("a programmatic scroll after a wheel that already moved keeps the wheel offset", async () => {
  const dom = installDom();
  const frameHeight = 400;
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    const label = this.getAttribute?.("aria-label") || "";
    if (label === "Clipped row") {
      return { x: 16, y: 520, top: 520, left: 16, right: 220, bottom: 560, width: 204, height: 40, toJSON() { return this; } };
    }
    if (this.hasAttribute("data-app-scroll") || this.querySelector?.("[data-app-scroll]")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: frameHeight, width: 320, height: frameHeight, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const releaseListeners = bindAppScrollListeners();
  const root = createRoot(document.getElementById("root"));
  try {
    await act(async () => {
      root.render(
        <div style={{ height: frameHeight, display: "flex", flexDirection: "column" }}>
          <ScrollAndVoice className="nh-app-scroll" scrollKey="member" onVoice={() => {}}>
            <button type="button" aria-label="Clipped row">Records</button>
            <div style={{ height: 1800 }} />
          </ScrollAndVoice>
        </div>,
      );
    });
    const scroller = document.querySelector("[data-app-scroll]");
    const row = document.querySelector('button[aria-label="Clipped row"]');
    Object.defineProperty(scroller, "clientHeight", { configurable: true, get() { return frameHeight; } });
    Object.defineProperty(scroller, "scrollHeight", { configurable: true, get() { return 2200; } });
    await act(async () => {
      scroller.scrollTop = 0;
      scroller.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 40 }));
      scroller.scrollTop = 80;
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      row.focus({ preventScroll: true });
      scroller.scrollTop = 80;
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
    });
    assert.equal(document.activeElement, row, "the programmatic scroll leaves focus on the clipped row");
    assert.equal(scroller.scrollTop, 80, "the programmatic scroll stays at the offset the wheel reached");
    await act(async () => {
      scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 200));
    });
    assert.equal(document.activeElement, row, "the settled wheel keeps focus on the clipped row");
    assert.equal(scroller.scrollTop, 80, "the settled wheel keeps the offset the wheel reached");
    await act(async () => { root.unmount(); });
  } finally {
    releaseListeners();
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    dom.window.close();
  }
});

test("a wheel offset restored before the scroll notification keeps the queued reveal from moving the page", async () => {
  const dom = installDom();
  const frameHeight = 400;
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    const label = this.getAttribute?.("aria-label") || "";
    if (label === "Clipped row") {
      return { x: 16, y: 520, top: 520, left: 16, right: 220, bottom: 560, width: 204, height: 40, toJSON() { return this; } };
    }
    if (this.hasAttribute("data-app-scroll") || this.querySelector?.("[data-app-scroll]")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: frameHeight, width: 320, height: frameHeight, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  if (typeof dom.window.HTMLElement.prototype.scrollTo !== "function") {
    const descriptor = (key) => {
      let host = dom.window.HTMLElement.prototype;
      while (host) {
        const desc = Object.getOwnPropertyDescriptor(host, key);
        if (desc?.set) return desc;
        host = Object.getPrototypeOf(host);
      }
      return null;
    };
    const nativeTop = descriptor("scrollTop");
    const nativeLeft = descriptor("scrollLeft");
    dom.window.HTMLElement.prototype.scrollTo = function scrollTo(options, y) {
      const top = options && typeof options === "object" ? options.top : y;
      const left = options && typeof options === "object" ? options.left : options;
      if (top != null && nativeTop?.set) nativeTop.set.call(this, top);
      if (left != null && typeof left !== "object" && nativeLeft?.set) nativeLeft.set.call(this, left);
    };
  }
  const releaseListeners = bindAppScrollListeners();
  const root = createRoot(document.getElementById("root"));
  const assignNativeScrollTop = (scroller, value) => {
    let host = Object.getPrototypeOf(scroller);
    while (host) {
      const desc = Object.getOwnPropertyDescriptor(host, "scrollTop");
      if (desc?.set) {
        desc.set.call(scroller, value);
        return;
      }
      host = Object.getPrototypeOf(host);
    }
  };
  try {
    await act(async () => {
      root.render(
        <div style={{ height: frameHeight, display: "flex", flexDirection: "column" }}>
          <ScrollAndVoice className="nh-app-scroll" scrollKey="member" onVoice={() => {}}>
            <button type="button" aria-label="Clipped row">Records</button>
            <div style={{ height: 1800 }} />
          </ScrollAndVoice>
        </div>,
      );
    });
    const scroller = document.querySelector("[data-app-scroll]");
    const row = document.querySelector('button[aria-label="Clipped row"]');
    Object.defineProperty(scroller, "clientHeight", { configurable: true, get() { return frameHeight; } });
    Object.defineProperty(scroller, "scrollHeight", { configurable: true, get() { return 2200; } });
    await act(async () => {
      scroller.scrollTop = 0;
      scroller.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 40 }));
      assignNativeScrollTop(scroller, 80);
      row.focus({ preventScroll: true });
      scroller.scrollTop = 0;
    });
    assert.equal(document.activeElement, row, "the restored wheel leaves focus on the clipped row");
    assert.equal(scroller.scrollTop, 0, "the programmatic write restores the wheel origin before the scroll arrives");
    await act(async () => {
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 200));
    });
    assert.equal(document.activeElement, row, "the settled wheel keeps focus on the clipped row");
    assert.equal(scroller.scrollTop, 0, "the settled wheel keeps the restored origin and leaves the queued reveal in place");
    const elsewhere = document.createElement("button");
    elsewhere.textContent = "Elsewhere";
    document.body.appendChild(elsewhere);
    await act(async () => {
      elsewhere.focus();
      scroller.scrollTop = 0;
      scroller.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 40 }));
      assignNativeScrollTop(scroller, 80);
      row.focus({ preventScroll: true });
      scroller.scrollTo({ top: 0, left: 0 });
    });
    assert.equal(document.activeElement, row, "the scrollTo restore leaves focus on the clipped row");
    assert.equal(scroller.scrollTop, 0, "scrollTo restores the wheel origin before the scroll arrives");
    await act(async () => {
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 200));
    });
    assert.equal(document.activeElement, row, "the settled scrollTo keeps focus on the clipped row");
    assert.equal(scroller.scrollTop, 0, "the settled scrollTo keeps the restored origin");
    await act(async () => { root.unmount(); });
  } finally {
    releaseListeners();
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    dom.window.close();
  }
});

test("a clamped wheel reveals the focused row when it settles and a moving wheel keeps that offset", async () => {
  const dom = installDom();
  const frameHeight = 400;
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    const label = this.getAttribute?.("aria-label") || "";
    if (label === "Clipped row" || label === "Next clipped row") {
      const top = label === "Next clipped row" ? 640 : 520;
      return { x: 16, y: top, top, left: 16, right: 220, bottom: top + 40, width: 204, height: 40, toJSON() { return this; } };
    }
    if (this.hasAttribute("data-app-scroll") || this.querySelector?.("[data-app-scroll]")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: frameHeight, width: 320, height: frameHeight, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const releaseListeners = bindAppScrollListeners();
  const root = createRoot(document.getElementById("root"));
  try {
    await act(async () => {
      root.render(
        <div style={{ height: frameHeight, display: "flex", flexDirection: "column" }}>
          <ScrollAndVoice className="nh-app-scroll" scrollKey="member" onVoice={() => {}}>
            <button type="button" aria-label="Clipped row">Records</button>
            <button type="button" aria-label="Next clipped row">Next</button>
            <div style={{ height: 1800 }} />
          </ScrollAndVoice>
        </div>,
      );
    });
    const scroller = document.querySelector("[data-app-scroll]");
    const row = document.querySelector('button[aria-label="Clipped row"]');
    const next = document.querySelector('button[aria-label="Next clipped row"]');
    Object.defineProperty(scroller, "clientHeight", { configurable: true, get() { return frameHeight; } });
    Object.defineProperty(scroller, "scrollHeight", { configurable: true, get() { return 2200; } });
    await act(async () => {
      scroller.scrollTop = 0;
      scroller.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 40 }));
      row.focus({ preventScroll: true });
    });
    assert.equal(scroller.scrollTop, 0, "the clamped wheel leaves the page still while focus is queued");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 200));
    });
    assert.ok(scroller.scrollTop > 0, "the settled clamped wheel reveals the focused row");
    const origin = scroller.scrollTop;
    await act(async () => {
      scroller.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 40 }));
      scroller.scrollTop = origin + 40;
      next.focus({ preventScroll: true });
    });
    const placed = scroller.scrollTop;
    assert.equal(document.activeElement, next, "the moving wheel leaves focus on the newly focused row");
    assert.equal(placed, origin + 40, "the moving wheel holds the offset while the new row is focused");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 200));
    });
    assert.equal(document.activeElement, next, "the settled moving wheel keeps focus on the newly focused row");
    assert.equal(scroller.scrollTop, placed, "the settled moving wheel keeps the offset");
    await act(async () => { root.unmount(); });
  } finally {
    releaseListeners();
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    dom.window.close();
  }
});

test("a cancelled touch during a wheel leaves a later programmatic scroll free of a wheel hold", async () => {
  const dom = installDom();
  delete dom.window.onscrollend;
  const frameHeight = 400;
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    const label = this.getAttribute?.("aria-label") || "";
    if (label === "Clipped row") {
      return { x: 16, y: 520, top: 520, left: 16, right: 220, bottom: 560, width: 204, height: 40, toJSON() { return this; } };
    }
    if (this.hasAttribute("data-app-scroll") || this.querySelector?.("[data-app-scroll]")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: frameHeight, width: 320, height: frameHeight, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  const releaseListeners = bindAppScrollListeners();
  const root = createRoot(document.getElementById("root"));
  try {
    await act(async () => {
      root.render(
        <div style={{ height: frameHeight, display: "flex", flexDirection: "column" }}>
          <ScrollAndVoice className="nh-app-scroll" scrollKey="member" onVoice={() => {}}>
            <button type="button" aria-label="Clipped row">Records</button>
            <div style={{ height: 1800 }} />
          </ScrollAndVoice>
        </div>,
      );
    });
    const scroller = document.querySelector("[data-app-scroll]");
    const row = document.querySelector('button[aria-label="Clipped row"]');
    Object.defineProperty(scroller, "clientHeight", { configurable: true, get() { return frameHeight; } });
    Object.defineProperty(scroller, "scrollHeight", { configurable: true, get() { return 2200; } });
    await act(async () => {
      scroller.scrollTop = 0;
      scroller.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 40 }));
      scroller.dispatchEvent(touch("touchstart", [{ identifier: 7 }]));
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      scroller.dispatchEvent(touch("touchcancel", [], [{ identifier: 7 }]));
      await new Promise((resolve) => setTimeout(resolve, 200));
    });
    const parked = scroller.scrollTop;
    await act(async () => {
      scroller.scrollTop = parked + 40;
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      row.focus({ preventScroll: true });
      await new Promise((resolve) => setTimeout(resolve, 200));
    });
    assert.equal(document.activeElement, row, "the programmatic scroll leaves focus on the clipped row");
    assert.ok(scroller.scrollTop > parked + 40, "a programmatic scroll after the cancelled touch reveals the focused row");
    await act(async () => { root.unmount(); });
  } finally {
    releaseListeners();
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    dom.window.close();
  }
});

test("a cancelled touch during a wheel settles with scrollend and leaves a later programmatic scroll free", async () => {
  const dom = installDom();
  const frameHeight = 400;
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    const label = this.getAttribute?.("aria-label") || "";
    if (label === "Clipped row") {
      return { x: 16, y: 520, top: 520, left: 16, right: 220, bottom: 560, width: 204, height: 40, toJSON() { return this; } };
    }
    if (this.hasAttribute("data-app-scroll") || this.querySelector?.("[data-app-scroll]")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: frameHeight, width: 320, height: frameHeight, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  const releaseListeners = bindAppScrollListeners();
  const root = createRoot(document.getElementById("root"));
  try {
    await act(async () => {
      root.render(
        <div style={{ height: frameHeight, display: "flex", flexDirection: "column" }}>
          <ScrollAndVoice className="nh-app-scroll" scrollKey="member" onVoice={() => {}}>
            <button type="button" aria-label="Clipped row">Records</button>
            <div style={{ height: 1800 }} />
          </ScrollAndVoice>
        </div>,
      );
    });
    const scroller = document.querySelector("[data-app-scroll]");
    const row = document.querySelector('button[aria-label="Clipped row"]');
    Object.defineProperty(scroller, "clientHeight", { configurable: true, get() { return frameHeight; } });
    Object.defineProperty(scroller, "scrollHeight", { configurable: true, get() { return 2200; } });
    await act(async () => {
      scroller.scrollTop = 0;
      scroller.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 40 }));
      scroller.dispatchEvent(touch("touchstart", [{ identifier: 7, target: scroller }]));
      scroller.dispatchEvent(touch("touchcancel", [], [{ identifier: 7, target: scroller }]));
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 200));
    });
    const parked = scroller.scrollTop;
    await act(async () => {
      scroller.scrollTop = parked + 40;
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      row.focus({ preventScroll: true });
      await new Promise((resolve) => setTimeout(resolve, 200));
    });
    assert.equal(document.activeElement, row, "the programmatic scroll leaves focus on the clipped row");
    assert.ok(scroller.scrollTop > parked + 40, "a programmatic scroll after the wheel idle reveals the focused row");
    await act(async () => { root.unmount(); });
  } finally {
    releaseListeners();
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    dom.window.close();
  }
});

test("a wheel idle keeps a live finger after a cancelled touch on the same wheel", async () => {
  const dom = installDom();
  const frameHeight = 400;
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    const label = this.getAttribute?.("aria-label") || "";
    if (label === "Clipped row") {
      return { x: 16, y: 520, top: 520, left: 16, right: 220, bottom: 560, width: 204, height: 40, toJSON() { return this; } };
    }
    if (this.hasAttribute("data-app-scroll") || this.querySelector?.("[data-app-scroll]")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: frameHeight, width: 320, height: frameHeight, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  const releaseListeners = bindAppScrollListeners();
  const root = createRoot(document.getElementById("root"));
  try {
    await act(async () => {
      root.render(
        <div style={{ height: frameHeight, display: "flex", flexDirection: "column" }}>
          <ScrollAndVoice className="nh-app-scroll" scrollKey="member" onVoice={() => {}}>
            <button type="button" aria-label="Clipped row">Records</button>
            <div style={{ height: 1800 }} />
          </ScrollAndVoice>
        </div>,
      );
    });
    const scroller = document.querySelector("[data-app-scroll]");
    const row = document.querySelector('button[aria-label="Clipped row"]');
    Object.defineProperty(scroller, "clientHeight", { configurable: true, get() { return frameHeight; } });
    Object.defineProperty(scroller, "scrollHeight", { configurable: true, get() { return 2200; } });
    await act(async () => {
      scroller.scrollTop = 0;
      scroller.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 40 }));
      scroller.dispatchEvent(touch("touchstart", [{ identifier: 7, target: scroller }, { identifier: 8, target: scroller }]));
      scroller.dispatchEvent(touch("touchcancel", [{ identifier: 8, target: scroller }], [{ identifier: 7, target: scroller }]));
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 200));
    });
    await act(async () => {
      row.focus({ preventScroll: true });
    });
    assert.equal(scroller.scrollTop, 0, "the live finger keeps the queued focus reveal at the wheel offset");
    await act(async () => {
      scroller.dispatchEvent(touch("touchend", [], [{ identifier: 8, target: scroller }]));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    assert.ok(scroller.scrollTop > 0, "the live finger's lift reveals the focused row");
    await act(async () => { root.unmount(); });
  } finally {
    releaseListeners();
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    dom.window.close();
  }
});

test("a page wheel that ends before the nested touch scroll lets a later programmatic scroll reveal the row", async () => {
  const dom = installDom();
  const frameHeight = 400;
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    const label = this.getAttribute?.("aria-label") || "";
    if (label === "Clipped row") {
      return { x: 16, y: 520, top: 520, left: 16, right: 220, bottom: 560, width: 204, height: 40, toJSON() { return this; } };
    }
    if (this.hasAttribute("data-app-scroll") || this.querySelector?.("[data-app-scroll]")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: frameHeight, width: 320, height: frameHeight, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  const releaseListeners = bindAppScrollListeners();
  const root = createRoot(document.getElementById("root"));
  try {
    await act(async () => {
      root.render(
        <div style={{ height: frameHeight, display: "flex", flexDirection: "column" }}>
          <ScrollAndVoice className="nh-app-scroll" scrollKey="member" onVoice={() => {}}>
            <div data-family-strip style={{ overflowX: "auto", overflowY: "hidden", width: 160, height: 40 }}>
              <div style={{ width: 640, height: 40 }}>Family</div>
            </div>
            <button type="button" aria-label="Clipped row">Records</button>
            <div style={{ height: 1800 }} />
          </ScrollAndVoice>
        </div>,
      );
    });
    const scroller = document.querySelector("[data-app-scroll]");
    const strip = document.querySelector("[data-family-strip]");
    const row = document.querySelector('button[aria-label="Clipped row"]');
    Object.defineProperty(strip, "clientWidth", { configurable: true, value: 160 });
    Object.defineProperty(strip, "scrollWidth", { configurable: true, value: 640 });
    Object.defineProperty(strip, "clientHeight", { configurable: true, value: 40 });
    Object.defineProperty(strip, "scrollHeight", { configurable: true, value: 40 });
    Object.defineProperty(scroller, "clientHeight", { configurable: true, get() { return frameHeight; } });
    Object.defineProperty(scroller, "scrollHeight", { configurable: true, get() { return 2200; } });
    await act(async () => {
      scroller.scrollTop = 0;
      scroller.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 40 }));
      strip.dispatchEvent(touch("touchstart", [{ identifier: 7, target: strip }]));
      strip.scrollLeft = 36;
      strip.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      strip.dispatchEvent(touch("touchcancel", [], [{ identifier: 7, target: strip }]));
      await new Promise((resolve) => setTimeout(resolve, 200));
      strip.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
    });
    const parked = scroller.scrollTop;
    await act(async () => {
      scroller.scrollTop = parked + 40;
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      row.focus({ preventScroll: true });
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    assert.equal(document.activeElement, row, "the programmatic scroll leaves focus on the clipped row");
    assert.ok(scroller.scrollTop > parked + 40, "the programmatic scroll after the nested touch scroll reveals the focused row");
    await act(async () => { root.unmount(); });
  } finally {
    releaseListeners();
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    dom.window.close();
  }
});

test("a page wheel that goes idle before the touch cancel lets a later programmatic scroll reveal the row", async () => {
  const dom = installDom();
  const frameHeight = 400;
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    const label = this.getAttribute?.("aria-label") || "";
    if (label === "Clipped row") {
      return { x: 16, y: 520, top: 520, left: 16, right: 220, bottom: 560, width: 204, height: 40, toJSON() { return this; } };
    }
    if (this.hasAttribute("data-app-scroll") || this.querySelector?.("[data-app-scroll]")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: frameHeight, width: 320, height: frameHeight, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  const releaseListeners = bindAppScrollListeners();
  const root = createRoot(document.getElementById("root"));
  try {
    await act(async () => {
      root.render(
        <div style={{ height: frameHeight, display: "flex", flexDirection: "column" }}>
          <ScrollAndVoice className="nh-app-scroll" scrollKey="member" onVoice={() => {}}>
            <div data-family-strip style={{ overflowX: "auto", overflowY: "hidden", width: 160, height: 40 }}>
              <div style={{ width: 640, height: 40 }}>Family</div>
            </div>
            <button type="button" aria-label="Clipped row">Records</button>
            <div style={{ height: 1800 }} />
          </ScrollAndVoice>
        </div>,
      );
    });
    const scroller = document.querySelector("[data-app-scroll]");
    const strip = document.querySelector("[data-family-strip]");
    const row = document.querySelector('button[aria-label="Clipped row"]');
    Object.defineProperty(strip, "clientWidth", { configurable: true, value: 160 });
    Object.defineProperty(strip, "scrollWidth", { configurable: true, value: 640 });
    Object.defineProperty(strip, "clientHeight", { configurable: true, value: 40 });
    Object.defineProperty(strip, "scrollHeight", { configurable: true, value: 40 });
    Object.defineProperty(scroller, "clientHeight", { configurable: true, get() { return frameHeight; } });
    Object.defineProperty(scroller, "scrollHeight", { configurable: true, get() { return 2200; } });
    await act(async () => {
      scroller.scrollTop = 0;
      scroller.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 40 }));
      strip.dispatchEvent(touch("touchstart", [{ identifier: 7, target: strip }]));
      strip.scrollLeft = 36;
      strip.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 200));
      strip.dispatchEvent(touch("touchcancel", [], [{ identifier: 7, target: strip }]));
      strip.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
    });
    const parked = scroller.scrollTop;
    await act(async () => {
      scroller.scrollTop = parked + 40;
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      row.focus({ preventScroll: true });
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    assert.equal(document.activeElement, row, "the programmatic scroll leaves focus on the clipped row");
    assert.ok(scroller.scrollTop > parked + 40, "the programmatic scroll after the wheel idle and the touch cancel reveals the focused row");
    await act(async () => { root.unmount(); });
  } finally {
    releaseListeners();
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    dom.window.close();
  }
});

test("a page wheel that goes idle before a touch cancel on that same page lets a later programmatic scroll reveal the row", async () => {
  const dom = installDom();
  const frameHeight = 400;
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    const label = this.getAttribute?.("aria-label") || "";
    if (label === "Clipped row") {
      return { x: 16, y: 520, top: 520, left: 16, right: 220, bottom: 560, width: 204, height: 40, toJSON() { return this; } };
    }
    if (this.hasAttribute("data-app-scroll") || this.querySelector?.("[data-app-scroll]")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: frameHeight, width: 320, height: frameHeight, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  const releaseListeners = bindAppScrollListeners();
  const root = createRoot(document.getElementById("root"));
  try {
    await act(async () => {
      root.render(
        <div style={{ height: frameHeight, display: "flex", flexDirection: "column" }}>
          <ScrollAndVoice className="nh-app-scroll" scrollKey="member" onVoice={() => {}}>
            <button type="button" aria-label="Clipped row">Records</button>
            <div style={{ height: 1800 }} />
          </ScrollAndVoice>
        </div>,
      );
    });
    const scroller = document.querySelector("[data-app-scroll]");
    const row = document.querySelector('button[aria-label="Clipped row"]');
    Object.defineProperty(scroller, "clientHeight", { configurable: true, get() { return frameHeight; } });
    Object.defineProperty(scroller, "scrollHeight", { configurable: true, get() { return 2200; } });
    await act(async () => {
      scroller.scrollTop = 0;
      scroller.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 40 }));
      scroller.dispatchEvent(touch("touchstart", [{ identifier: 7, target: scroller }]));
      scroller.scrollTop = 24;
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 200));
      scroller.dispatchEvent(touch("touchcancel", [], [{ identifier: 7, target: scroller }]));
    });
    const parked = scroller.scrollTop;
    await act(async () => {
      scroller.scrollTop = parked + 40;
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      row.focus({ preventScroll: true });
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    assert.equal(document.activeElement, row, "the programmatic scroll leaves focus on the clipped row");
    assert.ok(scroller.scrollTop > parked + 40, "the programmatic scroll after the same-page touch cancel reveals the focused row");
    await act(async () => { root.unmount(); });
  } finally {
    releaseListeners();
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    dom.window.close();
  }
});

test("a page wheel that goes idle before a touch cancel keeps the other finger on that same page", async () => {
  const dom = installDom();
  const frameHeight = 400;
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    const label = this.getAttribute?.("aria-label") || "";
    if (label === "Clipped row") {
      return { x: 16, y: 520, top: 520, left: 16, right: 220, bottom: 560, width: 204, height: 40, toJSON() { return this; } };
    }
    if (this.hasAttribute("data-app-scroll") || this.querySelector?.("[data-app-scroll]")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: frameHeight, width: 320, height: frameHeight, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  const releaseListeners = bindAppScrollListeners();
  const root = createRoot(document.getElementById("root"));
  try {
    await act(async () => {
      root.render(
        <div style={{ height: frameHeight, display: "flex", flexDirection: "column" }}>
          <ScrollAndVoice className="nh-app-scroll" scrollKey="member" onVoice={() => {}}>
            <button type="button" aria-label="Clipped row">Records</button>
            <div style={{ height: 1800 }} />
          </ScrollAndVoice>
        </div>,
      );
    });
    const scroller = document.querySelector("[data-app-scroll]");
    const row = document.querySelector('button[aria-label="Clipped row"]');
    Object.defineProperty(scroller, "clientHeight", { configurable: true, get() { return frameHeight; } });
    Object.defineProperty(scroller, "scrollHeight", { configurable: true, get() { return 2200; } });
    await act(async () => {
      scroller.scrollTop = 0;
      scroller.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 40 }));
      scroller.dispatchEvent(touch("touchstart", [{ identifier: 7, target: scroller }, { identifier: 8, target: scroller }]));
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 200));
      scroller.dispatchEvent(touch("touchcancel", [{ identifier: 8, target: scroller }], [{ identifier: 7, target: scroller }]));
    });
    await act(async () => {
      row.focus({ preventScroll: true });
    });
    assert.equal(scroller.scrollTop, 0, "the other finger keeps the queued focus reveal at the wheel offset");
    await act(async () => {
      scroller.dispatchEvent(touch("touchend", [], [{ identifier: 8, target: scroller }]));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    assert.ok(scroller.scrollTop > 0, "the other finger's lift reveals the focused row");
    await act(async () => { root.unmount(); });
  } finally {
    releaseListeners();
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    dom.window.close();
  }
});

test("a page wheel that goes idle before pointercancel keeps the takeover until the first scroll", async () => {
  const dom = installDom();
  const frameHeight = 400;
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    const label = this.getAttribute?.("aria-label") || "";
    if (label === "Clipped row") {
      return { x: 16, y: 520, top: 520, left: 16, right: 220, bottom: 560, width: 204, height: 40, toJSON() { return this; } };
    }
    if (this.hasAttribute("data-app-scroll") || this.querySelector?.("[data-app-scroll]")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: frameHeight, width: 320, height: frameHeight, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  const pointer = (type) => new dom.window.PointerEvent(type, { bubbles: true, button: 0, pointerId: 7, isPrimary: true, pointerType: "touch" });
  const releaseListeners = bindAppScrollListeners();
  const root = createRoot(document.getElementById("root"));
  try {
    await act(async () => {
      root.render(
        <div style={{ height: frameHeight, display: "flex", flexDirection: "column" }}>
          <ScrollAndVoice className="nh-app-scroll" scrollKey="member" onVoice={() => {}}>
            <button type="button" aria-label="Clipped row">Records</button>
            <div style={{ height: 1800 }} />
          </ScrollAndVoice>
        </div>,
      );
    });
    const scroller = document.querySelector("[data-app-scroll]");
    const row = document.querySelector('button[aria-label="Clipped row"]');
    Object.defineProperty(scroller, "clientHeight", { configurable: true, get() { return frameHeight; } });
    Object.defineProperty(scroller, "scrollHeight", { configurable: true, get() { return 2200; } });
    await act(async () => {
      scroller.scrollTop = 0;
      scroller.dispatchEvent(pointer("pointerdown"));
      scroller.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 40 }));
      scroller.dispatchEvent(touch("touchstart", [{ identifier: 7, target: scroller }]));
      await new Promise((resolve) => setTimeout(resolve, 200));
      scroller.dispatchEvent(pointer("pointercancel"));
      scroller.dispatchEvent(touch("touchcancel", [], [{ identifier: 7, target: scroller }]));
      row.focus({ preventScroll: true });
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    assert.equal(scroller.scrollTop, 0, "the queued focus reveal waits while the pointercancel takeover is pending");
    await act(async () => {
      scroller.scrollTop = 40;
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 200));
    });
    assert.equal(scroller.scrollTop, 40, "the first scroll after pointercancel keeps the queued focus reveal at that offset");
    await act(async () => { root.unmount(); });
  } finally {
    releaseListeners();
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    dom.window.close();
  }
});

test("a wheel scroll that crosses the docking line docks the voice button when the wheel settles", async () => {
  const dom = installDom();
  const style = document.createElement("style");
  style.textContent = ".nh-app-scroll { box-sizing: border-box; padding-bottom: 96px; scroll-padding-bottom: 96px; }";
  document.head.appendChild(style);
  let frameHeight = 400;
  const observers = [];
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; observers.push(this); }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll") || this.querySelector?.("[data-app-scroll]")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: frameHeight, width: 320, height: frameHeight, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const releaseListeners = bindAppScrollListeners();
  const root = createRoot(document.getElementById("root"));
  try {
    await act(async () => {
      root.render(
        <div style={{ height: 400, display: "flex", flexDirection: "column" }}>
          <ScrollAndVoice className="nh-app-scroll" scrollKey="member" onVoice={() => {}}>
            <button type="button">Member</button>
            <div style={{ height: 1800 }} />
          </ScrollAndVoice>
        </div>,
      );
    });
    const scroller = document.querySelector("[data-app-scroll]");
    const voice = document.querySelector('button[aria-label="Voice assistant"]');
    const notify = () => {
      observers.forEach((observer) => observer.callback([{ target: scroller, contentRect: scroller.getBoundingClientRect() }]));
    };
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the tall screen starts with the voice button floating");
    await act(async () => {
      scroller.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 40 }));
      frameHeight = 80;
      notify();
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the voice button stays floating while the wheel scroll holds the short screen");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 200));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "true", "the voice button docks when the wheel scroll settles");
    await act(async () => { root.unmount(); });
  } finally {
    releaseListeners();
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    dom.window.close();
  }
});

test("a child scrollend leaves the outer wheel hold active", async () => {
  const dom = installDom();
  const style = document.createElement("style");
  style.textContent = ".nh-app-scroll { box-sizing: border-box; padding-bottom: 96px; scroll-padding-bottom: 96px; }";
  document.head.appendChild(style);
  let frameHeight = 400;
  const observers = [];
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; observers.push(this); }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll") || this.querySelector?.("[data-app-scroll]")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: frameHeight, width: 320, height: frameHeight, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const releaseListeners = bindAppScrollListeners();
  const root = createRoot(document.getElementById("root"));
  try {
    await act(async () => {
      root.render(
        <div style={{ height: 400, display: "flex", flexDirection: "column" }}>
          <ScrollAndVoice className="nh-app-scroll" scrollKey="member" onVoice={() => {}}>
            <div data-strip style={{ overflow: "auto", height: 48 }}>
              <div style={{ height: 240 }} />
            </div>
            <button type="button">Member</button>
            <div style={{ height: 1800 }} />
          </ScrollAndVoice>
        </div>,
      );
    });
    const scroller = document.querySelector("[data-app-scroll]");
    const strip = document.querySelector("[data-strip]");
    const voice = document.querySelector('button[aria-label="Voice assistant"]');
    const notify = () => {
      observers.forEach((observer) => observer.callback([{ target: scroller, contentRect: scroller.getBoundingClientRect() }]));
    };
    await act(async () => {
      scroller.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 40 }));
      frameHeight = 80;
      notify();
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the wheel holds the dock while the short screen is queued");
    await act(async () => {
      strip.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
      scroller.scrollTop = 48;
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "a child scrollend leaves the outer wheel hold active");
    assert.equal(scroller.scrollTop, 48, "the outer page keeps the offset from the scroll that follows the child scrollend");
    await act(async () => {
      scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "true", "the outer scrollend docks the voice button when the wheel settles");
    assert.equal(scroller.scrollTop, 48, "the settled outer wheel keeps the offset from the outer scroll");
    await act(async () => { root.unmount(); });
  } finally {
    releaseListeners();
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    dom.window.close();
  }
});

test("a family strip keeps its own scroll hold while the page stays still", async () => {
  const dom = installDom();
  const style = document.createElement("style");
  style.textContent = ".nh-app-scroll { box-sizing: border-box; padding-bottom: 96px; scroll-padding-bottom: 96px; }";
  document.head.appendChild(style);
  let frameHeight = 400;
  const observers = [];
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; observers.push(this); }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    const label = this.getAttribute?.("aria-label") || "";
    if (label === "Clipped row") {
      return { x: 16, y: 520, top: 520, left: 16, right: 220, bottom: 560, width: 204, height: 40, toJSON() { return this; } };
    }
    if (this.hasAttribute("data-app-scroll") || this.querySelector?.("[data-app-scroll]")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: frameHeight, width: 320, height: frameHeight, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const releaseListeners = bindAppScrollListeners();
  const root = createRoot(document.getElementById("root"));
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  try {
    await act(async () => {
      root.render(
        <div style={{ height: 400, display: "flex", flexDirection: "column" }}>
          <ScrollAndVoice className="nh-app-scroll" scrollKey="member" onVoice={() => {}}>
            <div data-family-strip style={{ overflowX: "auto", overflowY: "hidden", width: 160, height: 40 }}>
              <div data-family-chip style={{ width: 640, height: 40 }}>Family</div>
            </div>
            <button type="button" aria-label="Clipped row">Records</button>
            <div style={{ height: 1800 }} />
          </ScrollAndVoice>
        </div>,
      );
    });
    const scroller = document.querySelector("[data-app-scroll]");
    const strip = document.querySelector("[data-family-strip]");
    const chip = document.querySelector("[data-family-chip]");
    const row = document.querySelector('button[aria-label="Clipped row"]');
    const voice = document.querySelector('button[aria-label="Voice assistant"]');
    Object.defineProperty(strip, "clientWidth", { configurable: true, value: 160 });
    Object.defineProperty(strip, "scrollWidth", { configurable: true, value: 640 });
    Object.defineProperty(strip, "clientHeight", { configurable: true, value: 40 });
    Object.defineProperty(strip, "scrollHeight", { configurable: true, value: 40 });
    Object.defineProperty(scroller, "clientHeight", { configurable: true, get() { return frameHeight; } });
    Object.defineProperty(scroller, "scrollHeight", { configurable: true, value: 2200 });
    const notify = () => {
      observers.forEach((observer) => observer.callback([{ target: scroller, contentRect: scroller.getBoundingClientRect() }]));
    };
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the tall screen starts with the voice button floating");
    await act(async () => {
      chip.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaX: 40 }));
      frameHeight = 80;
      notify();
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the family strip wheel holds the dock on the short screen");
    assert.equal(scroller.scrollTop, 0, "the family strip wheel leaves the page still");
    await act(async () => {
      strip.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "true", "the family strip scrollend docks the voice button");
    assert.equal(scroller.scrollTop, 0, "the family strip scrollend leaves the page still");
    await act(async () => {
      frameHeight = 400;
      notify();
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the tall screen floats the voice button after the family strip settles");
    await act(async () => {
      chip.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaX: 40 }));
      frameHeight = 80;
      notify();
      row.focus({ preventScroll: true });
    });
    assert.equal(scroller.scrollTop, 0, "focus during the family strip wheel leaves the page still");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 80));
      strip.scrollLeft = 48;
      strip.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 80));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "a scroll on the family strip keeps the voice button floating");
    assert.equal(scroller.scrollTop, 0, "a moving family strip keeps the page still while the wheel hold is refreshed");
    await act(async () => {
      strip.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "true", "the refreshed family strip docks the voice button when its scroll ends");
    assert.equal(document.activeElement, row, "the settled family strip keeps focus on the clipped row");
    assert.equal(scroller.scrollTop, 0, "the settled family strip keeps the page still");
    await act(async () => {
      frameHeight = 400;
      notify();
    });
    const parked = scroller.scrollTop;
    await act(async () => {
      strip.dispatchEvent(touch("touchstart", [{ identifier: 4, target: strip }]));
      strip.dispatchEvent(pointerEvent(dom, "pointerdown", 4));
      frameHeight = 80;
      notify();
      strip.dispatchEvent(pointerEvent(dom, "pointercancel", 4));
      strip.dispatchEvent(touch("touchcancel", [], [{ identifier: 4, target: strip }]));
      strip.scrollLeft = 96;
      strip.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 150));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "a touch scroll on the family strip keeps the voice button floating past the takeover");
    assert.equal(scroller.scrollTop, parked, "a touch scroll on the family strip keeps the page still");
    await act(async () => {
      strip.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
      strip.dispatchEvent(touch("touchend", [], [{ identifier: 4, target: strip }]));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "true", "the family strip touch scroll docks the voice button when the strip settles");
    assert.equal(scroller.scrollTop, parked, "the settled family strip touch scroll keeps the page still");
    await act(async () => { root.unmount(); });
  } finally {
    releaseListeners();
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    dom.window.close();
  }
});

test("removing a nested scroller before scrollend resumes the queued dock", async () => {
  const dom = installDom();
  const style = document.createElement("style");
  style.textContent = ".nh-app-scroll { box-sizing: border-box; padding-bottom: 96px; scroll-padding-bottom: 96px; }";
  document.head.appendChild(style);
  let frameHeight = 400;
  const observers = [];
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; observers.push(this); }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll") || this.querySelector?.("[data-app-scroll]")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: frameHeight, width: 320, height: frameHeight, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const releaseListeners = bindAppScrollListeners();
  const root = createRoot(document.getElementById("root"));
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  try {
    await act(async () => {
      root.render(
        <div style={{ height: 400, display: "flex", flexDirection: "column" }}>
          <ScrollAndVoice className="nh-app-scroll" scrollKey="member" onVoice={() => {}}>
            <div data-family-strip style={{ overflowX: "auto", overflowY: "hidden", width: 160, height: 40 }}>
              <div style={{ width: 640, height: 40 }}>Family</div>
            </div>
            <div style={{ height: 1800 }} />
          </ScrollAndVoice>
        </div>,
      );
    });
    const scroller = document.querySelector("[data-app-scroll]");
    const strip = document.querySelector("[data-family-strip]");
    const voice = document.querySelector('button[aria-label="Voice assistant"]');
    Object.defineProperty(strip, "clientWidth", { configurable: true, value: 160 });
    Object.defineProperty(strip, "scrollWidth", { configurable: true, value: 640 });
    Object.defineProperty(strip, "clientHeight", { configurable: true, value: 40 });
    Object.defineProperty(strip, "scrollHeight", { configurable: true, value: 40 });
    const notify = () => {
      observers.forEach((observer) => observer.callback([{ target: scroller, contentRect: scroller.getBoundingClientRect() }]));
    };
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the tall screen starts with the voice button floating");
    await act(async () => {
      strip.dispatchEvent(touch("touchstart", [{ identifier: 6, target: strip }]));
      strip.dispatchEvent(pointerEvent(dom, "pointerdown", 6));
      strip.scrollLeft = 32;
      strip.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      frameHeight = 80;
      notify();
      strip.dispatchEvent(pointerEvent(dom, "pointerup", 6));
      strip.dispatchEvent(touch("touchend", [], [{ identifier: 6, target: strip }]));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the family strip keeps the voice button floating after the touch ends and before scrollend");
    await act(async () => {
      strip.remove();
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "true", "removing the family strip before scrollend docks the voice button");
    await act(async () => {
      frameHeight = 400;
      notify();
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the tall screen floats the voice button after the detached strip settles");
    await act(async () => {
      scroller.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 40 }));
      frameHeight = 80;
      notify();
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "a later wheel keeps the voice button floating on the same tab");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 200));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "true", "the later wheel docks the voice button when it settles");
    await act(async () => { root.unmount(); });
  } finally {
    releaseListeners();
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    dom.window.close();
  }
});

test("a pointer cancel without a touch settles the queued dock when the nested scroller leaves", async () => {
  const dom = installDom();
  const style = document.createElement("style");
  style.textContent = ".nh-app-scroll { box-sizing: border-box; padding-bottom: 96px; scroll-padding-bottom: 96px; }";
  document.head.appendChild(style);
  let frameHeight = 400;
  const observers = [];
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; observers.push(this); }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll") || this.querySelector?.("[data-app-scroll]")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: frameHeight, width: 320, height: frameHeight, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const releaseListeners = bindAppScrollListeners();
  const root = createRoot(document.getElementById("root"));
  try {
    await act(async () => {
      root.render(
        <div style={{ height: 400, display: "flex", flexDirection: "column" }}>
          <ScrollAndVoice className="nh-app-scroll" scrollKey="member" onVoice={() => {}}>
            <div data-family-strip style={{ overflowX: "auto", overflowY: "hidden", width: 160, height: 40 }}>
              <div style={{ width: 640, height: 40 }}>Family</div>
            </div>
            <div style={{ height: 1800 }} />
          </ScrollAndVoice>
        </div>,
      );
    });
    const scroller = document.querySelector("[data-app-scroll]");
    const strip = document.querySelector("[data-family-strip]");
    const voice = document.querySelector('button[aria-label="Voice assistant"]');
    Object.defineProperty(strip, "clientWidth", { configurable: true, value: 160 });
    Object.defineProperty(strip, "scrollWidth", { configurable: true, value: 640 });
    Object.defineProperty(strip, "clientHeight", { configurable: true, value: 40 });
    Object.defineProperty(strip, "scrollHeight", { configurable: true, value: 40 });
    const notify = () => {
      observers.forEach((observer) => observer.callback([{ target: scroller, contentRect: scroller.getBoundingClientRect() }]));
    };
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the tall screen starts with the voice button floating");
    await act(async () => {
      strip.dispatchEvent(pointerEvent(dom, "pointerdown", 8));
      strip.dispatchEvent(pointerEvent(dom, "pointercancel", 8));
      strip.scrollLeft = 24;
      strip.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      frameHeight = 80;
      notify();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the pointer cancel keeps the voice button floating while the family strip is scrolling");
    await act(async () => {
      strip.remove();
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "true", "removing the family strip after a pointer cancel docks the voice button");
    await act(async () => {
      frameHeight = 400;
      notify();
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the tall screen floats the voice button after the pointer-cancel strip leaves");
    await act(async () => {
      scroller.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 40 }));
      frameHeight = 80;
      notify();
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the next wheel keeps the voice button floating on the same tab");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 200));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "true", "the next wheel docks the voice button when it settles");
    await act(async () => { root.unmount(); });
  } finally {
    releaseListeners();
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    dom.window.close();
  }
});

test("a pointer cancel on a tracked family strip resumes the queued dock when that strip leaves", async () => {
  const dom = installDom();
  const style = document.createElement("style");
  style.textContent = ".nh-app-scroll { box-sizing: border-box; padding-bottom: 96px; scroll-padding-bottom: 96px; }";
  document.head.appendChild(style);
  let frameHeight = 400;
  const observers = [];
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; observers.push(this); }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll") || this.querySelector?.("[data-app-scroll]")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: frameHeight, width: 320, height: frameHeight, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const releaseListeners = bindAppScrollListeners();
  const root = createRoot(document.getElementById("root"));
  try {
    await act(async () => {
      root.render(
        <div style={{ height: 400, display: "flex", flexDirection: "column" }}>
          <ScrollAndVoice className="nh-app-scroll" scrollKey="member" onVoice={() => {}}>
            <div data-family-strip style={{ overflowX: "auto", overflowY: "hidden", width: 160, height: 40 }}>
              <div style={{ width: 640, height: 40 }}>Family</div>
            </div>
            <div style={{ height: 1800 }} />
          </ScrollAndVoice>
        </div>,
      );
    });
    const scroller = document.querySelector("[data-app-scroll]");
    const strip = document.querySelector("[data-family-strip]");
    const voice = document.querySelector('button[aria-label="Voice assistant"]');
    Object.defineProperty(strip, "clientWidth", { configurable: true, value: 160 });
    Object.defineProperty(strip, "scrollWidth", { configurable: true, value: 640 });
    Object.defineProperty(strip, "clientHeight", { configurable: true, value: 40 });
    Object.defineProperty(strip, "scrollHeight", { configurable: true, value: 40 });
    const notify = () => {
      observers.forEach((observer) => observer.callback([{ target: scroller, contentRect: scroller.getBoundingClientRect() }]));
    };
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the tall screen starts with the voice button floating");
    await act(async () => {
      strip.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaX: 40 }));
      frameHeight = 80;
      notify();
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the family strip wheel holds the voice button floating");
    await act(async () => {
      strip.dispatchEvent(pointerEvent(dom, "pointerdown", 9));
      strip.dispatchEvent(pointerEvent(dom, "pointercancel", 9));
      strip.remove();
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "true", "removing the tracked family strip after a pointer cancel docks the voice button");
    await act(async () => {
      frameHeight = 400;
      notify();
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the tall screen floats the voice button after the pointer-cancel strip leaves");
    await act(async () => {
      scroller.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 40 }));
      frameHeight = 80;
      notify();
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the next wheel keeps the voice button floating on the same tab");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 200));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "true", "the next wheel docks the voice button when it settles");
    await act(async () => { root.unmount(); });
  } finally {
    releaseListeners();
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    dom.window.close();
  }
});

test("a removed family strip settles a cancelled contact and keeps a finger that stays down", async () => {
  const dom = installDom();
  const style = document.createElement("style");
  style.textContent = ".nh-app-scroll { box-sizing: border-box; padding-bottom: 96px; scroll-padding-bottom: 96px; }";
  document.head.appendChild(style);
  let frameHeight = 400;
  const observers = [];
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; observers.push(this); }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll") || this.querySelector?.("[data-app-scroll]")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: frameHeight, width: 320, height: frameHeight, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const releaseListeners = bindAppScrollListeners();
  const root = createRoot(document.getElementById("root"));
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  try {
    await act(async () => {
      root.render(
        <div style={{ height: 400, display: "flex", flexDirection: "column" }}>
          <ScrollAndVoice className="nh-app-scroll" scrollKey="member" onVoice={() => {}}>
            <div data-family-strip style={{ overflowX: "auto", overflowY: "hidden", width: 160, height: 40 }}>
              <div style={{ width: 640, height: 40 }}>Family</div>
            </div>
            <button type="button" data-stay>Stay</button>
            <div style={{ height: 1800 }} />
          </ScrollAndVoice>
        </div>,
      );
    });
    const scroller = document.querySelector("[data-app-scroll]");
    const strip = document.querySelector("[data-family-strip]");
    const stay = document.querySelector("[data-stay]");
    const voice = document.querySelector('button[aria-label="Voice assistant"]');
    Object.defineProperty(strip, "clientWidth", { configurable: true, value: 160 });
    Object.defineProperty(strip, "scrollWidth", { configurable: true, value: 640 });
    Object.defineProperty(strip, "clientHeight", { configurable: true, value: 40 });
    Object.defineProperty(strip, "scrollHeight", { configurable: true, value: 40 });
    const notify = () => {
      observers.forEach((observer) => observer.callback([{ target: scroller, contentRect: scroller.getBoundingClientRect() }]));
    };
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the tall screen starts with the voice button floating");
    await act(async () => {
      stay.dispatchEvent(touch("touchstart", [{ identifier: 6, target: stay }]));
      stay.dispatchEvent(touch("touchstart", [{ identifier: 6, target: stay }, { identifier: 7, target: stay }], [{ identifier: 7, target: stay }]));
      strip.scrollLeft = 32;
      strip.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      stay.dispatchEvent(touch("touchcancel", [{ identifier: 7, target: stay }], [{ identifier: 6, target: stay }]));
      strip.scrollLeft = 64;
      strip.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      frameHeight = 80;
      notify();
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the cancelled contact keeps the voice button floating while the family strip is tracked");
    await act(async () => {
      strip.remove();
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "removing the family strip keeps the voice button floating while a finger stays down");
    await act(async () => {
      stay.dispatchEvent(touch("touchend", [{ identifier: 6, target: stay }], [{ identifier: 7, target: stay }]));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the cancelled contact keeps the voice button floating after the other finger lifts");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 900));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "true", "the cancelled contact docks the voice button after the family strip leaves");
    await act(async () => {
      frameHeight = 400;
      notify();
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the tall screen floats the voice button after the cancelled contact settles");
    await act(async () => {
      scroller.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 40 }));
      frameHeight = 80;
      notify();
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the next wheel keeps the voice button floating on the same tab");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 200));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "true", "the next wheel docks the voice button when it settles");
    await act(async () => { root.unmount(); });
  } finally {
    releaseListeners();
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    dom.window.close();
  }
});

test("removing a touched child keeps the parent scroll hold until that scroll ends", async () => {
  const dom = installDom();
  const style = document.createElement("style");
  style.textContent = ".nh-app-scroll { box-sizing: border-box; padding-bottom: 96px; scroll-padding-bottom: 96px; }";
  document.head.appendChild(style);
  let frameHeight = 400;
  const observers = [];
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; observers.push(this); }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll") || this.querySelector?.("[data-app-scroll]")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: frameHeight, width: 320, height: frameHeight, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const releaseListeners = bindAppScrollListeners();
  const root = createRoot(document.getElementById("root"));
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  try {
    await act(async () => {
      root.render(
        <div style={{ height: 400, display: "flex", flexDirection: "column" }}>
          <ScrollAndVoice className="nh-app-scroll" scrollKey="member" onVoice={() => {}}>
            <button type="button" data-row>Row</button>
            <div style={{ height: 1800 }} />
          </ScrollAndVoice>
        </div>,
      );
    });
    const scroller = document.querySelector("[data-app-scroll]");
    const row = document.querySelector("[data-row]");
    const voice = document.querySelector('button[aria-label="Voice assistant"]');
    const notify = () => {
      observers.forEach((observer) => observer.callback([{ target: scroller, contentRect: scroller.getBoundingClientRect() }]));
    };
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the tall screen starts with the voice button floating");
    await act(async () => {
      row.dispatchEvent(touch("touchstart", [{ identifier: 3, target: row }]));
      scroller.scrollTop = 48;
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      frameHeight = 80;
      notify();
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the parent scroll keeps the voice button floating");
    assert.equal(scroller.scrollTop, 48, "the parent scroll keeps its offset");
    await act(async () => {
      row.remove();
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "removing the touched row keeps the voice button floating while the parent scrolls");
    assert.equal(scroller.scrollTop, 48, "removing the touched row keeps the parent offset");
    await act(async () => {
      scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "true", "the parent scrollend docks the voice button");
    assert.equal(scroller.scrollTop, 48, "the parent scrollend keeps its offset");
    await act(async () => {
      frameHeight = 400;
      notify();
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the tall screen floats the voice button after the parent scroll ends");
    await act(async () => {
      scroller.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 40 }));
      frameHeight = 80;
      notify();
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the next wheel keeps the voice button floating on the same tab");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 200));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "true", "the next wheel docks the voice button when it settles");
    await act(async () => { root.unmount(); });
  } finally {
    releaseListeners();
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    dom.window.close();
  }
});

test("removing a touched child before the first scroll keeps the parent takeover until scrollend", async () => {
  const dom = installDom();
  const style = document.createElement("style");
  style.textContent = ".nh-app-scroll { box-sizing: border-box; padding-bottom: 96px; scroll-padding-bottom: 96px; }";
  document.head.appendChild(style);
  let frameHeight = 400;
  const observers = [];
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; observers.push(this); }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll") || this.querySelector?.("[data-app-scroll]")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: frameHeight, width: 320, height: frameHeight, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const releaseListeners = bindAppScrollListeners();
  const root = createRoot(document.getElementById("root"));
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  try {
    await act(async () => {
      root.render(
        <div style={{ height: 400, display: "flex", flexDirection: "column" }}>
          <ScrollAndVoice className="nh-app-scroll" scrollKey="member" onVoice={() => {}}>
            <button type="button" data-row>Row</button>
            <div style={{ height: 1800 }} />
          </ScrollAndVoice>
        </div>,
      );
    });
    const scroller = document.querySelector("[data-app-scroll]");
    const row = document.querySelector("[data-row]");
    const voice = document.querySelector('button[aria-label="Voice assistant"]');
    const notify = () => {
      observers.forEach((observer) => observer.callback([{ target: scroller, contentRect: scroller.getBoundingClientRect() }]));
    };
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the tall screen starts with the voice button floating");
    await act(async () => {
      row.dispatchEvent(touch("touchstart", [{ identifier: 5, target: row }]));
      row.dispatchEvent(pointerEvent(dom, "pointerdown", 5));
      row.dispatchEvent(pointerEvent(dom, "pointercancel", 5));
      frameHeight = 80;
      notify();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the pointer cancel keeps the voice button floating before the parent scrolls");
    await act(async () => {
      row.remove();
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "removing the touched row before the first scroll keeps the voice button floating");
    await act(async () => {
      scroller.scrollTop = 48;
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the first parent scroll keeps the voice button floating");
    assert.equal(scroller.scrollTop, 48, "the first parent scroll keeps its offset");
    await act(async () => {
      scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "true", "the parent scrollend docks the voice button");
    assert.equal(scroller.scrollTop, 48, "the parent scrollend keeps its offset");
    await act(async () => {
      frameHeight = 400;
      notify();
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the tall screen floats the voice button after the parent scroll ends");
    await act(async () => {
      scroller.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 40 }));
      frameHeight = 80;
      notify();
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the next wheel keeps the voice button floating on the same tab");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 200));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "true", "the next wheel docks the voice button when it settles");
    await act(async () => { root.unmount(); });
  } finally {
    releaseListeners();
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    dom.window.close();
  }
});

test("a parent scroll after the pointer-cancel cutoff keeps the detached takeover until scrollend", async () => {
  const dom = installDom();
  const style = document.createElement("style");
  style.textContent = ".nh-app-scroll { box-sizing: border-box; padding-bottom: 96px; scroll-padding-bottom: 96px; }";
  document.head.appendChild(style);
  let frameHeight = 400;
  const observers = [];
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; observers.push(this); }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll") || this.querySelector?.("[data-app-scroll]")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: frameHeight, width: 320, height: frameHeight, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const releaseListeners = bindAppScrollListeners();
  const root = createRoot(document.getElementById("root"));
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  try {
    await act(async () => {
      root.render(
        <div style={{ height: 400, display: "flex", flexDirection: "column" }}>
          <ScrollAndVoice className="nh-app-scroll" scrollKey="member" onVoice={() => {}}>
            <button type="button" data-row>Row</button>
            <button type="button" data-quiet>Quiet</button>
            <div style={{ height: 1800 }} />
          </ScrollAndVoice>
        </div>,
      );
    });
    const scroller = document.querySelector("[data-app-scroll]");
    const row = document.querySelector("[data-row]");
    const quiet = document.querySelector("[data-quiet]");
    const voice = document.querySelector('button[aria-label="Voice assistant"]');
    const notify = () => {
      observers.forEach((observer) => observer.callback([{ target: scroller, contentRect: scroller.getBoundingClientRect() }]));
    };
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the tall screen starts with the voice button floating");
    await act(async () => {
      row.dispatchEvent(touch("touchstart", [{ identifier: 5, target: row }]));
      row.dispatchEvent(pointerEvent(dom, "pointerdown", 5));
      row.dispatchEvent(pointerEvent(dom, "pointercancel", 5));
      frameHeight = 80;
      notify();
      await new Promise((resolve) => setTimeout(resolve, 0));
      row.remove();
      await new Promise((resolve) => setTimeout(resolve, 150));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the parent takeover keeps the voice button floating after the pointer-cancel cutoff");
    await act(async () => {
      scroller.scrollTop = 48;
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the late parent scroll keeps the voice button floating");
    assert.equal(scroller.scrollTop, 48, "the late parent scroll keeps its offset");
    await act(async () => {
      scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "true", "the parent scrollend docks the voice button");
    assert.equal(scroller.scrollTop, 48, "the parent scrollend keeps its offset");
    await act(async () => {
      frameHeight = 400;
      notify();
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the tall screen floats the voice button after the late parent scroll ends");
    await act(async () => {
      quiet.dispatchEvent(touch("touchstart", [{ identifier: 8, target: quiet }]));
      quiet.dispatchEvent(pointerEvent(dom, "pointerdown", 8));
      quiet.dispatchEvent(pointerEvent(dom, "pointercancel", 8));
      frameHeight = 80;
      notify();
      quiet.remove();
      await new Promise((resolve) => setTimeout(resolve, 150));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "a quiet parent keeps the voice button floating after the pointer-cancel cutoff");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 700));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "true", "the quiet parent docks the voice button when the takeover fallback settles");
    await act(async () => {
      frameHeight = 400;
      notify();
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the tall screen floats the voice button after the quiet parent settles");
    await act(async () => {
      scroller.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 40 }));
      frameHeight = 80;
      notify();
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the next wheel keeps the voice button floating on the same tab");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 200));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "true", "the next wheel docks the voice button when it settles");
    await act(async () => { root.unmount(); });
  } finally {
    releaseListeners();
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    dom.window.close();
  }
});

test("a descendant scrollend leaves the detached parent takeover until the parent scrolls", async () => {
  const dom = installDom();
  const style = document.createElement("style");
  style.textContent = ".nh-app-scroll { box-sizing: border-box; padding-bottom: 96px; scroll-padding-bottom: 96px; }";
  document.head.appendChild(style);
  let frameHeight = 400;
  const observers = [];
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; observers.push(this); }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll") || this.querySelector?.("[data-app-scroll]")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: frameHeight, width: 320, height: frameHeight, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const releaseListeners = bindAppScrollListeners();
  const root = createRoot(document.getElementById("root"));
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  try {
    await act(async () => {
      root.render(
        <div style={{ height: 400, display: "flex", flexDirection: "column" }}>
          <ScrollAndVoice className="nh-app-scroll" scrollKey="member" onVoice={() => {}}>
            <div data-family-strip style={{ overflowX: "auto", overflowY: "hidden", width: 160, height: 40 }}>
              <div style={{ width: 640, height: 40 }}>Family</div>
            </div>
            <button type="button" data-row>Row</button>
            <div style={{ height: 1800 }} />
          </ScrollAndVoice>
        </div>,
      );
    });
    const scroller = document.querySelector("[data-app-scroll]");
    const strip = document.querySelector("[data-family-strip]");
    const row = document.querySelector("[data-row]");
    const voice = document.querySelector('button[aria-label="Voice assistant"]');
    Object.defineProperty(strip, "clientWidth", { configurable: true, value: 160 });
    Object.defineProperty(strip, "scrollWidth", { configurable: true, value: 640 });
    Object.defineProperty(strip, "clientHeight", { configurable: true, value: 40 });
    Object.defineProperty(strip, "scrollHeight", { configurable: true, value: 40 });
    const notify = () => {
      observers.forEach((observer) => observer.callback([{ target: scroller, contentRect: scroller.getBoundingClientRect() }]));
    };
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the tall screen starts with the voice button floating");
    await act(async () => {
      row.dispatchEvent(touch("touchstart", [{ identifier: 5, target: row }]));
      row.dispatchEvent(pointerEvent(dom, "pointerdown", 5));
      row.dispatchEvent(pointerEvent(dom, "pointercancel", 5));
      frameHeight = 80;
      notify();
      row.remove();
      await new Promise((resolve) => setTimeout(resolve, 150));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the parent takeover keeps the voice button floating after the pointer-cancel cutoff");
    await act(async () => {
      strip.scrollLeft = 24;
      strip.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      strip.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the descendant scrollend keeps the voice button floating");
    assert.equal(scroller.scrollTop, 0, "the descendant scrollend leaves the parent offset");
    await act(async () => {
      scroller.scrollTop = 48;
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the parent scroll after the descendant scrollend keeps the voice button floating");
    assert.equal(scroller.scrollTop, 48, "the parent scroll after the descendant scrollend keeps its offset");
    await act(async () => {
      scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "true", "the parent scrollend docks the voice button");
    assert.equal(scroller.scrollTop, 48, "the parent scrollend keeps its offset");
    await act(async () => {
      frameHeight = 400;
      notify();
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the tall screen floats the voice button after the parent scroll ends");
    await act(async () => {
      scroller.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 40 }));
      frameHeight = 80;
      notify();
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the next wheel keeps the voice button floating on the same tab");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 200));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "true", "the next wheel docks the voice button when it settles");
    await act(async () => { root.unmount(); });
  } finally {
    releaseListeners();
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    dom.window.close();
  }
});

test("a parent wheel after a descendant scrollend docks when that wheel settles", async () => {
  const dom = installDom();
  const style = document.createElement("style");
  style.textContent = ".nh-app-scroll { box-sizing: border-box; padding-bottom: 96px; scroll-padding-bottom: 96px; }";
  document.head.appendChild(style);
  let frameHeight = 400;
  const observers = [];
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; observers.push(this); }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll") || this.querySelector?.("[data-app-scroll]")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: frameHeight, width: 320, height: frameHeight, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const releaseListeners = bindAppScrollListeners();
  const root = createRoot(document.getElementById("root"));
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  try {
    await act(async () => {
      root.render(
        <div style={{ height: 400, display: "flex", flexDirection: "column" }}>
          <ScrollAndVoice className="nh-app-scroll" scrollKey="member" onVoice={() => {}}>
            <div data-family-strip style={{ overflowX: "auto", overflowY: "hidden", width: 160, height: 40 }}>
              <div style={{ width: 640, height: 40 }}>Family</div>
            </div>
            <button type="button" data-row>Row</button>
            <div style={{ height: 1800 }} />
          </ScrollAndVoice>
        </div>,
      );
    });
    const scroller = document.querySelector("[data-app-scroll]");
    const strip = document.querySelector("[data-family-strip]");
    const row = document.querySelector("[data-row]");
    const voice = document.querySelector('button[aria-label="Voice assistant"]');
    Object.defineProperty(strip, "clientWidth", { configurable: true, value: 160 });
    Object.defineProperty(strip, "scrollWidth", { configurable: true, value: 640 });
    Object.defineProperty(strip, "clientHeight", { configurable: true, value: 40 });
    Object.defineProperty(strip, "scrollHeight", { configurable: true, value: 40 });
    const notify = () => {
      observers.forEach((observer) => observer.callback([{ target: scroller, contentRect: scroller.getBoundingClientRect() }]));
    };
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the tall screen starts with the voice button floating");
    await act(async () => {
      row.dispatchEvent(touch("touchstart", [{ identifier: 5, target: row }]));
      row.dispatchEvent(pointerEvent(dom, "pointerdown", 5));
      row.dispatchEvent(pointerEvent(dom, "pointercancel", 5));
      frameHeight = 80;
      notify();
      row.remove();
      await new Promise((resolve) => setTimeout(resolve, 150));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the parent takeover keeps the voice button floating after the pointer-cancel cutoff");
    await act(async () => {
      strip.scrollLeft = 24;
      strip.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      strip.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the descendant scrollend keeps the voice button floating");
    await act(async () => {
      scroller.scrollTop = 48;
      scroller.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 40 }));
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the parent wheel keeps the voice button floating");
    assert.equal(scroller.scrollTop, 48, "the parent wheel keeps its offset");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 200));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "true", "the parent wheel docks the voice button when it settles");
    assert.equal(scroller.scrollTop, 48, "the settled parent wheel keeps its offset");
    await act(async () => {
      frameHeight = 400;
      notify();
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the tall screen floats the voice button after the parent wheel settles");
    await act(async () => { root.unmount(); });
  } finally {
    releaseListeners();
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    dom.window.close();
  }
});

test("a clamped parent wheel keeps the dock after both touch scrollends", async () => {
  const dom = installDom();
  const style = document.createElement("style");
  style.textContent = ".nh-app-scroll { box-sizing: border-box; padding-bottom: 96px; scroll-padding-bottom: 96px; }";
  document.head.appendChild(style);
  let frameHeight = 400;
  const observers = [];
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; observers.push(this); }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll") || this.querySelector?.("[data-app-scroll]")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: frameHeight, width: 320, height: frameHeight, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const releaseListeners = bindAppScrollListeners();
  const root = createRoot(document.getElementById("root"));
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  try {
    await act(async () => {
      root.render(
        <div style={{ height: 400, display: "flex", flexDirection: "column" }}>
          <ScrollAndVoice className="nh-app-scroll" scrollKey="member" onVoice={() => {}}>
            <div data-family-strip style={{ overflowX: "auto", overflowY: "hidden", width: 160, height: 40 }}>
              <div style={{ width: 640, height: 40 }}>Family</div>
            </div>
            <button type="button">Member</button>
            <div style={{ height: 1800 }} />
          </ScrollAndVoice>
        </div>,
      );
    });
    const scroller = document.querySelector("[data-app-scroll]");
    const strip = document.querySelector("[data-family-strip]");
    const voice = document.querySelector('button[aria-label="Voice assistant"]');
    Object.defineProperty(strip, "clientWidth", { configurable: true, value: 160 });
    Object.defineProperty(strip, "scrollWidth", { configurable: true, value: 640 });
    Object.defineProperty(strip, "clientHeight", { configurable: true, value: 40 });
    Object.defineProperty(strip, "scrollHeight", { configurable: true, value: 40 });
    Object.defineProperty(scroller, "clientHeight", { configurable: true, get() { return frameHeight; } });
    Object.defineProperty(scroller, "scrollHeight", { configurable: true, value: 2200 });
    const notify = () => {
      observers.forEach((observer) => observer.callback([{ target: scroller, contentRect: scroller.getBoundingClientRect() }]));
    };
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the tall screen starts with the voice button floating");
    await act(async () => {
      scroller.dispatchEvent(touch("touchstart", [{ identifier: 8, target: scroller }]));
      frameHeight = 80;
      notify();
      scroller.scrollTop = 24;
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      strip.scrollLeft = 36;
      strip.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      scroller.dispatchEvent(touch("touchend", [], [{ identifier: 8, target: scroller }]));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "both touch scrolls keep the voice button floating");
    assert.equal(scroller.scrollTop, 24, "the parent touch scroll keeps its offset");
    await act(async () => {
      scroller.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 40 }));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the clamped parent wheel keeps the voice button floating");
    assert.equal(scroller.scrollTop, 24, "the clamped parent wheel leaves the touch offset");
    await act(async () => {
      strip.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
      scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "both touch scrollends keep the voice button floating while the parent wheel settles");
    assert.equal(scroller.scrollTop, 24, "both touch scrollends keep the parent offset");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 200));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "true", "the parent wheel docks the voice button after both touch scrollends");
    assert.equal(scroller.scrollTop, 24, "the settled parent wheel keeps the touch offset");
    await act(async () => {
      frameHeight = 400;
      notify();
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the tall screen floats the voice button after the parent wheel settles");
    await act(async () => { root.unmount(); });
  } finally {
    releaseListeners();
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    dom.window.close();
  }
});

test("a clamped parent wheel keeps a queued focus reveal at the descendant scroll offset", async () => {
  const dom = installDom();
  const style = document.createElement("style");
  style.textContent = ".nh-app-scroll { box-sizing: border-box; padding-bottom: 96px; scroll-padding-bottom: 96px; }";
  document.head.appendChild(style);
  const observers = [];
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; observers.push(this); }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    const label = this.getAttribute?.("aria-label") || "";
    if (label === "Clipped row") {
      return { x: 16, y: 520, top: 520, left: 16, right: 220, bottom: 560, width: 204, height: 40, toJSON() { return this; } };
    }
    if (this.hasAttribute("data-app-scroll") || this.querySelector?.("[data-app-scroll]")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 400, width: 320, height: 400, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const releaseListeners = bindAppScrollListeners();
  const root = createRoot(document.getElementById("root"));
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  try {
    await act(async () => {
      root.render(
        <div style={{ height: 400, display: "flex", flexDirection: "column" }}>
          <ScrollAndVoice className="nh-app-scroll" scrollKey="member" onVoice={() => {}}>
            <div data-family-strip style={{ overflowX: "auto", overflowY: "hidden", width: 160, height: 40 }}>
              <div style={{ width: 640, height: 40 }}>Family</div>
            </div>
            <button type="button" aria-label="Clipped row">Records</button>
            <div style={{ height: 1800 }} />
          </ScrollAndVoice>
        </div>,
      );
    });
    const scroller = document.querySelector("[data-app-scroll]");
    const strip = document.querySelector("[data-family-strip]");
    const row = document.querySelector('button[aria-label="Clipped row"]');
    Object.defineProperty(strip, "clientWidth", { configurable: true, value: 160 });
    Object.defineProperty(strip, "scrollWidth", { configurable: true, value: 640 });
    Object.defineProperty(strip, "clientHeight", { configurable: true, value: 40 });
    Object.defineProperty(strip, "scrollHeight", { configurable: true, value: 40 });
    Object.defineProperty(scroller, "clientHeight", { configurable: true, value: 400 });
    Object.defineProperty(scroller, "scrollHeight", { configurable: true, value: 2200 });
    await act(async () => {
      strip.dispatchEvent(touch("touchstart", [{ identifier: 8, target: strip }]));
      strip.scrollLeft = 36;
      strip.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      strip.dispatchEvent(touch("touchend", [], [{ identifier: 8, target: strip }]));
      row.focus({ preventScroll: true });
    });
    assert.equal(document.activeElement, row, "the clipped row keeps focus while the descendant settles");
    assert.equal(scroller.scrollTop, 0, "the queued focus reveal leaves the page at the descendant scroll offset");
    await act(async () => {
      scroller.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 40 }));
    });
    assert.equal(scroller.scrollTop, 0, "the clamped parent wheel leaves the page at the descendant scroll offset");
    await act(async () => {
      strip.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 200));
    });
    assert.equal(document.activeElement, row, "the settled parent wheel keeps focus on the clipped row");
    assert.equal(scroller.scrollTop, 0, "the settled parent wheel keeps the page at the descendant scroll offset");
    await act(async () => { root.unmount(); });
  } finally {
    releaseListeners();
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    dom.window.close();
  }
});

test("repeated clamped parent wheels keep the dock through the descendant scrollend", async () => {
  const dom = installDom();
  const style = document.createElement("style");
  style.textContent = ".nh-app-scroll { box-sizing: border-box; padding-bottom: 96px; scroll-padding-bottom: 96px; }";
  document.head.appendChild(style);
  let frameHeight = 400;
  const observers = [];
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; observers.push(this); }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll") || this.querySelector?.("[data-app-scroll]")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: frameHeight, width: 320, height: frameHeight, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const releaseListeners = bindAppScrollListeners();
  const root = createRoot(document.getElementById("root"));
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  try {
    await act(async () => {
      root.render(
        <div style={{ height: 400, display: "flex", flexDirection: "column" }}>
          <ScrollAndVoice className="nh-app-scroll" scrollKey="member" onVoice={() => {}}>
            <div data-family-strip style={{ overflowX: "auto", overflowY: "hidden", width: 160, height: 40 }}>
              <div style={{ width: 640, height: 40 }}>Family</div>
            </div>
            <button type="button">Member</button>
            <div style={{ height: 1800 }} />
          </ScrollAndVoice>
        </div>,
      );
    });
    const scroller = document.querySelector("[data-app-scroll]");
    const strip = document.querySelector("[data-family-strip]");
    const voice = document.querySelector('button[aria-label="Voice assistant"]');
    Object.defineProperty(strip, "clientWidth", { configurable: true, value: 160 });
    Object.defineProperty(strip, "scrollWidth", { configurable: true, value: 640 });
    Object.defineProperty(strip, "clientHeight", { configurable: true, value: 40 });
    Object.defineProperty(strip, "scrollHeight", { configurable: true, value: 40 });
    const notify = () => {
      observers.forEach((observer) => observer.callback([{ target: scroller, contentRect: scroller.getBoundingClientRect() }]));
    };
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the tall screen starts with the voice button floating");
    await act(async () => {
      strip.dispatchEvent(touch("touchstart", [{ identifier: 8, target: strip }]));
      frameHeight = 80;
      notify();
      strip.scrollLeft = 36;
      strip.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      strip.dispatchEvent(touch("touchend", [], [{ identifier: 8, target: strip }]));
      scroller.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 40 }));
      await new Promise((resolve) => setTimeout(resolve, 100));
      scroller.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 40 }));
      strip.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
      scroller.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 40 }));
      await new Promise((resolve) => setTimeout(resolve, 80));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the continued parent wheel keeps the voice button floating through the descendant scrollend");
    assert.equal(scroller.scrollTop, 0, "the clamped parent wheels leave the page still");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 120));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "true", "the parent wheel docks the voice button after the continued wheels settle");
    assert.equal(scroller.scrollTop, 0, "the settled parent wheels keep the page still");
    await act(async () => {
      frameHeight = 400;
      notify();
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the tall screen floats the voice button after the continued wheels settle");
    await act(async () => { root.unmount(); });
  } finally {
    releaseListeners();
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    dom.window.close();
  }
});

test("a mounted descendant scrollend leaves the parent wheel hold until that wheel settles", async () => {
  const dom = installDom();
  const style = document.createElement("style");
  style.textContent = ".nh-app-scroll { box-sizing: border-box; padding-bottom: 96px; scroll-padding-bottom: 96px; }";
  document.head.appendChild(style);
  let frameHeight = 400;
  const observers = [];
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; observers.push(this); }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll") || this.querySelector?.("[data-app-scroll]")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: frameHeight, width: 320, height: frameHeight, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const releaseListeners = bindAppScrollListeners();
  const root = createRoot(document.getElementById("root"));
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  try {
    await act(async () => {
      root.render(
        <div style={{ height: 400, display: "flex", flexDirection: "column" }}>
          <ScrollAndVoice className="nh-app-scroll" scrollKey="member" onVoice={() => {}}>
            <div data-family-strip style={{ overflowX: "auto", overflowY: "hidden", width: 160, height: 40 }}>
              <div style={{ width: 640, height: 40 }}>Family</div>
            </div>
            <button type="button">Member</button>
            <div style={{ height: 1800 }} />
          </ScrollAndVoice>
        </div>,
      );
    });
    const scroller = document.querySelector("[data-app-scroll]");
    const strip = document.querySelector("[data-family-strip]");
    const voice = document.querySelector('button[aria-label="Voice assistant"]');
    Object.defineProperty(strip, "clientWidth", { configurable: true, value: 160 });
    Object.defineProperty(strip, "scrollWidth", { configurable: true, value: 640 });
    Object.defineProperty(strip, "clientHeight", { configurable: true, value: 40 });
    Object.defineProperty(strip, "scrollHeight", { configurable: true, value: 40 });
    const notify = () => {
      observers.forEach((observer) => observer.callback([{ target: scroller, contentRect: scroller.getBoundingClientRect() }]));
    };
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the tall screen starts with the voice button floating");
    await act(async () => {
      strip.dispatchEvent(touch("touchstart", [{ identifier: 8, target: strip }]));
      frameHeight = 80;
      notify();
      strip.scrollLeft = 36;
      strip.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      strip.dispatchEvent(touch("touchend", [], [{ identifier: 8, target: strip }]));
    });
    assert.equal(strip.isConnected, true, "the descendant stays mounted while its touch scroll settles");
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the descendant touch scroll keeps the voice button floating");
    await act(async () => {
      scroller.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 40 }));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the parent wheel keeps the voice button floating while the descendant settles");
    assert.equal(scroller.scrollTop, 0, "the parent wheel leaves the page still before its scroll event");
    await act(async () => {
      strip.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the descendant scrollend keeps the voice button floating while the parent wheel settles");
    assert.equal(scroller.scrollTop, 0, "the descendant scrollend leaves the parent offset still");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 200));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "true", "the parent wheel docks the voice button after the descendant scrollend");
    assert.equal(scroller.scrollTop, 0, "the settled parent wheel keeps the page still");
    await act(async () => {
      frameHeight = 400;
      notify();
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the tall screen floats the voice button after the parent wheel settles");
    await act(async () => { root.unmount(); });
  } finally {
    releaseListeners();
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    dom.window.close();
  }
});

test("a parent wheel before the descendant scrollend docks after both settle", async () => {
  const dom = installDom();
  const style = document.createElement("style");
  style.textContent = ".nh-app-scroll { box-sizing: border-box; padding-bottom: 96px; scroll-padding-bottom: 96px; }";
  document.head.appendChild(style);
  let frameHeight = 400;
  const observers = [];
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; observers.push(this); }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll") || this.querySelector?.("[data-app-scroll]")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: frameHeight, width: 320, height: frameHeight, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const releaseListeners = bindAppScrollListeners();
  const root = createRoot(document.getElementById("root"));
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  try {
    await act(async () => {
      root.render(
        <div style={{ height: 400, display: "flex", flexDirection: "column" }}>
          <ScrollAndVoice className="nh-app-scroll" scrollKey="member" onVoice={() => {}}>
            <div data-family-strip style={{ overflowX: "auto", overflowY: "hidden", width: 160, height: 40 }}>
              <div style={{ width: 640, height: 40 }}>Family</div>
            </div>
            <button type="button" data-row>Row</button>
            <div style={{ height: 1800 }} />
          </ScrollAndVoice>
        </div>,
      );
    });
    const scroller = document.querySelector("[data-app-scroll]");
    const strip = document.querySelector("[data-family-strip]");
    const row = document.querySelector("[data-row]");
    const voice = document.querySelector('button[aria-label="Voice assistant"]');
    Object.defineProperty(strip, "clientWidth", { configurable: true, value: 160 });
    Object.defineProperty(strip, "scrollWidth", { configurable: true, value: 640 });
    Object.defineProperty(strip, "clientHeight", { configurable: true, value: 40 });
    Object.defineProperty(strip, "scrollHeight", { configurable: true, value: 40 });
    const notify = () => {
      observers.forEach((observer) => observer.callback([{ target: scroller, contentRect: scroller.getBoundingClientRect() }]));
    };
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the tall screen starts with the voice button floating");
    await act(async () => {
      row.dispatchEvent(touch("touchstart", [{ identifier: 5, target: row }]));
      row.dispatchEvent(pointerEvent(dom, "pointerdown", 5));
      row.dispatchEvent(pointerEvent(dom, "pointercancel", 5));
      frameHeight = 80;
      notify();
      row.remove();
      await new Promise((resolve) => setTimeout(resolve, 150));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the parent takeover keeps the voice button floating after the pointer-cancel cutoff");
    await act(async () => {
      strip.scrollLeft = 24;
      strip.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the descendant scroll keeps the voice button floating");
    await act(async () => {
      scroller.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 40 }));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the parent wheel keeps the voice button floating while the descendant scrolls");
    assert.equal(scroller.scrollTop, 0, "the parent wheel leaves the clamped parent offset");
    await act(async () => {
      strip.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the descendant scrollend keeps the voice button floating while the parent wheel settles");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 200));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "true", "the parent wheel docks the voice button after the descendant scrollend");
    assert.equal(scroller.scrollTop, 0, "the settled parent wheel keeps the clamped offset");
    await act(async () => {
      frameHeight = 400;
      notify();
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the tall screen floats the voice button after the parent wheel settles");
    await act(async () => { root.unmount(); });
  } finally {
    releaseListeners();
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    dom.window.close();
  }
});

test("removing a touched child with its scroller keeps the parent takeover", async () => {
  const dom = installDom();
  const style = document.createElement("style");
  style.textContent = ".nh-app-scroll { box-sizing: border-box; padding-bottom: 96px; scroll-padding-bottom: 96px; }";
  document.head.appendChild(style);
  let frameHeight = 400;
  const observers = [];
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; observers.push(this); }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll") || this.querySelector?.("[data-app-scroll]")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: frameHeight, width: 320, height: frameHeight, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const releaseListeners = bindAppScrollListeners();
  const root = createRoot(document.getElementById("root"));
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  try {
    await act(async () => {
      root.render(
        <div style={{ height: 400, display: "flex", flexDirection: "column" }}>
          <ScrollAndVoice className="nh-app-scroll" scrollKey="member" onVoice={() => {}}>
            <div data-family-strip style={{ overflowX: "auto", overflowY: "hidden", width: 160, height: 40 }}>
              <button type="button" data-row>Row</button>
            </div>
            <div style={{ height: 1800 }} />
          </ScrollAndVoice>
        </div>,
      );
    });
    const scroller = document.querySelector("[data-app-scroll]");
    const strip = document.querySelector("[data-family-strip]");
    const row = document.querySelector("[data-row]");
    const voice = document.querySelector('button[aria-label="Voice assistant"]');
    Object.defineProperty(strip, "clientWidth", { configurable: true, value: 160 });
    Object.defineProperty(strip, "scrollWidth", { configurable: true, value: 640 });
    Object.defineProperty(strip, "clientHeight", { configurable: true, value: 40 });
    Object.defineProperty(strip, "scrollHeight", { configurable: true, value: 40 });
    const notify = () => {
      observers.forEach((observer) => observer.callback([{ target: scroller, contentRect: scroller.getBoundingClientRect() }]));
    };
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the tall screen starts with the voice button floating");
    await act(async () => {
      row.dispatchEvent(touch("touchstart", [{ identifier: 4, target: row }]));
      strip.scrollLeft = 32;
      strip.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      frameHeight = 80;
      notify();
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the nested scroll keeps the voice button floating");
    await act(async () => {
      strip.remove();
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "removing the touched row with its scroller keeps the voice button floating");
    await act(async () => {
      scroller.scrollTop = 48;
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the parent scroll keeps the voice button floating");
    assert.equal(scroller.scrollTop, 48, "the parent scroll keeps its offset");
    await act(async () => {
      scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "true", "the parent scrollend docks the voice button");
    assert.equal(scroller.scrollTop, 48, "the parent scrollend keeps its offset");
    await act(async () => {
      frameHeight = 400;
      notify();
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the tall screen floats the voice button after the parent scroll ends");
    await act(async () => {
      scroller.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 40 }));
      frameHeight = 80;
      notify();
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "false", "the next wheel keeps the voice button floating on the same tab");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 200));
    });
    assert.equal(voice.getAttribute("data-voice-docked"), "true", "the next wheel docks the voice button when it settles");
    await act(async () => { root.unmount(); });
  } finally {
    releaseListeners();
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    dom.window.close();
  }
});

test("a touch that finishes while Space is held lets the later Space release reveal the replacement", async () => {
  const dom = installDom();
  let width = 480;
  const observers = [];
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: width, bottom: 300, width, height: 300, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe(target) {
      this.target = target;
      this.callback([{ target, contentRect: target.getBoundingClientRect() }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 200, width: 320, height: 200, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") && !this.closest("svg")) {
      const scroller = this.closest("[data-app-scroll]");
      const top = 420 - (scroller?.scrollTop || 0);
      return { x: 20, y: top, top, left: 20, right: 200, bottom: top + 40, width: 180, height: 40, toJSON() { return this; } };
    }
    return { x: 16, y: 16, top: 16, left: 16, right: 120, bottom: 48, width: 104, height: 32, toJSON() { return this; } };
  };
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  const click = (el) => el.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  try {
    await act(async () => { root.render(<App />); });
    const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
    await act(async () => { click(start); });
    const appa = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Appa"));
    await act(async () => { click(appa); });
    const scroller = document.querySelector("[data-app-scroll]");
    const vision = document.querySelector('svg button[data-system-key="vision"]');
    assert.ok(vision, "the wide map shows the Vision button");
    const svg = vision.closest("svg");
    const notify = () => {
      observers.forEach((observer) => observer.callback([{ target: observer.target, contentRect: observer.target.getBoundingClientRect() }]));
    };
    await act(async () => { vision.focus(); });
    scroller.scrollTop = 0;
    const dispatchEvent = dom.window.EventTarget.prototype.dispatchEvent;
    let allowScrollEnd = false;
    dom.window.EventTarget.prototype.dispatchEvent = function dispatch(event) {
      if (!allowScrollEnd && event && event.type === "scrollend") return true;
      return dispatchEvent.call(this, event);
    };
    await act(async () => {
      scroller.dispatchEvent(pointerEvent(dom, "pointerdown", 9));
      scroller.dispatchEvent(touch("touchstart", [{ identifier: 9 }]));
      scroller.scrollTop = 80;
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      vision.focus();
      vision.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: " ", bubbles: true }));
      width = 320;
      notify();
      allowScrollEnd = true;
      scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
      dom.window.dispatchEvent(pointerEvent(dom, "pointerup", 9));
      scroller.dispatchEvent(touch("touchend", [], [{ identifier: 9 }]));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    dom.window.EventTarget.prototype.dispatchEvent = dispatchEvent;
    assert.equal(svg.contains(vision), true, "Space keeps the wide Vision button after the touch finishes");
    assert.equal(scroller.scrollTop, 80, "the finished touch leaves the swipe offset");
    await act(async () => {
      vision.dispatchEvent(new dom.window.KeyboardEvent("keyup", { key: " ", bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const listVision = [...document.querySelectorAll("button")].find((button) => button.getAttribute("data-system-key") === "vision" && !button.closest("svg"));
    assert.ok(listVision, "releasing Space shows Vision in the compact list");
    assert.equal(document.activeElement, listVision, "releasing Space moves the keyboard to the replacement Vision button");
    assert.ok(scroller.scrollTop > 80, "releasing Space reveals the replacement Vision button");
    await act(async () => { root.unmount(); });
  } finally {
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    delete dom.window.SVGElement.prototype.getBoundingClientRect;
    dom.window.close();
  }
});

test("a wheel that finishes while Space is held lets the later Space release reveal the replacement", async () => {
  const dom = installDom();
  let width = 480;
  const observers = [];
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: width, bottom: 300, width, height: 300, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe(target) {
      this.target = target;
      this.callback([{ target, contentRect: target.getBoundingClientRect() }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 200, width: 320, height: 200, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") && !this.closest("svg")) {
      const scroller = this.closest("[data-app-scroll]");
      const top = 420 - (scroller?.scrollTop || 0);
      return { x: 20, y: top, top, left: 20, right: 200, bottom: top + 40, width: 180, height: 40, toJSON() { return this; } };
    }
    return { x: 16, y: 16, top: 16, left: 16, right: 120, bottom: 48, width: 104, height: 32, toJSON() { return this; } };
  };
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  const click = (el) => el.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  try {
    await act(async () => { root.render(<App />); });
    const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
    await act(async () => { click(start); });
    const appa = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Appa"));
    await act(async () => { click(appa); });
    const scroller = document.querySelector("[data-app-scroll]");
    const vision = document.querySelector('svg button[data-system-key="vision"]');
    assert.ok(vision, "the wide map shows the Vision button");
    const svg = vision.closest("svg");
    const notify = () => {
      observers.forEach((observer) => observer.callback([{ target: observer.target, contentRect: observer.target.getBoundingClientRect() }]));
    };
    await act(async () => { vision.focus(); });
    scroller.scrollTop = 0;
    await act(async () => {
      vision.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: " ", bubbles: true }));
      width = 320;
      notify();
      scroller.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 40 }));
      scroller.scrollTop = 80;
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 200));
    });
    assert.equal(svg.contains(vision), true, "Space keeps the wide Vision button after the wheel finishes");
    assert.equal(scroller.scrollTop, 80, "the finished wheel leaves its offset");
    await act(async () => {
      vision.dispatchEvent(new dom.window.KeyboardEvent("keyup", { key: " ", bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const listVision = [...document.querySelectorAll("button")].find((button) => button.getAttribute("data-system-key") === "vision" && !button.closest("svg"));
    assert.ok(listVision, "releasing Space shows Vision in the compact list");
    assert.equal(document.activeElement, listVision, "releasing Space moves the keyboard to the replacement Vision button");
    assert.ok(scroller.scrollTop > 80, "releasing Space reveals the replacement Vision button");
    await act(async () => { root.unmount(); });
  } finally {
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    delete dom.window.SVGElement.prototype.getBoundingClientRect;
    dom.window.close();
  }
});

test("a wheel that moves after Space releases keeps the final offset", async () => {
  const dom = installDom();
  let width = 480;
  const observers = [];
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: width, bottom: 300, width, height: 300, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe(target) {
      this.target = target;
      this.callback([{ target, contentRect: target.getBoundingClientRect() }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 200, width: 320, height: 200, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") && !this.closest("svg")) {
      const scroller = this.closest("[data-app-scroll]");
      const top = 420 - (scroller?.scrollTop || 0);
      return { x: 20, y: top, top, left: 20, right: 200, bottom: top + 40, width: 180, height: 40, toJSON() { return this; } };
    }
    return { x: 16, y: 16, top: 16, left: 16, right: 120, bottom: 48, width: 104, height: 32, toJSON() { return this; } };
  };
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  const click = (el) => el.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  try {
    await act(async () => { root.render(<App />); });
    const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
    await act(async () => { click(start); });
    const appa = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Appa"));
    await act(async () => { click(appa); });
    const scroller = document.querySelector("[data-app-scroll]");
    const vision = document.querySelector('svg button[data-system-key="vision"]');
    assert.ok(vision, "the wide map shows the Vision button");
    const svg = vision.closest("svg");
    const notify = () => {
      observers.forEach((observer) => observer.callback([{ target: observer.target, contentRect: observer.target.getBoundingClientRect() }]));
    };
    const wheel = () => scroller.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 40 }));
    await act(async () => { vision.focus(); });
    scroller.scrollTop = 0;
    await act(async () => {
      wheel();
      vision.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: " ", bubbles: true }));
      width = 320;
      notify();
    });
    assert.equal(svg.contains(vision), true, "Space keeps the wide Vision button while the wheel is turning");
    await act(async () => {
      vision.dispatchEvent(new dom.window.KeyboardEvent("keyup", { key: " ", bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const listVision = [...document.querySelectorAll("button")].find((button) => button.getAttribute("data-system-key") === "vision" && !button.closest("svg"));
    assert.ok(listVision, "releasing Space shows Vision in the compact list");
    assert.equal(document.activeElement, listVision, "releasing Space moves the keyboard to the replacement Vision button");
    assert.equal(scroller.scrollTop, 0, "releasing Space leaves the page still while the wheel is turning");
    await act(async () => {
      scroller.scrollTop = 80;
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    assert.equal(document.activeElement, listVision, "the settled wheel leaves the keyboard on the replacement Vision button");
    assert.equal(scroller.scrollTop, 80, "the wheel that moves after Space releases keeps that offset");
    await act(async () => { root.unmount(); });
  } finally {
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    delete dom.window.SVGElement.prototype.getBoundingClientRect;
    dom.window.close();
  }
});

test("Space after pointerup keeps the scrolled page when the breakpoint settles", async () => {
  const dom = installDom();
  let width = 480;
  const observers = [];
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: width, bottom: 300, width, height: 300, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe(target) {
      this.target = target;
      this.callback([{ target, contentRect: target.getBoundingClientRect() }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 200, width: 320, height: 200, toJSON() { return this; } };
    }
    if (this.getAttribute("aria-label") === "Voice assistant") {
      return { x: 250, y: 10, top: 10, left: 250, right: 304, bottom: 64, width: 54, height: 54, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") && !this.closest("svg")) {
      const scroller = this.closest("[data-app-scroll]");
      const top = 420 - (scroller?.scrollTop || 0);
      return { x: 20, y: top, top, left: 20, right: 200, bottom: top + 40, width: 180, height: 40, toJSON() { return this; } };
    }
    return { x: 16, y: 16, top: 16, left: 16, right: 120, bottom: 48, width: 104, height: 32, toJSON() { return this; } };
  };
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <BodySystemMap memberId="appa" onSystemClick={() => {}} />
      </ScrollAndVoice>,
    );
  });
  const svg = document.querySelector("svg");
  const scroller = document.querySelector("[data-app-scroll]");
  const vision = svg.querySelector('button[data-system-key="vision"]');
  assert.ok(vision, "the wide map shows the Vision button");
  const notify = () => {
    observers.forEach((observer) => observer.callback([{ target: observer.target, contentRect: observer.target.getBoundingClientRect() }]));
  };
  await act(async () => {
    vision.focus();
    scroller.dispatchEvent(pointerEvent(dom, "pointerdown", 4));
    width = 320;
    notify();
    scroller.scrollTop = 80;
  });
  assert.equal(svg.contains(vision), true, "the wide Vision button stays mounted while the pointer holds the breakpoint");
  await act(async () => {
    dom.window.dispatchEvent(pointerEvent(dom, "pointerup", 4));
    vision.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: " ", bubbles: true }));
  });
  assert.equal(svg.contains(vision), true, "Space after pointerup keeps the wide Vision button until the key is released");
  assert.equal(scroller.scrollTop, 80, "Space after pointerup leaves the scrolled page in place");
  await act(async () => {
    vision.dispatchEvent(new dom.window.KeyboardEvent("keyup", { key: " ", bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  const listVision = [...document.querySelectorAll("button")].find((button) => button.getAttribute("data-system-key") === "vision" && !button.closest("svg"));
  assert.ok(listVision, "releasing Space applies the compact list");
  assert.equal(document.activeElement, listVision, "releasing Space moves the keyboard to the replacement Vision button");
  assert.equal(scroller.scrollTop, 80, "releasing Space keeps the page where the scrolled pointer left it");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("Space that starts and ends before a scrolled release settles keeps the page", async () => {
  const dom = installDom();
  let width = 480;
  const observers = [];
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: width, bottom: 300, width, height: 300, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe(target) {
      this.target = target;
      this.callback([{ target, contentRect: target.getBoundingClientRect() }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 200, width: 320, height: 200, toJSON() { return this; } };
    }
    if (this.getAttribute("aria-label") === "Voice assistant") {
      return { x: 250, y: 10, top: 10, left: 250, right: 304, bottom: 64, width: 54, height: 54, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") && !this.closest("svg")) {
      const scroller = this.closest("[data-app-scroll]");
      const top = 420 - (scroller?.scrollTop || 0);
      return { x: 20, y: top, top, left: 20, right: 200, bottom: top + 40, width: 180, height: 40, toJSON() { return this; } };
    }
    return { x: 16, y: 16, top: 16, left: 16, right: 120, bottom: 48, width: 104, height: 32, toJSON() { return this; } };
  };
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <BodySystemMap memberId="appa" onSystemClick={() => {}} />
      </ScrollAndVoice>,
    );
  });
  const svg = document.querySelector("svg");
  const scroller = document.querySelector("[data-app-scroll]");
  const vision = svg.querySelector('button[data-system-key="vision"]');
  assert.ok(vision, "the wide map shows the Vision button");
  const notify = () => {
    observers.forEach((observer) => observer.callback([{ target: observer.target, contentRect: observer.target.getBoundingClientRect() }]));
  };
  await act(async () => {
    vision.focus();
    scroller.dispatchEvent(pointerEvent(dom, "pointerdown", 4));
    width = 320;
    notify();
    scroller.scrollTop = 80;
  });
  await act(async () => {
    dom.window.dispatchEvent(pointerEvent(dom, "pointerup", 4));
    vision.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: " ", bubbles: true }));
    vision.dispatchEvent(new dom.window.KeyboardEvent("keyup", { key: " ", bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  const listVision = [...document.querySelectorAll("button")].find((button) => button.getAttribute("data-system-key") === "vision" && !button.closest("svg"));
  assert.ok(listVision, "the compact list shows Vision after the deferred release settles");
  assert.equal(document.activeElement, listVision, "the keyboard lands on the replacement Vision button");
  assert.equal(scroller.scrollTop, 80, "the deferred release keeps the page where the scrolled pointer left it");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("closing a system detail leaves the page still while another finger is down", async () => {
  const dom = installDom();
  const width = 320;
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: width, bottom: 300, width, height: 300, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
    }
    observe(target) {
      this.callback([{ target, contentRect: target.getBoundingClientRect() }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 300, width: 320, height: 300, toJSON() { return this; } };
    }
    if (this.getAttribute("aria-label") === "Voice assistant") {
      return { x: 250, y: 230, top: 230, left: 250, right: 304, bottom: 284, width: 54, height: 54, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") && !this.closest("svg")) {
      return { x: 20, y: 500, top: 500, left: 20, right: 200, bottom: 540, width: 180, height: 40, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  document.body.innerHTML = "<div id=\"root\"></div><div id=\"nh-modal-root\"></div>";
  const rootElement = document.getElementById("root");
  const root = createRoot(rootElement);
  const member = MEMBERS.find((item) => item.id === "appa");
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <MemberDetail member={member} onBack={() => {}} goRecords={() => {}} />
      </ScrollAndVoice>,
    );
  });
  const scroller = document.querySelector("[data-app-scroll]");
  const vision = [...document.querySelectorAll("button")].find((button) => button.getAttribute("data-system-key") === "vision" && !button.closest("svg"));
  assert.ok(vision, "expected the compact Vision button");
  await act(async () => {
    scroller.dispatchEvent(pointerEvent(dom, "pointerdown", 1));
    vision.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  assert.ok(document.querySelector("[role='dialog']"), "the system detail opens");
  const scrollBefore = scroller.scrollTop;
  await act(async () => {
    document.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  });
  assert.equal(document.querySelector("[role='dialog']"), null);
  assert.equal(scroller.scrollTop, scrollBefore, "the page stays put while the other finger is down");

  await act(async () => {
    root.unmount();
  });
  dom.window.close();
});

test("closing a system detail leaves the page still while a finger is on the sheet", async () => {
  const dom = installDom();
  const width = 320;
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: width, bottom: 300, width, height: 300, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
    }
    observe(target) {
      this.callback([{ target, contentRect: target.getBoundingClientRect() }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 300, width: 320, height: 300, toJSON() { return this; } };
    }
    if (this.getAttribute("aria-label") === "Voice assistant") {
      return { x: 250, y: 230, top: 230, left: 250, right: 304, bottom: 284, width: 54, height: 54, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") && !this.closest("svg")) {
      return { x: 20, y: 500, top: 500, left: 20, right: 200, bottom: 540, width: 180, height: 40, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  document.body.innerHTML = "<div id=\"root\"></div><div id=\"nh-modal-root\"></div>";
  const rootElement = document.getElementById("root");
  const root = createRoot(rootElement);
  const member = MEMBERS.find((item) => item.id === "appa");
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <MemberDetail member={member} onBack={() => {}} goRecords={() => {}} />
      </ScrollAndVoice>,
    );
  });
  const scroller = document.querySelector("[data-app-scroll]");
  const vision = [...document.querySelectorAll("button")].find((button) => button.getAttribute("data-system-key") === "vision" && !button.closest("svg"));
  await act(async () => {
    vision.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const dialog = document.querySelector("[role='dialog']");
  assert.ok(dialog, "the system detail opens");
  const sheetControl = dialog.querySelector("button, [data-modal-scroll]") || dialog;
  const scrollBefore = scroller.scrollTop;
  await act(async () => {
    sheetControl.dispatchEvent(pointerEvent(dom, "pointerdown", 7));
    document.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  });
  assert.equal(document.querySelector("[role='dialog']"), null);
  assert.equal(scroller.scrollTop, scrollBefore, "the page stays put while the sheet finger is down");
  await act(async () => {
    dom.window.dispatchEvent(pointerEvent(dom, "pointerup", 7));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.ok(scroller.scrollTop > scrollBefore, "the opener reveals after the sheet finger lifts");

  scroller.scrollTop = 0;
  await act(async () => {
    vision.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const again = document.querySelector("[role='dialog']");
  const againControl = again.querySelector("button, [data-modal-scroll]") || again;
  await act(async () => {
    againControl.dispatchEvent(pointerEvent(dom, "pointerdown", 8));
    document.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  });
  assert.equal(scroller.scrollTop, 0, "the page stays put until the sheet pointer is cancelled");
  await act(async () => {
    dom.window.dispatchEvent(pointerEvent(dom, "pointercancel", 8));
    await new Promise((resolve) => setTimeout(resolve, 150));
  });
  assert.ok(scroller.scrollTop > 0, "the opener reveals after the sheet pointer is cancelled");

  scroller.scrollTop = 0;
  await act(async () => {
    vision.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const held = document.querySelector("[role='dialog']");
  const heldControl = held.querySelector("button, [data-modal-scroll]") || held;
  const detachDuringCancel = () => {
    document.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  };
  dom.window.addEventListener("pointercancel", detachDuringCancel, true);
  await act(async () => {
    heldControl.dispatchEvent(pointerEvent(dom, "pointerdown", 9));
    heldControl.dispatchEvent(pointerEvent(dom, "pointercancel", 9));
    await new Promise((resolve) => setTimeout(resolve, 150));
  });
  dom.window.removeEventListener("pointercancel", detachDuringCancel, true);
  assert.equal(heldControl.isConnected, false, "the sheet is gone when the cancel is delivered");
  assert.ok(scroller.scrollTop > 0, "a pointercancel on the removed sheet releases the page");

  await act(async () => {
    root.unmount();
  });
  dom.window.close();
});

test("a right click or a drag off a label does not open that system", async () => {
  const dom = installDom();
  const width = 480;
  dom.window.SVGElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.getAttribute("data-system-key") === "vision") {
      return { x: 220, y: 40, top: 40, left: 220, right: 300, bottom: 64, width: 80, height: 24, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: width, bottom: 300, width, height: 300, toJSON() { return this; } };
  };
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(<BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />);
  });
  const vision = document.querySelector('button[data-system-key="vision"]');
  const at = (type, button, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button, clientX: x, clientY: y, pointerId: 1, isPrimary: button === 0,
  });
  await act(async () => {
    vision.dispatchEvent(at("pointerdown", 2, 250, 50));
    dom.window.dispatchEvent(at("pointerup", 2, 250, 50));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.deepEqual(opened, [], "a right click does not open the system");
  await act(async () => {
    vision.dispatchEvent(at("pointerdown", 0, 250, 50));
    dom.window.dispatchEvent(at("pointermove", 0, 320, 50));
    dom.window.dispatchEvent(at("pointerup", 0, 320, 50));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.deepEqual(opened, [], "dragging off the label cancels the press");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("opening a system detail under StrictMode leaves the page still", async () => {
  const dom = installDom();
  const width = 320;
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: width, bottom: 300, width, height: 300, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 300, width: 320, height: 300, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") && !this.closest("svg")) {
      return { x: 20, y: 500, top: 500, left: 20, right: 200, bottom: 540, width: 180, height: 40, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  document.body.innerHTML = "<div id=\"root\"></div><div id=\"nh-modal-root\"></div>";
  const root = createRoot(document.getElementById("root"));
  const member = MEMBERS.find((item) => item.id === "appa");
  await act(async () => {
    root.render(
      <StrictMode>
        <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
          <MemberDetail member={member} onBack={() => {}} goRecords={() => {}} />
        </ScrollAndVoice>
      </StrictMode>,
    );
  });
  const scroller = document.querySelector("[data-app-scroll]");
  scroller.scrollTop = 0;
  const label = document.querySelector('g[data-system-key="vision"]');
  assert.ok(label, "expected the compact Vision diagram label");
  await act(async () => {
    label.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  assert.ok(document.querySelector("[role='dialog']"), "the system detail stays open");
  assert.equal(scroller.scrollTop, 0, "opening the detail leaves the member page still");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("closing a report from the body-system sheet returns the keyboard to its button", async () => {
  const dom = installDom();
  const width = 320;
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: width, bottom: 300, width, height: 300, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: 40, bottom: 24, width: 40, height: 24, toJSON() { return this; },
  });
  document.body.innerHTML = "<div id=\"root\"></div><div id=\"nh-modal-root\"></div>";
  const root = createRoot(document.getElementById("root"));
  const member = MEMBERS.find((item) => item.id === "appa");
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <MemberDetail member={member} onBack={() => {}} goRecords={() => {}} />
      </ScrollAndVoice>,
    );
  });
  const cardio = [...document.querySelectorAll("button")].find((button) => button.getAttribute("data-system-key") === "cardio" && !button.closest("svg"));
  await act(async () => {
    cardio.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const systemDialog = document.querySelector("[role='dialog']");
  assert.ok(systemDialog, "the body-system sheet opens");
  const buttonNamed = (name) => [...systemDialog.querySelectorAll("button")].find((button) => button.textContent.trim() === name);
  const activate = async (button) => {
    button.focus();
    await act(async () => {
      button.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      button.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
    });
  };
  const dismiss = async () => {
    await act(async () => {
      document.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
  };
  const view = buttonNamed("View");
  assert.ok(view, "expected the report View button");
  await activate(view);
  assert.equal(document.querySelectorAll("[role='dialog']").length, 2);
  await dismiss();
  assert.equal(document.querySelectorAll("[role='dialog']").length, 1);
  assert.equal(document.activeElement, view, "Escape returns to View");

  const summary = buttonNamed("Read Summary");
  assert.ok(summary, "expected the report summary button");
  await activate(summary);
  assert.equal(document.querySelectorAll("[role='dialog']").length, 2);
  await dismiss();
  assert.equal(document.querySelectorAll("[role='dialog']").length, 1);
  assert.equal(document.activeElement, summary, "Escape returns to Read Summary");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("closing a report reveals its button when the visit log was shortened", async () => {
  const dom = installDom();
  const width = 320;
  let reportOpen = false;
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: width, bottom: 300, width, height: 300, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.getAttribute("aria-label") === "Visit history") {
      const height = reportOpen ? 80 : 400;
      return { x: 0, y: 0, top: 0, left: 0, right: 300, bottom: height, width: 300, height, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.textContent.trim() === "View") {
      return { x: 20, y: 260, top: 260, left: 20, right: 80, bottom: 290, width: 60, height: 30, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 40, bottom: 24, width: 40, height: 24, toJSON() { return this; } };
  };
  document.body.innerHTML = "<div id=\"root\"></div><div id=\"nh-modal-root\"></div>";
  const root = createRoot(document.getElementById("root"));
  const member = MEMBERS.find((item) => item.id === "appa");
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <MemberDetail member={member} onBack={() => {}} goRecords={() => {}} />
      </ScrollAndVoice>,
    );
  });
  const cardio = [...document.querySelectorAll("button")].find((button) => button.getAttribute("data-system-key") === "cardio" && !button.closest("svg"));
  await act(async () => {
    cardio.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const systemDialog = document.querySelector("[role='dialog']");
  const view = [...systemDialog.querySelectorAll("button")].find((button) => button.textContent.trim() === "View");
  const history = systemDialog.querySelector('[aria-label="Visit history"]');
  await act(async () => {
    view.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  reportOpen = true;
  assert.equal(document.querySelectorAll("[role='dialog']").length, 2);
  await act(async () => {
    document.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  });
  assert.equal(document.querySelectorAll("[role='dialog']").length, 1);
  assert.equal(document.activeElement, view);
  assert.ok(history.scrollTop >= 180, "the visit log scrolls the View button into the shortened sheet");

  history.scrollTop = 0;
  await act(async () => {
    view.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  reportOpen = true;
  const held = new dom.window.Event("pointerdown", { bubbles: true });
  Object.defineProperty(held, "pointerId", { value: 4 });
  await act(async () => {
    systemDialog.dispatchEvent(held);
  });
  await act(async () => {
    document.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  });
  assert.equal(history.scrollTop, 0, "the visit log stays put while another finger is down");
  const lift = new dom.window.Event("pointerup", { bubbles: true });
  Object.defineProperty(lift, "pointerId", { value: 4 });
  await act(async () => {
    dom.window.dispatchEvent(lift);
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.ok(history.scrollTop >= 180, "the visit log reveals View after the other finger lifts");

  history.scrollTop = 0;
  await act(async () => {
    view.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  reportOpen = true;
  const heldAgain = new dom.window.Event("pointerdown", { bubbles: true });
  Object.defineProperty(heldAgain, "pointerId", { value: 5 });
  await act(async () => {
    systemDialog.dispatchEvent(heldAgain);
  });
  await act(async () => {
    document.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  });
  const summary = [...systemDialog.querySelectorAll("button")].find((button) => button.textContent.trim() === "Read Summary");
  await act(async () => {
    summary.focus();
  });
  const liftAgain = new dom.window.Event("pointerup", { bubbles: true });
  Object.defineProperty(liftAgain, "pointerId", { value: 5 });
  await act(async () => {
    dom.window.dispatchEvent(liftAgain);
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(history.scrollTop, 0, "the visit log stays with the control that now has focus");
  assert.equal(document.activeElement, summary);

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("scrolling under a held label does not open it", async () => {
  const dom = installDom();
  let shifted = false;
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: shifted ? 80 : 0, top: shifted ? 80 : 0, left: 0, right: 480, bottom: shifted ? 380 : 300, width: 480, height: 300, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 300, width: 320, height: 300, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") === "vision") {
      const top = shifted ? 120 : 40;
      return { x: 220, y: top, top, left: 220, right: 300, bottom: top + 24, width: 80, height: 24, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  document.body.innerHTML = "<div id=\"root\"></div>";
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />
      </ScrollAndVoice>,
    );
  });
  const vision = document.querySelector('button[data-system-key="vision"]');
  const scroller = document.querySelector("[data-app-scroll]");
  const at = (type, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId: 1, isPrimary: true,
  });
  await act(async () => {
    vision.dispatchEvent(at("pointerdown", 250, 50));
    scroller.scrollTop = 80;
    shifted = true;
    scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
    dom.window.dispatchEvent(at("pointerup", 250, 50));
  });
  assert.deepEqual(opened, [], "a scroll under the held pointer does not open the label");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a small scroll under a held pointer does not open the label when the click stays inside it", async () => {
  const dom = installDom();
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: 480, bottom: 300, width: 480, height: 300, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 300, width: 320, height: 300, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") === "vision") {
      return { x: 220, y: 40, top: 40, left: 220, right: 300, bottom: 64, width: 80, height: 24, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  document.body.innerHTML = "<div id=\"root\"></div>";
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />
      </ScrollAndVoice>,
    );
  });
  const vision = document.querySelector('button[data-system-key="vision"]');
  const scroller = document.querySelector("[data-app-scroll]");
  const at = (type, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId: 1, isPrimary: true,
  });
  await act(async () => {
    vision.dispatchEvent(at("pointerdown", 250, 50));
    scroller.scrollTop = 8;
    dom.window.dispatchEvent(at("pointerup", 250, 50));
    vision.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, detail: 1, clientX: 250, clientY: 50 }));
    vision.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, detail: 0, clientX: 250, clientY: 50 }));
  });
  assert.deepEqual(opened, ["vision"], "the pointer click is swallowed and a keyboard click still opens the label");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("scrolling away and back under a held pointer does not open the label", async () => {
  const dom = installDom();
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: 480, bottom: 300, width: 480, height: 300, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 300, width: 320, height: 300, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") === "vision") {
      return { x: 220, y: 40, top: 40, left: 220, right: 300, bottom: 64, width: 80, height: 24, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  document.body.innerHTML = "<div id=\"root\"></div>";
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />
      </ScrollAndVoice>,
    );
  });
  const vision = document.querySelector('button[data-system-key="vision"]');
  const scroller = document.querySelector("[data-app-scroll]");
  const at = (type, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId: 1, isPrimary: true,
  });
  await act(async () => {
    vision.dispatchEvent(at("pointerdown", 250, 50));
    scroller.scrollTop = 40;
    scroller.dispatchEvent(new dom.window.Event("scroll"));
    scroller.scrollTop = 0;
    scroller.dispatchEvent(new dom.window.Event("scroll"));
    dom.window.dispatchEvent(at("pointerup", 250, 50));
    vision.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, detail: 1, clientX: 250, clientY: 50 }));
  });
  assert.deepEqual(opened, [], "a scroll that returns to the start does not open the label");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a coalesced scroll notification still cancels a held label", async () => {
  const dom = installDom();
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: 480, bottom: 300, width: 480, height: 300, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 300, width: 320, height: 300, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") === "vision") {
      return { x: 220, y: 40, top: 40, left: 220, right: 300, bottom: 64, width: 80, height: 24, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  document.body.innerHTML = "<div id=\"root\"></div>";
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />
      </ScrollAndVoice>,
    );
  });
  const vision = document.querySelector('button[data-system-key="vision"]');
  const scroller = document.querySelector("[data-app-scroll]");
  const at = (type, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId: 1, isPrimary: true,
  });
  await act(async () => {
    vision.dispatchEvent(at("pointerdown", 250, 50));
    scroller.scrollTop = 40;
    scroller.scrollTop = 0;
    scroller.dispatchEvent(new dom.window.Event("scroll"));
    dom.window.dispatchEvent(at("pointerup", 250, 50));
    vision.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, detail: 1, clientX: 250, clientY: 50 }));
  });
  assert.deepEqual(opened, [], "a scroll notice that arrives after the page returns does not open the label");

  await act(async () => {
    vision.dispatchEvent(at("pointerdown", 250, 50));
    scroller.scrollTop = 40;
    scroller.scrollTop = 0;
    dom.window.dispatchEvent(at("pointerup", 250, 50));
    vision.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, detail: 1, clientX: 250, clientY: 50 }));
    scroller.dispatchEvent(new dom.window.Event("scroll"));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.deepEqual(opened, [], "pointerup and click before the coalesced scroll notice do not open the label");

  await act(async () => {
    vision.dispatchEvent(at("pointerdown", 250, 50));
    if (typeof scroller.scrollTo === "function") {
      scroller.scrollTo(0, 40);
      scroller.scrollTo(0, 0);
    } else {
      scroller.scrollTop = 40;
      scroller.scrollTop = 0;
    }
    dom.window.dispatchEvent(at("pointerup", 250, 50));
    vision.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, detail: 1, clientX: 250, clientY: 50 }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.deepEqual(opened, [], "a scrollTo round trip before its notice does not open the label");

  await act(async () => {
    vision.dispatchEvent(at("pointerdown", 250, 50));
    scroller.dispatchEvent(new dom.window.Event("scroll"));
    dom.window.dispatchEvent(at("pointerup", 250, 50));
    vision.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, detail: 1, clientX: 250, clientY: 50 }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.deepEqual(opened, ["vision"], "a scroll notice that does not move the page still opens the label");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a touch press that moves its label opens the system once", async () => {
  const dom = installDom();
  let width = 480;
  let shifted = false;
  let notify = () => {};
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: width, bottom: 300, width, height: 300, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) { notify = () => callback([]); }
    observe() { notify(); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 300, width: 320, height: 300, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") === "vision") {
      const left = shifted ? 40 : 220;
      return { x: left, y: 40, top: 40, left, right: left + 80, bottom: 64, width: 80, height: 24, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  document.body.innerHTML = "<div id=\"root\"></div>";
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />
      </ScrollAndVoice>,
    );
  });
  const vision = document.querySelector('button[data-system-key="vision"]');
  const at = (type, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId: 1, isPrimary: true, pointerType: "touch",
  });
  await act(async () => {
    vision.dispatchEvent(at("pointerdown", 250, 50));
    width = 360;
    shifted = true;
    notify();
    dom.window.dispatchEvent(at("pointerup", 250, 50));
    vision.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, detail: 1, clientX: 250, clientY: 50 }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.deepEqual(opened, ["vision"], "the captured touch click and the resize fallback count as one press");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a scroll that returns during a resize does not open the label", async () => {
  const dom = installDom();
  let width = 480;
  let shifted = false;
  let notify = () => {};
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: width, bottom: 300, width, height: 300, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) { notify = () => callback([]); }
    observe() { notify(); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 300, width: 320, height: 300, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") === "vision") {
      const left = shifted ? 40 : 220;
      return { x: left, y: 40, top: 40, left, right: left + 80, bottom: 64, width: 80, height: 24, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  document.body.innerHTML = "<div id=\"root\"></div>";
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />
      </ScrollAndVoice>,
    );
  });
  const vision = document.querySelector('button[data-system-key="vision"]');
  const scroller = document.querySelector("[data-app-scroll]");
  const at = (type, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId: 1, isPrimary: true, pointerType: "touch",
  });
  await act(async () => {
    vision.dispatchEvent(at("pointerdown", 250, 50));
    scroller.scrollTop = 40;
    scroller.dispatchEvent(new dom.window.Event("scroll"));
    scroller.scrollTop = 0;
    scroller.dispatchEvent(new dom.window.Event("scroll"));
    width = 360;
    shifted = true;
    notify();
    dom.window.dispatchEvent(at("pointerup", 250, 50));
    vision.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, detail: 1, clientX: 250, clientY: 50 }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.deepEqual(opened, [], "a scroll that returns while the map resizes does not open the label");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a scroll notice after a resize does not open the label", async () => {
  const dom = installDom();
  let width = 480;
  let shifted = false;
  let notify = () => {};
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: width, bottom: 300, width, height: 300, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) { notify = () => callback([]); }
    observe() { notify(); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 300, width: 320, height: 300, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") === "vision") {
      const left = shifted ? 40 : 220;
      return { x: left, y: 40, top: 40, left, right: left + 80, bottom: 64, width: 80, height: 24, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  document.body.innerHTML = "<div id=\"root\"></div>";
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />
      </ScrollAndVoice>,
    );
  });
  const vision = document.querySelector('button[data-system-key="vision"]');
  const scroller = document.querySelector("[data-app-scroll]");
  const at = (type, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId: 1, isPrimary: true, pointerType: "touch",
  });
  await act(async () => {
    vision.dispatchEvent(at("pointerdown", 250, 50));
    width = 420;
    shifted = true;
    notify();
    scroller.scrollTop = 24;
    scroller.scrollTop = 0;
    scroller.dispatchEvent(new dom.window.Event("scroll"));
    dom.window.dispatchEvent(at("pointerup", 250, 50));
    vision.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, detail: 1, clientX: 250, clientY: 50 }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.deepEqual(opened, [], "a scroll notice after the resize does not open the label");
  assert.equal(vision.isConnected, true, "the wide label stays mounted");
  await act(async () => {
    vision.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, detail: 0 }));
  });
  assert.deepEqual(opened, ["vision"], "a keyboard click still opens the label");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a coalesced scroll before a resize does not open the label", async () => {
  const dom = installDom();
  let width = 480;
  let shifted = false;
  let notify = () => {};
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: width, bottom: 300, width, height: 300, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) { notify = () => callback([]); }
    observe() { notify(); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 300, width: 320, height: 300, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") === "vision") {
      const left = shifted ? 40 : 220;
      return { x: left, y: 40, top: 40, left, right: left + 80, bottom: 64, width: 80, height: 24, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  document.body.innerHTML = "<div id=\"root\"></div>";
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />
      </ScrollAndVoice>,
    );
  });
  const vision = document.querySelector('button[data-system-key="vision"]');
  const scroller = document.querySelector("[data-app-scroll]");
  const at = (type, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, clientX: x, clientY: y, pointerId: 1, isPrimary: true, pointerType: "touch",
  });
  await act(async () => {
    vision.dispatchEvent(at("pointerdown", 250, 50));
    scroller.scrollTop = 40;
    scroller.scrollTop = 0;
    scroller.dispatchEvent(new dom.window.Event("scroll"));
    width = 360;
    shifted = true;
    notify();
    dom.window.dispatchEvent(at("pointerup", 250, 50));
    vision.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, detail: 1, clientX: 250, clientY: 50 }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.deepEqual(opened, [], "a coalesced scroll that arrives before the resize does not open the label");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a resized press that scrolls away keeps the user's scroll", async () => {
  const dom = installDom();
  let scrollHeight = 400;
  const observers = [];
  dom.window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe(target) {
      this.target = target;
      this.callback();
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: scrollHeight, width: 320, height: scrollHeight, toJSON() { return this; } };
    }
    if (this.getAttribute("aria-label") === "Voice assistant") {
      const top = this.getAttribute("data-voice-docked") === "true" ? scrollHeight : scrollHeight - 70;
      return { x: 250, y: top, top, left: 250, right: 304, bottom: top + 54, width: 54, height: 54, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON") {
      const scroller = this.closest("[data-app-scroll]");
      const top = 40 - (scroller?.scrollTop || 0);
      return { x: 180, y: top, top, left: 180, right: 310, bottom: top + 40, width: 130, height: 40, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="more" onVoice={() => {}}>
        <button type="button">Insurance Planner</button>
      </ScrollAndVoice>,
    );
  });
  const row = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Insurance Planner"));
  const scroller = document.querySelector("[data-app-scroll]");
  const at = (type) => new dom.window.PointerEvent(type, { bubbles: true, button: 0, pointerId: 8, isPrimary: true });
  await act(async () => { row.focus(); });
  await act(async () => {
    row.dispatchEvent(at("pointerdown"));
    scrollHeight = 140;
    observers.forEach((observer) => observer.callback());
    scroller.scrollTop = 400;
    dom.window.dispatchEvent(at("pointerup"));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(scroller.scrollTop, 400, "a resize during the press does not pull the scrolled row back");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("the map crosses 400 pixels without ResizeObserver", async () => {
  const dom = installDom();
  delete dom.window.ResizeObserver;
  delete globalThis.ResizeObserver;
  let width = 480;
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: width, bottom: 300, width, height: 300, toJSON() { return this; },
  });
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <BodySystemMap memberId="appa" onSystemClick={() => {}} />
      </ScrollAndVoice>,
    );
  });
  const svg = document.querySelector("svg");
  assert.ok(svg.querySelector('button[data-system-key="vision"]'), "a wide map starts with the diagram label");
  width = 320;
  await act(async () => {
    dom.window.dispatchEvent(new dom.window.Event("resize"));
  });
  assert.equal(svg.querySelector('button[data-system-key="vision"]'), null, "shrinking below 400 hides the diagram label");
  assert.ok(document.querySelector('button[data-system-key="vision"]'), "the compact list shows Vision");
  width = 480;
  await act(async () => {
    dom.window.dispatchEvent(new dom.window.Event("resize"));
  });
  assert.ok(svg.querySelector('button[data-system-key="vision"]'), "growing past 400 restores the diagram label");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("scrolling during a press does not pull the newly focused row back", async () => {
  const dom = installDom();
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe() { this.callback([]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="more" onVoice={() => {}}>
        <button type="button">Insurance Planner</button>
      </ScrollAndVoice>,
    );
  });
  const row = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Insurance Planner"));
  const scroller = document.querySelector("[data-app-scroll]");
  const at = (type) => new dom.window.PointerEvent(type, { bubbles: true, button: 0, pointerId: 7, isPrimary: true });
  await act(async () => {
    row.dispatchEvent(at("pointerdown"));
    row.focus();
    row.dispatchEvent(new dom.window.Event("focusin", { bubbles: true }));
    scroller.scrollTop = 400;
    dom.window.dispatchEvent(at("pointerup"));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(scroller.scrollTop, 400, "releasing without a click keeps the scroll the user made");
  assert.equal(document.querySelector("[role='dialog']"), null);

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("keyboard focus docks the voice button without ResizeObserver", async () => {
  const dom = installDom();
  delete dom.window.ResizeObserver;
  delete globalThis.ResizeObserver;
  let scrollHeight = 200;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: scrollHeight, width: 320, height: scrollHeight, toJSON() { return this; } };
    }
    if (this.getAttribute("aria-label") === "Voice assistant") {
      const top = this.getAttribute("data-voice-docked") === "true" ? scrollHeight : scrollHeight - 70;
      return { x: 250, y: top, top, left: 250, right: 304, bottom: top + 54, width: 54, height: 54, toJSON() { return this; } };
    }
    if (this.getAttribute("aria-label") === "Insurance Planner") {
      return { x: 180, y: 40, top: 40, left: 180, right: 310, bottom: 114, width: 130, height: 74, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="more" onVoice={() => {}}>
        <button type="button" aria-label="Insurance Planner">Insurance Planner</button>
      </ScrollAndVoice>,
    );
  });
  const row = document.querySelector('button[aria-label="Insurance Planner"]');
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  await act(async () => { row.focus(); });
  assert.equal(voice.getAttribute("data-voice-docked"), "false", "a tall screen keeps the mic floating");
  scrollHeight = 140;
  await act(async () => {
    dom.window.dispatchEvent(new dom.window.Event("resize"));
  });
  assert.equal(document.activeElement, row);
  assert.equal(voice.getAttribute("data-voice-docked"), "true", "a short screen docks the mic without ResizeObserver");
  assert.equal(overlaps(row.getBoundingClientRect(), voice.getBoundingClientRect()), false, "the focused row is not hidden behind the mic");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a Voice press that leaves the button and returns stays closed", async () => {
  const dom = installDom();
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="home" onVoice={() => opened.push("voice")}>
        <button type="button">Choose row</button>
      </ScrollAndVoice>,
    );
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  const box = { x: 200, y: 320, top: 320, left: 200, right: 320, bottom: 400, width: 120, height: 80, toJSON() { return this; } };
  voice.getBoundingClientRect = () => box;
  document.elementFromPoint = (x, y) => (x < 220 || y < 340 ? document.body : voice);
  const at = (type, x, y) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, buttons: type === "pointermove" ? 1 : 0, clientX: x, clientY: y, pointerId: 7, isPrimary: true, pointerType: "touch",
  });
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 260, 360));
    dom.window.dispatchEvent(at("pointermove", 20, 20));
    voice.dispatchEvent(at("pointermove", 260, 360));
    voice.dispatchEvent(at("pointerup", 260, 360));
    voice.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 260, clientY: 360, pointerId: 7,
    }));
  });
  assert.deepEqual(opened, [], "a Voice press that leaves and returns stays closed");
  const batch = at("pointermove", 260, 360);
  batch.getCoalescedEvents = () => [at("pointermove", 20, 20)];
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 260, 360));
    dom.window.dispatchEvent(batch);
    voice.dispatchEvent(at("pointerup", 260, 360));
    voice.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 260, clientY: 360, pointerId: 7,
    }));
  });
  assert.deepEqual(opened, [], "a coalesced Voice move that leaves and returns stays closed");
  await act(async () => {
    voice.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 0, clientX: 260, clientY: 360,
    }));
  });
  assert.deepEqual(opened, ["voice"], "a keyboard activation still opens the assistant");
  opened.length = 0;
  await act(async () => {
    voice.dispatchEvent(at("pointerdown", 260, 360));
    voice.dispatchEvent(at("pointerup", 260, 360));
    voice.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 260, clientY: 360, pointerId: 7,
    }));
  });
  assert.deepEqual(opened, ["voice"], "a later tap that stays on Voice opens the assistant");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a daily tip waits until a home press finishes", async () => {
  const dom = installDom();
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) {
      const box = target.getBoundingClientRect();
      this.callback([{ target, contentRect: box }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(<App />);
  });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const appa = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Appa"));
  assert.ok(appa, "Appa is on the home screen");
  const at = (type) => new dom.window.PointerEvent(type, { bubbles: true, button: 0, pointerId: 3, isPrimary: true });
  await act(async () => {
    appa.dispatchEvent(at("pointerdown"));
    await new Promise((resolve) => setTimeout(resolve, 700));
  });
  assert.equal(document.querySelector("[aria-label=\"Today's Health Tip\"]"), null, "the tip stays closed while the home press is held");
  await act(async () => {
    dom.window.dispatchEvent(at("pointerup"));
    appa.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  const memberHeading = [...document.querySelectorAll("h1")].find((heading) => heading.textContent === "Appa");
  assert.ok(memberHeading, "the home press opens Appa");
  assert.equal(document.querySelector("[aria-label=\"Today's Health Tip\"]"), null, "the tip does not replace the member the press opened");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a daily tip waits through a native swipe after the browser cancels the pointer", async () => {
  const dom = installDom();
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) {
      const box = target.getBoundingClientRect();
      this.callback([{ target, contentRect: box }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  const at = (type) => new dom.window.PointerEvent(type, { bubbles: true, button: 0, pointerId: 3, isPrimary: true, pointerType: "touch" });
  await act(async () => {
    scroller.dispatchEvent(at("pointerdown"));
    await new Promise((resolve) => setTimeout(resolve, 700));
  });
  assert.equal(document.querySelector("[aria-label=\"Today's Health Tip\"]"), null, "the tip stays closed while the swipe is held");
  const lift = () => scroller.dispatchEvent(new dom.window.Event("touchend", { bubbles: true }));
  await act(async () => {
    scroller.dispatchEvent(at("pointercancel"));
    scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(document.querySelector("[aria-label=\"Today's Health Tip\"]"), null, "the tip stays closed while the native swipe is scrolling");
  assert.equal(document.querySelector("[role='dialog']"), null, "Home keeps the foreground during the swipe");
  await act(async () => {
    lift();
    scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.ok(document.querySelector("[aria-label=\"Today's Health Tip\"]"), "the tip opens once the swipe settles");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a daily tip stays closed during a wheel scroll and opens once scrolling settles", async () => {
  const dom = installDom();
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) {
      const box = target.getBoundingClientRect();
      this.callback([{ target, contentRect: box }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  const pulse = () => {
    scroller.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 40 }));
    scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
  };
  await act(async () => {
    const pulses = setInterval(pulse, 80);
    pulse();
    await new Promise((resolve) => setTimeout(resolve, 640));
    clearInterval(pulses);
  });
  assert.equal(document.querySelector("[aria-label=\"Today's Health Tip\"]"), null, "the tip stays closed while the wheel scroll continues");
  assert.equal(document.querySelector("[role='dialog']"), null, "Home keeps the foreground during the wheel scroll");
  await act(async () => {
    scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.ok(document.querySelector("[aria-label=\"Today's Health Tip\"]"), "the tip opens once the wheel scroll settles");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a daily tip stays closed while PageDown scrolls Home and opens after the key and the scroll settle", async () => {
  const dom = installDom();
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) {
      const box = target.getBoundingClientRect();
      this.callback([{ target, contentRect: box }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  const homeControl = scroller.querySelector("button, a, [tabindex]");
  assert.ok(homeControl, "Home has a control inside the scroller");
  homeControl.focus();
  const pulse = () => {
    scroller.scrollTop += 40;
    scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
  };
  await act(async () => {
    homeControl.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "PageDown", bubbles: true, cancelable: true }));
  });
  const pulses = setInterval(pulse, 80);
  pulse();
  await new Promise((resolve) => setTimeout(resolve, 360));
  clearInterval(pulses);
  await new Promise((resolve) => setTimeout(resolve, 400));
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), false, "the tip stays closed while PageDown is scrolling");
  assert.equal(!!document.querySelector("[role='dialog']"), false, "Home keeps the foreground while PageDown is scrolling");
  assert.equal(document.activeElement === homeControl, true, "focus stays on the Home control while PageDown is scrolling");
  await act(async () => {
    pulse();
    homeControl.dispatchEvent(new dom.window.KeyboardEvent("keyup", { key: "PageDown", bubbles: true }));
  });
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), false, "the tip stays closed after PageDown lifts until the scroll settles");
  await act(async () => {
    scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), true, "the tip opens once PageDown is released and the scroll settles");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a PageDown whose scroll starts after the key lifts keeps the daily tip closed until that scroll settles", async () => {
  const dom = installDom();
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) {
      const box = target.getBoundingClientRect();
      this.callback([{ target, contentRect: box }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  const homeControl = scroller.querySelector("button, a, [tabindex]");
  assert.ok(homeControl, "Home has a control inside the scroller");
  homeControl.focus();
  await act(async () => {
    homeControl.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "PageDown", bubbles: true, cancelable: true }));
  });
  await new Promise((resolve) => setTimeout(resolve, 600));
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), false, "the tip stays closed while PageDown is held");
  await act(async () => {
    homeControl.dispatchEvent(new dom.window.KeyboardEvent("keyup", { key: "PageDown", bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), false, "the tip stays closed after PageDown lifts and before the scroll arrives");
  assert.equal(document.activeElement === homeControl, true, "focus stays on the Home control after PageDown lifts");
  await act(async () => {
    scroller.scrollTop += 40;
    scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
  });
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), false, "the tip stays closed when the first scroll arrives after PageDown lifts");
  assert.equal(!!document.querySelector("[role='dialog']"), false, "Home keeps the foreground while that late scroll is moving");
  await act(async () => {
    scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), true, "the tip opens once the scroll that started after PageDown lifts has settled");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("dismissing the daily tip leaves Home at the settled offset when the opener is off screen", async () => {
  const dom = installDom();
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) {
      const box = target.getBoundingClientRect();
      this.callback([{ target, contentRect: box }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  const homeControl = scroller.querySelector("button, a, [tabindex]");
  const heading = scroller.querySelector("h1");
  assert.ok(homeControl, "Home has a control inside the scroller");
  assert.ok(heading, "Home has a heading inside the scroller");
  const box = (top, height, width = 180) => ({
    x: 16, y: top, left: 16, right: 16 + width, top, bottom: top + height, width, height, toJSON() { return this; },
  });
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this === scroller) return box(0, 700, 390);
    if (this === homeControl) return box(860, 48);
    if (this === heading) return box(24, 32, 220);
    return originalRect.call(this);
  };
  homeControl.focus();
  scroller.scrollTop = 320;
  await new Promise((resolve) => setTimeout(resolve, 600));
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), true, "the tip opens while the Home control sits below the settled view");
  const settled = scroller.scrollTop;
  const gotIt = [...document.querySelectorAll("button")].find((button) => (button.textContent || "").trim() === "Got it");
  assert.ok(gotIt, "the tip has a dismiss control");
  await act(async () => {
    gotIt.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), false, "the tip closes from its dismiss control");
  assert.equal(scroller.scrollTop, settled, "dismissing the tip leaves Home at the settled offset");
  assert.equal(document.activeElement === homeControl, false, "dismissing the tip leaves the off-screen Home control unfocused");
  dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a touch that outlasts a PageDown settle opens the daily tip when the finger lifts without scrolling", async () => {
  const dom = installDom();
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) {
      const box = target.getBoundingClientRect();
      this.callback([{ target, contentRect: box }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  const homeControl = scroller.querySelector("button, a, [tabindex]");
  assert.ok(homeControl, "Home has a control inside the scroller");
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  homeControl.focus();
  await act(async () => {
    scroller.dispatchEvent(touch("touchstart", [{ identifier: 4, target: scroller }]));
    homeControl.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "PageDown", bubbles: true, cancelable: true }));
  });
  await new Promise((resolve) => setTimeout(resolve, 560));
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), false, "the tip stays closed while PageDown and the finger are both down");
  await act(async () => {
    homeControl.dispatchEvent(new dom.window.KeyboardEvent("keyup", { key: "PageDown", bubbles: true }));
  });
  await new Promise((resolve) => setTimeout(resolve, 160));
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), false, "the tip stays closed after the PageDown settle while the finger is still down");
  assert.equal(!!document.querySelector("[role='dialog']"), false, "Home keeps the foreground while that finger is still down");
  await act(async () => {
    scroller.dispatchEvent(touch("touchend", [], [{ identifier: 4, target: scroller }]));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), false, "the tip stays closed when the finger lifts while the PageDown settle is still armed");
  await new Promise((resolve) => setTimeout(resolve, 160));
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), true, "the tip opens once that settle ends after the finger lifts");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a touch that lifts during a PageDown settle keeps the daily tip closed until that settle ends", async () => {
  const dom = installDom();
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) {
      const box = target.getBoundingClientRect();
      this.callback([{ target, contentRect: box }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  const homeControl = scroller.querySelector("button, a, [tabindex]");
  assert.ok(homeControl, "Home has a control inside the scroller");
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  homeControl.focus();
  await act(async () => {
    scroller.dispatchEvent(touch("touchstart", [{ identifier: 4, target: scroller }]));
    homeControl.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "PageDown", bubbles: true, cancelable: true }));
  });
  await new Promise((resolve) => setTimeout(resolve, 560));
  await act(async () => {
    homeControl.dispatchEvent(new dom.window.KeyboardEvent("keyup", { key: "PageDown", bubbles: true }));
    scroller.dispatchEvent(touch("touchend", [], [{ identifier: 4, target: scroller }]));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), false, "the tip stays closed when the finger lifts during the PageDown settle");
  await new Promise((resolve) => setTimeout(resolve, 160));
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), true, "the tip opens once the PageDown settle ends");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a wheel that settles between PageDown keyup and the first scroll keeps the daily tip closed", async () => {
  const dom = installDom();
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) {
      const box = target.getBoundingClientRect();
      this.callback([{ target, contentRect: box }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  const homeControl = scroller.querySelector("button, a, [tabindex]");
  assert.ok(homeControl, "Home has a control inside the scroller");
  homeControl.focus();
  await act(async () => {
    homeControl.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "PageDown", bubbles: true, cancelable: true }));
  });
  await new Promise((resolve) => setTimeout(resolve, 560));
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), false, "the tip stays closed while PageDown is held");
  await act(async () => {
    scroller.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 40 }));
    scroller.scrollTop += 40;
    scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
    homeControl.dispatchEvent(new dom.window.KeyboardEvent("keyup", { key: "PageDown", bubbles: true }));
    scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), false, "the tip stays closed when a wheel settles before the PageDown scroll");
  assert.equal(document.activeElement === homeControl, true, "focus stays on the Home control when that wheel settles");
  await act(async () => {
    scroller.scrollTop += 40;
    scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
  });
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), false, "the tip stays closed when the PageDown scroll starts after that wheel");
  assert.equal(!!document.querySelector("[role='dialog']"), false, "Home keeps the foreground while that PageDown scroll is moving");
  await act(async () => {
    scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), true, "the tip opens once the PageDown scroll that follows the wheel has settled");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a wheel still settling at the PageDown deadline keeps the daily tip closed until the next scroll starts", async () => {
  const dom = installDom();
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) {
      const box = target.getBoundingClientRect();
      this.callback([{ target, contentRect: box }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  const homeControl = scroller.querySelector("button, a, [tabindex]");
  assert.ok(homeControl, "Home has a control inside the scroller");
  homeControl.focus();
  await act(async () => {
    homeControl.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "PageDown", bubbles: true, cancelable: true }));
  });
  await new Promise((resolve) => setTimeout(resolve, 560));
  const pulse = () => {
    scroller.scrollTop += 40;
    scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
  };
  await act(async () => {
    scroller.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 40 }));
    pulse();
    homeControl.dispatchEvent(new dom.window.KeyboardEvent("keyup", { key: "PageDown", bubbles: true }));
  });
  const pulses = setInterval(pulse, 80);
  await new Promise((resolve) => setTimeout(resolve, 200));
  clearInterval(pulses);
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), false, "the tip stays closed while the wheel is still settling after the PageDown deadline");
  await act(async () => {
    scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), false, "the tip stays closed when that wheel settles before the PageDown scroll");
  assert.equal(document.activeElement === homeControl, true, "focus stays on the Home control when that wheel settles");
  await act(async () => {
    scroller.scrollTop += 40;
    scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
  });
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), false, "the tip stays closed when the next scroll starts");
  assert.equal(!!document.querySelector("[role='dialog']"), false, "Home keeps the foreground while that scroll is moving");
  await act(async () => {
    scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), true, "the tip opens once the scroll that follows the wheel has settled");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a clamped wheel during PageDown keeps the daily tip closed until that wheel settles after the keyboard scrollend", async () => {
  const dom = installDom();
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) {
      const box = target.getBoundingClientRect();
      this.callback([{ target, contentRect: box }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  const homeControl = scroller.querySelector("button, a, [tabindex]");
  assert.ok(homeControl, "Home has a control inside the scroller");
  homeControl.focus();
  await act(async () => {
    homeControl.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "PageDown", bubbles: true, cancelable: true }));
  });
  await new Promise((resolve) => setTimeout(resolve, 560));
  const settled = scroller.scrollTop;
  await act(async () => {
    scroller.scrollTop += 40;
    scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
    homeControl.dispatchEvent(new dom.window.KeyboardEvent("keyup", { key: "PageDown", bubbles: true }));
    scroller.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 40 }));
    scroller.scrollTop = settled + 40;
    scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(scroller.scrollTop, settled + 40, "the clamped wheel leaves Home at the PageDown offset");
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), false, "the tip stays closed when the keyboard scroll ends during that wheel");
  assert.equal(document.activeElement === homeControl, true, "focus stays on the Home control while that wheel is still settling");
  assert.equal(!!document.querySelector("[role='dialog']"), false, "Home keeps the foreground while that wheel is still settling");
  await new Promise((resolve) => setTimeout(resolve, 160));
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), true, "the tip opens once the clamped wheel settles");
  assert.equal(scroller.scrollTop, settled + 40, "the settled wheel leaves Home at the PageDown offset");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("Shift+Space on the Home scroll region keeps the daily tip closed until the key and the scroll settle", async () => {
  const dom = installDom();
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) {
      const box = target.getBoundingClientRect();
      this.callback([{ target, contentRect: box }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  assert.equal(scroller.getAttribute("role"), "region", "the Home scroll region is a named region");
  assert.equal(scroller.getAttribute("aria-label"), "Home", "the Home scroll region carries the Home name");
  assert.equal(scroller.tabIndex >= 0, true, "the Home scroll region is in the tab order");
  const tabOrder = [...document.querySelectorAll("a[href], button, input, select, textarea, [tabindex]")].filter((el) => !el.disabled && el.tabIndex >= 0);
  assert.equal(tabOrder[0] === scroller, true, "Tab reaches the Home scroll region before the controls inside it");
  await act(async () => {
    document.body.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }));
    tabOrder[0].focus();
  });
  assert.equal(document.activeElement === scroller, true, "the Home scroll region has focus after Tab");
  await act(async () => {
    scroller.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: " ", shiftKey: true, bubbles: true, cancelable: true }));
  });
  await new Promise((resolve) => setTimeout(resolve, 560));
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), false, "the tip stays closed while Shift+Space is held on the scroll region");
  assert.equal(!!document.querySelector("[role='dialog']"), false, "Home keeps the foreground while Shift+Space is held");
  assert.equal(document.activeElement === scroller, true, "focus stays on the Home scroll region while Shift+Space is held");
  await act(async () => {
    scroller.scrollTop += 40;
    scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
    scroller.dispatchEvent(new dom.window.KeyboardEvent("keyup", { key: " ", shiftKey: true, bubbles: true }));
  });
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), false, "the tip stays closed after Shift+Space lifts until the scroll settles");
  await act(async () => {
    scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), true, "the tip opens once Shift+Space is released and the scroll settles");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("dismissing the daily tip returns focus to the Home scroll region and keeps its offset", async () => {
  const dom = installDom();
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) {
      const box = target.getBoundingClientRect();
      this.callback([{ target, contentRect: box }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  const homeControl = scroller.querySelector("button");
  assert.ok(homeControl, "Home has a control inside the scroller");
  const box = (top, height, width = 180) => ({
    x: 16, y: top, left: 16, right: 16 + width, top, bottom: top + height, width, height, toJSON() { return this; },
  });
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this === scroller) return box(0, 700, 390);
    if (this === homeControl) return box(24, 48);
    return originalRect.call(this);
  };
  scroller.focus();
  scroller.scrollTop = 180;
  await new Promise((resolve) => setTimeout(resolve, 600));
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), true, "the tip opens while the Home scroll region has focus");
  const settled = scroller.scrollTop;
  const gotIt = [...document.querySelectorAll("button")].find((button) => (button.textContent || "").trim() === "Got it");
  assert.ok(gotIt, "the tip has a dismiss control");
  await act(async () => {
    gotIt.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), false, "the tip closes from its dismiss control");
  assert.equal(document.activeElement === scroller, true, "dismissing the tip returns focus to the Home scroll region");
  assert.equal(scroller.scrollTop, settled, "dismissing the tip leaves the Home scroll region at its offset");
  dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("dismissing the daily tip returns focus to the Home scroll region when the page body had focus", async () => {
  const dom = installDom();
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) {
      const box = target.getBoundingClientRect();
      this.callback([{ target, contentRect: box }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[aria-label='Home'][data-app-scroll]");
  assert.equal(!!scroller, true, "Home has a scroll region");
  const active = document.activeElement;
  if (active instanceof dom.window.HTMLElement && active !== document.body) active.blur();
  assert.equal(document.activeElement === document.body, true, "the page body has focus when the tip is due");
  scroller.scrollTop = 180;
  await new Promise((resolve) => setTimeout(resolve, 600));
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), true, "the tip opens while the page body has focus");
  const settled = scroller.scrollTop;
  const gotIt = [...document.querySelectorAll("button")].find((button) => (button.textContent || "").trim() === "Got it");
  assert.ok(gotIt, "the tip has a dismiss control");
  await act(async () => {
    gotIt.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), false, "the tip closes from its dismiss control");
  assert.equal(document.activeElement === scroller, true, "dismissing the tip returns focus to the Home scroll region");
  assert.equal(scroller.scrollTop, settled, "dismissing the tip leaves the Home scroll region at its offset");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("dismissing the daily tip moves focus off a horizontally clipped family control and keeps the settled scroll", async () => {
  const dom = installDom();
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) {
      const box = target.getBoundingClientRect();
      this.callback([{ target, contentRect: box }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  const member = [...scroller.querySelectorAll("button")].find((button) => button.textContent.trim() === "Appa");
  const heading = [...scroller.querySelectorAll("h1")].find((node) => node.textContent.includes("My Family"));
  assert.ok(member, "the family tree has Appa");
  assert.ok(heading, "Home has a visible heading");
  const box = (left, top, width, height) => ({
    x: left, y: top, left, right: left + width, top, bottom: top + height, width, height, toJSON() { return this; },
  });
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this === scroller) return box(0, 0, 320, 700);
    if (this === member) return box(360, 40, 64, 80);
    if (this === heading) return box(16, 24, 160, 32);
    return originalRect.call(this);
  };
  member.focus();
  scroller.scrollTop = 40;
  scroller.scrollLeft = 80;
  await new Promise((resolve) => setTimeout(resolve, 600));
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), true, "the tip opens while Appa is scrolled out of the narrow Home region");
  const settledTop = scroller.scrollTop;
  const settledLeft = scroller.scrollLeft;
  const gotIt = [...document.querySelectorAll("button")].find((button) => (button.textContent || "").trim() === "Got it");
  assert.ok(gotIt, "the tip has a dismiss control");
  await act(async () => {
    gotIt.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), false, "the tip closes from its dismiss control");
  assert.equal(document.activeElement === heading || document.activeElement === scroller, true, "dismissing the tip restores a fully visible Home target");
  assert.equal(scroller.scrollTop, settledTop, "dismissing the tip leaves the vertical offset");
  assert.equal(scroller.scrollLeft, settledLeft, "dismissing the tip leaves the horizontal offset");
  dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("dismissing the daily tip rechecks a family control that becomes clipped while the tip is open", async () => {
  const dom = installDom();
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) {
      const box = target.getBoundingClientRect();
      this.callback([{ target, contentRect: box }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  const member = [...scroller.querySelectorAll("button")].find((button) => button.textContent.trim() === "Neema");
  const heading = [...scroller.querySelectorAll("h1")].find((node) => node.textContent.includes("My Family"));
  assert.ok(member, "the family tree has Neema");
  assert.ok(heading, "Home has a visible heading");
  let memberLeft = 200;
  let scrollWidth = 390;
  const box = (left, top, width, height) => ({
    x: left, y: top, left, right: left + width, top, bottom: top + height, width, height, toJSON() { return this; },
  });
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this === scroller) return box(0, 0, scrollWidth, 700);
    if (this === member) return box(memberLeft, 40, 64, 80);
    if (this === heading) return box(16, 24, 160, 32);
    return originalRect.call(this);
  };
  member.focus();
  scroller.scrollTop = 40;
  scroller.scrollLeft = 20;
  await new Promise((resolve) => setTimeout(resolve, 600));
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), true, "the tip opens while Neema is inside the Home scrollport");
  scrollWidth = 320;
  memberLeft = 360;
  const settledTop = scroller.scrollTop;
  const settledLeft = scroller.scrollLeft;
  const gotIt = [...document.querySelectorAll("button")].find((button) => (button.textContent || "").trim() === "Got it");
  assert.ok(gotIt, "the tip has a dismiss control");
  await act(async () => {
    gotIt.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), false, "the tip closes from its dismiss control");
  assert.equal(document.activeElement === heading || document.activeElement === scroller, true, "dismissing the tip restores a target that is visible in the narrowed Home region");
  assert.equal(scroller.scrollTop, settledTop, "dismissing the tip leaves the vertical offset");
  assert.equal(scroller.scrollLeft, settledLeft, "dismissing the tip leaves the horizontal offset");
  dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("dismissing the daily tip keeps a vertically clipped Home control from moving the scroll", async () => {
  const dom = installDom();
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) {
      const box = target.getBoundingClientRect();
      this.callback([{ target, contentRect: box }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  const member = [...scroller.querySelectorAll("button")].find((button) => button.textContent.trim() === "Appa");
  const heading = [...scroller.querySelectorAll("h1")].find((node) => node.textContent.includes("My Family"));
  assert.ok(member, "the family tree has Appa");
  assert.ok(heading, "Home has a visible heading");
  const box = (left, top, width, height) => ({
    x: left, y: top, left, right: left + width, top, bottom: top + height, width, height, toJSON() { return this; },
  });
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this === scroller) return box(0, 0, 390, 700);
    if (this === member) return box(16, -40, 120, 72);
    if (this === heading) return box(16, 120, 160, 32);
    return originalRect.call(this);
  };
  member.focus();
  scroller.scrollTop = 180;
  await new Promise((resolve) => setTimeout(resolve, 600));
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), true, "the tip opens while Appa is clipped at the top of Home");
  const settled = scroller.scrollTop;
  const gotIt = [...document.querySelectorAll("button")].find((button) => (button.textContent || "").trim() === "Got it");
  assert.ok(gotIt, "the tip has a dismiss control");
  await act(async () => {
    gotIt.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), false, "the tip closes from its dismiss control");
  assert.equal(document.activeElement === member, false, "dismissing the tip leaves the clipped Home control");
  assert.equal(document.activeElement === heading || document.activeElement === scroller, true, "dismissing the tip restores a Home target that needs no scrolling");
  assert.equal(scroller.scrollTop, settled, "dismissing the tip leaves the Home offset");
  dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("dismissing the daily tip keeps a Home control on the clearance boundary from nudging the scroll", async () => {
  const dom = installDom();
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) {
      const box = target.getBoundingClientRect();
      this.callback([{ target, contentRect: box }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  const member = [...scroller.querySelectorAll("button")].find((button) => button.textContent.trim() === "Appa");
  const heading = [...scroller.querySelectorAll("h1")].find((node) => node.textContent.includes("My Family"));
  assert.ok(member, "the family tree has Appa");
  assert.ok(heading, "Home has a visible heading");
  const box = (left, top, width, height) => ({
    x: left, y: top, left, right: left + width, top, bottom: top + height, width, height, toJSON() { return this; },
  });
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this === scroller) return box(0, 0, 390, 700);
    if (this === member) return box(16, 7, 120, 40);
    if (this === heading) return box(16, 120, 160, 32);
    return originalRect.call(this);
  };
  member.focus();
  scroller.scrollTop = 180;
  await new Promise((resolve) => setTimeout(resolve, 600));
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), true, "the tip opens while Appa sits on the top clearance boundary");
  const settled = scroller.scrollTop;
  const gotIt = [...document.querySelectorAll("button")].find((button) => (button.textContent || "").trim() === "Got it");
  assert.ok(gotIt, "the tip has a dismiss control");
  await act(async () => {
    gotIt.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(!!document.querySelector("[aria-label=\"Today's Health Tip\"]"), false, "the tip closes from its dismiss control");
  assert.equal(document.activeElement === member, false, "dismissing the tip leaves the boundary Home control");
  assert.equal(document.activeElement === heading || document.activeElement === scroller, true, "dismissing the tip restores a Home target inside the reveal clearance");
  assert.equal(scroller.scrollTop, settled, "dismissing the tip leaves the Home offset");
  dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("closing a report preview keeps the opener that sits in the padded part of the scrollport", async () => {
  const dom = installDom();
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) {
      const box = target.getBoundingClientRect();
      this.callback([{ target, contentRect: box }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const reports = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Reports"));
  await act(async () => {
    reports.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  const opener = [...scroller.querySelectorAll("button")].find((button) => button.textContent.trim() === "View" && button.parentElement?.textContent.includes("ECG Report"));
  const heading = [...scroller.querySelectorAll("h1")].find((node) => node.textContent.includes("Reports"));
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  assert.ok(opener, "ECG Report has a View control");
  assert.ok(heading, "Reports has a heading");
  assert.ok(voice, "Voice is on the page");
  scroller.style.scrollPaddingBottom = "120px";
  const box = (left, top, width, height) => ({
    x: left, y: top, left, right: left + width, top, bottom: top + height, width, height, toJSON() { return this; },
  });
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this === scroller) return box(0, 0, 390, 700);
    if (this === opener) return box(16, 620, 72, 36);
    if (this === heading) return box(16, 24, 160, 32);
    if (this === voice) return box(280, 640, 54, 54);
    return originalRect.call(this);
  };
  await act(async () => {
    opener.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  assert.equal(!!document.querySelector("[aria-label='ECG Report']"), true, "the report preview opens from its View control");
  const settled = scroller.scrollTop;
  const close = [...document.querySelectorAll("[role='dialog'] button")].find((button) => button.textContent.trim() === "Close");
  assert.ok(close, "the preview has a close control");
  await act(async () => {
    close.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(!!document.querySelector("[aria-label='ECG Report']"), false, "the report preview closes");
  assert.equal(document.activeElement === opener, true, "closing the preview keeps the View control that sits in the padded scrollport");
  assert.equal(scroller.scrollTop >= settled, true, "closing the preview keeps the settled offset or reveals that same View control");
  dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("closing a report preview keeps the opener that sits under the floating Voice button", async () => {
  const dom = installDom();
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) {
      const box = target.getBoundingClientRect();
      this.callback([{ target, contentRect: box }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const reports = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Reports"));
  await act(async () => {
    reports.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  const opener = [...scroller.querySelectorAll("button")].find((button) => button.textContent.trim() === "View" && button.parentElement?.textContent.includes("ECG Report"));
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  assert.ok(opener, "ECG Report has a View control");
  assert.ok(voice, "Voice is on the page");
  const box = (left, top, width, height) => ({
    x: left, y: top, left, right: left + width, top, bottom: top + height, width, height, toJSON() { return this; },
  });
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this === scroller) return box(0, 0, 390, 700);
    if (this === opener) return box(250, 630, 80, 40);
    if (this === voice) return box(280, 640, 54, 54);
    return originalRect.call(this);
  };
  await act(async () => {
    opener.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  assert.equal(!!document.querySelector("[aria-label='ECG Report']"), true, "the report preview opens from the View control under Voice");
  const close = [...document.querySelectorAll("[role='dialog'] button")].find((button) => button.textContent.trim() === "Close");
  assert.ok(close, "the preview has a close control");
  await act(async () => {
    close.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(!!document.querySelector("[aria-label='ECG Report']"), false, "the report preview closes");
  assert.equal(document.activeElement === opener, true, "closing the preview keeps the View control under the floating Voice button");
  dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("closing a body-system sheet keeps the opener when the system button query misses", async () => {
  const dom = installDom();
  const width = 320;
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: width, bottom: 300, width, height: 300, toJSON() { return this; },
  });
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) {
      const box = target.getBoundingClientRect();
      this.callback([{ target, contentRect: box }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: 40, bottom: 24, width: 40, height: 24, toJSON() { return this; },
  });
  document.body.innerHTML = "<div id=\"root\"></div><div id=\"nh-modal-root\"></div>";
  const root = createRoot(document.getElementById("root"));
  const member = MEMBERS.find((item) => item.id === "appa");
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <MemberDetail member={member} onBack={() => {}} goRecords={() => {}} />
      </ScrollAndVoice>,
    );
  });
  const cardio = [...document.querySelectorAll("button")].find((button) => button.getAttribute("data-system-key") === "cardio" && !button.closest("svg"));
  assert.ok(cardio, "Cardio has a list control");
  await act(async () => {
    cardio.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  assert.equal(!!document.querySelector("[role='dialog']"), true, "the body-system sheet opens");
  cardio.removeAttribute("data-system-key");
  await act(async () => {
    document.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(!!document.querySelector("[role='dialog']"), false, "Escape closes the body-system sheet");
  assert.equal(document.activeElement === cardio, true, "closing the sheet keeps the connected Cardio opener");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("tabbing to a tall Home scroll region leaves the Voice button floating", async () => {
  const dom = installDom();
  const scrollHeight = 480;
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) {
      this.callback([{ target, contentRect: target.getBoundingClientRect() }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 390, bottom: scrollHeight, width: 390, height: scrollHeight, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(
      <ScrollAndVoice scrollKey="home" onVoice={() => {}}>
        <button type="button">Check in</button>
      </ScrollAndVoice>,
    );
  });
  const scroller = document.querySelector("[data-app-scroll]");
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  assert.equal(voice.getAttribute("data-voice-docked"), "false", "Voice starts floating on a tall scroll region");
  const tabOrder = [...document.querySelectorAll("a[href], button, input, select, textarea, [tabindex]")].filter((el) => !el.disabled && el.tabIndex >= 0);
  assert.equal(tabOrder[0] === scroller, true, "Tab reaches the tall scroll region first");
  await act(async () => {
    document.body.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }));
    scroller.focus();
  });
  assert.equal(document.activeElement === scroller, true, "the tall scroll region has focus");
  assert.equal(voice.getAttribute("data-voice-docked"), "false", "Voice stays floating when the scroll region has focus");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a wheel that ends during a touch leaves a later programmatic scroll free of a wheel hold", async () => {
  const dom = installDom();
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) {
      const box = target.getBoundingClientRect();
      this.callback([{ target, contentRect: box }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  const pulse = () => {
    scroller.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 40 }));
    scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
  };
  await act(async () => {
    const pulses = setInterval(pulse, 80);
    pulse();
    await new Promise((resolve) => setTimeout(resolve, 640));
    clearInterval(pulses);
    pulse();
    scroller.dispatchEvent(touch("touchstart", [{ identifier: 4 }]));
    scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
  });
  assert.equal(document.querySelector("[aria-label=\"Today's Health Tip\"]"), null, "the tip stays closed while the finger is down after the wheel ends");
  await act(async () => {
    scroller.dispatchEvent(touch("touchend", [], [{ identifier: 4 }]));
    scroller.scrollTop += 30;
    scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.ok(document.querySelector("[aria-label=\"Today's Health Tip\"]"), "a programmatic scroll after the finger lifts stays free of a wheel hold");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a moving wheel drops a deferred opener reveal and a clamped wheel keeps it", async () => {
  const dom = installDom();
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 300, width: 320, height: 300, toJSON() { return this; },
  });
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 300, width: 320, height: 300, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") && !this.closest("svg")) {
      return { x: 20, y: 500, top: 500, left: 20, right: 200, bottom: 540, width: 180, height: 40, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  const click = (el) => el.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  const wheel = (el) => el.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 40 }));
  try {
    await act(async () => { root.render(<App />); });
    const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
    await act(async () => { click(start); });
    const appa = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Appa"));
    await act(async () => { click(appa); });
    const scroller = document.querySelector("[data-app-scroll]");
    const vision = [...document.querySelectorAll("button")].find((button) => button.getAttribute("data-system-key") === "vision" && !button.closest("svg"));
    Object.defineProperty(scroller, "clientHeight", { configurable: true, get() { return 300; } });
    Object.defineProperty(scroller, "scrollHeight", { configurable: true, get() { return 2200; } });
    await act(async () => {
      vision.focus();
      click(vision);
    });
    scroller.scrollTop = 0;
    await act(async () => {
      wheel(scroller);
      document.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    assert.equal(scroller.scrollTop, 0, "the opener reveal waits while the wheel is turning");
    await act(async () => {
      scroller.scrollTop = 80;
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    assert.equal(scroller.scrollTop, 80, "a moving wheel keeps the offset where the scroll stopped");
    assert.equal(document.activeElement, vision, "a moving wheel leaves focus on the opener");

    scroller.scrollTop = 0;
    await act(async () => {
      vision.focus();
      click(vision);
    });
    await act(async () => {
      wheel(scroller);
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      document.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    assert.equal(scroller.scrollTop, 0, "a clamped wheel leaves the page where it was");
    await act(async () => {
      scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    assert.equal(document.activeElement, vision, "a clamped wheel keeps focus on the opener");
    assert.ok(scroller.scrollTop > 0, "a clamped wheel still reveals the opener after scrolling settles");

    const hearing = [...document.querySelectorAll("button")].find((button) => button.getAttribute("data-system-key") === "hearing" && !button.closest("svg"));
    const press = (type) => new dom.window.PointerEvent(type, {
      bubbles: true, button: 0, buttons: type === "pointerdown" ? 1 : 0, pointerId: 9, isPrimary: true, pointerType: "touch",
    });
    await act(async () => { hearing.focus(); });
    scroller.scrollTop = 0;
    await act(async () => {
      scroller.dispatchEvent(press("pointerdown"));
      vision.focus();
      wheel(scroller);
      scroller.dispatchEvent(press("pointerup"));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    assert.equal(scroller.scrollTop, 0, "the focus reveal waits while the wheel has not moved");
    await act(async () => {
      scroller.scrollTop = 80;
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    assert.equal(scroller.scrollTop, 80, "a wheel that moves after the release retry is queued keeps that offset");
    assert.equal(document.activeElement, vision, "focus stays on the opener after that wheel");

    await act(async () => { hearing.focus(); });
    scroller.scrollTop = 0;
    await act(async () => {
      scroller.dispatchEvent(press("pointerdown"));
      vision.focus();
      wheel(scroller);
      scroller.dispatchEvent(press("pointerup"));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    assert.equal(scroller.scrollTop, 0, "a still wheel keeps the queued reveal waiting");
    await act(async () => {
      scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    assert.equal(document.activeElement, vision, "a still wheel keeps focus on the opener");
    assert.ok(scroller.scrollTop > 0, "a still wheel reveals the opener after scrolling settles");
    await act(async () => { root.unmount(); });
  } finally {
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    delete dom.window.SVGElement.prototype.getBoundingClientRect;
    dom.window.close();
  }
});

test("a clamped wheel that times out during a touch keeps the following swipe offset", async () => {
  const dom = installDom();
  const originalRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.SVGElement.prototype.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 300, width: 320, height: 300, toJSON() { return this; },
  });
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this.hasAttribute("data-app-scroll")) {
      return { x: 0, y: 0, top: 0, left: 0, right: 320, bottom: 300, width: 320, height: 300, toJSON() { return this; } };
    }
    if (this.tagName === "BUTTON" && this.getAttribute("data-system-key") && !this.closest("svg")) {
      return { x: 20, y: 500, top: 500, left: 20, right: 200, bottom: 540, width: 180, height: 40, toJSON() { return this; } };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() { return this; } };
  };
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { this.callback([{ target, contentRect: target.getBoundingClientRect() }]); }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  const click = (el) => el.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  const wheel = (el) => el.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 40 }));
  const press = (type) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, buttons: type === "pointerdown" ? 1 : 0, pointerId: 8, isPrimary: true, pointerType: "touch",
  });
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  try {
    await act(async () => { root.render(<App />); });
    const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
    await act(async () => { click(start); });
    const appa = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Appa"));
    await act(async () => { click(appa); });
    const scroller = document.querySelector("[data-app-scroll]");
    const vision = [...document.querySelectorAll("button")].find((button) => button.getAttribute("data-system-key") === "vision" && !button.closest("svg"));
    const hearing = [...document.querySelectorAll("button")].find((button) => button.getAttribute("data-system-key") === "hearing" && !button.closest("svg"));
    await act(async () => { hearing.focus(); });
    scroller.scrollTop = 0;
    await act(async () => {
      scroller.dispatchEvent(press("pointerdown"));
      vision.focus();
      wheel(scroller);
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      scroller.dispatchEvent(touch("touchstart", [{ identifier: 8 }]));
      scroller.dispatchEvent(press("pointerup"));
      await new Promise((resolve) => setTimeout(resolve, 180));
    });
    assert.equal(scroller.scrollTop, 0, "the clamped wheel keeps the reveal waiting while the finger is down");
    await act(async () => {
      vision.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: " ", bubbles: true }));
      vision.dispatchEvent(new dom.window.KeyboardEvent("keyup", { key: " ", bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    assert.equal(scroller.scrollTop, 0, "releasing Space leaves the page still while the finger is down");
    await act(async () => {
      scroller.scrollTop = 80;
      scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
      scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
      scroller.dispatchEvent(touch("touchend", [], [{ identifier: 8 }]));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    assert.equal(scroller.scrollTop, 80, "the swipe after the clamped wheel keeps that offset");
    assert.equal(document.activeElement, vision, "the swipe leaves focus on the opener");
    await act(async () => { root.unmount(); });
  } finally {
    dom.window.HTMLElement.prototype.getBoundingClientRect = originalRect;
    delete dom.window.SVGElement.prototype.getBoundingClientRect;
    dom.window.close();
  }
});

test("a daily tip stays closed through a paused native swipe and opens once the finger lifts", async () => {
  const dom = installDom();
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) {
      const box = target.getBoundingClientRect();
      this.callback([{ target, contentRect: box }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  const at = (type) => new dom.window.PointerEvent(type, { bubbles: true, button: 0, pointerId: 3, isPrimary: true, pointerType: "touch" });
  await act(async () => {
    scroller.dispatchEvent(at("pointerdown"));
    await new Promise((resolve) => setTimeout(resolve, 700));
  });
  assert.equal(document.querySelector("[aria-label=\"Today's Health Tip\"]"), null, "the tip stays closed while the swipe is held");
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  await act(async () => {
    scroller.dispatchEvent(touch("touchstart", [{ identifier: 3 }]));
    scroller.dispatchEvent(at("pointercancel"));
    scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 200));
  });
  assert.equal(document.querySelector("[aria-label=\"Today's Health Tip\"]"), null, "the tip stays closed through a pause longer than the scroll fallback");
  await act(async () => {
    scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
    scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(document.querySelector("[aria-label=\"Today's Health Tip\"]"), null, "the tip stays closed when the same swipe resumes");
  await act(async () => {
    scroller.dispatchEvent(new dom.window.Event("touchend", { bubbles: true }));
    scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.ok(document.querySelector("[aria-label=\"Today's Health Tip\"]"), "the tip opens once the finger lifts and the swipe settles");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a daily tip stays closed when a second finger lifts during a swipe whose touch id differs from the pointer id", async () => {
  const dom = installDom();
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) {
      const box = target.getBoundingClientRect();
      this.callback([{ target, contentRect: box }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  const at = (type) => new dom.window.PointerEvent(type, { bubbles: true, button: 0, pointerId: 70, isPrimary: true, pointerType: "touch" });
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  await act(async () => {
    scroller.dispatchEvent(touch("touchstart", [{ identifier: 3 }]));
    scroller.dispatchEvent(touch("touchstart", [{ identifier: 3 }, { identifier: 9 }], [{ identifier: 9 }]));
    scroller.dispatchEvent(at("pointerdown"));
    await new Promise((resolve) => setTimeout(resolve, 700));
  });
  assert.equal(document.querySelector("[aria-label=\"Today's Health Tip\"]"), null, "the tip stays closed while both fingers are down");
  await act(async () => {
    scroller.dispatchEvent(at("pointercancel"));
    scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
    scroller.dispatchEvent(touch("touchend", [{ identifier: 3 }], [{ identifier: 9 }]));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(document.querySelector("[aria-label=\"Today's Health Tip\"]"), null, "the tip stays closed after the second finger lifts");
  await act(async () => {
    scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(document.querySelector("[aria-label=\"Today's Health Tip\"]"), null, "the tip stays closed while the swipe finger remains down");
  await act(async () => {
    scroller.dispatchEvent(touch("touchend", [], [{ identifier: 3 }]));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.ok(document.querySelector("[aria-label=\"Today's Health Tip\"]"), "the tip opens once the swipe finger lifts");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a daily tip stays closed when touchcancel follows pointercancel during a native swipe", async () => {
  const dom = installDom();
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) {
      const box = target.getBoundingClientRect();
      this.callback([{ target, contentRect: box }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  const at = (type) => new dom.window.PointerEvent(type, { bubbles: true, button: 0, pointerId: 3, isPrimary: true, pointerType: "touch" });
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  await act(async () => {
    scroller.dispatchEvent(touch("touchstart", [{ identifier: 3 }]));
    scroller.dispatchEvent(at("pointerdown"));
    await new Promise((resolve) => setTimeout(resolve, 700));
  });
  await act(async () => {
    scroller.dispatchEvent(at("pointercancel"));
    scroller.dispatchEvent(touch("touchcancel", [], [{ identifier: 3 }]));
    scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
    scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(document.querySelector("[aria-label=\"Today's Health Tip\"]"), null, "the tip stays closed after touchcancel and scrollend while the finger is down");
  await act(async () => {
    scroller.dispatchEvent(touch("touchend", [], [{ identifier: 3 }]));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.ok(document.querySelector("[aria-label=\"Today's Health Tip\"]"), "the tip opens once the finger is up");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a daily tip opens after a cancelled touch that never scrolls", async () => {
  const dom = installDom();
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) {
      const box = target.getBoundingClientRect();
      this.callback([{ target, contentRect: box }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  const at = (type) => new dom.window.PointerEvent(type, { bubbles: true, button: 0, pointerId: 3, isPrimary: true, pointerType: "touch" });
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  await act(async () => {
    scroller.dispatchEvent(touch("touchstart", [{ identifier: 3 }]));
    scroller.dispatchEvent(at("pointerdown"));
    await new Promise((resolve) => setTimeout(resolve, 700));
  });
  await act(async () => {
    scroller.dispatchEvent(at("pointercancel"));
    scroller.dispatchEvent(touch("touchcancel", [], [{ identifier: 3 }]));
    await new Promise((resolve) => setTimeout(resolve, 200));
  });
  assert.ok(document.querySelector("[aria-label=\"Today's Health Tip\"]"), "the tip opens after a cancelled touch that produces no scroll");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a daily tip stays closed when a cancelled finger times out and another finger is still down", async () => {
  const dom = installDom();
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) {
      const box = target.getBoundingClientRect();
      this.callback([{ target, contentRect: box }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  const at = (type) => new dom.window.PointerEvent(type, { bubbles: true, button: 0, pointerId: 70, isPrimary: true, pointerType: "touch" });
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  await act(async () => {
    scroller.dispatchEvent(touch("touchstart", [{ identifier: 3 }]));
    scroller.dispatchEvent(touch("touchstart", [{ identifier: 3 }, { identifier: 9 }], [{ identifier: 9 }]));
    scroller.dispatchEvent(at("pointerdown"));
    await new Promise((resolve) => setTimeout(resolve, 700));
  });
  await act(async () => {
    scroller.dispatchEvent(at("pointercancel"));
    scroller.dispatchEvent(touch("touchcancel", [{ identifier: 9 }], [{ identifier: 3 }]));
    await new Promise((resolve) => setTimeout(resolve, 200));
  });
  assert.equal(document.querySelector("[aria-label=\"Today's Health Tip\"]"), null, "the tip stays closed while the second finger remains down");
  await act(async () => {
    scroller.dispatchEvent(touch("touchend", [], [{ identifier: 9 }]));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.ok(document.querySelector("[aria-label=\"Today's Health Tip\"]"), "the tip opens once the remaining finger lifts");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a daily tip opens after a cancelled swipe when scrollend is unavailable", async () => {
  const dom = installDom();
  delete dom.window.onscrollend;
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) {
      const box = target.getBoundingClientRect();
      this.callback([{ target, contentRect: box }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  const at = (type) => new dom.window.PointerEvent(type, { bubbles: true, button: 0, pointerId: 3, isPrimary: true, pointerType: "touch" });
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  await act(async () => {
    scroller.dispatchEvent(touch("touchstart", [{ identifier: 3 }]));
    scroller.dispatchEvent(at("pointerdown"));
    await new Promise((resolve) => setTimeout(resolve, 700));
  });
  await act(async () => {
    scroller.dispatchEvent(at("pointercancel"));
    scroller.dispatchEvent(touch("touchcancel", [], [{ identifier: 3 }]));
    scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 200));
  });
  assert.ok(document.querySelector("[aria-label=\"Today's Health Tip\"]"), "the tip opens after the scroll fallback retires the cancelled touch");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a daily tip stays closed when a second finger remains after a cancelled swipe and scrollend is unavailable", async () => {
  const dom = installDom();
  delete dom.window.onscrollend;
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) {
      const box = target.getBoundingClientRect();
      this.callback([{ target, contentRect: box }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  const at = (type) => new dom.window.PointerEvent(type, { bubbles: true, button: 0, pointerId: 70, isPrimary: true, pointerType: "touch" });
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  await act(async () => {
    scroller.dispatchEvent(touch("touchstart", [{ identifier: 3 }]));
    scroller.dispatchEvent(touch("touchstart", [{ identifier: 3 }, { identifier: 9 }], [{ identifier: 9 }]));
    scroller.dispatchEvent(at("pointerdown"));
    await new Promise((resolve) => setTimeout(resolve, 700));
  });
  await act(async () => {
    scroller.dispatchEvent(at("pointercancel"));
    scroller.dispatchEvent(touch("touchcancel", [{ identifier: 9 }], [{ identifier: 3 }]));
    scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 200));
  });
  assert.equal(document.querySelector("[aria-label=\"Today's Health Tip\"]"), null, "the tip stays closed while the second finger remains down");
  await act(async () => {
    scroller.dispatchEvent(touch("touchend", [], [{ identifier: 9 }]));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.ok(document.querySelector("[aria-label=\"Today's Health Tip\"]"), "the tip opens once the remaining finger lifts");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a daily tip stays closed past the contact fallback while a second finger is still down", async () => {
  const dom = installDom();
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) {
      const box = target.getBoundingClientRect();
      this.callback([{ target, contentRect: box }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  const at = (type) => new dom.window.PointerEvent(type, { bubbles: true, button: 0, pointerId: 70, isPrimary: true, pointerType: "touch" });
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  await act(async () => {
    scroller.dispatchEvent(touch("touchstart", [{ identifier: 3 }]));
    scroller.dispatchEvent(touch("touchstart", [{ identifier: 3 }, { identifier: 9 }], [{ identifier: 9 }]));
    scroller.dispatchEvent(at("pointerdown"));
    await new Promise((resolve) => setTimeout(resolve, 700));
  });
  await act(async () => {
    scroller.dispatchEvent(at("pointercancel"));
    scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
    scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 900));
  });
  assert.equal(document.querySelector("[aria-label=\"Today's Health Tip\"]"), null, "the tip stays closed past the contact fallback while both fingers are down");
  await act(async () => {
    scroller.dispatchEvent(touch("touchend", [{ identifier: 3 }], [{ identifier: 9 }]));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(document.querySelector("[aria-label=\"Today's Health Tip\"]"), null, "the tip stays closed while the swipe finger remains down");
  await act(async () => {
    scroller.dispatchEvent(touch("touchend", [], [{ identifier: 3 }]));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.ok(document.querySelector("[aria-label=\"Today's Health Tip\"]"), "the tip opens once the remaining finger lifts");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a daily tip opens after a cancelled swipe reaches scrollend", async () => {
  const dom = installDom();
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) {
      const box = target.getBoundingClientRect();
      this.callback([{ target, contentRect: box }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  const at = (type) => new dom.window.PointerEvent(type, { bubbles: true, button: 0, pointerId: 3, isPrimary: true, pointerType: "touch" });
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  await act(async () => {
    scroller.dispatchEvent(touch("touchstart", [{ identifier: 3 }]));
    scroller.dispatchEvent(at("pointerdown"));
    await new Promise((resolve) => setTimeout(resolve, 700));
  });
  await act(async () => {
    scroller.dispatchEvent(at("pointercancel"));
    scroller.dispatchEvent(touch("touchcancel", [], [{ identifier: 3 }]));
    scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
    scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(document.querySelector("[aria-label=\"Today's Health Tip\"]"), null, "the tip stays closed when scrollend arrives");
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 900));
  });
  assert.ok(document.querySelector("[aria-label=\"Today's Health Tip\"]"), "the tip opens once the contact fallback retires the cancelled touch");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a daily tip stays closed when scrollend retires a cancelled finger and another finger is still down", async () => {
  const dom = installDom();
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) {
      const box = target.getBoundingClientRect();
      this.callback([{ target, contentRect: box }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  const at = (type) => new dom.window.PointerEvent(type, { bubbles: true, button: 0, pointerId: 70, isPrimary: true, pointerType: "touch" });
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  await act(async () => {
    scroller.dispatchEvent(touch("touchstart", [{ identifier: 3 }]));
    scroller.dispatchEvent(touch("touchstart", [{ identifier: 3 }, { identifier: 9 }], [{ identifier: 9 }]));
    scroller.dispatchEvent(at("pointerdown"));
    await new Promise((resolve) => setTimeout(resolve, 700));
  });
  await act(async () => {
    scroller.dispatchEvent(at("pointercancel"));
    scroller.dispatchEvent(touch("touchcancel", [{ identifier: 9 }], [{ identifier: 3 }]));
    scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
    scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 900));
  });
  assert.equal(document.querySelector("[aria-label=\"Today's Health Tip\"]"), null, "the tip stays closed while the second finger remains down");
  await act(async () => {
    scroller.dispatchEvent(touch("touchend", [], [{ identifier: 9 }]));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.ok(document.querySelector("[aria-label=\"Today's Health Tip\"]"), "the tip opens once the remaining finger lifts");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a daily tip opens after Voice closes while a touch is still down", async () => {
  const dom = installDom();
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) {
      const box = target.getBoundingClientRect();
      this.callback([{ target, contentRect: box }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  await act(async () => {
    voice.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const dialog = document.querySelector("[role='dialog'][aria-label='Voice assistant']");
  assert.ok(dialog, "Voice is open");
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  await act(async () => {
    dialog.dispatchEvent(touch("touchstart", [{ identifier: 3 }]));
    document.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  });
  assert.equal(document.querySelector("[role='dialog'][aria-label='Voice assistant']"), null, "Escape closes Voice");
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 700));
  });
  assert.ok(document.querySelector("[aria-label=\"Today's Health Tip\"]"), "the tip opens after the dialog touch is retired");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a daily tip stays closed when a dialog closes while a finger remains on the page", async () => {
  const dom = installDom();
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) {
      const box = target.getBoundingClientRect();
      this.callback([{ target, contentRect: box }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  const at = (type) => new dom.window.PointerEvent(type, { bubbles: true, button: 0, pointerId: 3, isPrimary: true, pointerType: "touch" });
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  await act(async () => {
    scroller.dispatchEvent(touch("touchstart", [{ identifier: 3 }]));
    scroller.dispatchEvent(at("pointerdown"));
    await new Promise((resolve) => setTimeout(resolve, 700));
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  await act(async () => {
    voice.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const dialog = document.querySelector("[role='dialog'][aria-label='Voice assistant']");
  assert.ok(dialog, "Voice is open");
  await act(async () => {
    dialog.dispatchEvent(touch("touchstart", [{ identifier: 3 }, { identifier: 9 }], [{ identifier: 3 }, { identifier: 9 }]));
    document.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  });
  assert.equal(document.querySelector("[role='dialog'][aria-label='Voice assistant']"), null, "Escape closes Voice");
  await act(async () => {
    scroller.dispatchEvent(at("pointerup"));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(document.querySelector("[aria-label=\"Today's Health Tip\"]"), null, "the tip stays closed while the page finger remains down");
  await act(async () => {
    scroller.dispatchEvent(touch("touchend", [], [{ identifier: 3 }]));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.ok(document.querySelector("[aria-label=\"Today's Health Tip\"]"), "the tip opens once the page finger lifts");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a daily tip opens when a cancelled touch moves onto a dialog that then closes", async () => {
  const dom = installDom();
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) {
      const box = target.getBoundingClientRect();
      this.callback([{ target, contentRect: box }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  const at = (type) => new dom.window.PointerEvent(type, { bubbles: true, button: 0, pointerId: 3, isPrimary: true, pointerType: "touch" });
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  await act(async () => {
    scroller.dispatchEvent(touch("touchstart", [{ identifier: 3 }]));
    scroller.dispatchEvent(at("pointerdown"));
    await new Promise((resolve) => setTimeout(resolve, 700));
  });
  await act(async () => {
    scroller.dispatchEvent(at("pointercancel"));
    scroller.dispatchEvent(touch("touchcancel", [], [{ identifier: 3 }]));
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  await act(async () => {
    voice.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const dialog = document.querySelector("[role='dialog'][aria-label='Voice assistant']");
  assert.ok(dialog, "Voice is open");
  await act(async () => {
    dialog.dispatchEvent(touch("touchstart", [{ identifier: 3 }]));
    document.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  });
  assert.equal(document.querySelector("[role='dialog'][aria-label='Voice assistant']"), null, "Escape closes Voice");
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.ok(document.querySelector("[aria-label=\"Today's Health Tip\"]"), "the tip opens once the dialog that received the reused touch closes");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a daily tip opens after a cancelled swipe settles and the touch watch stops", async () => {
  const dom = installDom();
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) {
      const box = target.getBoundingClientRect();
      this.callback([{ target, contentRect: box }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  const NativeObserver = dom.window.MutationObserver;
  let disconnects = 0;
  let observations = 0;
  dom.window.MutationObserver = function TouchWatch(callback) {
    const observer = new NativeObserver((records, obs) => {
      observations += 1;
      callback(records, obs);
    });
    this.observe = (node, options) => observer.observe(node, options);
    this.disconnect = () => {
      disconnects += 1;
      observer.disconnect();
    };
    this.takeRecords = () => observer.takeRecords();
  };
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  const at = (type) => new dom.window.PointerEvent(type, { bubbles: true, button: 0, pointerId: 3, isPrimary: true, pointerType: "touch" });
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  await act(async () => {
    scroller.dispatchEvent(touch("touchstart", [{ identifier: 3 }]));
    scroller.dispatchEvent(at("pointerdown"));
    await new Promise((resolve) => setTimeout(resolve, 700));
  });
  await act(async () => {
    scroller.dispatchEvent(at("pointercancel"));
    scroller.dispatchEvent(touch("touchcancel", [], [{ identifier: 3 }]));
    scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
    scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 900));
  });
  assert.ok(document.querySelector("[aria-label=\"Today's Health Tip\"]"), "the tip opens once the cancelled swipe settles");
  assert.ok(disconnects >= 1, "the touch watch stops once the cancelled swipe settles");
  const seen = observations;
  document.body.appendChild(document.createElement("div"));
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(observations, seen, "a later page change leaves the retired touch watch idle");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a daily tip stays closed when a new touch reuses a cancelled id before the fallback", async () => {
  const dom = installDom();
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) {
      const box = target.getBoundingClientRect();
      this.callback([{ target, contentRect: box }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  const at = (type) => new dom.window.PointerEvent(type, { bubbles: true, button: 0, pointerId: 3, isPrimary: true, pointerType: "touch" });
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  await act(async () => {
    scroller.dispatchEvent(touch("touchstart", [{ identifier: 3 }]));
    scroller.dispatchEvent(at("pointerdown"));
    await new Promise((resolve) => setTimeout(resolve, 700));
  });
  await act(async () => {
    scroller.dispatchEvent(at("pointercancel"));
    scroller.dispatchEvent(touch("touchcancel", [], [{ identifier: 3 }]));
    scroller.dispatchEvent(touch("touchend", [], [{ identifier: 3 }]));
    scroller.dispatchEvent(touch("touchstart", [{ identifier: 3 }]));
    scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
    scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 900));
  });
  assert.equal(document.querySelector("[aria-label=\"Today's Health Tip\"]"), null, "the tip stays closed while the reused touch is still down");
  await act(async () => {
    scroller.dispatchEvent(touch("touchend", [], [{ identifier: 3 }]));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.ok(document.querySelector("[aria-label=\"Today's Health Tip\"]"), "the tip opens once the reused touch lifts");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a daily tip opens after a touchend whose remaining touch list is empty", async () => {
  const dom = installDom();
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) {
      const box = target.getBoundingClientRect();
      this.callback([{ target, contentRect: box }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  const at = (type) => new dom.window.PointerEvent(type, { bubbles: true, button: 0, pointerId: 3, isPrimary: true, pointerType: "touch" });
  const touch = (type, touches, changed = touches) => {
    const event = new dom.window.Event(type, { bubbles: true });
    Object.defineProperty(event, "touches", { value: touches });
    Object.defineProperty(event, "changedTouches", { value: changed });
    return event;
  };
  await act(async () => {
    scroller.dispatchEvent(touch("touchstart", [{ identifier: 3 }]));
    scroller.dispatchEvent(at("pointerdown"));
    await new Promise((resolve) => setTimeout(resolve, 700));
  });
  await act(async () => {
    scroller.dispatchEvent(at("pointerup"));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(document.querySelector("[aria-label=\"Today's Health Tip\"]"), null, "the tip stays closed while the touch list still has the finger");
  await act(async () => {
    scroller.dispatchEvent(touch("touchend", [], [{ identifier: 9 }]));
    scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.ok(document.querySelector("[aria-label=\"Today's Health Tip\"]"), "the tip opens when the remaining touch list is empty");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a daily tip opens after a touch pointercancel and scrollend when the browser has no touch events", async () => {
  const dom = installDom();
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) {
      const box = target.getBoundingClientRect();
      this.callback([{ target, contentRect: box }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const scroller = document.querySelector("[data-app-scroll]");
  const at = (type) => new dom.window.PointerEvent(type, { bubbles: true, button: 0, pointerId: 4, isPrimary: true, pointerType: "touch" });
  await act(async () => {
    scroller.dispatchEvent(at("pointerdown"));
    await new Promise((resolve) => setTimeout(resolve, 700));
  });
  await act(async () => {
    scroller.dispatchEvent(at("pointercancel"));
    scroller.dispatchEvent(new dom.window.Event("scroll", { bubbles: true }));
    scroller.dispatchEvent(new dom.window.Event("scrollend", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.ok(document.querySelector("[aria-label=\"Today's Health Tip\"]"), "the tip opens once the pointer-only swipe settles");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a daily tip waits until a More or Voice press finishes", async () => {
  const dom = installDom();
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) {
      const box = target.getBoundingClientRect();
      this.callback([{ target, contentRect: box }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const more = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("More"));
  const at = (type) => new dom.window.PointerEvent(type, { bubbles: true, button: 0, pointerId: 4, isPrimary: true });
  await act(async () => {
    more.dispatchEvent(at("pointerdown"));
    await new Promise((resolve) => setTimeout(resolve, 700));
  });
  assert.equal(document.querySelector("[aria-label=\"Today's Health Tip\"]"), null, "the tip stays closed while More is held");
  await act(async () => {
    dom.window.dispatchEvent(at("pointerup"));
    more.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  const moreHeading = [...document.querySelectorAll("h1")].find((heading) => heading.textContent === "More");
  assert.ok(moreHeading, "the More press opens More");
  assert.equal(document.querySelector("[aria-label=\"Today's Health Tip\"]"), null, "the tip does not replace More");

  await act(async () => { root.unmount(); });
  dom.window.close();

  const voiceDom = installDom();
  voiceDom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) {
      const box = target.getBoundingClientRect();
      this.callback([{ target, contentRect: box }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = voiceDom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const voiceRoot = createRoot(document.getElementById("root"));
  await act(async () => { voiceRoot.render(<App />); });
  const voiceStart = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    voiceStart.dispatchEvent(new voiceDom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  document.elementFromPoint = () => voice;
  const voiceAt = (type) => new voiceDom.window.PointerEvent(type, {
    bubbles: true, button: 0, pointerId: 5, isPrimary: true, clientX: 270, clientY: 360,
  });
  await act(async () => {
    voice.dispatchEvent(voiceAt("pointerdown"));
    await new Promise((resolve) => setTimeout(resolve, 700));
  });
  assert.equal(document.querySelector("[aria-label=\"Today's Health Tip\"]"), null, "the tip stays closed while Voice is held");
  await act(async () => {
    voice.dispatchEvent(voiceAt("pointerup"));
    voice.dispatchEvent(new voiceDom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 270, clientY: 360,
    }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.ok(document.querySelector("[role='dialog'][aria-label='Voice assistant']"), "the Voice press opens the assistant");
  assert.equal(document.querySelector("[aria-label=\"Today's Health Tip\"]"), null, "the tip does not replace Voice");
  const cancel = [...document.querySelectorAll("button")].find((button) => (button.textContent || "").trim() === "Cancel");
  await act(async () => {
    cancel.dispatchEvent(new voiceDom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  assert.ok(document.querySelector("[aria-label=\"Today's Health Tip\"]"), "closing Voice opens the tip that became due while Voice was held");
  const gotIt = [...document.querySelectorAll("button")].find((button) => (button.textContent || "").trim() === "Got it");
  await act(async () => {
    gotIt.dispatchEvent(new voiceDom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(document.activeElement, document.querySelector('button[aria-label="Voice assistant"]'), "dismissing the tip returns to the Voice button");
  await act(async () => { voiceRoot.unmount(); });
  voiceDom.window.close();
});

test("a daily tip waits while a Voice release awaits its click", async () => {
  const dom = installDom();
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) {
      const box = target.getBoundingClientRect();
      this.callback([{ target, contentRect: box }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const voice = document.querySelector('button[aria-label="Voice assistant"]');
  document.elementFromPoint = () => voice;
  const voiceAt = (type) => new dom.window.PointerEvent(type, {
    bubbles: true, button: 0, pointerId: 5, isPrimary: true, clientX: 270, clientY: 360,
  });
  await act(async () => {
    voice.dispatchEvent(voiceAt("pointerdown"));
    await new Promise((resolve) => setTimeout(resolve, 700));
  });
  assert.equal(document.querySelector("[aria-label=\"Today's Health Tip\"]"), null, "the tip stays closed while Voice is held");
  await act(async () => {
    voice.dispatchEvent(voiceAt("pointerup"));
    await new Promise((resolve) => setTimeout(resolve, 200));
  });
  assert.equal(document.querySelector("[aria-label=\"Today's Health Tip\"]"), null, "the tip stays closed while the Voice release awaits its click");
  await act(async () => {
    voice.dispatchEvent(new dom.window.MouseEvent("click", {
      bubbles: true, cancelable: true, detail: 1, clientX: 270, clientY: 360,
    }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.ok(document.querySelector("[role='dialog'][aria-label='Voice assistant']"), "the delayed Voice click opens the assistant");
  assert.equal(document.querySelector("[aria-label=\"Today's Health Tip\"]"), null, "the tip stays closed after the Voice click");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a daily tip waits for a footer press when ResizeObserver is missing", async () => {
  const dom = installDom();
  delete dom.window.ResizeObserver;
  delete globalThis.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const more = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("More"));
  assert.ok(more, "More is on the home screen");
  const at = (type) => new dom.window.PointerEvent(type, { bubbles: true, button: 0, pointerId: 6, isPrimary: true });
  await act(async () => {
    more.dispatchEvent(at("pointerdown"));
    await new Promise((resolve) => setTimeout(resolve, 700));
  });
  assert.equal(document.querySelector("[aria-label=\"Today's Health Tip\"]"), null, "the tip stays closed while More is held");
  await act(async () => {
    dom.window.dispatchEvent(at("pointerup"));
    more.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  const moreHeading = [...document.querySelectorAll("h1")].find((heading) => heading.textContent === "More");
  assert.ok(moreHeading, "the More press opens More without ResizeObserver");
  assert.equal(document.querySelector("[aria-label=\"Today's Health Tip\"]"), null, "the tip does not replace More");
  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a daily tip waits while Space is held on a footer button", async () => {
  const dom = installDom();
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) {
      const box = target.getBoundingClientRect();
      this.callback([{ target, contentRect: box }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const more = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("More"));
  assert.ok(more, "More is on the home screen");
  more.focus();
  await act(async () => {
    more.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: " ", bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 700));
  });
  assert.equal(document.querySelector("[aria-label=\"Today's Health Tip\"]"), null, "the tip stays closed while Space is held on More");
  await act(async () => {
    more.dispatchEvent(new dom.window.KeyboardEvent("keyup", { key: " ", bubbles: true }));
    more.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  const moreHeading = [...document.querySelectorAll("h1")].find((heading) => heading.textContent === "More");
  assert.ok(moreHeading, "releasing Space opens More");
  assert.equal(document.querySelector("[aria-label=\"Today's Health Tip\"]"), null, "the tip does not replace More");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("a daily tip waits while a task name or date is being entered", async () => {
  const dom = installDom();
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) {
      const box = target.getBoundingClientRect();
      this.callback([{ target, contentRect: box }]);
    }
    disconnect() {}
  };
  globalThis.ResizeObserver = dom.window.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const root = createRoot(document.getElementById("root"));
  await act(async () => { root.render(<App />); });
  const start = [...document.querySelectorAll("button")].find((button) => button.textContent.includes("Get Started"));
  await act(async () => {
    start.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const taskLabel = [...document.querySelectorAll("h3")].find((heading) => heading.textContent === "Task Manager");
  const toggle = taskLabel.parentElement.querySelector("button");
  await act(async () => {
    toggle.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  const name = document.querySelector('input[placeholder="Task name (e.g. Refill Metformin)"]');
  const date = document.querySelector('input[type="date"]');
  assert.ok(name, "the task name field is open");
  assert.ok(date, "the task date field is open");
  await act(async () => {
    name.focus();
    await new Promise((resolve) => setTimeout(resolve, 700));
  });
  assert.equal(document.querySelector("[aria-label=\"Today's Health Tip\"]"), null, "the tip stays closed while the task name is focused");
  assert.equal(document.activeElement, name, "the task name keeps focus when the tip timer expires");
  await act(async () => {
    name.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "r", bubbles: true }));
  });
  assert.equal(document.querySelector("[aria-label=\"Today's Health Tip\"]"), null, "the tip stays closed when the task name receives a key");
  assert.equal(document.activeElement, name, "the task name keeps the key that arrives after the timer");
  await act(async () => {
    date.focus();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.equal(document.querySelector("[aria-label=\"Today's Health Tip\"]"), null, "the tip stays closed while the task date is focused");
  assert.equal(document.activeElement, date, "the task date keeps focus");
  const scroller = document.querySelector("[data-app-scroll]");
  scroller.tabIndex = -1;
  await act(async () => {
    scroller.focus();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  assert.ok(document.querySelector("[aria-label=\"Today's Health Tip\"]"), "the tip opens after focus leaves the task fields");

  await act(async () => { root.unmount(); });
  dom.window.close();
});

test("the body map stays operable without ResizeObserver", async () => {
  const dom = installDom();
  delete dom.window.ResizeObserver;
  delete globalThis.ResizeObserver;
  document.body.innerHTML = "<div id=\"root\"></div>";
  const opened = [];
  const root = createRoot(document.getElementById("root"));
  await act(async () => {
    root.render(<BodySystemMap memberId="appa" onSystemClick={(key) => opened.push(key)} />);
  });
  const vision = [...document.querySelectorAll("button")].find((button) => button.getAttribute("data-system-key") === "vision");
  assert.ok(vision, "a Vision control is still available");
  await act(async () => {
    vision.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  assert.deepEqual(opened, ["vision"]);

  await act(async () => { root.unmount(); });
  dom.window.close();
});
