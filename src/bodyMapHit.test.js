import assert from "node:assert/strict";
import test from "node:test";
import {
  CONNECTOR_HIT_RADIUS,
  MARKER_HIT_RADIUS,
  VISIBLE_MARKER_RADIUS,
  SYSTEM_DEFS,
  bodyMapHit,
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

test("a point in the overlapping Digestion and Liver strokes opens Digestion", () => {
  const digestion = SYSTEM_DEFS.find((system) => system.key === "digestion");
  const liver = SYSTEM_DEFS.find((system) => system.key === "liver");
  const segment = connectorSegment(digestion);
  const midpoint = {
    x: (segment.x1 + segment.x2) / 2,
    y: (segment.y1 + segment.y2) / 2,
  };
  const liverDistance = distanceToSegment(midpoint, connectorSegment(liver));
  assert.ok(
    liverDistance <= CONNECTOR_HIT_RADIUS,
    `Digestion midpoint should sit inside the Liver stroke, distance ${liverDistance}`,
  );
  assert.equal(bodyMapHit(midpoint).system.key, "digestion");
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

test("a point inside the drawn Hearing dot opens Hearing, not the nearby Mind line", () => {
  const hearing = SYSTEM_DEFS.find((system) => system.key === "hearing");
  const point = { x: 180, y: 44 };
  assert.ok(Math.hypot(point.x - hearing.ax, point.y - hearing.ay) <= VISIBLE_MARKER_RADIUS);
  assert.equal(bodyMapHit(point).system.key, "hearing");
});
