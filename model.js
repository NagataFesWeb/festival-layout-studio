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
  locker: { width: 0.9, depth: 0.45, height: 1.8, pitch: 0 },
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
        child.type === item.type && isFurniture(item.type)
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
// A cross-section along the length of a cloth. Its excess length hangs down
// from each rim and any fabric beyond the floor lies flat.
export function clothProfile(cloth, base, z) {
  const half = cloth.depth / 2;
  if (!base)
    return [
      [-half, 0.008],
      [half, 0.008],
    ];
  const p = rotate(cloth.x - base.x, cloth.y - base.y, -base.angle);
  const dir = rotate(0, 1, cloth.angle - base.angle);
  let lo = -half,
    hi = half;
  for (const [i, extent] of [base.width / 2, base.depth / 2].entries()) {
    if (Math.abs(dir[i]) < 1e-8) continue;
    const a = (-extent - p[i]) / dir[i],
      b = (extent - p[i]) / dir[i];
    lo = Math.max(lo, Math.min(a, b));
    hi = Math.min(hi, Math.max(a, b));
  }
  lo = Math.min(0, lo);
  hi = Math.max(0, hi);
  const points = [];
  function drop(edge, sign, length) {
    const h = Math.max(0.008, z - length);
    return length <= 0.0001
      ? []
      : length > z
        ? [
            [edge, h],
            [edge + sign * (length - z), h],
          ]
        : [[edge, h]];
  }
  points.push(
    ...drop(lo, -1, half + lo).reverse(),
    [lo, z + 0.008],
    [hi, z + 0.008],
    ...drop(hi, 1, half - hi),
  );
  return points;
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
    const profile = clothProfile(
      item,
      graph.byId.get(item.on),
      graph.levels.get(item.id).z,
    );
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
