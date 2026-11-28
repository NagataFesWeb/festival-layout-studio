const EPS = 0.001;
export function nearby(a, b, tolerance = EPS) {
  return a.max.every(
    (n, i) => n > b.min[i] + tolerance && b.max[i] > a.min[i] + tolerance,
  );
}
function local(p, box) {
  const [x, y, z] = p.map((v, i) => v - box.center[i]);
  return [x * box.c + y * box.s, -x * box.s + y * box.c, z];
}
function clip(poly, distance) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly.at(i - 1),
      b = poly[i],
      da = distance(a),
      db = distance(b);
    if (da < 0 !== db < 0)
      out.push(a.map((v, k) => v + ((b[k] - v) * da) / (da - db)));
    if (db <= 0) out.push(b);
  }
  return out;
}
export function faceThroughBox(face, box) {
  if (!nearby(face, box)) return false;
  let vertices = face.points.map((p) => local(p, box));
  for (let axis = 0; axis < 3; axis++)
    for (const sign of [-1, 1]) {
      const bound = box.half[axis] - EPS;
      vertices = clip(vertices, (p) => sign * p[axis] - bound);
      if (!vertices.length) return false;
    }
  return vertices.length >= 3;
}
// Lofting between rows can leave a small triangular sliver inside a
// rotated edge. Split that fragment at the box edges and wrap it onto
// its exterior. Radial projection agrees on both sides of every crease.
export function wrapOnBox(face, box) {
  if (!faceThroughBox(face, box)) return null;
  let interior = face.points.map((p) =>
    local(p, box).map((v, i) => v / box.half[i]),
  );
  const triangles = [];
  function emit(poly) {
    const world = poly.map((p) => {
      const [x, y, z] = p.map((v, i) => v * box.half[i]);
      return [
        box.center[0] + x * box.c - y * box.s,
        box.center[1] + x * box.s + y * box.c,
        box.center[2] + z,
      ];
    });
    for (let i = 2; i < world.length; i++)
      triangles.push([world[0], world[i - 1], world[i]]);
  }
  for (let axis = 0; axis < 3; axis++)
    for (const sign of [-1, 1]) {
      if (interior.some((p) => sign * p[axis] > 1))
        emit(clip(interior, (p) => 1 - sign * p[axis]));
      interior = clip(interior, (p) => sign * p[axis] - 1);
    }
  for (let axis = 0; axis < 3; axis++)
    for (const sign of [-1, 1]) {
      let facePatch = interior;
      for (let j = 0; j < 3; j++)
        if (j !== axis) {
          for (const direction of [-1, 1])
            facePatch = clip(
              facePatch,
              (p) => direction * p[j] - sign * p[axis],
            );
        }
      emit(
        facePatch.map((p) => {
          const scale = sign * p[axis];
          const q = scale > 1e-12 ? p.map((v) => v / scale) : [0, 0, 0];
          q[axis] = sign;
          return q;
        }),
      );
    }
  return triangles;
}
export function extent(points) {
  const min = [Infinity, Infinity, Infinity],
    max = [-Infinity, -Infinity, -Infinity];
  for (const p of points)
    for (let i = 0; i < 3; i++) {
      min[i] = Math.min(min[i], p[i]);
      max[i] = Math.max(max[i], p[i]);
    }
  return { min, max };
}
const faceCache = new WeakMap();
export function clothFaces(mesh) {
  if (faceCache.has(mesh)) return faceCache.get(mesh);
  const faces = [];
  for (const indices of mesh.faces) {
    const points = indices.map((i) => mesh.points[i]),
      [a, b, c] = points;
    const ux = b[0] - a[0],
      uy = b[1] - a[1],
      uz = b[2] - a[2],
      vx = c[0] - a[0],
      vy = c[1] - a[1],
      vz = c[2] - a[2];
    const nx = uy * vz - uz * vy,
      ny = uz * vx - ux * vz,
      nz = ux * vy - uy * vx,
      len = Math.hypot(nx, ny, nz);
    if (len < 1e-10) continue;
    faces.push({
      indices,
      points,
      normal: [nx / len, ny / len, nz / len],
      x: (a[0] + b[0] + c[0]) / 3,
      y: (a[1] + b[1] + c[1]) / 3,
      ...extent(points),
    });
  }
  faceCache.set(mesh, faces);
  return faces;
}
export function body(item, bottom) {
  const { width: w, depth: d, height: h } = item,
    angle = (item.angle * Math.PI) / 180,
    c = Math.cos(angle),
    s = Math.sin(angle);
  const boxes = [];
  function box(x, y, z, width, depth, height) {
    const center = [
      item.x + c * x - s * y,
      item.y + s * x + c * y,
      bottom + z + height / 2,
    ];
    const half = [width / 2, depth / 2, height / 2],
      ex = Math.abs(c) * half[0] + Math.abs(s) * half[1],
      ey = Math.abs(s) * half[0] + Math.abs(c) * half[1];
    const r = [ex, ey, half[2]];
    boxes.push({
      center,
      half,
      c,
      s,
      min: center.map((v, i) => v - r[i]),
      max: center.map((v, i) => v + r[i]),
    });
  }
  switch (item.type) {
    case "desk":
      box(0, 0, 0.94 * h, w, d, 0.06 * h);
      box(0, 0, 0.8 * h, 0.84 * w, 0.79 * d, 0.14 * h);
      for (const i of [-1, 1])
        for (const j of [-1, 1])
          box(i * 0.415 * w, j * 0.39 * d, 0, 0.035, 0.035, 0.94 * h);
      break;
    case "chair":
      box(0, -0.05 * d, 0.5 * h, 0.98 * w, 0.84 * d, 0.054 * h);
      box(0, 0.414 * d, 0.738 * h, w, 0.11 * d, 0.262 * h);
      for (const i of [-1, 1]) {
        for (const j of [-1, 1])
          for (let k = 0; k < 3; k++) {
            const f = (k + 0.5) / 3,
              diam = Math.min(w * 0.078, 0.035);
            box(
              i * w * (0.44 - 0.08 * f),
              j * d * (0.4 - 0.07 * f),
              k * 0.17 * h,
              diam,
              diam,
              0.17 * h,
            );
          }
        for (let k = 0; k < 4; k++)
          box(
            i * 0.36 * w,
            d * (0.31 + (0.1 * (k + 0.5)) / 4),
            h * (0.47 + 0.12 * k),
            w * 0.06,
            w * 0.06,
            h * 0.12,
          );
      }
      break;
    case "person":
      for (const i of [-1, 1]) {
        box(i * w * 0.21, -d * 0.06, 0, w * 0.28, d * 0.7, h * 0.47);
        box(i * w * 0.45, 0, 0.47 * h, w * 0.21, d * 0.48, 0.28 * h);
      }
      box(0, 0, 0.43 * h, 0.75 * w, 0.77 * d, 0.37 * h);
      box(0, 0, 0.8 * h, 0.53 * w, 0.75 * d, 0.2 * h);
      break;
    case "lectern":
      box(0, 0, 0, 0.91 * w, 0.87 * d, 0.08 * h);
      box(0, 0, 0.08 * h, 0.94 * w, 0.92 * d, 0.85 * h);
      box(0, 0, 0.93 * h, w, d, 0.07 * h);
      break;
    default:
      box(0, 0, 0, w, d, h);
  }
  return { ...extent(boxes.flatMap((b) => [b.min, b.max])), boxes, item };
}
