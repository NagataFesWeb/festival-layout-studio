export const KEY = "fesplan.project.v1";
export const types = ["desk", "chair", "person"];
export const names = { desk: "机", chair: "椅子", person: "人物" };
export const units = { desk: "台", chair: "脚", person: "人" };
export const defaults = {
  desk: { width: 0.7, depth: 0.5, height: 0.72, pitch: 0.72 },
  chair: { width: 0.42, depth: 0.46, height: 0.78, pitch: 0.1 },
  person: { width: 0.46, depth: 0.3, height: 1.65, pitch: 0 },
};
export const round = (value) => Math.round(value * 1000) / 1000;
export const stackHeight = (item) =>
  round(item.height + (item.count - 1) * item.pitch);
export const makeItem = (type, x, y, extras = {}) => ({
  id: crypto.randomUUID(),
  type,
  x,
  y,
  angle: 0,
  count: 1,
  anchors: 0,
  ...defaults[type],
  ...extras,
});
export function makeProject(sample = true) {
  const project = {
    format: "fesplan",
    version: 1,
    room: {
      name: sample ? "教室レイアウト" : "新しいレイアウト",
      kind: "classroom",
      width: 8,
      depth: 6,
    },
    zones: [],
    items: [],
    tape: { lengthCm: 30, rollM: 25, extraPercent: 10 },
    view: {
      mode: "3d",
      grid: true,
      dims: true,
      zones: true,
      snap: true,
      angle: 38,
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
    project.items.push(
      makeItem("chair", 7.23, 4.92, { count: 3, angle: 90, anchors: 2 }),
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
export function placementIssue(project, item) {
  const p = corners(item);
  if (!inside(p, { x: 0, y: 0, ...project.room })) return "会場の外";
  if (project.zones.some((z) => z.kind === "blocked" && intersects(p, z)))
    return "除外範囲と重複";
  const allowed = project.zones.filter((z) => z.kind === "allowed");
  if (allowed.length && !coveredByZones(p, allowed)) return "設置可能範囲の外";
  return "";
}
export function totals(project) {
  const t = { desk: 0, chair: 0, person: 0, anchors: 0 };
  for (const item of project.items) {
    t[item.type] += item.count;
    t.anchors += item.anchors;
  }
  t.tape = round(
    ((t.anchors * project.tape.lengthCm) / 100) *
      (1 + project.tape.extraPercent / 100),
  );
  t.rolls = Math.ceil(t.tape / project.tape.rollM);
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
    raw.version !== 1 ||
    !raw.room ||
    !raw.tape ||
    !raw.view ||
    !Array.isArray(raw.items) ||
    raw.items.length > 500 ||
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
  const items = raw.items.map((i) => ({
    id: id(i.id),
    type: choice(i.type, types),
    x: num(i.x, -1000, 1000),
    y: num(i.y, -1000, 1000),
    width: num(i.width, 0.05, 20),
    depth: num(i.depth, 0.05, 20),
    height: num(i.height, 0.05, 10),
    angle: num(i.angle, -360, 360),
    count: num(i.count, 1, i.type === "person" ? 1 : 30, true),
    pitch: num(i.pitch, 0, 10),
    anchors: num(i.anchors, 0, 500, true),
  }));
  const view = {
    mode: choice(v.mode, ["2d", "3d"]),
    angle: num(v.angle, -360, 360),
    zoom: num(v.zoom, 0.4, 5),
    panX: num(v.panX, -10, 10),
    panY: num(v.panY, -10, 10),
  };
  for (const k of ["grid", "dims", "zones", "snap"])
    view[k] = choice(v[k], [true, false]);
  return { format: "fesplan", version: 1, room, zones, items, tape, view };
}
