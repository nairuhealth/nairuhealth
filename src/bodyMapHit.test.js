import assert from "node:assert/strict";
import test from "node:test";
import {
  CONNECTOR_HIT_RADIUS,
  SYSTEM_DEFS,
  bodyMapHit,
  connectorSegment,
  distanceToSegment,
} from "./bodyMapHit.js";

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

test("the Hearing dot opens Hearing", () => {
  const hearing = SYSTEM_DEFS.find((system) => system.key === "hearing");
  assert.equal(bodyMapHit({ x: hearing.ax, y: hearing.ay }).system.key, "hearing");
});
