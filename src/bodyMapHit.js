export const SYSTEM_DEFS = [
  { key: "hearing", label: "Hear", side: "left", ax: 178, ay: 45, ly: 50 },
  { key: "mental", label: "Mind", side: "left", ax: 206, ay: 22, ly: 92 },
  { key: "vision", label: "Vision", side: "right", ax: 192, ay: 38, ly: 32 },
  { key: "dental", label: "Dental", side: "right", ax: 203, ay: 58, ly: 62 },
  { key: "cardio", label: "Cardio", side: "right", ax: 188, ay: 95, ly: 94 },
  { key: "respiration", label: "Respiration", side: "right", ax: 213, ay: 95, ly: 126 },
  { key: "digestion", label: "Digestion", side: "right", ax: 190, ay: 130, ly: 158 },
  { key: "liver", label: "Liver", side: "right", ax: 208, ay: 125, ly: 190 },
  { key: "kidney", label: "Kidney", side: "right", ax: 205, ay: 150, ly: 222 },
  { key: "skeletal", label: "Skeletal", side: "right", ax: 196, ay: 300, ly: 300 },
];

export const BODY_MAP_LAYOUT = {
  rightBoxX: 300,
  rightBoxW: 96,
  leftBoxX: 6,
  leftBoxW: 90,
  boxH: 24,
};

export const MARKER_HIT_RADIUS = 12;
export const VISIBLE_MARKER_RADIUS = 2.6;
export const CONNECTOR_HIT_RADIUS = 7;
export const VISIBLE_STROKE_WIDTH = 1.3;
export const STROKE_DASH = [3, 3];

export function connectorSegment(system) {
  const boxX = system.side === "right" ? BODY_MAP_LAYOUT.rightBoxX : BODY_MAP_LAYOUT.leftBoxX;
  const boxW = system.side === "right" ? BODY_MAP_LAYOUT.rightBoxW : BODY_MAP_LAYOUT.leftBoxW;
  const lineEndX = system.side === "right" ? boxX : boxX + boxW;
  return {
    x1: system.ax,
    y1: system.ay,
    x2: lineEndX,
    y2: system.ly + BODY_MAP_LAYOUT.boxH / 2,
  };
}

export function closestOnSegment(point, segment) {
  const dx = segment.x2 - segment.x1;
  const dy = segment.y2 - segment.y1;
  const len = Math.hypot(dx, dy);
  const len2 = len * len;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((point.x - segment.x1) * dx + (point.y - segment.y1) * dy) / len2));
  const x = segment.x1 + t * dx;
  const y = segment.y1 + t * dy;
  return { x, y, along: t * len, dist: Math.hypot(point.x - x, point.y - y) };
}

export function distanceToSegment(point, segment) {
  return closestOnSegment(point, segment).dist;
}

function onDash(closest) {
  const [dash, gap] = STROKE_DASH;
  return closest.along % (dash + gap) < dash;
}

export function onPaintedStroke(point, segment) {
  const closest = closestOnSegment(point, segment);
  if (closest.dist > CONNECTOR_HIT_RADIUS) return false;
  return onDash(closest);
}

function onVisibleStroke(point, segment) {
  const closest = closestOnSegment(point, segment);
  if (closest.dist > VISIBLE_STROKE_WIDTH / 2 + 1e-6) return false;
  return onDash(closest);
}

export function nearestBodySystem(point) {
  let best = null;
  let bestDist = Infinity;
  for (const system of SYSTEM_DEFS) {
    const dist = Math.hypot(point.x - system.ax, point.y - system.ay);
    if (dist < bestDist) {
      bestDist = dist;
      best = system;
    }
  }
  return best ? { system: best, dist: bestDist } : null;
}

export function nearestConnector(point) {
  let best = null;
  let bestDist = Infinity;
  for (const system of SYSTEM_DEFS) {
    const dist = distanceToSegment(point, connectorSegment(system));
    if (dist < bestDist) {
      bestDist = dist;
      best = system;
    }
  }
  return best ? { system: best, dist: bestDist } : null;
}

export function selectionContainsPoint(selection, point) {
  if (!selection || !point) return false;
  const system = selection.system || SYSTEM_DEFS.find((item) => item.key === selection.key);
  if (!system) return false;
  if (selection.kind === "marker") {
    return Math.hypot(point.x - system.ax, point.y - system.ay) <= MARKER_HIT_RADIUS;
  }
  return distanceToSegment(point, connectorSegment(system)) <= CONNECTOR_HIT_RADIUS;
}

export function bodyMapHit(point) {
  const visibleMarkers = [];
  const candidates = [];
  let topVisible = null;
  let nearestExpanded = null;
  for (const system of SYSTEM_DEFS) {
    const markerDist = Math.hypot(point.x - system.ax, point.y - system.ay);
    const segment = connectorSegment(system);
    const closestPoint = closestOnSegment(point, segment);
    if (markerDist <= VISIBLE_MARKER_RADIUS) visibleMarkers.push({ kind: "marker", system, dist: markerDist });
    if (onVisibleStroke(point, segment)) topVisible = system;
    if (onPaintedStroke(point, segment) && (!nearestExpanded || closestPoint.dist < nearestExpanded.dist)) {
      nearestExpanded = { system, dist: closestPoint.dist };
    }
    if (markerDist <= MARKER_HIT_RADIUS) candidates.push({ kind: "marker", system, dist: markerDist });
    if (closestPoint.dist <= CONNECTOR_HIT_RADIUS) candidates.push({ kind: "connector", system, dist: closestPoint.dist });
  }
  const closest = (items) => items.slice().sort((a, b) => a.dist - b.dist)[0];
  if (visibleMarkers.length > 0) {
    const marker = closest(visibleMarkers);
    return { kind: "marker", system: marker.system };
  }
  if (topVisible) return { kind: "connector", system: topVisible };
  if (nearestExpanded) return { kind: "connector", system: nearestExpanded.system };
  if (candidates.length === 0) return null;
  const hit = closest(candidates);
  return { kind: hit.kind, system: hit.system };
}
