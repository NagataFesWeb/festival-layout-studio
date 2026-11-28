export const KEY = "fesplan.project.v3";
export const OLD_KEYS = ["fesplan.project.v2", "fesplan.project.v1"];
export const types = [
  "desk",
  "chair",
  "lectern",
  "locker",
  "curtain",
  "person",
];
export const names = {
  desk: "机",
  chair: "椅子",
  lectern: "教卓",
  locker: "ロッカー",
  curtain: "暗幕",
  person: "人物",
  box: "独自パーツ",
};
export const units = {
  desk: "台",
  chair: "脚",
  lectern: "台",
  locker: "台",
  curtain: "枚",
  person: "人",
  box: "個",
};
export const isFurniture = (type) => type === "desk" || type === "chair";
export const isSupport = (type) =>
  ["desk", "chair", "lectern", "locker", "box"].includes(type);
export const canPlaceOn = (unit, base) =>
  (isFurniture(unit.type) || unit.type === "box" || unit.type === "curtain") &&
  isSupport(base.type);
export const MAX_LEVELS = 30;
export const MAX_ITEMS = 500 * MAX_LEVELS;
export const INK_COLORS = ["#255fc2", "#b34c43", "#283a4e"];
export const MAX_INK_POINTS = 50000;
export const defaults = {
  desk: { width: 0.7, depth: 0.5, height: 0.72, pitch: 0.72 },
  chair: { width: 0.42, depth: 0.46, height: 0.78, pitch: 0.1 },
  person: { width: 0.46, depth: 0.3, height: 1.65, pitch: 0 },
  box: { width: 1, depth: 1, height: 1, pitch: 0 },
  lectern: { width: 1.2, depth: 0.6, height: 1, pitch: 0 },
  locker: { width: 0.3, depth: 0.45, height: 1.8, pitch: 0 },
  curtain: { width: 1.8, depth: 3, height: 0.008, pitch: 0 },
};
export const round = (value) => Math.round(value * 1000) / 1000;
export const normalizeAngle = (n) => round(((n % 360) + 360) % 360) % 360;
// Each placed object has a world pose and, when mounted, the ID of its support.
export function supportGraph(items) {
  const byId = new Map(items.map((i) => [i.id, i])),
    children = new Map(),
    levels = new Map(),
    roots = [];
  for (const item of items) {
    if (item.on === undefined) {
      roots.push(item);
      continue;
    }
    const parent = byId.get(item.on);
    if (!parent || !canPlaceOn(item, parent))
      throw new Error("載せ先が不正です");
    if (!children.has(parent.id)) children.set(parent.id, []);
    children.get(parent.id).push(item);
  }
  function visit(item, z, depth) {
    if (depth > MAX_LEVELS) throw new Error("段数の上限を超えました");
    levels.set(item.id, { z: round(z), depth });
    for (const child of children.get(item.id) ?? []) {
      const step =
        child.type === "chair" && item.type === "chair"
          ? item.pitch
          : item.height;
      visit(child, z + step, depth + 1);
    }
  }
  roots.forEach((i) => visit(i, 0, 1));
  if (levels.size !== items.length) throw new Error("載せ先が循環しています");
  return { byId, children, levels, roots };
}
export function assembly(graph, root) {
  const poses = [];
  function walk(i) {
    poses.push({ item: i, x: i.x, y: i.y, angle: i.angle });
    for (const child of graph.children.get(i.id) ?? []) walk(child);
  }
  walk(root);
  return poses;
}
export function stackRoot(graph, id) {
  let item = graph.byId.get(id);
  while (item?.on) item = graph.byId.get(item.on);
  return item;
}
export function stacksAt(graph, id) {
  const item = graph.byId.get(id);
  if (!item) return [];
  const parts =
    item.type === "curtain" && item.on
      ? [item.id, ...clothSurface(item, graph).contacts]
      : [id];
  return [...new Set(parts.map((id) => stackRoot(graph, id).id))];
}
export function stackMotion(graph, poses, pickedId) {
  const moving = new Set(poses.map((p) => p.item.id)),
    retained = [];
  const parts = poses.filter(({ item }) => {
    if (item.type !== "curtain" || item.id === pickedId || !item.on)
      return true;
    const other = clothSurface(item, graph).contacts.find(
      (id) => !moving.has(id) && graph.levels.get(id).depth < MAX_LEVELS,
    );
    if (!other) return true;
    retained.push({ cloth: item, on: other });
    return false;
  });
  return { poses: parts, retained };
}
export function keepSharedCloths(motion) {
  for (const { cloth, on } of motion.retained) cloth.on = on;
}
export function stackSelection(graph, roots) {
  const poses = [...roots].flatMap((id) => {
    const root = graph.byId.get(id);
    return root && !root.on ? assembly(graph, root) : [];
  });
  return stackMotion(graph, poses);
}
export function selectedStacks(graph, roots) {
  return stackSelection(graph, roots).poses;
}
export function copyStacks(poses, dx, dy) {
  if (!poses.length) return [];
  const ids = new Map(poses.map(({ item }) => [item.id, crypto.randomUUID()]));
  const copies = poses.map((p) => {
    const item = { ...p.item, id: ids.get(p.item.id) };
    if (ids.has(item.on)) item.on = ids.get(item.on);
    else delete item.on;
    return { ...p, item };
  });
  setPose(copies, poses[0].x + dx, poses[0].y + dy, poses[0].angle);
  return copies.map((p) => p.item);
}
export function setPose(poses, x, y, angle) {
  const origin = poses[0],
    a = ((angle - origin.angle) * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a);
  const offsets = poses.map((p) => [
    (p.x - origin.x) * c - (p.y - origin.y) * s,
    (p.x - origin.x) * s + (p.y - origin.y) * c,
  ]);
  const xs = offsets.map((p) => p[0]),
    ys = offsets.map((p) => p[1]);
  x = Math.max(-1000 - Math.min(...xs), Math.min(1000 - Math.max(...xs), x));
  y = Math.max(-1000 - Math.min(...ys), Math.min(1000 - Math.max(...ys), y));
  poses.forEach((p, n) => {
    p.item.x = round(x + offsets[n][0]);
    p.item.y = round(y + offsets[n][1]);
    p.item.angle =
      n === 0 ? angle : normalizeAngle(p.angle + angle - origin.angle);
  });
}
function rotate(x, y, degrees) {
  const a = (degrees * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a);
  return [x * c - y * s, x * s + y * c];
}
export function supportPoint(base, x, y) {
  const [u, v] = rotate(x - base.x, y - base.y, -base.angle);
  const clamp = (n, half) => Math.max(-half, Math.min(half, n));
  const [dx, dy] = rotate(
    clamp(u, base.width / 2),
    clamp(v, base.depth / 2),
    base.angle,
  );
  return {
    x: round(base.x + dx),
    y: round(base.y + dy),
    inside:
      Math.abs(u) <= base.width / 2 + 0.001 &&
      Math.abs(v) <= base.depth / 2 + 0.001,
  };
}
// Fit both rotated footprints in the support's local frame. The remaining
// travel along a long tabletop is independent of the transverse correction.
export function seatOn(base, unit, x, y, angle = unit.angle, magnet = true) {
  const quarter = Math.round((angle - base.angle) / 90) * 90 + base.angle;
  if (magnet && Math.abs(angle - quarter) <= 5) angle = normalizeAngle(quarter);
  const [c, s] = rotate(1, 0, angle - base.angle).map(Math.abs);
  const [u, v] = rotate(x - base.x, y - base.y, -base.angle);
  function fit(n, span, size) {
    const room = Math.max(0, (span - size) / 2);
    const pos = Math.max(-room, Math.min(room, n));
    if (magnet) {
      const nearest = [-room, 0, room].reduce((a, b) =>
        Math.abs(pos - a) <= Math.abs(pos - b) ? a : b,
      );
      if (Math.abs(pos - nearest) <= 0.035) return nearest;
    }
    return pos;
  }
  const [dx, dy] = rotate(
    fit(u, base.width, c * unit.width + s * unit.depth),
    fit(v, base.depth, s * unit.width + c * unit.depth),
    base.angle,
  );
  return { x: round(base.x + dx), y: round(base.y + dy), angle };
}

// Clip each tabletop to the full fabric width before projecting it onto the
// length axis. A corner can support the sheet even when its centre line misses.
function clothInterval(cloth, item) {
  let poly = corners(item).map(([x, y]) =>
    rotate(x - cloth.x, y - cloth.y, -cloth.angle),
  );
  for (const sign of [-1, 1]) {
    const out = [],
      limit = cloth.width / 2;
    for (let i = 0; i < poly.length; i++) {
      const a = poly.at(i - 1),
        b = poly[i];
      const da = sign * a[0] - limit,
        db = sign * b[0] - limit;
      if (da < 0 !== db < 0) {
        const t = da / (da - db);
        out.push([sign * limit, a[1] + (b[1] - a[1]) * t]);
      }
      if (db < 0) out.push(b);
    }
    poly = out;
  }
  if (!poly.length) return null;
  const ys = poly.map((p) => p[1]),
    half = cloth.depth / 2;
  const lo = Math.max(-half, Math.min(...ys)),
    hi = Math.min(half, Math.max(...ys));
  return hi - lo > 1e-6 ? [lo, hi] : null;
}

const CLOTH_SKIN = 0.008;
function upperRims(spans) {
  if (!spans.length) return [];
  // Sweep the tabletop edges. The highest active surface owns each interval.
  const sorted = [...spans].sort((a, b) => a.lo - b.lo);
  const edges = [...new Set(spans.flatMap((s) => [s.lo, s.hi]))].sort(
    (a, b) => a - b,
  );
  const heap = [],
    bands = [];
  let next = 0;
  function push(s) {
    let i = heap.length;
    while (i > 0 && heap[(i - 1) >> 1].top < s.top) {
      heap[i] = heap[(i - 1) >> 1];
      i = (i - 1) >> 1;
    }
    heap[i] = s;
  }
  function pop() {
    const last = heap.pop();
    if (!heap.length) return;
    let i = 0;
    while (i * 2 + 1 < heap.length) {
      let k = i * 2 + 1;
      if (k + 1 < heap.length && heap[k + 1].top > heap[k].top) k++;
      if (heap[k].top <= last.top) break;
      heap[i] = heap[k];
      i = k;
    }
    heap[i] = last;
  }
  for (let i = 0; i < edges.length - 1; i++) {
    const lo = edges[i],
      hi = edges[i + 1];
    while (next < sorted.length && sorted[next].lo <= lo) push(sorted[next++]);
    while (heap.length && heap[0].hi <= lo) pop();
    if (!heap.length || hi - lo < 1e-9) continue;
    const z = heap[0].top + CLOTH_SKIN,
      prev = bands.at(-1);
    if (prev && prev.hi === lo && prev.z === z) prev.hi = hi;
    else bands.push({ lo, hi, z });
  }
  // Span a gap or low furniture between taller tops on opposite sides.
  let peak = 0;
  for (const b of bands) {
    peak = Math.max(peak, b.z);
    b.left = peak;
  }
  peak = 0;
  const exposed = [...bands]
    .reverse()
    .filter((b) => {
      peak = Math.max(peak, b.z);
      return b.z >= Math.min(b.left, peak) - 1e-8;
    })
    .reverse();
  const rim = [];
  for (const [i, b] of exposed.entries()) {
    const previous = exposed[i - 1],
      following = exposed[i + 1];
    const transition = (neighbour, edgeGap) =>
      neighbour && edgeGap < 0.002
        ? Math.min((b.hi - b.lo) / 3, 0.12, Math.max(0, neighbour.z - b.z))
        : 0;
    const lo =
      b.lo + transition(previous, previous ? b.lo - previous.hi : Infinity);
    const hi =
      b.hi - transition(following, following ? following.lo - b.hi : Infinity);
    if (!rim.length || lo > rim.at(-1)[0] + 1e-9) rim.push([lo, b.z]);
    rim.push([hi, b.z]);
  }
  return rim;
}
export function rimHeight(hull, position) {
  if (!hull?.length) return Infinity;
  if (position <= hull[0][0]) return hull[0][1];
  if (position >= hull.at(-1)[0]) return hull.at(-1)[1];
  let left = 0,
    right = hull.length - 1;
  while (right - left > 1) {
    const at = (left + right) >> 1;
    if (hull[at][0] <= position) left = at;
    else right = at;
  }
  const a = hull[left],
    b = hull[right];
  return a[1] + ((b[1] - a[1]) * (position - a[0])) / (b[0] - a[0]);
}
function drapeSection(cloth, spans) {
  const half = cloth.depth / 2,
    skin = CLOTH_SKIN;
  if (!spans.length)
    return [
      [-half, skin],
      [half, skin],
    ];
  const hull = upperRims(spans);
  const midY = Math.max(hull[0][0], Math.min(hull.at(-1)[0], 0));
  const right = hull.findIndex((p) => p[0] >= midY),
    b = hull[right],
    a = hull[right - 1] ?? b;
  const mid = [
    midY,
    a[1] + ((b[1] - a[1]) * (midY - a[0])) / (b[0] - a[0] || 1),
  ];
  function side(vertices, sign, budget) {
    const pts = [],
      edge = vertices.at(-1) ?? mid;
    let prev = mid;
    for (const p of [
      ...vertices,
      [edge[0], skin],
      [edge[0] + sign * budget, skin],
    ]) {
      const distance = Math.hypot(p[0] - prev[0], p[1] - prev[1]);
      if (distance < 1e-9) continue;
      if (distance >= budget) {
        pts.push([
          prev[0] + ((p[0] - prev[0]) * budget) / distance,
          prev[1] + ((p[1] - prev[1]) * budget) / distance,
        ]);
        break;
      }
      pts.push(p);
      prev = p;
      budget -= distance;
    }
    return pts;
  }
  return [
    ...side(
      hull.filter((p) => p[0] < midY).reverse(),
      -1,
      half + midY,
    ).reverse(),
    mid,
    ...side(
      hull.filter((p) => p[0] > midY),
      1,
      half - midY,
    ),
  ];
}
export function clothProfile(cloth, base, z) {
  const span = base && clothInterval(cloth, base);
  return drapeSection(
    cloth,
    span ? [{ lo: span[0], hi: span[1], top: z }] : [],
  );
}
export function clothSurface(cloth, graph) {
  graph.cloths ??= new Map();
  if (graph.cloths.has(cloth.id)) return graph.cloths.get(cloth.id);
  const spans = [];
  const reach = Math.hypot(cloth.width, cloth.depth) / 2;
  if (cloth.on)
    for (const part of graph.byId.values()) {
      if (!isSupport(part.type)) continue;
      if (
        Math.hypot(part.x - cloth.x, part.y - cloth.y) >=
        reach + Math.hypot(part.width, part.depth) / 2
      )
        continue;
      const span = clothInterval(cloth, part);
      if (span)
        spans.push({
          id: part.id,
          lo: span[0],
          hi: span[1],
          top: graph.levels.get(part.id).z + part.height,
        });
    }
  const profile = drapeSection(cloth, spans);
  const beneath = spans.filter(
    (s) => s.lo < profile.at(-1)[0] && s.hi > profile[0][0],
  );
  // A second upper envelope across the width lets the lower table meet
  // the fabric when neighbours have the same lengthwise projection.
  const footprint = clothFootprint(cloth, profile);
  const across = {
    ...footprint,
    width: footprint.depth,
    depth: footprint.width,
    angle: cloth.angle - 90,
  };
  const crossSpans = beneath.flatMap((s) => {
    const span = clothInterval(across, graph.byId.get(s.id));
    return span ? [{ ...s, lo: span[0], hi: span[1] }] : [];
  });
  const cross = upperRims(crossSpans);
  const sideContact = new Set(
    crossSpans
      .filter(
        (s) =>
          Math.min(rimHeight(cross, s.lo), rimHeight(cross, s.hi)) <=
          s.top + CLOTH_SKIN + 1e-6,
      )
      .map((s) => s.id),
  );
  const contacts = beneath.filter(
    (s) =>
      sideContact.has(s.id) ||
      profile.some((b, i) => {
        if (!i) return false;
        const a = profile[i - 1],
          lo = Math.max(a[0], s.lo),
          hi = Math.min(b[0], s.hi);
        if (hi - lo < 1e-7) return false;
        const at = (y) => a[1] + ((b[1] - a[1]) * (y - a[0])) / (b[0] - a[0]);
        return (
          Math.min(at(lo), at(hi)) <= s.top + 0.009 &&
          Math.max(at(lo), at(hi)) >= s.top + 0.007
        );
      }),
  );
  const result = {
    profile,
    cross,
    beneath: beneath.map((s) => s.id),
    contacts: contacts.map((s) => s.id),
  };
  graph.cloths.set(cloth.id, result);
  return result;
}

// Orient the length along the selected supports and size a single sheet so
// both outer ends can hang to the floor. All dimensions stay editable.
export function curtainAcross(graph, roots) {
  const tops = [];
  for (const id of roots) {
    const root = graph.byId.get(id);
    if (!root || !isSupport(root.type)) continue;
    const units = assembly(graph, root)
      .map((p) => p.item)
      .filter((i) => isSupport(i.type));
    const height = (i) => graph.levels.get(i.id).z + i.height;
    const top = Math.max(...units.map(height));
    tops.push(...units.filter((i) => height(i) >= top - 0.001));
  }
  const anchors = tops.filter((i) => graph.levels.get(i.id).depth < MAX_LEVELS);
  if (!anchors.length) return null;
  const mean = (key) => tops.reduce((v, i) => v + i[key], 0) / tops.length,
    mx = mean("x"),
    my = mean("y");
  let xx = 0,
    xy = 0,
    yy = 0;
  for (const i of tops) {
    const x = i.x - mx,
      y = i.y - my;
    xx += x * x;
    xy += x * y;
    yy += y * y;
  }
  const angle =
    xx + yy < 1e-8
      ? tops[0].angle
      : normalizeAngle((Math.atan2(2 * xy, xx - yy) * 90) / Math.PI - 90);
  const pts = tops
    .flatMap(corners)
    .map(([x, y]) => rotate(x - mx, y - my, -angle));
  const xs = pts.map((p) => p[0]),
    ys = pts.map((p) => p[1]);
  const loX = Math.min(...xs),
    hiX = Math.max(...xs),
    loY = Math.min(...ys),
    hiY = Math.max(...ys);
  const [dx, dy] = rotate((loX + hiX) / 2, (loY + hiY) / 2, angle);
  const x = round(mx + dx),
    y = round(my + dy);
  const base = anchors.reduce((a, b) =>
    Math.hypot(a.x - x, a.y - y) <= Math.hypot(b.x - x, b.y - y) ? a : b,
  );
  const width = Math.max(0.05, Math.ceil((hiX - loX - 1e-8) * 100) / 100);
  const top = Math.max(...tops.map((i) => graph.levels.get(i.id).z + i.height));
  const depth = Math.min(
    20,
    Math.ceil((hiY - loY + 2 * top + 0.02) * 100) / 100,
  );
  if (width > 20 || hiY - loY > 20.000001) return null;
  return makeItem("curtain", x, y, { on: base.id, width, depth, angle });
}
export function clothFootprint(item, profile) {
  const start = profile[0][0],
    end = profile.at(-1)[0],
    [dx, dy] = rotate(0, (start + end) / 2, item.angle);
  return {
    ...item,
    x: item.x + dx,
    y: item.y + dy,
    depth: Math.max(0.008, end - start),
  };
}
export const makeItem = (type, x, y, extras = {}) => ({
  id: crypto.randomUUID(),
  type,
  x,
  y,
  angle: 0,
  anchors: 0,
  ...defaults[type],
  ...extras,
});
export function makeProject(sample = true) {
  const project = {
    format: "fesplan",
    version: 3,
    room: {
      name: sample ? "教室レイアウト" : "新しいレイアウト",
      kind: "classroom",
      width: 8,
      depth: 6,
    },
    zones: [],
    items: [],
    parts: [],
    memos: [],
    tape: { deskM: 1, chairM: 0.3, lengthCm: 30, rollM: 25, extraPercent: 10 },
    view: {
      mode: "3d",
      grid: true,
      dims: true,
      zones: true,
      snap: true,
      angle: 38,
      elevation: 31,
      zoom: 1,
      panX: 0,
      panY: 0,
    },
  };
  if (sample) {
    for (const y of [1.7, 3.12, 4.54]) {
      for (const x of [1.8, 2.56, 4.55, 5.31]) {
        project.items.push(
          makeItem("desk", x, y),
          makeItem("chair", x, y + 0.5),
        );
      }
    }
    let spare = makeItem("chair", 7.23, 4.92, { angle: 90 });
    project.items.push(spare);
    for (let n = 0; n < 2; n++) {
      spare = makeItem("chair", spare.x, spare.y, { angle: 90, on: spare.id });
      project.items.push(spare);
    }
    project.items.push(
      makeItem("person", 6.04, 1.08, { angle: 160 }),
      makeItem("person", 6.62, 3.62, { angle: -72, height: 1.56 }),
    );
  }
  return project;
}
export function corners(item) {
  const a = (item.angle * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a);
  return [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([i, j]) => {
    const x = (i * item.width) / 2,
      y = (j * item.depth) / 2;
    return [item.x + c * x - s * y, item.y + s * x + c * y];
  });
}
function inside(points, z) {
  const eps = 0.00001;
  return points.every(
    ([x, y]) =>
      x >= z.x - eps &&
      x <= z.x + z.width + eps &&
      y >= z.y - eps &&
      y <= z.y + z.depth + eps,
  );
}
function intersects(points, z) {
  const other = [
    [z.x, z.y],
    [z.x + z.width, z.y],
    [z.x + z.width, z.y + z.depth],
    [z.x, z.y + z.depth],
  ];
  const axes = [
    [1, 0],
    [0, 1],
    ...[0, 1].map((i) => [
      points[i + 1][1] - points[i][1],
      points[i][0] - points[i + 1][0],
    ]),
  ];
  return axes.every(([a, b]) => {
    const p = points.map(([x, y]) => a * x + b * y),
      q = other.map(([x, y]) => a * x + b * y);
    return (
      Math.min(...p) < Math.max(...q) - 1e-7 &&
      Math.min(...q) < Math.max(...p) - 1e-7
    );
  });
}
// Sweep the vertical edges so furniture can straddle two adjacent permitted zones.
function coveredByZones(points, zones) {
  if (zones.some((z) => inside(points, z))) return true;
  if (zones.length < 2) return false;
  const xs = points.map((p) => p[0]),
    ys = points.map((p) => p[1]);
  const left = Math.min(...xs),
    right = Math.max(...xs),
    top = Math.min(...ys),
    bottom = Math.max(...ys);
  const cuts = [
    ...new Set([
      left,
      right,
      ...zones
        .flatMap((z) => [z.x, z.x + z.width])
        .filter((x) => x > left && x < right),
    ]),
  ].sort((a, b) => a - b);
  for (let i = 1; i < cuts.length; i++) {
    const x = cuts[i - 1],
      width = cuts[i] - x,
      mid = x + width / 2;
    const spans = zones
      .filter((z) => mid >= z.x && mid <= z.x + z.width)
      .sort((a, b) => a.y - b.y);
    let y = top;
    const gap = (until) =>
      until > y + 1e-7 && intersects(points, { x, y, width, depth: until - y });
    for (const z of spans) {
      if (gap(Math.min(bottom, z.y))) return false;
      y = Math.max(y, z.y + z.depth);
      if (y >= bottom) break;
    }
    if (gap(bottom)) return false;
  }
  return true;
}
export function placementIssue(project, item, graph) {
  if (item.type === "curtain" && item.on) {
    graph ??= supportGraph(project.items);
    const { profile } = clothSurface(item, graph);
    item = clothFootprint(item, profile);
  }
  const p = corners(item);
  if (!inside(p, { x: 0, y: 0, ...project.room })) return "会場の外";
  if (project.zones.some((z) => z.kind === "blocked" && intersects(p, z)))
    return "除外範囲と重複";
  const allowed = project.zones.filter((z) => z.kind === "allowed");
  if (allowed.length && !coveredByZones(p, allowed)) return "設置可能範囲の外";
  return "";
}
export function totals(project) {
  const t = {
    desk: 0,
    chair: 0,
    person: 0,
    lectern: 0,
    locker: 0,
    curtain: 0,
    box: 0,
    anchors: 0,
    deskSteps: 0,
    chairSteps: 0,
  };
  for (const item of project.items) {
    t[item.type]++;
    t.anchors += item.anchors;
    if (item.on !== undefined && isFurniture(item.type))
      t[item.type + "Steps"]++;
  }
  const length =
    (t.deskSteps * project.tape.deskM +
      t.chairSteps * project.tape.chairM +
      (t.anchors * project.tape.lengthCm) / 100) *
    (1 + project.tape.extraPercent / 100);
  t.tape = round(length);
  t.rolls = Math.ceil(Number((length / project.tape.rollM).toFixed(10)));
  return t;
}
export function validateProject(raw) {
  const fail = () => {
    throw new Error("ファイルの形式・寸法・件数を確認してください。");
  };
  const num = (v, min, max, int = false) => {
    if (
      !Number.isFinite(v) ||
      v < min ||
      v > max ||
      (int && !Number.isInteger(v))
    )
      fail();
    return v;
  };
  const choice = (v, values) => {
    if (!values.includes(v)) fail();
    return v;
  };
  const str = (v, max) => {
    if (typeof v !== "string" || !v.trim() || v.length > max) fail();
    return v;
  };
  if (
    !raw ||
    raw.format !== "fesplan" ||
    ![1, 2, 3].includes(raw.version) ||
    !raw.room ||
    !raw.tape ||
    !raw.view ||
    !Array.isArray(raw.items) ||
    raw.items.length > (raw.version === 3 ? MAX_ITEMS : 500) ||
    !Array.isArray(raw.zones) ||
    raw.zones.length > 50
  )
    fail();
  const r = raw.room,
    t = raw.tape,
    v = raw.view;
  const room = {
    name: str(r.name, 80),
    kind: choice(r.kind, ["classroom", "outdoor"]),
    width: num(r.width, 1, 200),
    depth: num(r.depth, 1, 200),
  };
  const tape = {
    deskM: raw.version === 1 ? 0 : num(t.deskM, 0, 100),
    chairM: raw.version === 1 ? 0 : num(t.chairM, 0, 100),
    lengthCm: num(t.lengthCm, 0, 1000),
    rollM: num(t.rollM, 0.1, 1000),
    extraPercent: num(t.extraPercent, 0, 100),
  };
  const ids = new Set();
  function id(v) {
    str(v, 80);
    if (ids.has(v)) fail();
    ids.add(v);
    return v;
  }
  const zones = raw.zones.map((z) => ({
    id: id(z.id),
    kind: choice(z.kind, ["allowed", "blocked"]),
    x: num(z.x, 0, 200),
    y: num(z.y, 0, 200),
    width: num(z.width, 0.01, 200),
    depth: num(z.depth, 0.01, 200),
  }));
  if (
    zones.some(
      (z) =>
        z.x + z.width > room.width + 1e-6 || z.y + z.depth > room.depth + 1e-6,
    )
  )
    fail();
  const legacy = raw.version === 1;
  const partsRaw = legacy ? [] : raw.parts,
    memosRaw = legacy ? [] : raw.memos;
  if (
    !Array.isArray(partsRaw) ||
    partsRaw.length > 100 ||
    !Array.isArray(memosRaw) ||
    memosRaw.length > 2000
  )
    fail();
  const dims = (i) => ({
    width: num(i.width, 0.05, 20),
    depth: num(i.depth, 0.05, 20),
    height: num(i.height, 0.05, 10),
  });
  const parts = partsRaw.map((p) => ({
    id: id(p.id),
    name: str(p.name, 60),
    ...dims(p),
  }));
  const old = raw.version < 3;
  const items = [];
  const rootIds = raw.items.map((i) => id(i.id));
  raw.items.forEach((i, index) => {
    const type = choice(
      i.type,
      old
        ? legacy
          ? ["desk", "chair", "person"]
          : ["desk", "chair", "person", "box"]
        : [...types, "box"],
    );
    const item = {
      id: rootIds[index],
      type,
      x: num(i.x, -1000, 1000),
      y: num(i.y, -1000, 1000),
      width: num(i.width, 0.05, 20),
      depth: num(i.depth, 0.05, 20),
      height: num(i.height, type === "curtain" ? 0.001 : 0.05, 10),
      angle: num(i.angle, -360, 360),
      pitch: num(i.pitch, 0, 10),
      anchors: num(i.anchors, 0, 500, true),
    };
    if (type === "box") {
      if (!parts.some((p) => p.id === i.partId)) fail();
      item.partId = i.partId;
    }
    items.push(item);
    if (!old) {
      if (i.on !== undefined) item.on = str(i.on, 80);
      return;
    }
    const count = num(i.count, 1, isFurniture(type) ? MAX_LEVELS : 1, true);
    if (
      i.layers !== undefined &&
      (legacy ||
        !Array.isArray(i.layers) ||
        !i.layers.length ||
        i.layers.length !== count - 1)
    )
      fail();
    let parent = item;
    for (let n = 1; n < count; n++) {
      const l = i.layers?.[n - 1],
        extra = l
          ? {
              ...dims(l),
              pitch: num(l.pitch, 0, 10),
              angle: normalizeAngle(item.angle + num(l.angle, 0, 360)),
              anchors: num(l.anchors, 0, 500, true),
            }
          : { ...dims(item), pitch: item.pitch, angle: item.angle, anchors: 0 };
      const child = makeItem(
        l ? choice(l.type, ["desk", "chair"]) : type,
        item.x,
        item.y,
        { ...extra, on: parent.id },
      );
      id(child.id);
      items.push(child);
      parent = child;
    }
  });
  supportGraph(items);
  let pointCount = 0;
  const memos = memosRaw.map((s) => {
    if (
      !Array.isArray(s.points) ||
      s.points.length < 1 ||
      (pointCount += s.points.length) > MAX_INK_POINTS
    )
      fail();
    return {
      color: choice(s.color, INK_COLORS),
      width: num(s.width, 0.001, 1),
      points: s.points.map((p) => {
        if (!Array.isArray(p) || p.length !== 2) fail();
        return p.map((n) => num(n, -1000, 1000));
      }),
    };
  });
  const view = {
    mode: choice(v.mode, ["2d", "3d"]),
    angle: num(v.angle, -360, 360),
    elevation: legacy ? 31 : num(v.elevation, 15, 75),
    zoom: num(v.zoom, 0.4, 5),
    panX: num(v.panX, -10, 10),
    panY: num(v.panY, -10, 10),
  };
  for (const k of ["grid", "dims", "zones", "snap"])
    view[k] = choice(v[k], [true, false]);
  return {
    format: "fesplan",
    version: 3,
    room,
    zones,
    items,
    parts,
    memos,
    tape,
    view,
  };
}
