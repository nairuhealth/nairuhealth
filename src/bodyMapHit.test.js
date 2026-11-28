import assert from "node:assert/strict";
import test from "node:test";
import {
  CONNECTOR_HIT_RADIUS,
  MARKER_HIT_RADIUS,
  VISIBLE_MARKER_RADIUS,
  VISIBLE_STROKE_WIDTH,
  SYSTEM_DEFS,
  bodyMapHit,
  closestOnSegment,
  connectorSegment,
  distanceToSegment,
  onPaintedStroke,
} from "./bodyMapHit.js";

function pointOnSegment(segment, t) {
  return {
    x: segment.x1 + (segment.x2 - segment.x1) * t,
    y: segment.y1 + (segment.y2 - segment.y1) * t,
  };
}

function segmentPointInsideMarker(segmentKey, markerKey) {
  const segment = connectorSegment(SYSTEM_DEFS.find((system) => system.key === segmentKey));
  const marker = SYSTEM_DEFS.find((system) => system.key === markerKey);
  for (let step = 0; step <= 40; step += 1) {
    const point = pointOnSegment(segment, step / 40);
    const markerDist = Math.hypot(point.x - marker.ax, point.y - marker.ay);
    if (markerDist <= MARKER_HIT_RADIUS && markerDist > VISIBLE_MARKER_RADIUS) return point;
  }
  return null;
}

test("where the Cardio and Respiration dashes overlap, the later stroke opens Respiration", () => {
  const point = { x: 218.35, y: 97.98 };
  const cardio = SYSTEM_DEFS.find((system) => system.key === "cardio");
  const respiration = SYSTEM_DEFS.find((system) => system.key === "respiration");
  assert.ok(distanceToSegment(point, connectorSegment(cardio)) <= VISIBLE_STROKE_WIDTH / 2);
  assert.ok(distanceToSegment(point, connectorSegment(respiration)) <= VISIBLE_STROKE_WIDTH / 2);
  assert.equal(onPaintedStroke(point, connectorSegment(cardio)), true);
  assert.equal(onPaintedStroke(point, connectorSegment(respiration)), true);
  assert.equal(bodyMapHit(point).system.key, "respiration");
});

test("a tap a couple of pixels off a Liver dash still opens Liver", () => {
  const point = { x: 231.72, y: 147.23 };
  const liver = SYSTEM_DEFS.find((system) => system.key === "liver");
  const digestion = SYSTEM_DEFS.find((system) => system.key === "digestion");
  assert.ok(distanceToSegment(point, connectorSegment(liver)) > 1);
  assert.ok(distanceToSegment(point, connectorSegment(liver)) <= CONNECTOR_HIT_RADIUS);
  assert.equal(onPaintedStroke(point, connectorSegment(liver)), true);
  assert.equal(onPaintedStroke(point, connectorSegment(digestion)), false);
  assert.equal(bodyMapHit(point).system.key, "liver");
});

test("a Digestion stroke point inside the Liver marker opens Digestion", () => {
  const point = segmentPointInsideMarker("digestion", "liver");
  assert.ok(point, "expected a Digestion stroke point inside the Liver marker");
  const liver = SYSTEM_DEFS.find((system) => system.key === "liver");
  assert.ok(Math.hypot(point.x - liver.ax, point.y - liver.ay) <= MARKER_HIT_RADIUS);
  assert.equal(bodyMapHit(point).system.key, "digestion");
});

test("a Cardio stroke point inside the Respiration marker opens Cardio", () => {
  const point = segmentPointInsideMarker("cardio", "respiration");
  assert.ok(point, "expected a Cardio stroke point inside the Respiration marker");
  assert.equal(bodyMapHit(point).system.key, "cardio");
});

test("a painted Liver dash opens Liver where the Digestion stroke is only a gap", () => {
  const point = { x: 233, y: 145.7 };
  const liver = SYSTEM_DEFS.find((system) => system.key === "liver");
  const digestion = SYSTEM_DEFS.find((system) => system.key === "digestion");
  assert.equal(onPaintedStroke(point, connectorSegment(liver)), true);
  assert.equal(onPaintedStroke(point, connectorSegment(digestion)), false);
  assert.equal(bodyMapHit(point).system.key, "liver");
});

test("the Hearing dot opens Hearing", () => {
  const hearing = SYSTEM_DEFS.find((system) => system.key === "hearing");
  assert.equal(bodyMapHit({ x: hearing.ax, y: hearing.ay }).system.key, "hearing");
});

test("a visible Digestion dash opens Digestion when Liver is only inside the wider target", () => {
  const point = { x: 213.96, y: 138.71 };
  const digestion = SYSTEM_DEFS.find((system) => system.key === "digestion");
  const liver = SYSTEM_DEFS.find((system) => system.key === "liver");
  assert.ok(distanceToSegment(point, connectorSegment(digestion)) <= VISIBLE_STROKE_WIDTH / 2);
  assert.ok(distanceToSegment(point, connectorSegment(liver)) > VISIBLE_STROKE_WIDTH / 2);
  assert.equal(onPaintedStroke(point, connectorSegment(liver)), true);
  assert.equal(bodyMapHit(point).system.key, "digestion");
});

test("a point in the Liver round cap, past the square end, opens Liver", () => {
  const point = { x: 298, y: 207.5 };
  const liver = SYSTEM_DEFS.find((system) => system.key === "liver");
  const closest = closestOnSegment(point, connectorSegment(liver));
  const segment = connectorSegment(liver);
  const atEnd = Math.hypot(closest.x - segment.x2, closest.y - segment.y2) < 1e-6;
  assert.equal(atEnd, true);
  assert.ok(closest.dist <= CONNECTOR_HIT_RADIUS);
  assert.equal(bodyMapHit(point).system.key, "liver");
});

test("the Hearing dot stays above the Mind dash where they cross", () => {
  const point = { x: 176.8, y: 43.8 };
  const hearing = SYSTEM_DEFS.find((system) => system.key === "hearing");
  const mind = SYSTEM_DEFS.find((system) => system.key === "mental");
  assert.ok(Math.hypot(point.x - hearing.ax, point.y - hearing.ay) <= VISIBLE_MARKER_RADIUS);
  assert.ok(distanceToSegment(point, connectorSegment(mind)) <= VISIBLE_STROKE_WIDTH / 2);
  assert.equal(onPaintedStroke(point, connectorSegment(mind)), true);
  assert.equal(bodyMapHit(point).system.key, "hearing");
});

test("a point inside the drawn Hearing dot opens Hearing, not the nearby Mind line", () => {
  const hearing = SYSTEM_DEFS.find((system) => system.key === "hearing");
  const point = { x: 180, y: 44 };
  assert.ok(Math.hypot(point.x - hearing.ax, point.y - hearing.ay) <= VISIBLE_MARKER_RADIUS);
  assert.equal(bodyMapHit(point).system.key, "hearing");
});
