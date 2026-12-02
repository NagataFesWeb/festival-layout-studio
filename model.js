import {
  body, clothFaces, extent, faceThroughBox, nearby, wrapOnBox,
} from "./shape.js?v=13";

export const KEY = "fesplan.project.v3";
export const OLD_KEYS = ["fesplan.project.v2", "fesplan.project.v1"];
export const types = [
  "desk",
  "chair",
  "lectern",
  "locker",
  "curtain",
  "sheet",
  "fog",
  "light",
  "person",
];
export const names = {
  desk: "机",
  chair: "椅子",
  lectern: "教卓",
  locker: "ロッカー",
  curtain: "暗幕",
  sheet: "テープ留めシート",
  fog: "フォグマシーン",
  light: "ライト",
  person: "人物",
  box: "独自パーツ",
};
export const units = {
  desk: "台",
  chair: "脚",
  lectern: "台",
  locker: "台",
  curtain: "枚",
  sheet: "枚",
  fog: "台",
  light: "台",
  person: "人",
  box: "個",
};
export const isFurniture = (type) => type === "desk" || type === "chair";
export const isSupport = (type) =>
  ["desk", "chair", "lectern", "locker", "box"].includes(type);
export const isEffect = (type) => type === "fog" || type === "light";
export const canTapeTo = (type) => ["desk", "lectern", "locker", "box"].includes(type);
export const canPlaceOn = (unit, base) =>
  unit.type === "sheet"
    ? canTapeTo(base.type)
    : (isFurniture(unit.type) || unit.type === "box" || unit.type === "curtain" ||
        isEffect(unit.type)) && isSupport(base.type);
export const MAX_LEVELS = 30;
export const CLASSROOM_WALL_HEIGHT = 1.95;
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
  sheet: { width: 1.8, depth: 3, height: 0.008, pitch: 0 },
  fog: { width: 0.26, depth: 0.35, height: 0.18, pitch: 0, active: true, strength: 70, reach: 3 },
  light: { width: 0.23, depth: 0.23, height: 0.28, pitch: 0, active: true, strength: 85, reach: 5, color: "#70c7ff" },
};
export const partColors = { box: "#c0b6db", sheet: "#72869b" };
export const round = (value) => Math.round(value * 1000) / 1000;
export function effectNozzle(item, graph) {
  const [dx, dy] = rotate(0, 1, item.angle);
  return {
    x: item.x + dx * item.depth / 2,
    y: item.y + dy * item.depth / 2,
    z: graph.levels.get(item.id).z + item.height * (item.type === "light" ? 0.76 : 0.48),
    dx,
    dy,
  };
}
export const normalizeAngle = (n) => round(((n % 360) + 360) % 360) % 360;
// Each placed object has a world pose and, when mounted, the ID of its support.
export function supportGraph(items, room) {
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
  const curtainTops = new Set(
    items
      .filter(
        (i) =>
          isSupport(i.type) &&
          !(children.get(i.id) ?? []).some((child) => isSupport(child.type)),
      )
      .map((i) => i.id),
  );
  return { byId, children, levels, roots, curtainTops, room };
}
export function repairCurtainAnchors(graph) {
  for (const cloth of graph.byId.values()) {
    if (
      cloth.type !== "curtain" ||
      !cloth.on ||
      graph.curtainTops.has(cloth.on)
    )
      continue;
    const corner = cloth.bendAngle ? curtainCorner(cloth) : null;
    const candidates = curtainSupports(cloth, graph)
      .filter(
        (i) =>
          graph.levels.get(i.id).depth < MAX_LEVELS &&
          supportSpan(cloth, corner ? corner.unfold(i) : i, 0, i.id),
      )
      .sort(
        (a, b) =>
          graph.levels.get(b.id).z +
            b.height -
            (graph.levels.get(a.id).z + a.height) ||
          Math.hypot(a.x - cloth.x, a.y - cloth.y) -
            Math.hypot(b.x - cloth.x, b.y - cloth.y),
      );
    if (candidates.length) cloth.on = candidates[0].id;
    else delete cloth.on;
  }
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
function curtainSupports(cloth, graph) {
  const anchor = graph.byId.get(cloth.on);
  if (!anchor) return [];
  if (!cloth.supportRows?.length && graph.curtainTops.has(anchor.id))
    return [anchor];
  const roots = new Set(cloth.supportRows?.map((id) => stackRoot(graph, id)?.id));
  const descendants = new Set(assembly(graph, anchor).map(({ item }) => item.id));
  return [...graph.curtainTops]
    .filter((id) => descendants.has(id) || roots.has(stackRoot(graph, id).id))
    .map((id) => graph.byId.get(id));
}
export function rotationRoot(graph, item) {
  while (item?.type === "desk" && graph.byId.get(item.on)?.type === "desk")
    item = graph.byId.get(item.on);
  return item;
}
export function stacksAt(graph, id) {
  const item = graph.byId.get(id);
  if (!item || item.hooks) return [];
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
    return root && !root.on && !root.hooks ? assembly(graph, root) : [];
  });
  return stackMotion(graph, poses);
}
export function selectedStacks(graph, roots) {
  return stackSelection(graph, roots).poses;
}
export function remapCurtainRows(item, ids) {
  if (!item.supportRows) return;
  const rows = item.supportRows
    .filter((id) => ids.has(id))
    .map((id) => ids.get(id));
  if (rows.length) item.supportRows = rows;
  else delete item.supportRows;
}
export function copyStacks(poses, dx, dy) {
  if (!poses.length) return [];
  const ids = new Map(poses.map(({ item }) => [item.id, crypto.randomUUID()]));
  const copies = poses.map((p) => {
    const item = { ...p.item, id: ids.get(p.item.id) };
    remapCurtainRows(item, ids);
    if (item.pins) {
      const pins = item.pins.map((pin) =>
        pin && ids.has(pin.base) ? { ...pin, base: ids.get(pin.base) } : null,
      );
      if (pins.some(Boolean)) item.pins = pins;
      else delete item.pins;
    }
    delete item.wall;
    delete item.hooks;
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
function clothPolygon(cloth, item) {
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
  return poly;
}
function supportSpan(cloth, item, top, id) {
  const poly = clothPolygon(cloth, item);
  if (!poly.length) return null;
  const ys = poly.map((p) => p[1]),
    half = cloth.depth / 2;
  const lo = Math.max(-half, Math.min(...ys)),
    hi = Math.min(half, Math.max(...ys));
  return hi - lo > 1e-6 ? { lo, hi, poly, top, id } : null;
}

function upperRims(spans, sag = 0) {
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
    const z = heap[0].top,
      prev = bands.at(-1);
    if (prev && prev.hi === lo && prev.z === z) prev.hi = hi;
    else bands.push({ lo, hi, z });
  }
  if (!bands.length) return [];
  const rim = [];
  for (const [i, b] of bands.entries()) {
    const previous = bands[i - 1],
      following = bands[i + 1];
    const transition = (neighbour, edgeGap) =>
      neighbour && edgeGap < 0.002
        ? Math.min((b.hi - b.lo) / 3, 0.12, Math.max(0, neighbour.z - b.z))
        : 0;
    const lo =
      b.lo + transition(previous, previous ? b.lo - previous.hi : Infinity);
    const hi =
      b.hi - transition(following, following ? following.lo - b.hi : Infinity);
    if (sag && previous) {
      const [end, height] = rim.at(-1);
      const gap = lo - end;
      if (b.lo - previous.hi > 0.02) {
        const drop = sag * Math.min(gap * 0.12, 0.12, height, b.z);
        for (const t of [0.25, 0.5, 0.75])
          rim.push([
            end + gap * t,
            height + (b.z - height) * t - 4 * t * (1 - t) * drop,
          ]);
      }
    }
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
function splitRims(rim) {
  const y = Math.max(rim[0][0], Math.min(rim.at(-1)[0], 0));
  return {
    mid: [y, rimHeight(rim, y)],
    sides: [
      rim.filter((p) => p[0] < y).reverse(),
      rim.filter((p) => p[0] > y),
    ],
  };
}
function rimLengths({ mid, sides }) {
  return sides.map((side) =>
    side.reduce((length, [y, z], i) => {
      const [y0, z0] = side[i - 1] ?? mid;
      return length + Math.hypot(y - y0, z - z0);
    }, 0),
  );
}
function drapeSection(cloth, spans) {
  const half = cloth.depth / 2;
  if (!spans.length)
    return [
      [-half, 0],
      [half, 0],
    ];
  const taut = splitRims(upperRims(spans));
  const budgets = [half + taut.mid[0], half - taut.mid[0]];
  let guide = taut;
  if (spans.length > 1) {
    const loose = splitRims(upperRims(spans, 1));
    const shortest = rimLengths(taut);
    // Scaling the sag adds at most this fraction of the full extra length.
    // Each half still has enough fabric to reach its original supports.
    const sag = Math.min(
      ...rimLengths(loose).map((length, i) => {
        const extra = length - shortest[i];
        return extra > 1e-9 ? (budgets[i] - shortest[i]) / extra : 1;
      }),
    );
    if (sag >= 1) guide = loose;
    else if (sag > 1e-7) guide = splitRims(upperRims(spans, sag));
  }
  const { mid, sides } = guide;
  function side(vertices, sign, budget) {
    const pts = [],
      edge = vertices.at(-1) ?? mid;
    let prev = mid;
    for (const p of [...vertices, [edge[0], 0], [edge[0] + sign * budget, 0]]) {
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
    ...side(sides[0], -1, budgets[0]).reverse(),
    mid,
    ...side(sides[1], 1, budgets[1]),
  ];
}
// A material coordinate is measured along the cloth, including its vertical
// folds. Rows share this coordinate so their rims can be joined exactly.
function materialRow(width, spans) {
  const section = drapeSection({ depth: width }, spans);
  let t = 0;
  const row = section.map(([x, z], i) => {
    if (i) t += Math.hypot(x - section[i - 1][0], z - section[i - 1][1]);
    return { x, z, t };
  });
  function crease(x, last) {
    if (x < row[0].x - 1e-7) return 0;
    if (x > row.at(-1).x + 1e-7) return t;
    const hits = row.filter((p) => Math.abs(p.x - x) < 1e-10);
    return hits.length ? hits[last ? hits.length - 1 : 0].t : last ? t : 0;
  }
  const l = Math.min(...spans.map((q) => q.lo)),
    r = Math.max(...spans.map((q) => q.hi));
  row.folds = spans.length
    ? [
        0,
        crease(l, false),
        crease(l, true),
        crease(r, false),
        crease(r, true),
        t,
      ]
    : [0, 0, 0, t, t, t];
  return row;
}
function sampleRow(row, t) {
  let i = 1;
  while (i < row.length - 1 && row[i].t < t) i++;
  const a = row[i - 1],
    b = row[i],
    u = Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t || 1)));
  return [a.x + (b.x - a.x) * u, a.z + (b.z - a.z) * u];
}
function cutAcross(span, y) {
  if (y < span.lo - 1e-7 || y > span.hi + 1e-7) return null;
  const xs = [];
  for (const [i, b] of span.poly.entries()) {
    const a = span.poly.at(i - 1);
    if (Math.abs(y - a[1]) < 1e-7) xs.push(a[0]);
    if (a[1] < y !== b[1] < y)
      xs.push(a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]));
  }
  if (!xs.length) return null;
  const lo = Math.min(...xs),
    hi = Math.max(...xs);
  // A triangle tip still supports one material point.
  return { lo, hi: Math.max(hi, lo + 1e-8), top: span.top, id: span.id };
}

function fabricGeometry(cloth, spans) {
  const profile = drapeSection(cloth, spans);
  const rim = upperRims(spans);
  const underneath = spans.filter(
    (s) => s.lo < profile.at(-1)[0] + 1e-8 && s.hi > profile[0][0] - 1e-8,
  );
  const edges = [
    ...new Set(
      underneath.flatMap((s) => [
        s.lo,
        s.hi,
        ...s.poly.map((p) => p[1]).filter((y) => y > s.lo && y < s.hi),
      ]),
    ),
  ].sort((a, b) => a - b);
  const contact = new Set();
  const width = cloth.width;
  const points = [],
    faces = [],
    rows = [];
  const min = [Infinity, Infinity, Infinity],
    max = [-Infinity, -Infinity, -Infinity];
  const [c, s] = rotate(1, 0, cloth.angle);
  function rowAt(y, z) {
    if (!rim.length) return materialRow(width, []);
    const v = Math.max(rim[0][0], Math.min(rim.at(-1)[0], y));
    let cuts = underneath.map((span) => cutAcross(span, v)).filter(Boolean);
    if (!cuts.length) {
      // Inside an open span, interpolate the supported width at its two ends.
      const r = edges.findIndex((e) => e > v);
      if (r > 0) {
        const l = edges[r - 1],
          h = edges[r],
          u = (v - l) / (h - l);
        const boundsAt = (k) => {
          const hit = underneath
            .map((span) => cutAcross(span, k))
            .filter(Boolean);
          return [
            Math.min(...hit.map((b) => b.lo)),
            Math.max(...hit.map((b) => b.hi)),
          ];
        };
        const a = boundsAt(l),
          b = boundsAt(h);
        cuts = [
          {
            lo: a[0] + (b[0] - a[0]) * u,
            hi: a[1] + (b[1] - a[1]) * u,
            top: z,
          },
        ];
      }
    }
    const fall = Math.max(0, rimHeight(rim, v) - z);
    const transverse = cuts.map((q) => ({
      ...q,
      top: q.id === undefined ? z : Math.max(0, q.top - fall),
    }));
    const row = materialRow(width, transverse);
    if (Math.abs(y - v) < 1e-7)
      for (const q of cuts) {
        if (!q.id) continue;
        if (
          row.some((p, i) => {
            if (!i) return false;
            const a = row[i - 1],
              lo = Math.max(a.x, q.lo),
              hi = Math.min(p.x, q.hi);
            if (hi - lo <= 1e-7) return false;
            const at = (x) => a.z + ((p.z - a.z) * (x - a.x)) / (p.x - a.x);
            return (
              Math.min(at(lo), at(hi)) <= q.top + 0.00001 &&
              Math.max(at(lo), at(hi)) >= q.top - 0.00001
            );
          })
        )
          contact.add(q.id);
      }
    return row;
  }
  function addRow(y, z) {
    rows.push({ y, section: rowAt(y, z), index: new Map() });
  }
  addRow(...profile[0]);
  for (let i = 1; i < profile.length; i++) {
    const [y, z] = profile[i],
      [y0, z0] = profile[i - 1];
    // Sample vertices of rotated tops and the interiors between them.
    const cuts = edges.filter((v) => v > y0 + 1e-7 && v < y - 1e-7);
    let last = y0;
    for (const v of [...cuts, y]) {
      if (v - last > 0.5 && edges.includes(v)) {
        const mid = (last + v) / 2;
        addRow(mid, z0 + ((z - z0) * (mid - y0)) / (y - y0));
      }
      addRow(v, y === y0 ? z : z0 + ((z - z0) * (v - y0)) / (y - y0));
      last = v;
    }
  }
  function vertex(row, t) {
    if (row.index.has(t)) return row.index.get(t);
    const [x, z] = sampleRow(row.section, t);
    const idx =
      points.push([
        cloth.x + x * c - row.y * s,
        cloth.y + x * s + row.y * c,
        z,
      ]) - 1;
    row.index.set(t, idx);
    points[idx].forEach((n, i) => {
      min[i] = Math.min(min[i], n);
      max[i] = Math.max(max[i], n);
    });
    return idx;
  }
  for (let j = 1; j < rows.length; j++) {
    const a = rows[j - 1],
      b = rows[j];
    // Join corresponding seams (floor, hanging side, top, opposite side).
    // Joining only by material distance would cut diagonally through a
    // rotated tabletop as the position of its edge changes between rows.
    for (let part = 0; part < 5; part++) {
      const [a0, a1] = a.section.folds.slice(part, part + 2),
        [b0, b1] = b.section.folds.slice(part, part + 2);
      const span = Math.max(a1 - a0, b1 - b0);
      if (span < 1e-8) continue;
      const stops = new Set([0, 1]);
      function addBreaks(section, lo, hi) {
        for (const p of section)
          if (p.t > lo + 1e-7 && p.t < hi - 1e-7)
            stops.add((p.t - lo) / (hi - lo));
      }
      addBreaks(a.section, a0, a1);
      addBreaks(b.section, b0, b1);
      const ts = [...stops].sort((x, y) => x - y);
      let p = vertex(a, a0),
        w = vertex(b, b0);
      for (const t of ts.slice(1)) {
        const q = vertex(a, a0 + t * (a1 - a0)),
          v = vertex(b, b0 + t * (b1 - b0));
        faces.push([p, q, v], [p, v, w]);
        p = q;
        w = v;
      }
    }
  }
  return {
    profile,
    points,
    faces,
    min,
    max,
    beneath: [...new Set(underneath.map((s) => s.id))],
    contacts: [...contact],
  };
}

// Fold a sheet over one rectangular top in the furniture's own frame. This
// preserves the shape of an obliquely hung sheet and the fabric at its corners.
function overTable(cloth, base, top, spans) {
  const material = corners(cloth).map(([x, y]) =>
    rotate(x - base.x, y - base.y, -base.angle),
  );
  const points = [],
    faces = [];
  const [c, s] = rotate(1, 0, base.angle),
    hw = base.width / 2,
    hd = base.depth / 2;
  const flare = 0.025,
    vertical = Math.sqrt(1 - flare * flare);
  function axisCuts(k, r) {
    const values = material.map((p) => p[k]),
      lo = Math.min(...values),
      hi = Math.max(...values);
    // Only the tabletop rims and the turn at the floor change the slope.
    return [
      lo,
      ...[-r - top / vertical, -r, 0, r, r + top / vertical].filter(
        (v) => v > lo && v < hi,
      ),
      hi,
    ];
  }
  function clipped(poly, k, bound, sign) {
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly.at(i - 1),
        b = poly[i],
        da = (a[k] - bound) * sign,
        db = (b[k] - bound) * sign;
      if (da < 0 !== db < 0)
        out.push(a.map((v, k) => v + ((b[k] - v) * da) / (da - db)));
      if (db <= 0) out.push(b);
    }
    return out;
  }
  const indices = new Map();
  function vertex([x, y]) {
    const key = Math.round(x * 1e7) + "," + Math.round(y * 1e7);
    if (indices.has(key)) return indices.get(key);
    const u = Math.max(-hw, Math.min(hw, x)),
      v = Math.max(-hd, Math.min(hd, y));
    const dx = x - u,
      dy = y - v,
      r = Math.hypot(dx, dy);
    const drop = Math.min(top, r * vertical);
    const resting = drop / vertical,
      reach = resting * flare + (r - resting);
    const px = u + (r ? (dx / r) * reach : 0),
      py = v + (r ? (dy / r) * reach : 0);
    const idx =
      points.push([
        base.x + px * c - py * s,
        base.y + px * s + py * c,
        Math.max(0, top - drop),
      ]) - 1;
    indices.set(key, idx);
    return idx;
  }
  const xs = axisCuts(0, hw),
    ys = axisCuts(1, hd);
  for (let j = 1; j < ys.length; j++) {
    const strip = clipped(clipped(material, 1, ys[j - 1], -1), 1, ys[j], 1);
    for (let i = 1; i < xs.length; i++) {
      const poly = clipped(clipped(strip, 0, xs[i - 1], -1), 0, xs[i], 1).map(
        vertex,
      );
      for (let k = 2; k < poly.length; k++)
        if (
          poly[0] !== poly[k - 1] &&
          poly[k - 1] !== poly[k] &&
          poly[k] !== poly[0]
        )
          faces.push([poly[0], poly[k - 1], poly[k]]);
    }
  }
  return {
    points,
    faces,
    ...extent(points),
    profile: drapeSection(cloth, spans),
    beneath: [...new Set(spans.map((q) => q.id))],
    contacts: [base.id],
  };
}
// A row curtain is folded along the two outer rails of the selected tops.
// Keep its broad side panels continuous across gaps between adjacent desks.
function rowCurtain(cloth, spans) {
  const profile = drapeSection(cloth, spans),
    half = cloth.width / 2;
  const contacts = new Set(),
    underneath = [];
  for (const s of spans) {
    if (s.hi < profile[0][0] || s.lo > profile.at(-1)[0]) continue;
    underneath.push(s);
    if (
      profile.some(([y, z], i) => {
        if (!i) return false;
        const [a, h] = profile[i - 1],
          lo = Math.max(a, s.lo),
          hi = Math.min(y, s.hi);
        if (hi - lo < 1e-7) return false;
        const height = (t) => h + ((z - h) * (t - a)) / (y - a);
        return (
          Math.min(height(lo), height(hi)) <= s.top + 1e-6 &&
          Math.max(height(lo), height(hi)) >= s.top - 1e-6
        );
      })
    )
      contacts.add(s.id);
  }
  const xs = underneath.flatMap((s) => s.poly.map((p) => p[0])),
    lo = Math.max(-half, Math.min(...xs)),
    hi = Math.min(half, Math.max(...xs));
  const points = [],
    faces = [],
    [c, s] = rotate(1, 0, cloth.angle);
  for (const [y, z] of profile) {
    const left = lo + half,
      right = half - hi;
    const row = [
      [lo - Math.max(0, left - z), Math.max(0, z - left)],
      [lo, Math.max(0, z - left)],
      [lo, z],
      [hi, z],
      [hi, Math.max(0, z - right)],
      [hi + Math.max(0, right - z), Math.max(0, z - right)],
    ];
    const start = points.length;
    for (const [x, h] of row)
      points.push([cloth.x + c * x - s * y, cloth.y + s * x + c * y, h]);
    if (start)
      for (let j = 0; j < row.length - 1; j++) {
        const a = start - row.length + j,
          b = start + j;
        faces.push([a, a + 1, b + 1], [a, b + 1, b]);
      }
  }
  return {
    profile,
    points,
    faces,
    ...extent(points),
    contacts: [...contacts],
    beneath: underneath.map((s) => s.id),
  };
}
function floorSheet(cloth) {
  const points = corners(cloth).map(([x, y]) => [x, y, 0]);
  return {
    points,
    faces: [
      [0, 1, 2],
      [0, 2, 3],
    ],
    ...extent(points),
    profile: [
      [-cloth.depth / 2, 0],
      [cloth.depth / 2, 0],
    ],
    contacts: [],
    beneath: [],
  };
}

export const sheetSides = ["手前", "左", "奥", "右"];
export const sheetCorners = ["左上", "右上", "左下", "右下"];
export const wallNames = ["Y = 0 の壁", "X = 0 の壁", "Y 最大の壁", "X 最大の壁"];
export function wallLength(room, side) {
  return side % 2 ? room.depth : room.width;
}
export function wallPoint(room, { side, along, height }, inset = 0) {
  const u = along * wallLength(room, side), z = height * CLASSROOM_WALL_HEIGHT;
  return [
    [u, inset, z], [inset, u, z],
    [u, room.depth - inset, z], [room.width - inset, u, z],
  ][side];
}
export function mountOnWall(cloth, room, mount) {
  const [x, y] = wallPoint(room, mount);
  cloth.x = round(x);
  cloth.y = round(y);
  cloth.angle = mount.side % 2 ? 90 : 0;
  delete cloth.on;
  delete cloth.side;
  delete cloth.pins;
  delete cloth.hooks;
  delete cloth.supportRows;
  delete cloth.autoBend;
  delete cloth.bendAngle;
  delete cloth.bendAt;
  cloth.wall = mount;
}
export function curtainHookPoint(room, hook) {
  if (!hook) return null;
  if (hook.side === undefined) return [hook.x, hook.y, hook.z];
  return room?.kind === "classroom" ? wallPoint(room, hook, 0.008) : null;
}
function hookSpan([a, b]) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  return { dx, dy, run: Math.hypot(dx, dy), length: Math.hypot(dx, dy, dz) };
}
export function hangCurtain(cloth, room, hooks) {
  const points = hooks.map((hook) => curtainHookPoint(room, hook));
  if (!points.every(Boolean)) return "取り付け先の壁がありません";
  const { dx, dy, run, length } = hookSpan(points);
  if (run < 0.03) return "フックの横位置を3 cm以上離してください";
  if (length > cloth.depth + 1e-6) return "フックの間隔 " + round(length) + " m が暗幕の長さ " + cloth.depth + " m を超えています";
  const [a, b] = points;
  cloth.x = round((a[0] + b[0]) / 2);
  cloth.y = round((a[1] + b[1]) / 2);
  cloth.angle = normalizeAngle(Math.atan2(dy, dx) * 180 / Math.PI);
  delete cloth.on;
  delete cloth.wall;
  delete cloth.supportRows;
  delete cloth.autoBend;
  delete cloth.bendAngle;
  delete cloth.bendAt;
  cloth.hooks = hooks;
  return "";
}
function hookedCurtain(cloth, room) {
  const hooks = cloth.hooks.map((hook) => curtainHookPoint(room, hook));
  if (!hooks.every(Boolean)) return floorSheet(cloth);
  const [a, b] = hooks;
  const { dx, dy, run, length } = hookSpan(hooks);
  const folds = Math.max(1, Math.min(12, Math.round(run / 0.25)));
  const amplitude = Math.min(0.035, Math.sqrt(Math.max(0, cloth.depth ** 2 - length ** 2)) / (4 * folds));
  const points = [], faces = [];
  for (let n = 0; n <= folds * 4; n++) {
    const t = n / (folds * 4);
    const wave = Math.sin(n * Math.PI / 2) * amplitude;
    const xy = [a[0] + t * dx, a[1] + t * dy].map((value, axis) => {
      const limit = axis ? room.depth : room.width;
      const offset = wave * (axis ? dx : -dy) / (run || 1);
      return value < 0 || value > limit ? value : Math.max(0, Math.min(limit, value + offset));
    });
    const z = a[2] + t * (b[2] - a[2]);
    points.push([...xy, z], [...xy, Math.max(0, z - cloth.width)]);
    const k = 2 * n;
    if (n) faces.push([k - 2, k, k + 1], [k - 2, k + 1, k - 1]);
  }
  return { points, faces, hooks, contacts: [], beneath: [], tooShort: length > cloth.depth + 1e-6, ...extent(points) };
}
function wallCloth(cloth, room) {
  if (room?.kind !== "classroom") return floorSheet(cloth);
  const { side, along, height } = cloth.wall;
  const half = cloth.width / (2 * wallLength(room, side));
  const bottom = Math.max(0, height - cloth.depth / CLASSROOM_WALL_HEIGHT);
  const points = [[along - half, height], [along + half, height],
    [along + half, bottom], [along - half, bottom]]
    .map(([u, z]) => wallPoint(room, { side, along: u, height: z }, 0.008));
  const tape = cloth.type === "sheet"
    ? [-0.32, 0.32].map((offset) => {
      const u = along + offset * 2 * half;
      return [height, Math.max(bottom, height - 0.03)].map((z) =>
        wallPoint(room, { side, along: u, height: z }, 0.01));
    }) : undefined;
  return { points, faces: [[0, 1, 2], [0, 2, 3]], tape, contacts: [], beneath: [], ...extent(points) };
}
const SHEET_CLEARANCE = 0.05;
const SHEET_CLEARANCE_STEP = 0.005;
export function tapedSheetPose(sheet, base, side = sheet.side ?? 0) {
  const distance = (side % 2 ? base.width : base.depth) / 2;
  const angle = normalizeAngle(base.angle + 90 * side);
  const [dx, dy] = rotate(0, distance, angle);
  return { x: round(base.x + dx), y: round(base.y + dy), angle, side };
}
export function tapeSheet(sheet, base, side) {
  delete sheet.pins;
  delete sheet.wall;
  Object.assign(sheet, tapedSheetPose(sheet, base, side), { on: base.id });
}
export function nearestSheetSide(base, x, y) {
  const [u, v] = rotate(x - base.x, y - base.y, -base.angle);
  const distances = [base.depth / 2 - v, base.width / 2 + u,
    base.depth / 2 + v, base.width / 2 - u];
  return distances.indexOf(Math.min(...distances));
}
export function sheetPins(sheet, graph) {
  if (sheet.pins) return sheet.pins;
  if (sheet.wall) {
    const pin = { wall: sheet.wall.side, height: sheet.wall.height };
    const offset = graph?.room ? Math.min(1, sheet.width / wallLength(graph.room, pin.wall)) * 0.32 : 0;
    return [
      { ...pin, along: Math.max(0, sheet.wall.along - offset) },
      { ...pin, along: Math.min(1, sheet.wall.along + offset) },
      null, null,
    ];
  }
  if (!sheet.on) return Array(4).fill(null);
  const base = graph?.byId.get(sheet.on);
  const width = sheet.side % 2 ? base?.depth : base?.width;
  const offset = width ? Math.min(sheet.width / width, 1) * 0.32 : 0.32;
  const pin = { base: sheet.on, side: sheet.side ?? 0, height: 1 };
  return [{ ...pin, along: 0.5 - offset }, { ...pin, along: 0.5 + offset }, null, null];
}
export function sheetPinPoint(pin, graph) {
  if (pin?.wall !== undefined)
    return graph.room?.kind === "classroom"
      ? wallPoint(graph.room, { ...pin, side: pin.wall }, 0.008) : null;
  const base = graph.byId.get(pin?.base);
  if (!base || !canTapeTo(base.type)) return null;
  const side = pin.side;
  const width = side % 2 ? base.depth : base.width;
  const offset = (side % 2 ? base.width : base.depth) / 2 + 0.008;
  const [x, y] = rotate(
    (pin.along - 0.5) * width,
    offset,
    base.angle + side * 90,
  );
  return [base.x + x, base.y + y, graph.levels.get(base.id).z + pin.height * base.height];
}
const pointDistance = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
function sheetPinLimit(sheet, points, index) {
  const kinds = ["幅", "長さ", "対角線"];
  const limits = [sheet.width, sheet.depth, Math.hypot(sheet.width, sheet.depth)];
  const first = index ?? 0;
  const end = index === undefined ? points.length : first + 1;
  for (let a = first; a < end; a++) {
    if (!points[a]) continue;
    for (let b = index === undefined ? a + 1 : 0; b < points.length; b++) {
      if (a === b || !points[b]) continue;
      const axis = (a ^ b) - 1;
      const distance = pointDistance(points[a], points[b]);
      if (distance > limits[axis] + 1e-7)
        return { corner: b, kind: kinds[axis], limit: limits[axis], distance };
    }
  }
  return null;
}
export function setSheetPin(sheet, index, pin, graph) {
  const pins = sheetPins(sheet, graph).slice();
  const firstPin = !pins.some(Boolean);
  pins[index] = pin;
  const fixed = pins.map((p) => sheetPinPoint(p, graph));
  if (pin) {
    const problem = sheetPinLimit(sheet, fixed, index);
    if (problem) return problem;
    if (firstPin)
      sheet.angle = pin.wall === undefined
        ? normalizeAngle(graph.byId.get(pin.base).angle + pin.side * 90)
        : pin.wall % 2 ? 90 : 0;
  }
  delete sheet.on;
  delete sheet.side;
  delete sheet.wall;
  if (pins.some(Boolean)) sheet.pins = pins;
  else delete sheet.pins;
  const points = fixed.filter(Boolean);
  if (points.length) {
    const center = (axis) => {
      const mean = points.reduce((sum, p) => sum + p[axis], 0) / points.length;
      return round(Math.max(-1000, Math.min(1000, mean)));
    };
    sheet.x = center(0);
    sheet.y = center(1);
  }
  return null;
}
function pinnedSheetSurface(sheet, graph) {
  const fixed = sheet.pins.map((pin) => sheetPinPoint(pin, graph));
  if (!fixed.some(Boolean)) return floorSheet(sheet);
  let along = rotate(sheet.width, 0, sheet.angle);
  for (const [a, b] of [[0, 1], [2, 3], [0, 3], [2, 1]]) {
    if (!fixed[a] || !fixed[b]) continue;
    const dx = fixed[b][0] - fixed[a][0], dy = fixed[b][1] - fixed[a][1];
    const span = Math.hypot(dx, dy);
    if (span < 0.001) continue;
    along = [dx * sheet.width / span, dy * sheet.width / span];
    break;
  }
  const rim = fixed.map((p, i) => {
    if (p) return p;
    const other = fixed[i ^ 1];
    const opposite = fixed[i ^ 2];
    const ref = other ?? opposite ?? fixed[i ^ 3];
    const across = other || !opposite ? (i % 2 ? 1 : -1) : 0;
    let z = ref[2];
    if (!other) {
      const pin = sheet.pins[opposite ? i ^ 2 : i ^ 3];
      const base = graph.byId.get(pin.base);
      const top = base ? graph.levels.get(base.id).z + base.height : CLASSROOM_WALL_HEIGHT;
      z = i < 2
        ? Math.min(z + sheet.depth, top)
        : Math.max(0, z - sheet.depth);
    }
    return [ref[0] + across * along[0], ref[1] + across * along[1], z];
  });
  const points = [];
  const faces = [];
  const rows = 6;
  const depth = Math.max(pointDistance(rim[0], rim[2]), pointDistance(rim[1], rim[3]));
  const sag = Math.min(0.16, Math.max(0, sheet.depth - depth) * 0.22);
  for (let y = 0; y <= rows; y++) {
    const v = y / rows;
    for (let x = 0; x <= rows; x++) {
      const u = x / rows;
      const p = rim[0].map(
        (value, axis) =>
          (value * (1 - u) + rim[1][axis] * u) * (1 - v) +
          (rim[2][axis] * (1 - u) + rim[3][axis] * u) * v,
      );
      p[2] = Math.max(0, p[2] - sag * Math.sin(u * Math.PI) * Math.sin(v * Math.PI));
      const k = points.push(p) - 1;
      if (x && y) faces.push([k - rows - 2, k - rows - 1, k], [k - rows - 2, k, k - 1]);
    }
  }
  const tape = fixed.flatMap((p, i) => {
    if (!p) return [];
    const toward = rim[i ^ 2];
    const length = Math.max(0.05, pointDistance(p, toward));
    return [[p, p.map((value, axis) => value + (toward[axis] - value) * 0.055 / length)]];
  });
  return {
    points,
    faces,
    tape,
    fixed,
    rim,
    tooShort: Boolean(sheetPinLimit(sheet, fixed)),
    ...extent(points),
  };
}
export function tapedSheetSurface(sheet, graph) {
  graph.sheets ??= new Map();
  if (graph.sheets.has(sheet.id)) return graph.sheets.get(sheet.id);
  if (sheet.wall) {
    const mesh = relaxSheet(wallCloth(sheet, graph.room), sheet, graph, []);
    graph.sheets.set(sheet.id, mesh);
    return mesh;
  }
  if (sheet.pins) {
    const mesh = pinnedSheetSurface(sheet, graph);
    const supports = [...new Set(sheet.pins.filter(Boolean).map((pin) => pin.base))];
    const solids = supports.flatMap((id) => {
      const base = graph.byId.get(id);
      if (!base) return [];
      const z = graph.levels.get(id).z;
      const { boxes } = body(base, z);
      const { c, s } = boxes[0];
      const half = [base.width / 2, base.depth / 2, base.height / 2];
      for (const box of boxes) {
        const x = box.center[0] - base.x, y = box.center[1] - base.y;
        half[0] = Math.max(half[0], Math.abs(c * x + s * y) + box.half[0]);
        half[1] = Math.max(half[1], Math.abs(-s * x + c * y) + box.half[1]);
      }
      // Keep the fabric on the outside of the whole fixing surface. Treating
      // the apron and legs separately can push a patch into the next part.
      const center = [base.x, base.y, z + half[2]];
      const worldHalf = [Math.abs(c) * half[0] + Math.abs(s) * half[1],
        Math.abs(s) * half[0] + Math.abs(c) * half[1], half[2]];
      return [{ center, half, c, s,
        min: center.map((v, i) => v - worldHalf[i]),
        max: center.map((v, i) => v + worldHalf[i]),
      }];
    });
    wrapCloth(mesh, solids);
    const adjusted = relaxSheet(mesh, sheet, graph, supports);
    graph.sheets.set(sheet.id, adjusted);
    return adjusted;
  }
  const base = graph.byId.get(sheet.on);
  if (!base) {
    const mesh = floorSheet(sheet);
    graph.sheets.set(sheet.id, mesh);
    return mesh;
  }
  const { angle, side } = tapedSheetPose(sheet, base);
  const [dx, dy] = rotate(0, (side % 2 ? base.width : base.depth) / 2, angle);
  const top = graph.levels.get(base.id).z + base.height;
  const at = (u, v, z) => {
    const [x, y] = rotate(u, v, angle);
    return [base.x + dx + x, base.y + dy + y, z];
  };
  const hem = Math.min(0.34, Math.max(0, sheet.depth - top) * 0.22);
  const foot = 0.012;
  const profile = [
    [foot, top],
    [foot, Math.max(0, top - sheet.depth)],
  ];
  if (hem > 0.002)
    profile.push([foot + hem * 0.42, 0.025], [foot + hem, 0]);
  const points = profile.flatMap(([v, z]) => [at(-sheet.width / 2, v, z), at(sheet.width / 2, v, z)]);
  const faces = [];
  for (let i = 2; i < points.length; i += 2)
    faces.push([i - 2, i - 1, i + 1], [i - 2, i + 1, i]);
  // The pieces of tape straddle the edge and appear in both views.
  const spread = Math.min(sheet.width, side % 2 ? base.depth : base.width) * 0.32;
  const tape = [-spread, spread].map((x) => [
    at(x, -0.055, top + 0.004), at(x, foot, top + 0.004),
    at(x, foot + 0.002, top - Math.min(0.065, sheet.depth / 2)),
  ]);
  const mesh = relaxSheet({ points, faces, tape, ...extent(points) }, sheet, graph, [base.id], angle);
  graph.sheets.set(sheet.id, mesh);
  return mesh;
}

// Tape can bridge a small gap between the saved anchor and the fabric.
// Try the nearest positions on both sides before accepting any displacement.
function relaxSheet(mesh, sheet, graph, supports, angle = sheet.angle) {
  const margin = SHEET_CLEARANCE;
  const boxes = [];
  const desksAndHolders = [];
  const holders = new Set(supports);
  for (const item of graph.byId.values()) {
    if (item.type === "curtain" || item.type === "sheet") continue;
    const radius = Math.hypot(item.width, item.depth) / 2 + 0.025 + margin;
    const z = graph.levels.get(item.id).z;
    if (item.x + radius < mesh.min[0] || item.x - radius > mesh.max[0] ||
        item.y + radius < mesh.min[1] || item.y - radius > mesh.max[1] ||
        z + item.height < mesh.min[2] || z > mesh.max[2]) continue;
    const nearbyBoxes = body(item, z).boxes.filter((box) => nearby(mesh, box, -margin));
    boxes.push(...nearbyBoxes);
    if (item.type === "desk" || holders.has(item.id)) desksAndHolders.push(...nearbyBoxes);
  }
  if (!desksAndHolders.length) return mesh;
  const faces = clothFaces(mesh);
  if (!faces.some((face) => desksAndHolders.some((box) => faceThroughBox(face, box))))
    return mesh;

  let direction = rotate(0, 1, angle);
  if (mesh.rim) {
    const [a, b, c, d] = mesh.rim;
    const edges = [[b[0] - a[0], b[1] - a[1]], [d[0] - c[0], d[1] - c[1]]];
    const [x, y] = edges[0].map((v, axis) => v + edges[1][axis]);
    const length = Math.hypot(x, y);
    if (length > 0.001) direction = [-y / length, x / length];
  }
  const shifted = ([x, y, z], [dx, dy]) => [x + dx, y + dy, z];
  let offset;
  for (let step = 1; step * SHEET_CLEARANCE_STEP <= margin && !offset; step++) {
    for (const side of [1, -1]) {
      const delta = direction.map((v) => v * step * SHEET_CLEARANCE_STEP * side);
      if (sheet.wall && graph.room) {
        const axis = sheet.wall.side % 2 ? 0 : 1;
        const inward = sheet.wall.side < 2 ? 1 : -1;
        if (delta[axis] * inward < 0) continue;
      }
      const obstructed = faces.some((face) => {
        const min = shifted(face.min, delta), max = shifted(face.max, delta);
        const candidates = boxes.filter((box) => nearby({ min, max }, box));
        if (!candidates.length) return false;
        const translated = { min, max, points: face.points.map((p) => shifted(p, delta)) };
        return candidates.some((box) => faceThroughBox(translated, box));
      });
      if (!obstructed) {
        offset = delta;
        break;
      }
    }
  }
  if (!offset) return mesh;
  const points = mesh.points.map((p) => shifted(p, offset));
  const tape = mesh.tape.map((segment) => {
    const bend = mesh.rim ? 0 : 1;
    return [...segment.slice(0, bend + 1), ...segment.slice(bend).map((p) => shifted(p, offset))];
  });
  return { ...mesh, points, tape, rim: mesh.rim?.map((p) => shifted(p, offset)), ...extent(points) };
}

function wrapCloth(mesh, solids) {
  const boxes = solids.filter((box) => nearby(mesh, box));
  if (!boxes.length) return;
  const faces = [];
  for (const indices of mesh.faces) {
    const points = indices.map((i) => mesh.points[i]);
    const bounds = extent(points);
    let patches = null;
    for (const box of boxes) {
      if (!patches) {
        if (nearby(bounds, box)) patches = wrapOnBox({ points, ...bounds }, box);
      } else {
        patches = patches.flatMap((part) =>
          wrapOnBox({ points: part, ...extent(part) }, box) ?? [part],
        );
      }
    }
    if (patches)
      for (const patch of patches) faces.push(patch.map((p) => mesh.points.push(p) - 1));
    else faces.push(indices);
  }
  mesh.faces = faces;
  Object.assign(mesh, extent(mesh.points));
}

// Reuse unaffected sheets when another object moves. World height matters
// here because moving or resizing a lower desk can raise the entire stack.
const savedSurfaces = new WeakMap();
// Angle a hanging edge out just enough to clear the supporting stack.
function avoidLowerTiers(mesh, cloth, graph, lowerIds) {
  if (!lowerIds.size || !mesh.contacts.length) return;
  const local = (x, y) => rotate(x - cloth.x, y - cloth.y, -cloth.angle);
  const bounds = (parts) => {
    const pts = parts.flatMap(corners).map((p) => local(...p));
    return [0, 1].map((k) => [
      Math.min(...pts.map((p) => p[k])),
      Math.max(...pts.map((p) => p[k])),
    ]);
  };
  const tops = mesh.contacts.map((id) => graph.byId.get(id)),
    edges = bounds(tops);
  const ceiling = Math.min(
    ...tops.map((p) => graph.levels.get(p.id).z + p.height),
  );
  const slopes = [
    [0, 0],
    [0, 0],
  ];
  for (const id of lowerIds) {
    const p = graph.byId.get(id),
      drop = ceiling - graph.levels.get(id).z - p.height;
    if (drop <= 0.001) continue;
    const rim = bounds([p]);
    for (const k of [0, 1]) {
      slopes[k][0] = Math.min(slopes[k][0], (rim[k][0] - edges[k][0]) / drop);
      slopes[k][1] = Math.max(slopes[k][1], (rim[k][1] - edges[k][1]) / drop);
    }
  }
  if (slopes.every((pair) => !pair[0] && !pair[1])) return;
  for (const point of mesh.points) {
    if (point[2] >= ceiling) continue;
    const pos = local(point[0], point[1]);
    for (const k of [0, 1]) {
      const [lo, hi] = edges[k],
        t = Math.max(0, Math.min(1, (pos[k] - lo) / (hi - lo || 1)));
      pos[k] +=
        (ceiling - point[2]) * ((1 - t) * slopes[k][0] + t * slopes[k][1]);
    }
    const [x, y] = rotate(...pos, cloth.angle);
    point[0] = cloth.x + x;
    point[1] = cloth.y + y;
  }
  Object.assign(mesh, extent(mesh.points));
}
export function clothSurface(cloth, graph) {
  graph.cloths ??= new Map();
  if (graph.cloths.has(cloth.id)) return graph.cloths.get(cloth.id);
  const mesh = cloth.hooks && graph.room ? hookedCurtain(cloth, graph.room)
    : cloth.wall ? wallCloth(cloth, graph.room) : resolveCloth(cloth, graph);
  graph.cloths.set(cloth.id, mesh);
  return mesh;
}
// Work in the straightened strip to reuse the tabletop and hanging-edge
// calculations, then join both arms along one shared crease.
function curtainCorner(cloth) {
  const half = cloth.depth / 2,
    pivot = cloth.depth * ((cloth.bendAt ?? 50) / 100) - half;
  const angle = cloth.bendAngle,
    tangent = Math.tan((angle * Math.PI) / 360);
  const local = (x, y) => rotate(x - cloth.x, y - cloth.y, -cloth.angle);
  const world = (u, v) => {
    const [x, y] = rotate(u, v, cloth.angle);
    return [cloth.x + x, cloth.y + y];
  };
  function unfold(part) {
    const [x, y] = local(part.x, part.y),
      [u, v] = rotate(x, y - pivot, -angle);
    const dist1 = Math.hypot(x, y - Math.max(-half, Math.min(pivot, y)));
    const dist2 = Math.hypot(u, v - Math.max(0, Math.min(half - pivot, v)));
    if (dist2 >= dist1) return part;
    const [px, py] = world(u, pivot + v);
    return { ...part, x: px, y: py, angle: part.angle - angle };
  }
  function fold(mesh) {
    const points = [],
      faces = [];
    const source = mesh.points.map(([x, y, z]) => [...local(x, y), z]);
    function vertex([x, y, z]) {
      const second = y > pivot;
      const arm = second ? half - pivot : half + pivot;
      const joint = Math.max(
        -0.9 * Math.min(half - pivot, half + pivot),
        Math.min(0.9 * Math.min(half - pivot, half + pivot), x * tangent),
      );
      // Keep the miter near the corner so it can't pull fabric off either arm.
      const transition = Math.min(arm, Math.max(0.25, 1.3 * Math.abs(joint)));
      const weight = Math.max(0, 1 - Math.abs(y - pivot) / transition);
      const [u, v] = second ? rotate(x, y - pivot, angle) : [x, y - pivot];
      const [jx, jy] = second ? rotate(x, 0, angle) : [x, 0];
      return [
        ...world(u + weight * (x - jx), pivot + v + weight * (joint - jy)),
        z,
      ];
    }
    function emit(poly) {
      if (poly.length < 3) return;
      const start = points.length;
      for (const p of poly) points.push(vertex(p));
      for (let k = 2; k < poly.length; k++)
        faces.push([start, start + k - 1, start + k]);
    }
    for (const face of mesh.faces) {
      const tri = face.map((i) => source[i]);
      if (tri.every((p) => p[1] <= pivot) || tri.every((p) => p[1] >= pivot)) {
        emit(tri);
        continue;
      }
      for (const sign of [-1, 1]) {
        const poly = [];
        for (let i = 0; i < 3; i++) {
          const a = tri.at(i - 1),
            b = tri[i],
            da = a[1] - pivot,
            db = b[1] - pivot;
          if (da * db < 0) {
            const t = da / (da - db);
            poly.push([
              a[0] + t * (b[0] - a[0]),
              pivot,
              a[2] + t * (b[2] - a[2]),
            ]);
          }
          if (sign * db >= 0) poly.push(b);
        }
        emit(poly);
      }
    }
    Object.assign(mesh, { points, faces }, extent(points));
  }
  return { unfold, fold };
}
function resolveCloth(cloth, graph) {
  const spans = [],
    reach = Math.hypot(cloth.width, cloth.depth) / 2;
  const anchor = graph.byId.get(cloth.on);
  const anchoredHeight = anchor
    ? graph.levels.get(anchor.id).z + anchor.height
    : 0;
  function add(item, z, id) {
    if (z - anchoredHeight > 2 * reach) return;
    const span = supportSpan(cloth, item, z, id);
    if (span) spans.push(span);
  }
  const supports = curtainSupports(cloth, graph).filter(
    (part) =>
      Math.hypot(part.x - cloth.x, part.y - cloth.y) <=
      (cloth.bendAngle ? reach + cloth.depth : reach) +
        Math.hypot(part.width, part.depth) / 2,
  );
  const shared = new Set(supports.map((p) => stackRoot(graph, p.id).id)).size > 1;
  const tiers = new Map();
  for (const support of supports) {
    let p = support;
    while (p.on) {
      p = graph.byId.get(p.on);
      if (tiers.has(p.id)) break;
      tiers.set(p.id, p);
    }
  }
  const signature = JSON.stringify([
    cloth.on,
    cloth.bendAngle,
    cloth.bendAt,
    cloth.x,
    cloth.y,
    cloth.angle,
    cloth.width,
    cloth.depth,
    anchoredHeight,
    shared,
    ...[...supports, ...tiers.values()].map((p) => [
      p.id,
      p.type,
      p.x,
      p.y,
      p.angle,
      p.width,
      p.depth,
      p.height,
      graph.levels.get(p.id).z,
    ]),
  ]);
  const saved = savedSurfaces.get(cloth);
  if (saved?.signature === signature) {
    return saved.mesh;
  }
  const physicalGraph = graph;
  const corner = cloth.bendAngle ? curtainCorner(cloth) : null;
  if (corner && supports.length) {
    const byId = new Map(graph.byId);
    for (const part of [...supports, ...tiers.values()])
      byId.set(part.id, corner.unfold(part));
    graph = { ...graph, byId };
  }
  for (const support of supports) {
    const part = graph.byId.get(support.id);
    const bottom = graph.levels.get(part.id).z;
    if (part.type === "chair") {
      // Across the two back posts the fabric climbs from the seat to the
      // backrest. Most of the seat remains at its actual (lower) height.
      const ledge = (v, d, w, h) => {
        const [dx, dy] = rotate(0, part.depth * v, part.angle);
        add(
          {
            ...part,
            x: part.x + dx,
            y: part.y + dy,
            width: part.width * w,
            depth: part.depth * d,
          },
          bottom + part.height * h,
          part.id,
        );
      };
      ledge(-0.05, 0.84, 0.98, 0.554);
      ledge(0.414, 0.11, 1, 1);
      // One intermediate fold carries the fabric up the chair back.
      ledge(0.32, 0.08, 1, 0.82);
    } else add(part, bottom + part.height, part.id);
  }
  let single = false;
  function buildSurface(active) {
    if (!active.length) return floorSheet(cloth);
    const highest = active.reduce((a, b) => (a.top >= b.top ? a : b));
    const base = graph.byId.get(highest.id);
    single =
      base.type !== "chair" &&
      active.every(
        (q) =>
          q.id === base.id ||
          corners(graph.byId.get(q.id)).every(
            ([x, y]) => supportPoint(base, x, y).inside,
          ),
      );
    if (single) return overTable(cloth, base, highest.top, active);
    const inline =
      Math.max(...active.map((s) => s.lo)) >=
      Math.min(...active.map((s) => s.hi)) - 0.02;
    const row =
      active.length > 1 &&
      ((shared && inline) || active.every((s) => Math.abs(s.top - highest.top) < 0.001)) &&
      active.every((s) => graph.byId.get(s.id).type !== "chair");
    return row
      ? rowCurtain(cloth, active)
      : fabricGeometry(cloth, active);
  }
  let result = buildSurface(spans);
  if (spans.length && !result.contacts.length) {
    result = buildSurface(spans.filter((s) => s.id === anchor?.id));
  } else if (!single && result.contacts.length) {
    // A free end that ran out of fabric on the way to another top hangs
    // from the last top it reached. Unreached furniture inside a bridge
    // can still constrain the surface where it intersects the fabric.
    const contacts = new Set(result.contacts);
    const reached = spans.filter((s) => contacts.has(s.id));
    const lo = Math.min(...reached.map((s) => s.lo));
    const hi = Math.max(...reached.map((s) => s.hi));
    const remaining = spans.filter(
      (s) => contacts.has(s.id) || (contacts.size > 1 && s.lo < hi && s.hi > lo),
    );
    if (remaining.length < spans.length) result = buildSurface(remaining);
  }
  // Keep the renderer, picking and interference checks on the same surface.
  const lowerIds = new Set();
  for (const id of result.beneath) {
    let p = graph.byId.get(id);
    while (p?.on) {
      p = graph.byId.get(p.on);
      lowerIds.add(p.id);
    }
  }
  avoidLowerTiers(result, cloth, graph, lowerIds);
  if (corner) corner.fold(result);
  const solids = [
    ...new Set([...(single && !corner ? [] : result.beneath), ...lowerIds]),
  ].flatMap((id) => {
    const part = physicalGraph.byId.get(id);
    return body(part, graph.levels.get(id).z).boxes;
  });
  wrapCloth(result, solids);
  savedSurfaces.set(cloth, { signature, mesh: result });
  return result;
}
// Fit two straight runs through the tabletop centres. A substantially offset
// corner and narrow runs distinguish a turn from jitter or a block of desks.
function fittedCorner(graph, tops) {
  if (tops.length < 3 || tops.length > 64) return null;
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  let start,
    end,
    longest = 0;
  for (let i = 0; i < tops.length; i++)
    for (const b of tops.slice(i + 1)) {
      const span = distance(tops[i], b);
      if (span > longest) {
        longest = span;
        start = tops[i];
        end = b;
      }
    }
  if (!longest) return null;
  const side = (p) =>
    Math.abs(
      (p.x - start.x) * (end.y - start.y) - (p.y - start.y) * (end.x - start.x),
    ) / longest;
  const joint = tops.reduce((a, b) => (side(a) >= side(b) ? a : b));
  if (side(joint) < Math.max(0.18, longest * 0.09)) return null;
  const heading = (a, b) => (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
  const direction = heading(start, joint),
    turn = normalizeAngle(heading(joint, end) - direction + 180) - 180;
  if (Math.abs(turn) < 23 || Math.abs(turn) > 92) return null;
  const bendAngle = round(Math.max(-90, Math.min(90, turn)));
  const angle = normalizeAngle(direction - 90);
  let lo = 0,
    hi = 0,
    halfWidth = 0;
  for (const p of tops) {
    const [x, y] = rotate(p.x - joint.x, p.y - joint.y, -angle);
    const [u, v] = rotate(x, y, -bendAngle);
    const first =
      Math.hypot(x, Math.max(0, y)) <= Math.hypot(u, Math.min(0, v));
    if (
      (first ? Math.hypot(x, Math.max(0, y)) : Math.hypot(u, Math.min(0, v))) >
      Math.min(p.width, p.depth) * 0.42
    )
      return null;
    for (const [px, py] of corners(p)) {
      const [a, b] = rotate(
        px - joint.x,
        py - joint.y,
        -angle - (first ? 0 : bendAngle),
      );
      lo = Math.min(lo, b);
      hi = Math.max(hi, b);
      halfWidth = Math.max(halfWidth, Math.abs(a));
    }
  }
  const flatDepth = Math.ceil((hi - lo + 0.01) * 100) / 100;
  const width = Math.ceil(
    200 *
      (halfWidth +
        Math.max(...tops.map((p) => graph.levels.get(p.id).z + p.height))),
  ) / 100;
  if (flatDepth > 20 || width > 20) return null;
  const mid = (lo + hi) / 2;
  const [dx, dy] = rotate(0, mid, angle);
  const fold = {
    x: round(joint.x + dx),
    y: round(joint.y + dy),
    angle,
    bendAngle,
    bendAt: 50 - (100 * mid) / flatDepth,
    width,
    depth: flatDepth,
  };
  const { unfold } = curtainCorner(fold);
  const depth = Math.max(
    flatDepth,
    fittedCurtainLength(fold, tops.map(unfold), graph),
  );
  const bendAt = round(50 - (100 * mid) / depth);
  if (depth > 20 || bendAt < 10 || bendAt > 90) return null;
  return {
    ...fold,
    bendAt,
    depth,
    autoBend: true,
    supportRows: [...new Set(tops.map((p) => stackRoot(graph, p.id).id))],
  };
}
function fittedCurtainLength(cloth, tops, graph) {
  const extended = { ...cloth, depth: 20 };
  const spans = tops
    .map((i) =>
      supportSpan(extended, i, graph.levels.get(i.id).z + i.height, i.id),
    )
    .filter(Boolean);
  const guide = splitRims(upperRims(spans, 1));
  const [left, right] = rimLengths(guide);
  const [midY] = guide.mid;
  return Math.ceil((2 * Math.max(left - midY, right + midY) + 0.01) * 100) / 100;
}
// Orient the length along the selected supports and size a single sheet so
// the long sides of the row can hang to the floor. All dimensions stay editable.
export function curtainAcross(graph, roots) {
  const tops = [];
  for (const id of roots) {
    const root = graph.byId.get(id);
    if (!root || !isSupport(root.type)) continue;
    const units = assembly(graph, root)
      .map((p) => p.item)
      .filter((i) => graph.curtainTops.has(i.id));
    const height = (i) => graph.levels.get(i.id).z + i.height;
    const top = Math.max(...units.map(height));
    tops.push(...units.filter((i) => height(i) >= top - 0.001));
  }
  const anchors = tops.filter((i) => graph.levels.get(i.id).depth < MAX_LEVELS);
  if (!anchors.length) return null;
  const corner = fittedCorner(graph, tops);
  if (corner)
    return makeItem("curtain", corner.x, corner.y, {
      ...corner,
      on: anchors[0].id,
    });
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
  const tallest = Math.max(
    ...tops.map((i) => graph.levels.get(i.id).z + i.height),
  );
  const width = Math.max(
    0.05,
    Math.ceil((hiX - loX + 2 * tallest - 1e-8) * 100) / 100,
  );
  if (width > 20 || hiY - loY > 20.000001) return null;
  const cloth = makeItem("curtain", x, y, {
    on: base.id,
    supportRows: [...new Set(tops.map((i) => stackRoot(graph, i.id).id))],
    width,
    depth: 20,
    angle,
  });
  cloth.depth = Math.min(20, fittedCurtainLength(cloth, tops, graph));
  return cloth;
}
export function placeCurtainAcross(cloth, graph, roots) {
  const fitted = curtainAcross(graph, roots);
  if (!fitted) return null;
  const placement = {
    x: fitted.x,
    y: fitted.y,
    angle: fitted.angle,
    on: fitted.on,
    supportRows: fitted.supportRows,
    autoBend: fitted.autoBend,
    bendAngle: fitted.bendAngle,
    bendAt: fitted.bendAt,
  };
  if (fitted.bendAngle) {
    // Keep the fold above the corner even when the actual cloth is shorter.
    const pivot = fitted.depth * (fitted.bendAt / 100 - 0.5);
    const bendAt = Math.max(10, Math.min(90, 50 + (100 * pivot) / cloth.depth));
    const offset = pivot - cloth.depth * (bendAt / 100 - 0.5);
    const [dx, dy] = rotate(0, offset, fitted.angle);
    placement.x = round(fitted.x + dx);
    placement.y = round(fitted.y + dy);
    placement.bendAt = round(bendAt);
  }
  const { contacts } = resolveCloth({ ...cloth, ...placement }, graph);
  const reached = contacts.filter((id) => graph.levels.get(id).depth < MAX_LEVELS);
  if (!reached.length) return null;
  if (!reached.includes(placement.on)) placement.on = reached[0];
  const covered = new Set(contacts.map((id) => stackRoot(graph, id).id));
  return {
    placement,
    coversAll: fitted.supportRows.every((id) => covered.has(id)),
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
    ...points
      .map(([x, y], i) => {
        const p = points[(i + 1) % points.length];
        return [p[1] - y, x - p[0]];
      })
      .filter(([x, y]) => Math.abs(x) + Math.abs(y) > 1e-10),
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
  if ((item.wall || item.pins?.some((pin) => pin?.wall !== undefined) ||
      item.hooks?.some((hook) => hook.side !== undefined)) && project.room.kind !== "classroom")
    return "取り付け先の壁がありません";
  if (item.wall || item.hooks || (item.type === "curtain" && (item.on || item.bendAngle)) || (item.type === "sheet" && (item.on || item.pins))) {
    graph ??= supportGraph(project.items, project.room);
    const mesh = item.type === "sheet" ? tapedSheetSurface(item, graph) : clothSurface(item, graph);
    if (mesh.tooShort) return item.hooks ? "暗幕の長さよりフックが離れています" : "シートの寸法より固定点が離れています";
    if (
      mesh.min[0] < -1e-5 ||
      mesh.min[1] < -1e-5 ||
      mesh.max[0] > project.room.width + 1e-5 ||
      mesh.max[1] > project.room.depth + 1e-5
    )
      return "会場の外";
    if (!project.zones.length) return "";
    const allowed = project.zones.filter((z) => z.kind === "allowed"),
      blocked = project.zones.filter((z) => z.kind === "blocked");
    let outside = false;
    for (const face of mesh.faces) {
      const points = face.map((i) => mesh.points[i]);
      if (blocked.some((z) => intersects(points, z))) return "除外範囲と重複";
      if (allowed.length && !coveredByZones(points, allowed)) outside = true;
    }
    return outside ? "設置可能範囲の外" : "";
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
    sheet: 0,
    fog: 0,
    light: 0,
    box: 0,
    anchors: 0,
    deskSteps: 0,
    chairSteps: 0,
  };
  for (const item of project.items) {
    t[item.type]++;
    t.anchors += item.anchors;
    if (item.type === "sheet") t.anchors += sheetPins(item).filter(Boolean).length;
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
  const color = (value) => {
    if (typeof value !== "string" || !/^#[0-9a-f]{6}$/i.test(value)) fail();
    return value;
  };
  const dims = (i, minHeight = 0.05) => ({
    width: num(i.width, 0.05, 20),
    depth: num(i.depth, 0.05, 20),
    height: num(i.height, minHeight, 10),
  });
  const parts = partsRaw.map((p) => {
    const type = p.type === undefined ? "box" : choice(p.type, ["box", "sheet"]);
    return {
      id: id(p.id),
      name: str(p.name, 60),
      ...dims(p, type === "sheet" ? 0.001 : 0.05),
      ...(p.type !== undefined && { type }),
      ...(p.color !== undefined && { color: color(p.color) }),
    };
  });
  const templates = new Map(parts.map((part) => [part.id, part]));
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
      height: num(i.height, type === "curtain" || type === "sheet" ? 0.001 : 0.05, 10),
      angle: num(i.angle, -360, 360),
      pitch: num(i.pitch, 0, 10),
      anchors: num(i.anchors, 0, 500, true),
    };
    if (type === "box" || (type === "sheet" && i.partId !== undefined)) {
      const part = templates.get(i.partId);
      if (!part || (part.type ?? "box") !== type) fail();
      item.partId = i.partId;
    }
    if ((type === "sheet" || type === "box") && i.color !== undefined)
      item.color = color(i.color);
    items.push(item);
    if (!old) {
      if (i.on !== undefined) item.on = str(i.on, 80);
      if ((type === "sheet" || type === "curtain") && i.wall !== undefined) {
        if (item.on || i.pins) fail();
        item.wall = {
          side: num(i.wall?.side, 0, 3, true),
          along: num(i.wall?.along, 0, 1),
          height: num(i.wall?.height, 0, 1),
        };
      }
      if (type === "curtain" && i.hooks !== undefined) {
        if (item.on || item.wall || !Array.isArray(i.hooks) || i.hooks.length !== 2) fail();
        item.hooks = i.hooks.map((hook) => hook?.side === undefined ? {
          x: num(hook?.x, 0, 200), y: num(hook?.y, 0, 200), z: num(hook?.z, 0.05, 10),
        } : {
          side: num(hook.side, 0, 3, true), along: num(hook.along, 0, 1),
          height: num(hook.height, 0.05 / CLASSROOM_WALL_HEIGHT, 1),
        });
      }
      if (type === "sheet" && i.side !== undefined) item.side = num(i.side, 0, 3, true);
      if (type === "sheet" && i.pins !== undefined) {
        if (item.on || !Array.isArray(i.pins) || i.pins.length !== 4 || !i.pins.some(Boolean)) fail();
        item.pins = i.pins.map((pin) => pin === null ? null : {
          ...(pin?.wall === undefined
            ? { base: str(pin?.base, 80), side: num(pin?.side, 0, 3, true) }
            : { wall: num(pin.wall, 0, 3, true) }),
          along: num(pin?.along, 0, 1),
          height: num(pin?.height, 0, 1),
        });
      }
      if (isEffect(type)) {
        item.active = choice(i.active ?? defaults[type].active, [true, false]);
        item.strength = num(i.strength ?? defaults[type].strength, 0, 100);
        item.reach = num(i.reach ?? defaults[type].reach, 0.3, 20);
        if (type === "light") {
          item.color = color(i.color ?? defaults.light.color);
        }
      }
      if (type === "curtain" && i.autoBend === true) item.autoBend = true;
      if (type === "curtain" && i.bendAngle !== undefined)
        item.bendAngle = num(i.bendAngle, -90, 90);
      if (type === "curtain" && i.bendAt !== undefined)
        item.bendAt = num(i.bendAt, 10, 90);
      if (type === "curtain" && i.supportRows !== undefined) {
        if (!Array.isArray(i.supportRows) || i.supportRows.length > MAX_ITEMS)
          fail();
        item.supportRows = [...new Set(i.supportRows.map((id) => str(id, 80)))];
      }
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
  const graph = supportGraph(items, room);
  for (const item of items)
    if (item.pins?.some((pin) => pin && pin.wall === undefined && !canTapeTo(graph.byId.get(pin.base)?.type))) fail();
  repairCurtainAnchors(graph);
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
  if (v.dark !== undefined) view.dark = choice(v.dark, [true, false]);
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
