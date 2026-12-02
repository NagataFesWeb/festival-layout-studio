import {
  CLASSROOM_WALL_HEIGHT,
  clothSurface,
  effectNozzle,
  tapedSheetSurface,
} from "./model.js?v=26";

import { body, clothFaces, nearby, faceThroughBox } from "./shape.js?v=13";

// Surface contact is allowed. Ignore penetration up to one millimetre to
// accommodate the millimetre rounding used by the placement editor.
const EPS = 0.001;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => a.map((v, i) => v - b[i]);
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

function rayDistance(origin, direction, face) {
  const [a, b, c] = face.points;
  const denominator = dot(face.normal, direction);
  if (Math.abs(denominator) < 1e-9) return Infinity;
  const t = dot(face.normal, sub(a, origin)) / denominator;
  if (t < -EPS) return Infinity;
  const hit = origin.map((value, axis) => value + t * direction[axis]);
  for (const [from, to] of [[a, b], [b, c], [c, a]])
    if (dot(face.normal, cross(sub(to, from), sub(hit, from))) < -1e-8)
      return Infinity;
  return Math.max(0, t);
}

export function stageWarnings(room, graph) {
  const roomKey = `${room.kind}:${room.width}:${room.depth}`;
  if (graph.stageWarnings?.roomKey === roomKey) return graph.stageWarnings;
  const floorCurtains = new Set(), fog = new Map(), blockers = [];
  for (const item of graph.byId.values()) {
    if (item.type === "curtain") {
      const mesh = clothSurface(item, graph);
      if (mesh.min[2] <= EPS) floorCurtains.add(item.id);
      blockers.push({ item, mesh });
    } else if (item.type === "sheet") {
      blockers.push({ item, mesh: tapedSheetSurface(item, graph) });
    }
  }
  for (const item of graph.byId.values()) {
    if (item.type !== "fog") continue;
    const { x, y, z, dx, dy } = effectNozzle(item, graph);
    if (x < 0 || y < 0 || x > room.width || y > room.depth) continue;
    const reach = item.reach;
    let stop = reach + EPS;
    let obstacle = null;
    if (room.kind === "classroom" && z <= CLASSROOM_WALL_HEIGHT + EPS) {
      const edge = (position, direction, size) =>
        Math.abs(direction) < 1e-9 ? Infinity :
          ((direction > 0 ? size : 0) - position) / direction;
      const wall = Math.min(edge(x, dx, room.width), edge(y, dy, room.depth));
      if (wall <= stop) {
        stop = wall;
        obstacle = { type: "wall" };
      }
    }
    const origin = [x, y, z], direction = [dx, dy, 0];
    const end = [x + dx * reach, y + dy * reach, z];
    const ray = {
      min: origin.map((value, i) => Math.min(value, end[i])),
      max: origin.map((value, i) => Math.max(value, end[i])),
    };
    for (const { item: part, mesh } of blockers) {
      if (!nearby(ray, mesh, -EPS)) continue;
      for (const face of clothFaces(mesh)) {
        if (!nearby(ray, face, -EPS)) continue;
        const t = rayDistance(origin, direction, face);
        if (t > reach + EPS) continue;
        const shieldAtSameDistance =
          part.type === "sheet" && t <= stop + EPS && obstacle?.type !== "sheet";
        if (!obstacle || t < stop - EPS || shieldAtSameDistance) {
          stop = t;
          obstacle = { type: part.type, id: part.id };
        }
      }
    }
    if (obstacle) fog.set(item.id, { ...obstacle, distance: Math.min(reach, stop) });
  }
  return (graph.stageWarnings = { roomKey, floorCurtains, fog });
}

function boxesOverlap(a, b) {
  if (!nearby(a, b)) return false;
  const dx = b.center[0] - a.center[0],
    dy = b.center[1] - a.center[1];
  for (const [x, y] of [
    [a.c, a.s],
    [-a.s, a.c],
    [b.c, b.s],
    [-b.s, b.c],
  ]) {
    const radius = (box) =>
      Math.abs(x * box.c + y * box.s) * box.half[0] +
      Math.abs(y * box.c - x * box.s) * box.half[1];
    if (Math.abs(dx * x + dy * y) >= radius(a) + radius(b) - EPS) return false;
  }
  return true;
}
function facesCross(a, b) {
  if (!nearby(a, b, -EPS)) return false;
  const line = cross(a.normal, b.normal),
    norm = Math.hypot(...line);
  if (norm < 1e-7) return false;
  function cut(face, plane) {
    const distances = face.points.map((p) =>
      dot(sub(p, plane.points[0]), plane.normal),
    );
    if (Math.min(...distances) >= -EPS || Math.max(...distances) <= EPS)
      return null;
    const hits = [];
    for (let i = 0; i < 3; i++) {
      const j = (i + 1) % 3,
        da = distances[i],
        db = distances[j];
      if (da < 0 !== db < 0) {
        const t = da / (da - db);
        hits.push(
          (dot(face.points[i], line) * (1 - t) +
            dot(face.points[j], line) * t) /
            norm,
        );
      }
    }
    return [Math.min(...hits), Math.max(...hits)];
  }
  const u = cut(a, b),
    v = u && cut(b, a);
  return v && Math.min(u[1], v[1]) - Math.max(u[0], v[0]) > EPS;
}
// A drag only changes the pairs involving a reshaped sheet.
const clothPairs = new WeakMap();
function intersect(a, b) {
  if (a.boxes && b.boxes)
    return a.boxes.some((x) => b.boxes.some((y) => boxesOverlap(x, y)));
  if (a.mesh && b.mesh) {
    let pairs = clothPairs.get(a.mesh);
    if (!pairs) {
      pairs = new WeakMap();
      clothPairs.set(a.mesh, pairs);
    }
    if (pairs.has(b.mesh)) return pairs.get(b.mesh);
    const right = clothFaces(b.mesh);
    const crossed = clothFaces(a.mesh).some((x) =>
      right.some((y) => facesCross(x, y)),
    );
    pairs.set(b.mesh, crossed);
    return crossed;
  }
  const solid = a.boxes ? a : b,
    cloth = a.mesh ? a : b;
  return clothFaces(cloth.mesh).some((face) =>
    solid.boxes.some((box) => faceThroughBox(face, box)),
  );
}
function chairNest(a, b, graph) {
  if (a.type !== "chair" || b.type !== "chair") return false;
  let upper =
    graph.levels.get(a.id).depth > graph.levels.get(b.id).depth ? a : b;
  const lower = upper === a ? b : a;
  while (upper?.type === "chair" && upper.on) {
    const next = graph.byId.get(upper.on);
    if (
      next.type !== "chair" ||
      Math.hypot(next.x - upper.x, next.y - upper.y) > 0.025 ||
      Math.abs(Math.sin(((next.angle - upper.angle) * Math.PI) / 360)) > 0.045
    )
      return false;
    if (next === lower) return true;
    upper = next;
  }
  return false;
}
export function interferences(graph) {
  if (graph.interference) return graph.interference;
  const members = new Map(),
    shapes = [];
  let pairs = 0;
  for (const item of graph.byId.values()) {
    if (item.type === "curtain" || item.type === "sheet") {
      const mesh = item.type === "sheet" ? tapedSheetSurface(item, graph) : clothSurface(item, graph);
      shapes.push({ item, mesh, min: mesh.min, max: mesh.max });
    } else shapes.push(body(item, graph.levels.get(item.id).z));
  }
  function mark(id, other) {
    if (!members.has(id)) members.set(id, { ids: [], count: 0 });
    const record = members.get(id);
    record.count++;
    if (record.ids.length < 3) record.ids.push(other);
  }
  shapes.sort((a, b) => a.min[0] - b.min[0]);
  for (let i = 0; i < shapes.length; i++) {
    const a = shapes[i];
    for (
      let j = i + 1;
      j < shapes.length && shapes[j].min[0] < a.max[0] + EPS;
      j++
    ) {
      const b = shapes[j];
      if (
        !nearby(a, b, a.mesh && b.mesh ? -EPS : EPS) ||
        chairNest(a.item, b.item, graph) ||
        !intersect(a, b)
      )
        continue;
      pairs++;
      mark(a.item.id, b.item.id);
      mark(b.item.id, a.item.id);
    }
  }
  return (graph.interference = { pairs, members });
}
