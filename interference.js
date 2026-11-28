import { clothSurface } from "./model.js?v=5";

import { body, extent, nearby, faceThroughBox } from "./shape.js?v=5";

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
function clothTriangles(shape) {
  if (!shape.triangles) {
    shape.triangles = shape.mesh.faces.flatMap((face) => {
      const points = face.map((i) => shape.mesh.points[i]);
      const normal = cross(
          sub(points[1], points[0]),
          sub(points[2], points[0]),
        ),
        length = Math.hypot(...normal);
      return length < 1e-10
        ? []
        : [
            {
              points,
              normal: normal.map((v) => v / length),
              ...extent(points),
            },
          ];
    });
  }
  return shape.triangles;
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
function intersect(a, b) {
  if (a.boxes && b.boxes)
    return a.boxes.some((x) => b.boxes.some((y) => boxesOverlap(x, y)));
  if (a.mesh && b.mesh) {
    const right = clothTriangles(b);
    return clothTriangles(a).some((x) => right.some((y) => facesCross(x, y)));
  }
  const solid = a.boxes ? a : b,
    cloth = a.mesh ? a : b;
  return clothTriangles(cloth).some((face) =>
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
    if (item.type === "curtain") {
      const mesh = clothSurface(item, graph);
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
