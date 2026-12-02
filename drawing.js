import {
  corners,
  defaults,
  partColors,
  round,
  placementIssue,
  supportGraph,
  stackRoot,
  rotationRoot,
  clothSurface,
  tapedSheetSurface,
  sheetPinPoint,
  canTapeTo,
  nearestSheetSide,
  CLASSROOM_WALL_HEIGHT,
  wallLength,
  wallPoint,
  curtainHookPoint,
  effectNozzle,
  isEffect,
} from "./model.js?v=28";
import { body, clothFaces } from "./shape.js?v=13";
import { interferences, stageWarnings } from "./interference.js?v=28";

const rad = (n) => (n * Math.PI) / 180;
const TAU = Math.PI * 2;
const palette = {
  box: [partColors.box, "#a093bc", "#87789f"],
  sheet: [partColors.sheet, "#63778d", "#53687f", "#455a72"],
  wood: ["#eac492", "#d1a173", "#bd8b61"],
  trim: ["#e4c5a0", "#af896a", "#a17b5e"],
  metal: ["#819397", "#576c75", "#465e67"],
  lightMetal: ["#c1ccca", "#93a4a4", "#758b8f"],
  teal: ["#7fa8ab", "#5c898e", "#46787e"],
  tealDark: ["#779da2", "#517c80", "#3d686e"],
};
function partPalette(item) {
  const colors = palette[item.type];
  if (!item.color || item.color === colors[0]) return colors;
  const rgb = [1, 3, 5].map((i) => parseInt(item.color.slice(i, i + 2), 16));
  return colors.map((_, i) => `rgb(${rgb.map((v) => Math.round(v * (1 - 0.13 * i))).join(",")})`);
}
function path(ctx, pts, fill, stroke, width = 1) {
  if (!pts.length) return;
  ctx.beginPath();
  ctx.moveTo(...pts[0]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(...pts[i]);
  if (fill) {
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.stroke();
  }
}
function ellipse(ctx, x, y, w, h, color) {
  ctx.beginPath();
  ctx.ellipse(x, y, Math.max(0.01, w), Math.max(0.01, h), 0, 0, TAU);
  ctx.fillStyle = color;
  ctx.fill();
}
function surface(canvas) {
  const w = canvas.clientWidth,
    h = canvas.clientHeight;
  const d = Math.min(2, window.devicePixelRatio || 1);
  if (
    canvas.width !== Math.round(w * d) ||
    canvas.height !== Math.round(h * d)
  ) {
    canvas.width = Math.round(w * d);
    canvas.height = Math.round(h * d);
  }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(d, 0, 0, d, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  return { ctx, w, h };
}
function camera(angle, plan = false, elevation = 31) {
  const a = rad(angle),
    c = Math.cos(a),
    s = Math.sin(a),
    tilt = Math.sin(rad(elevation)),
    vertical = Math.sqrt(1 - tilt ** 2);
  return {
    project: plan
      ? (x, y) => [x, y]
      : (x, y, z = 0) => [c * x - s * y, tilt * (s * x + c * y) - vertical * z],
    depth: (x, y) => s * x + c * y,
    invert: plan
      ? (x, y) => [x, y]
      : (x, y) => [c * x + (s * y) / tilt, -s * x + (c * y) / tilt],
    c,
    s,
    plan,
  };
}
function objectDraw(ctx, item, cam, proj, scale) {
  const a = rad(item.angle),
    ca = Math.cos(a),
    sa = Math.sin(a);
  const w = item.width,
    d = item.depth,
    h = item.height;
  function point(x, y, z = 0) {
    return proj(item.x + x * ca - y * sa, item.y + x * sa + y * ca, z);
  }
  const dx = cam.s * ca + cam.c * sa,
    dy = -cam.s * sa + cam.c * ca;
  function box(x, y, z, ww, dd, hh, col) {
    const x0 = x - ww / 2,
      x1 = x + ww / 2,
      y0 = y - dd / 2,
      y1 = y + dd / 2,
      z1 = z + hh;
    const sideX = dx > 0 ? x1 : x0,
      sideY = dy > 0 ? y1 : y0;
    if (!cam.plan) {
      path(
        ctx,
        [
          point(sideX, y0, z),
          point(sideX, y1, z),
          point(sideX, y1, z1),
          point(sideX, y0, z1),
        ],
        col[2],
      );
      path(
        ctx,
        [
          point(x0, sideY, z),
          point(x1, sideY, z),
          point(x1, sideY, z1),
          point(x0, sideY, z1),
        ],
        col[1],
      );
    }
    path(
      ctx,
      [
        point(x0, y0, z1),
        point(x1, y0, z1),
        point(x1, y1, z1),
        point(x0, y1, z1),
      ],
      col[0],
    );
  }
  function beam(start, end, color, width) {
    path(
      ctx,
      [point(...start), point(...end)],
      null,
      color,
      Math.max(0.55, scale * width),
    );
  }
  const feet = [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ].sort((u, v) => (u[0] - v[0]) * dx * w + (u[1] - v[1]) * dy * d);
  function desk(z) {
    if (scale * Math.max(w, d) < 42) {
      if (!cam.plan)
        for (const [i, j] of feet) {
          const x = i * w * 0.415,
            y = j * d * 0.39;
          beam([x, y, z], [x, y, z + h * 0.94], palette.metal[1], 0.035);
        }
      box(0, 0, z + h * 0.94, w, d, h * 0.06, palette.wood);
      return;
    }
    if (!cam.plan) {
      for (const [i, j] of feet) {
        box(
          i * w * 0.415,
          j * d * 0.39,
          z,
          0.035,
          0.035,
          h * 0.94,
          palette.metal,
        );
        box(i * w * 0.415, j * d * 0.39, z, 0.039, 0.039, h * 0.035, [
          "#566269",
          "#485259",
          "#39474e",
        ]);
      }
      box(0, 0, z + h * 0.8, w * 0.84, d * 0.79, h * 0.14, palette.lightMetal);
    }
    box(0, 0, z + h * 0.94, w, d, h * 0.06, palette.trim);
    box(0, 0, z + h * 0.975, w, d, h * 0.025, palette.wood);
    if (scale * w > 35) {
      const color = "rgba(142,94,44,.14)";
      beam(
        [-w * 0.44, -d * 0.27, z + h + 0.001],
        [w * 0.22, -d * 0.27, z + h + 0.001],
        color,
        0.006,
      );
      beam(
        [-w * 0.12, d * 0.31, z + h + 0.001],
        [w * 0.43, d * 0.31, z + h + 0.001],
        color,
        0.005,
      );
    }
  }
  function chair(z) {
    if (!cam.plan) {
      for (const [i, j] of feet) {
        beam(
          [i * w * 0.36, j * d * 0.33, z + h * 0.51],
          [i * w * 0.44, j * d * 0.4, z + 0.014],
          palette.metal[1],
          Math.min(w * 0.078, 0.035),
        );
      }
      for (const i of [-1, 1])
        beam(
          [i * w * 0.36, d * 0.31, z + h * 0.47],
          [i * w * 0.36, d * 0.41, z + h * 0.95],
          palette.metal[2],
          w * 0.06,
        );
    }
    box(0, -d * 0.05, z + h * 0.5, w * 0.98, d * 0.84, h * 0.054, palette.teal);
    box(0, d * 0.413, z + h * 0.738, w, d * 0.1, h * 0.252, palette.tealDark);
    box(0, d * 0.414, z + h * 0.978, w, d * 0.11, h * 0.022, palette.teal);
  }
  function person() {
    const shirt = ["#df9374", "#cc795d", "#ad604d"],
      pants = ["#667681", "#536470", "#43535e"];
    if (!cam.plan) {
      for (const i of [-1, 1].sort((u, v) => (u - v) * dx)) {
        box(i * w * 0.21, -d * 0.105, 0, w * 0.28, d * 0.7, h * 0.055, [
          "#53616a",
          "#46525d",
          "#39434c",
        ]);
        beam(
          [i * w * 0.2, 0, h * 0.47],
          [i * w * 0.21, 0, h * 0.085],
          pants[i === 1 ? 1 : 2],
          w * 0.26,
        );
      }
      box(0, 0, h * 0.43, w * 0.72, d * 0.72, h * 0.14, pants);
      box(0, 0, h * 0.53, w * 0.75, d * 0.77, h * 0.265, shirt);
      for (const i of [-1, 1]) {
        beam(
          [i * w * 0.47, 0, h * 0.65],
          [i * w * 0.52, -d * 0.1, h * 0.47],
          "#cf9c7e",
          w * 0.17,
        );
        beam(
          [i * w * 0.38, 0, h * 0.755],
          [i * w * 0.48, 0, h * 0.644],
          shirt[i === 1 ? 1 : 0],
          w * 0.23,
        );
      }
      box(0, 0, h * 0.787, w * 0.28, d * 0.42, h * 0.062, [
        "#e7b89b",
        "#d9a78b",
        "#c19277",
      ]);
    } else {
      box(0, 0, 0, w, d, h * 0.8, shirt);
    }
    const [hx, hy] = point(0, 0, h * 0.91),
      rx = Math.min(w * 0.265, h * 0.079) * scale,
      ry = cam.plan ? rx : scale * h * 0.088;
    ellipse(ctx, hx, hy, rx, ry, "#dfb193");
    ellipse(ctx, hx, hy - ry * 0.36, rx * 1.01, ry * 0.72, "#47535c");
  }
  if (item.type === "box") {
    box(0, 0, 0, w, d, h, partPalette(item));
    return;
  }
  if (isEffect(item.type)) {
    const housing = ["#596879", "#3b4657", "#273342"];
    if (item.type === "fog") {
      box(0, 0, 0, w, d, h * 0.8, housing);
      box(0, -d * 0.22, h * 0.8, w * 0.55, d * 0.24, h * 0.2, housing);
      box(0, d * 0.43, h * 0.4, w * 0.46, d * 0.19, h * 0.2,
        ["#9da9b8", "#687789", "#596879"]);
    } else {
      box(0, 0, 0, w, d, h * 0.2, housing);
      box(0, 0, h * 0.2, w * 0.65, d * 0.48, h * 0.28, housing);
      box(0, 0, h * 0.48, w * 0.88, d * 0.9, h * 0.52, housing);
      const lens = item.active ? item.color : "#8192a4";
      box(0, d * 0.44, h * 0.62, w * 0.59, d * 0.13, h * 0.29, [lens, lens, lens]);
    }
    return;
  }
  if (item.type === "person") {
    person();
    return;
  }
  if (item.type === "lectern") {
    box(0, 0, 0, w * 0.91, d * 0.87, h * 0.08, [
      "#b0997b",
      "#927e65",
      "#776650",
    ]);
    box(0, 0, h * 0.08, w * 0.94, d * 0.9, h * 0.85, [
      "#d5ba91",
      "#c3a27a",
      "#ad8e69",
    ]);
    if (dy > 0 && !cam.plan) {
      box(0, d * 0.455, h * 0.19, w * 0.78, d * 0.018, h * 0.62, [
        "#d5b68c",
        "#caae88",
        "#b69875",
      ]);
      beam(
        [-w * 0.35, d * 0.466, h * 0.72],
        [w * 0.35, d * 0.466, h * 0.72],
        "#b09470",
        0.009,
      );
    }
    box(0, 0, h * 0.93, w, d, h * 0.07, palette.wood);
    return;
  }
  if (item.type === "locker") {
    const steel = ["#c5d0d3", "#93a6ad", "#7e939b"];
    box(0, 0, 0, w * 0.95, d * 0.95, h * 0.045, [
      "#8c9da4",
      "#788a93",
      "#6c7d85",
    ]);
    box(0, 0, h * 0.045, w, d, h * 0.955, steel);
    if (!cam.plan && dy > 0) {
      const cell = w,
        x = 0,
        y = d * 0.505;
      box(x, y, h * 0.07, cell * 0.94, d * 0.024, h * 0.89, [
        "#ccd6d9",
        "#aec0c5",
        "#91a5ad",
      ]);
      for (let j = 0; j < 3; j++)
        beam(
          [x - cell * 0.25, y + d * 0.015, h * (0.83 + j * 0.024)],
          [x + cell * 0.25, y + d * 0.015, h * (0.83 + j * 0.024)],
          "#758b94",
          0.008,
        );
      beam(
        [x - cell * 0.28, y + d * 0.018, h * 0.49],
        [x - cell * 0.28, y + d * 0.018, h * 0.57],
        "#536c78",
        0.016,
      );
    }
    return;
  }
  if (item.type === "desk") desk(0);
  else if (item.type === "chair") chair(0);
}
const clothColors = ["#40434c", "#383b44", "#32353e", "#2a2d36"];
function projectCloth(mesh, cam, screen) {
  // Only the screen coordinates and painter's order depend on the camera.
  const points = mesh.points.map((p) => screen(...p));
  const faces = [];
  for (const face of clothFaces(mesh)) {
    const [nx, ny, nz] = face.normal;
    if (cam.plan && Math.abs(nz) < 1e-8) continue;
    const light = 0.35 * nx + 0.5 * ny + 0.8 * nz;
    const shade =
      cam.plan || light > 0.56 ? 0 : light > 0.12 ? 1 : light > -0.32 ? 2 : 3;
    faces.push({
      indices: face.indices,
      shade,
      depth: cam.depth(face.x, face.y),
      back:
        !cam.plan &&
        (face.max[2] < 0.0001 ||
          (Math.abs(nz) < 0.15 && cam.depth(nx, ny) < 0)),
    });
  }
  if (!cam.plan) faces.sort((a, b) => a.depth - b.depth);
  return { points, faces };
}
function drawCloth(ctx, paint, layer = "all", warning = false, colors = clothColors) {
  let shade = -1;
  function flush() {
    if (shade < 0) return;
    ctx.fillStyle = ctx.strokeStyle = warning
      ? ["#814047", "#794047", "#6b363f", "#562c34"][shade]
      : colors[shade];
    ctx.fill();
    ctx.lineWidth = 0.45;
    ctx.stroke();
  }
  for (const face of paint.faces) {
    if ((layer === "back" && !face.back) || (layer === "front" && face.back))
      continue;
    if (face.shade !== shade) {
      flush();
      ctx.beginPath();
      shade = face.shade;
    }
    const [i, j, k] = face.indices,
      a = paint.points[i],
      b = paint.points[j],
      c = paint.points[k];
    const flip = (b[0] - a[0]) * (c[1] - a[1]) < (b[1] - a[1]) * (c[0] - a[0]);
    ctx.moveTo(...a);
    ctx.lineTo(...(flip ? c : b));
    ctx.lineTo(...(flip ? b : c));
    ctx.closePath();
  }
  flush();
  return paint.points;
}
function paintTape(ctx, mesh, project, scale) {
  for (const segment of mesh.tape ?? []) {
    const points = segment.map((p) => project(...p));
    const width = Math.max(2, Math.min(8, scale * 0.035));
    path(ctx, points, null, "#463f30", width + 1);
    path(ctx, points, null, "#eac983", width);
  }
}
export function drawThumb(canvas, type, dimensions = defaults[type]) {
  const { ctx, w, h } = surface(canvas);
  if (!w || !h) return;
  const item = {
    type,
    ...dimensions,
    angle: type === "person" ? 12 : 0,
    x: 0,
    y: 0,
  };
  const cam = camera(36);
  const base = {
    ...item,
    type: "desk",
    id: "base",
    width: item.width * 0.8,
    depth: 0.55,
    height: 0.9,
  };
  const sheet = { ...item, id: "sheet", on: "base" };
  const mesh =
    type === "curtain"
      ? clothSurface(sheet, supportGraph([base, sheet]))
      : type === "sheet" ? tapedSheetSurface(sheet, supportGraph([base, sheet])) : null;
  const points = mesh
    ? mesh.points.map((p) => cam.project(...p))
    : corners(item).flatMap(([x, y]) => [
        cam.project(x, y),
        cam.project(x, y, item.height),
      ]);
  const xs = points.map((p) => p[0]),
    ys = points.map((p) => p[1]);
  const minX = Math.min(...xs),
    maxX = Math.max(...xs),
    minY = Math.min(...ys),
    maxY = Math.max(...ys);
  const scale = Math.min((w * 0.8) / (maxX - minX), (h * 0.82) / (maxY - minY));
  const ox = w / 2 - ((maxX + minX) * scale) / 2,
    oy = h / 2 - ((minY + maxY) * scale) / 2;
  const p = (x, y, z = 0) => {
    const [a, b] = cam.project(x, y, z);
    return [ox + a * scale, oy + b * scale];
  };
  ellipse(ctx, ox, oy + 1, w * 0.27, h * 0.065, "rgba(67,88,105,.09)");
  if (mesh) {
    drawCloth(ctx, projectCloth(mesh, cam, p), "all", false, type === "sheet" ? partPalette(item) : clothColors);
    paintTape(ctx, mesh, p, scale);
  }
  else objectDraw(ctx, item, cam, p, scale);
}
// Camera changes reuse the support graph and collision report. A snapshot
// also detects in-place edits made by pointer gestures and numeric inputs.
const sceneCache = new WeakMap();
const geometryFields = [
  "id",
  "on",
  "type",
  "x",
  "y",
  "angle",
  "width",
  "depth",
  "height",
  "pitch",
  "supportRows",
  "bendAngle",
  "bendAt",
  "side",
  "pins",
  "wall",
  "reach",
];
function sceneGraph(items, room) {
  const cached = sceneCache.get(items);
  if (
    cached &&
    cached.graph.room === room &&
    cached.snapshot.length === items.length &&
    items.every((item, i) => {
      const row = cached.snapshot[i];
      return (
        row.item === item &&
        geometryFields.every((key, k) => item[key] === row.values[k])
      );
    })
  )
    return cached.graph;
  const graph = supportGraph(items, room);
  sceneCache.set(items, {
    graph,
    snapshot: items.map((item) => ({
      item,
      values: geometryFields.map((key) => item[key]),
    })),
  });
  return graph;
}
function stageEffects(ctx, project, graph, stage, screen, scale, floor, w, h) {
  const { room, view, items } = project;
  if (view.dark) {
    ctx.fillStyle = "rgba(8, 14, 28, .80)";
    ctx.fillRect(0, 0, w, h);
  }
  const effects = [];
  for (const item of items) {
    if (!isEffect(item.type) || !item.active || !item.strength) continue;
    const { x, y, z, dx, dy } = effectNozzle(item, graph);
    if (x < 0 || x > room.width || y < 0 || y > room.depth) continue;
    const roomEdge = (position, direction, limit) =>
      direction > 1e-8 ? (limit - position) / direction :
        direction < -1e-8 ? -position / direction : Infinity;
    const reach = Math.min(item.reach, roomEdge(x, dx, room.width), roomEdge(y, dy, room.depth),
      stage.fog.get(item.id)?.distance ?? Infinity);
    if (reach < 0.02) continue;
    effects.push({ item, x, y, z, dx, dy, reach, power: item.strength / 100 });
  }
  const lights = effects.filter(({ item }) => item.type === "light");
  const fogs = effects.filter(({ item }) => item.type === "fog");
  const alpha = (color, opacity) => color + Math.round(255 * Math.min(1, opacity)).toString(16).padStart(2, "0");
  function glow(x, y, rx, ry, color, power, angle = 0) {
    if (rx < 0.01 || ry < 0.01 || x + rx < 0 || x - rx > w || y + rx < 0 || y - rx > h) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.scale(rx, ry);
    const fill = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    fill.addColorStop(0, alpha(color, power));
    fill.addColorStop(0.45, alpha(color, power * 0.48));
    fill.addColorStop(1, alpha(color, 0));
    ctx.fillStyle = fill;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }
  ctx.save();
  path(ctx, floor.map((p) => screen(...p)), "transparent");
  ctx.clip();
  for (const { item, x, y, dx, dy, reach, power } of lights) {
    const spot = reach * 0.87;
    const [sx, sy] = screen(x + dx * spot, y + dy * spot, 0);
    glow(sx, sy, scale * (0.22 + reach * 0.22), scale * (0.11 + reach * 0.135),
      item.color, power * (view.dark ? 0.68 : 0.32));
  }
  ctx.restore();
  for (const { x, y, z, dx, dy, reach, power } of fogs) {
    const a = screen(x, y, z), b = screen(x + dx, y + dy, z);
    const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
    for (let n = 0; n < 11; n++) {
      const t = (n + 1) / 12, forward = reach * t;
      const lateral = Math.sin(n * 2.39) * (0.05 + 0.31 * forward);
      const px = Math.max(0, Math.min(room.width, x + dx * forward - dy * lateral));
      const py = Math.max(0, Math.min(room.depth, y + dy * forward + dx * lateral));
      const pz = Math.max(0.06, z * (1 - t * 0.54) + Math.sin(n * 1.9) * 0.11 * t);
      const [sx, sy] = screen(px, py, pz);
      const tint = lights.find((light) => {
        const u = px - light.x, v = py - light.y;
        const d = u * light.dx + v * light.dy;
        return d >= 0 && d <= light.reach && Math.abs(u * light.dy - v * light.dx) < 0.16 + d * 0.22;
      });
      glow(sx, sy, scale * (0.18 + forward * 0.32), scale * (0.09 + forward * 0.14),
        tint?.item.color ?? "#dce8f3", power * (view.dark ? 0.36 : 0.45) * (1 - t * 0.5), angle);
    }
  }
  for (const { item, x, y, z, dx, dy, reach, power } of lights) {
    const a = screen(x, y, z), end = screen(x + dx * reach, y + dy * reach, Math.max(0.06, z - reach * 0.18));
    const length = Math.hypot(end[0] - a[0], end[1] - a[1]);
    const half = Math.min(scale * (0.1 + reach * 0.21), length * 0.58);
    const nx = -(end[1] - a[1]) / (length || 1), ny = (end[0] - a[0]) / (length || 1);
    const beam = ctx.createLinearGradient(...a, ...end);
    beam.addColorStop(0, alpha(item.color, power * (view.dark ? 0.46 : 0.19)));
    beam.addColorStop(0.38, alpha(item.color, power * (view.dark ? 0.27 : 0.12)));
    beam.addColorStop(1, alpha(item.color, 0));
    path(ctx, [a, [end[0] + nx * half, end[1] + ny * half],
      [end[0] - nx * half, end[1] - ny * half]], beam);
    glow(...a, Math.max(6, scale * 0.34), Math.max(6, scale * 0.34), item.color, power * 0.85);
    ellipse(ctx, ...a, Math.max(1.8, scale * 0.035), Math.max(1.8, scale * 0.035), item.color);
  }
}
export function drawScene(canvas, project, selected, options = {}) {
  const { ctx, w, h } = surface(canvas);
  if (!w || !h) return;
  const { room: r, view: v } = project,
    plan = v.mode === "2d",
    dark = !plan && v.dark,
    cam = camera(v.angle, plan, v.elevation);
  const rw = r.width,
    rd = r.depth,
    high = r.kind === "classroom" && !plan ? CLASSROOM_WALL_HEIGHT : 0;
  const quad = (x, y, ww, dd) => [
    [x, y],
    [x + ww, y],
    [x + ww, y + dd],
    [x, y + dd],
  ];
  const graph = sceneGraph(project.items, r),
    collisions = interferences(graph),
    stage = stageWarnings(r, graph);
  let rangeIssues = 0;
  const floor = quad(0, 0, rw, rd);
  const ext = floor.flatMap(([x, y]) => [
    cam.project(x, y, -0.16),
    cam.project(x, y, high),
  ]);
  const gap = Math.min(0.55, Math.min(rw, rd) * 0.13) + (plan ? 0.04 : 0);
  const dimX = plan || cam.s > 0 ? rw + gap : -gap,
    dimY = plan || cam.c > 0 ? rd + gap : -gap;
  if (plan && v.dims) ext.push(cam.project(dimX, 0), cam.project(0, dimY));
  if (!plan)
    for (const i of project.items) {
      const top = graph.levels.get(i.id).z + i.height;
      if (top > high) ext.push(cam.project(i.x, i.y, top));
    }
  const xx = ext.map((p) => p[0]),
    yy = ext.map((p) => p[1]);
  const xmin = Math.min(...xx),
    xmax = Math.max(...xx),
    ymin = Math.min(...yy),
    ymax = Math.max(...yy);
  const insetX = w < 500 ? 28 : Math.min(92, w * 0.095),
    insetY = h < 350 ? 39 : Math.min(78, h * 0.13);
  const scale =
    options.fixedFrame?.scale ??
    Math.min(
      (w - 2 * insetX) / (xmax - xmin),
      (h - 2 * insetY) / (ymax - ymin),
    ) * v.zoom;
  const ox =
    options.fixedFrame?.ox ?? w / 2 - ((xmin + xmax) * scale) / 2 + v.panX * w;
  const oy =
    options.fixedFrame?.oy ??
    h / 2 - ((ymin + ymax) * scale) / 2 + v.panY * h + (h > 430 ? 5 : 0);
  const project2 = (x, y, z = 0) => {
    const [u, t] = cam.project(x, y, z);
    return [ox + u * scale, oy + t * scale];
  };
  const world = (x, y, z = 0) =>
    cam.invert((x - ox) / scale, (y - oy) / scale - cam.project(0, 0, z)[1]);
  const polygon = (points, fill, stroke, lw) =>
    path(
      ctx,
      points.map((p) => project2(...p)),
      fill,
      stroke,
      lw,
    );
  const line = (a, b, color, lw = 1) => polygon([a, b], null, color, lw);
  const pointZ = (p, z) => [...p, z];
  if (!plan) {
    ctx.save();
    ctx.shadowBlur = 22;
    ctx.shadowColor = "rgba(49,67,80,.22)";
    ctx.shadowOffsetY = 10;
    polygon(
      floor.map((p) => pointZ(p, -0.15)),
      "#c8d1d3",
    );
    ctx.restore();
    for (let i = 0; i < 4; i++) {
      const a = floor[i],
        b = floor[(i + 1) % 4];
      polygon(
        [pointZ(a, -0.15), pointZ(b, -0.15), b, a],
        i % 2 ? "#b5c0c2" : "#c2cbce",
      );
    }
  }
  polygon(floor, r.kind === "outdoor" ? "#e5eddd" : "#f0eae0", "#b4bdbd", 1);
  if (!plan && r.kind === "classroom") {
    const step = Math.max(0.38, rd / 60);
    for (let y = 0, row = 0; y < rd; y += step, row++) {
      if (row % 3 === 0)
        polygon(
          quad(0, y, rw, Math.min(step, rd - y)),
          "rgba(200,184,154,.075)",
        );
      line([0, y], [rw, y], "rgba(171,154,130,.24)", 0.75);
      const board = Math.max(2, rw / 10);
      for (let x = ((row % 3) * board) / 3; x < rw; x += board)
        line([x, y], [x, Math.min(rd, y + step)], "rgba(171,154,130,.22)", 0.7);
    }
  }
  if (v.grid) {
    let step = 0.5;
    while (Math.max(rw, rd) / step > 70) step *= 2;
    ctx.save();
    ctx.setLineDash(plan ? [] : [1, 3]);
    for (let x = step; x < rw; x += step)
      line([x, 0], [x, rd], "rgba(112,133,145,.25)", 0.7);
    for (let y = step; y < rd; y += step)
      line([0, y], [rw, y], "rgba(112,133,145,.25)", 0.7);
    ctx.restore();
  }
  const visibleWalls = [];
  if (r.kind === "classroom" && !plan) {
    // Only the two far walls are drawn so each camera angle keeps the floor visible.
    const farX = cam.s >= 0 ? 0 : rw,
      farY = cam.c >= 0 ? 0 : rd;
    for (const side of [farX === 0 ? 1 : 3, farY === 0 ? 0 : 2]) {
      const points = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([along, height]) =>
        wallPoint(r, { side, along, height }));
      visibleWalls.push({ side, points });
    }
    const wall = (alongX, fixed, len) => {
      const at = (u, z) => (alongX ? [u, fixed, z] : [fixed, u, z]);
      const rect = (l, b, rr, t, fill, stroke) =>
        polygon([at(l, b), at(rr, b), at(rr, t), at(l, t)], fill, stroke, 0.8);
      rect(0, 0, len, high, alongX ? "#e4e9e6" : "#d9e3e5", "#a9b7ba");
      rect(0, 0, len, 0.085, alongX ? "#b2c0be" : "#a5b6ba");
      rect(0, high - 0.048, len, high, "#f7f9f6", "#bdc8c8");
      if (alongX && farY === 0 && len >= 2.4) {
        const l = len * 0.18,
          rr = len * 0.76,
          b = 0.77,
          t = 1.69;
        rect(l + 0.023, b - 0.043, rr + 0.023, t - 0.043, "#a9b7ad");
        rect(l, b, rr, t, "#b6a38b", "#9c907d");
        rect(l + 0.044, b + 0.045, rr - 0.044, t - 0.045, "#51756c");
        rect(l + 0.065, b + 0.065, rr - 0.065, t - 0.065, "#53776e");
        rect(l - 0.035, b - 0.03, rr + 0.035, b + 0.032, "#c4b398");
        rect(rr - 0.5, b + 0.032, rr - 0.29, b + 0.055, "#e8e7d8");
      }
      if (!alongX && farX === 0 && len >= 2) {
        const count = Math.max(1, Math.min(5, Math.floor(len / 1.45))),
          l = 0.09 * len,
          rr = 0.91 * len;
        rect(l - 0.055, 0.65, rr + 0.055, 1.74, "#a4b5b9");
        rect(l, 0.7, rr, 1.7, "#c2dce1");
        for (let j = 0; j < count; j++) {
          const s = l + (j * (rr - l)) / count,
            e = s + (rr - l) / count;
          rect(s + 0.028, 0.73, e - 0.028, 1.65, j % 2 ? "#c4dde2" : "#cce3e5");
          polygon(
            [
              at(s + 0.03, 0.95),
              at(s + 0.03, 1.2),
              at(e - 0.03, 1.61),
              at(e - 0.03, 1.36),
            ],
            "rgba(245,252,251,.34)",
          );
          rect(s - 0.015, 0.7, s + 0.019, 1.69, "#eff3ee");
        }
        rect(l, 0.99, rr, 1.017, "#f1f5ef");
        rect(l - 0.075, 0.64, rr + 0.075, 0.684, "#f6f6ec");
      }
    };
    wall(false, farX, rd);
    wall(true, farY, rw);
  }
  if (v.zones)
    for (const zone of project.zones) {
      const ok = zone.kind === "allowed",
        points = quad(zone.x, zone.y, zone.width, zone.depth).map((p) =>
          project2(...p),
        );
      ctx.save();
      ctx.setLineDash([6, 4]);
      path(
        ctx,
        points,
        ok ? "rgba(37,109,224,.09)" : "rgba(205,97,58,.15)",
        ok ? "#5786bf" : "#c07558",
        1.5,
      );
      ctx.restore();
    }
  function dimension(a, b, label) {
    const p = project2(...a),
      q = project2(...b),
      ang = Math.atan2(q[1] - p[1], q[0] - p[0]);
    ctx.save();
    ctx.translate(...p);
    ctx.rotate(ang);
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]),
      color = dark ? "#9caecc" : "#8494a0";
    path(
      ctx,
      [
        [0, 0],
        [len, 0],
      ],
      null,
      color,
      0.85,
    );
    for (const x of [0, len])
      path(
        ctx,
        [
          [x - 2.5, 4],
          [x + 2.5, -4],
        ],
        null,
        color,
        1,
      );
    ctx.translate(len / 2, 0);
    if (Math.cos(ang) < 0) ctx.rotate(Math.PI);
    ctx.font = "500 " + (w < 480 ? 11 : 13) + "px Bahnschrift, sans-serif";
    const width = ctx.measureText(label).width + 10;
    ctx.fillStyle = dark ? "#303747" : "#f3f6f9";
    ctx.fillRect(-width / 2, -8, width, 16);
    ctx.fillStyle = dark ? "#d5e2f3" : "#526778";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, 0, 1);
    ctx.restore();
  }
  function dimensions() {
    if (!v.dims) return;
    const f = (n) => (Number.isInteger(n) ? n.toFixed(1) : String(n));
    dimension([0, dimY], [rw, dimY], f(rw) + " m");
    dimension([dimX, 0], [dimX, rd], f(rd) + " m");
  }
  if (!dark) dimensions();
  const ordered = [],
    hits = [];
  const byDepth = (a, b) => cam.depth(a.x, a.y) - cam.depth(b.x, b.y);
  function visit(item) {
    ordered.push(item);
    for (const child of [...(graph.children.get(item.id) ?? [])].sort(byDepth))
      visit(child);
  }
  [...graph.roots].sort(byDepth).forEach(visit);
  const positions = new Map(ordered.map((item, n) => [item.id, n]));
  const early = new Map(),
    late = new Map(),
    scheduled = new Set(),
    floorSheets = new Set();
  function schedule(map, n, item) {
    if (!map.has(n)) map.set(n, []);
    map.get(n).push(item);
  }
  for (const item of ordered) {
    if (item.type === "sheet" && item.pins) {
      const indices = item.pins.filter(Boolean).map((pin) => positions.get(pin.base)).filter(Number.isInteger);
      if (indices.length) {
        scheduled.add(item.id);
        schedule(late, Math.max(...indices), item);
      }
      continue;
    }
    if (item.type !== "curtain" || !item.on) continue;
    const supports = clothSurface(item, graph).beneath;
    const indices = supports.map((id) => positions.get(id));
    if (!indices.length) continue;
    scheduled.add(item.id);
    schedule(
      early,
      Math.min(...supports.map((id) => positions.get(stackRoot(graph, id).id))),
      item,
    );
    schedule(late, Math.max(...indices), item);
  }
  if (!plan)
    for (const item of graph.roots) {
      if (item.pins || item.wall || item.hooks) continue;
      ctx.save();
      ctx.shadowBlur = Math.min(7, scale * 0.055);
      ctx.shadowColor = "rgba(53,67,71,.19)";
      polygon(
        corners(item).map(([x, y]) => [x + 0.06, y + 0.035]),
        "rgba(83,88,82,.13)",
      );
      ctx.restore();
    }
  const projected = new Map();
  function paintSheet(item, layer) {
    if (!projected.has(item.id))
      projected.set(
        item.id,
        projectCloth(clothSurface(item, graph), cam, project2),
      );
    return drawCloth(
      ctx,
      projected.get(item.id),
      layer,
      collisions.members.has(item.id),
    );
  }
  function drawItem(item) {
    const { z, depth } = graph.levels.get(item.id);
    const base = corners(item);
    const atHeight = (x, y, dz = 0) => project2(x, y, z + dz);
    const top = base.map(([x, y]) => atHeight(x, y, item.height));
    let coords;
    let edge;
    if (item.type === "curtain") {
      coords = paintSheet(item, scheduled.has(item.id) ? "front" : "all");
      const hooks = item.hooks && clothSurface(item, graph).hooks;
      if (hooks) {
        edge = hooks.map((hook) => project2(...hook));
        if (plan) path(ctx, edge, null, clothColors[0], 4);
        for (const point of edge) {
          ellipse(ctx, ...point, 4, 4, "#34485a");
          ellipse(ctx, ...point, 2, 2, "#d6e3eb");
        }
      } else if (plan && item.wall && r.kind === "classroom") {
        edge = coords.slice(0, 2);
        path(ctx, edge, null, clothColors[0], 4);
      }
    } else if (item.type === "sheet") {
      const mesh = tapedSheetSurface(item, graph);
      const paint = projectCloth(mesh, cam, project2);
      const colors = partPalette(item);
      projected.set(item.id, paint);
      coords = drawCloth(ctx, paint, "all", collisions.members.has(item.id), colors);
      if (plan && mesh.tape) {
        edge = mesh.rim ? mesh.rim.slice(0, 2).map((p) => project2(...p)) : coords.slice(0, 2);
        path(ctx, edge, null, colors[1], 3);
      }
      paintTape(ctx, mesh, project2, scale);
    } else {
      objectDraw(ctx, item, cam, atHeight, scale);
      coords = [...base.map(([x, y]) => atHeight(x, y)), ...top];
    }
    const outline = hull(coords);
    hits.push({
      id: item.id,
      polygon: outline,
      top,
      cloth: projected.get(item.id),
      edge,
    });
    const selectedHere =
        item.id === selected || options.activeIds?.has(item.id),
      issue = placementIssue(project, item, graph),
      stageIssue = stage.floorCurtains.has(item.id) ||
        (stage.fog.has(item.id) && stage.fog.get(item.id).type !== "sheet");
    if (issue) rangeIssues++;
    if (selectedHere || issue || stageIssue) {
      ctx.save();
      ctx.setLineDash(selectedHere ? [] : [3, 2]);
      path(
        ctx,
        [...outline, outline[0]],
        null,
        selectedHere ? "#216bca" : stageIssue ? "#bf3138" : "#b65e3a",
        2,
      );
      ctx.restore();
    }
    if (
      plan &&
      depth > 1 &&
      item.type !== "curtain" &&
      item.type !== "sheet" &&
      !graph.children.has(item.id)
    ) {
      const [x, y] = project2(item.x, item.y);
      ellipse(ctx, x, y, 9, 9, "#345a72");
      ctx.font = "bold 11px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#fff";
      ctx.fillText(depth, x, y);
    }
  }
  for (const item of ordered)
    if ((item.type === "curtain" || item.type === "sheet") && !item.on && !item.hooks && !scheduled.has(item.id)) {
      floorSheets.add(item.id);
      drawItem(item);
    }
  ordered.forEach((item, n) => {
    if (!plan)
      for (const cloth of early.get(n) ?? []) paintSheet(cloth, "back");
    if (!scheduled.has(item.id) && !floorSheets.has(item.id)) drawItem(item);
    for (const cloth of late.get(n) ?? []) drawItem(cloth);
  });
  if (!plan) {
    stageEffects(ctx, project, graph, stage, project2, scale, floor, w, h);
    if (dark) {
      dimensions();
      for (const hit of hits)
        if (hit.id === selected || options.activeIds?.has(hit.id))
          path(ctx, [...hit.polygon, hit.polygon[0]], null, "#a6d2ff", 2);
    }
  }
  if (plan) {
    for (const stroke of project.memos) {
      const pts = stroke.points.map(([x, y]) => project2(x, y)),
        size = stroke.width * scale;
      if (pts.length === 1)
        ellipse(ctx, ...pts[0], size / 2, size / 2, stroke.color);
      else path(ctx, pts, null, stroke.color, size);
    }
  }
  // Paint warnings after all furniture so overlaps stay visible on selected
  // objects and on the lower members of a stack.
  if (collisions.pairs) {
    ctx.save();
    ctx.setLineDash([6, 3]);
    for (const h of hits)
      if (!h.cloth && collisions.members.has(h.id)) {
        path(
          ctx,
          [...h.polygon, h.polygon[0]],
          "rgba(191,49,56,.10)",
          "#bf3138",
          2.5,
        );
      }
    ctx.restore();
  }
  const dragged = options.dragged && graph.byId.get(options.dragged);
  const targets = new Set(
    dragged?.type === "curtain" && options.target
      ? clothSurface(dragged, graph).contacts
      : [],
  );
  if (options.target) targets.add(options.target);
  const wallTarget = visibleWalls.find((wall) => wall.side === options.wallTarget);
  if (wallTarget) {
    ctx.save();
    ctx.setLineDash([5, 3]);
    polygon(wallTarget.points, "rgba(35,135,99,.12)", "#19744d", 2);
    ctx.restore();
  }
  for (const target of hits.filter((h) => targets.has(h.id))) {
    ctx.save();
    ctx.setLineDash([5, 3]);
    path(
      ctx,
      [...target.top, target.top[0]],
      "rgba(35,135,99,.16)",
      "#19744d",
      2.5,
    );
    ctx.restore();
  }
  if (options.marquee) {
    const [[x, y], [x1, y1]] = options.marquee;
    ctx.fillStyle = "rgba(36,95,206,.10)";
    ctx.strokeStyle = "#245fce";
    ctx.fillRect(x, y, x1 - x, y1 - y);
    ctx.strokeRect(x, y, x1 - x, y1 - y);
  }
  if (options.measurePoints?.length) {
    const points = options.measurePoints.map((point) => project2(...point));
    const color = dark ? "#a6d2ff" : "#245fce";
    if (points.length === 2) {
      path(ctx, points, null, "#fff", 4);
      path(ctx, points, null, color, 2);
    }
    points.forEach(([x, y], index) => {
      ellipse(ctx, x, y, 9, 9, "#fff");
      ellipse(ctx, x, y, 7.5, 7.5, dark ? "#305c9d" : color);
      ctx.fillStyle = "#fff";
      ctx.font = "600 10px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(index + 1), x, y);
    });
  }
  let handle = null;
  const item = selected && project.items.find((i) => i.id === selected);
  const hooks = options.curtainHooks ?? item?.hooks;
  if (hooks) {
    const points = hooks.map((hook) => curtainHookPoint(r, hook)).map((point) => point && project2(...point));
    if (options.curtainHooks && points.every(Boolean)) {
      ctx.save();
      ctx.setLineDash([5, 3]);
      path(ctx, points, null, "#245fce", 2);
      ctx.restore();
    }
    points.forEach((point, index) => {
      if (!point) return;
      const [x, y] = point;
      ellipse(ctx, x, y, 10, 10, "#fff");
      ellipse(ctx, x, y, 8, 8, options.hookEnd === index ? "#245fce" : "#34485a");
      ctx.fillStyle = "#fff";
      ctx.font = "600 10px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(index === 0 ? "A" : "B", x, y);
    });
  }
  if (item?.pins) {
    const { fixed } = tapedSheetSurface(item, graph);
    for (const [index, pin] of (fixed ?? []).entries()) {
      if (!pin) continue;
      const p = project2(...pin);
      const active = index === options.tapeCorner;
      ellipse(ctx, ...p, 5.5, 5.5, active ? "#2461c9" : "#aa7625");
      ellipse(ctx, ...p, 2.6, 2.6, "#fff4cb");
    }
  }
  if (item && !item.wall && !hooks && !(item.type === "sheet" && (item.on || item.pins)) && options.handles !== false) {
    const z =
        item.type === "curtain"
          ? clothSurface(item, graph).max[2]
          : graph.levels.get(item.id).z + item.height,
      pivot = rotationRoot(graph, item),
      center = project2(pivot.x, pivot.y, z);
    const angle = rad(item.angle),
      dir = project2(pivot.x + Math.cos(angle), pivot.y + Math.sin(angle), z);
    const len = Math.hypot(dir[0] - center[0], dir[1] - center[1]);
    const dx = (dir[0] - center[0]) / len,
      dy = (dir[1] - center[1]) / len;
    const extent = Math.max(
      ...hits
        .find((h) => h.id === selected)
        .polygon.map(([x, y]) => (x - center[0]) * dx + (y - center[1]) * dy),
    );
    const reach = Math.max(36, extent + 26);
    let x = center[0] + dx * reach,
      y = center[1] + dy * reach;
    const visibleCenter =
      center[0] >= 0 && center[0] <= w && center[1] >= 0 && center[1] <= h;
    if (visibleCenter && (x < 23 || x > w - 23 || y < 23 || y > h - 23)) {
      x = Math.max(23, Math.min(w - 23, center[0] - dx * reach));
      y = Math.max(23, Math.min(h - 23, center[1] - dy * reach));
    }
    handle = { x, y, center };
    ctx.save();
    ctx.setLineDash([3, 3]);
    path(ctx, [center, [x, y]], null, "#245fce", 1.7);
    ctx.restore();
    ellipse(ctx, ...center, 3, 3, "#245fce");
  }
  function surfacePoint(x, y, points) {
    const [a, ...rest] = points.map((p) => project2(...p));
    for (let i = 1; i < rest.length; i++) {
      const b = rest[i - 1], c = rest[i];
      const ux = b[0] - a[0], uy = b[1] - a[1];
      const vx = c[0] - a[0], vy = c[1] - a[1];
      const det = ux * vy - vx * uy;
      if (Math.abs(det) < 1e-8) continue;
      const u = ((x - a[0]) * vy - (y - a[1]) * vx) / det;
      const v = (ux * (y - a[1]) - uy * (x - a[0])) / det;
      if (u >= -1e-7 && v >= -1e-7 && u + v <= 1 + 1e-7) {
        const z = points[0][2] * (1 - u - v) + points[i][2] * u + points[i + 1][2] * v;
        return [...world(x, y, z), z];
      }
    }
    return null;
  }
  function wallMountAt(x, y) {
    for (const { side, points } of visibleWalls) {
      const point = surfacePoint(x, y, points);
      if (!point) continue;
      return {
        side,
        along: Math.max(0, Math.min(1, point[side % 2] / wallLength(r, side))),
        height: Math.max(0, Math.min(1, point[2] / high)),
      };
    }
    return null;
  }
  function measurePoint(x, y) {
    let nearest = [...world(x, y), 0];
    if (plan) return nearest;
    const consider = (points) => {
      const point = surfacePoint(x, y, points);
      // Along one orthographic sightline the higher point is closer.
      if (point && point[2] > nearest[2]) nearest = point;
    };
    for (const wall of visibleWalls) consider(wall.points);
    for (const hit of hits) {
      if (!contains(hit.polygon, x, y)) continue;
      const item = graph.byId.get(hit.id);
      if (hit.cloth) {
        const mesh = item.type === "sheet" ? tapedSheetSurface(item, graph) : clothSurface(item, graph);
        for (const face of clothFaces(mesh)) consider(face.points);
      } else {
        for (const box of body(item, graph.levels.get(item.id).z).boxes) {
          const [cx, cy, cz] = box.center, [w, d, h] = box.half;
          const at = (u, v, z) => [cx + u * box.c - v * box.s, cy + u * box.s + v * box.c, cz + z];
          consider([at(-w, -d, h), at(w, -d, h), at(w, d, h), at(-w, d, h)]);
          for (const sign of [-1, 1]) {
            consider([at(sign * w, -d, -h), at(sign * w, d, -h), at(sign * w, d, h), at(sign * w, -d, h)]);
            consider([at(-w, sign * d, -h), at(w, sign * d, -h), at(w, sign * d, h), at(-w, sign * d, h)]);
          }
        }
      }
    }
    return nearest;
  }
  return {
    world,
    collisions,
    stage,
    rangeIssues,
    screen: project2,
    measurePoint,
    wallMountAt,
    handle,
    inRect: (a, b) => {
      const loX = Math.min(a[0], b[0]),
        hiX = Math.max(a[0], b[0]),
        loY = Math.min(a[1], b[1]),
        hiY = Math.max(a[1], b[1]);
      return hits
        .filter((hit) => {
          const xs = hit.polygon.map((p) => p[0]),
            ys = hit.polygon.map((p) => p[1]);
          return (
            Math.min(...xs) >= loX &&
            Math.max(...xs) <= hiX &&
            Math.min(...ys) >= loY &&
            Math.max(...ys) <= hiY
          );
        })
        .map((hit) => hit.id);
    },
    surface: (x, y, accept) =>
      hits.findLast((i) => accept(i.id) && contains(i.top, x, y))?.id,
    sheetPin: (x, y, index) => {
      for (const hit of [...hits].reverse()) {
        const base = graph.byId.get(hit.id);
        if (!canTapeTo(base.type)) continue;
        const at = (side, along, height) =>
          project2(...sheetPinPoint({ base: base.id, side, along, height }, graph));
        if (!plan && !contains(hit.top, x, y)) {
          for (const side of [0, 1, 2, 3]) {
            const a = at(side, 0, 0), b = at(side, 1, 0);
            const d = at(side, 0, 1), c = at(side, 1, 1);
            const facing = cam.depth(-Math.sin(rad(base.angle + side * 90)), Math.cos(rad(base.angle + side * 90)));
            if (facing <= 0 || Math.abs(b[0] - a[0]) < 0.01 || !contains([a, b, c, d], x, y)) continue;
            const u = (x - a[0]) / (b[0] - a[0]);
            const z = (y - a[1] - u * (b[1] - a[1])) / (d[1] - a[1]);
            return {
              base: base.id,
              side,
              along: round(Math.max(0, Math.min(1, u))),
              height: round(Math.max(0, Math.min(1, z))),
            };
          }
        }
        if (!contains(hit.top, x, y)) continue;
        const top = graph.levels.get(base.id).z + base.height;
        const side = nearestSheetSide(base, ...world(x, y, top));
        const a = at(side, 0, 1), b = at(side, 1, 1);
        const u = edgePosition(a, b, x, y);
        return { base: base.id, side, along: round(u), height: plan && index >= 2 ? 0.08 : 1 };
      }
      const wall = wallMountAt(x, y);
      return wall && { wall: wall.side, along: round(wall.along), height: round(wall.height) };
    },
    graph,
    hit: (x, y, accept = () => true) =>
      hits.findLast(
        (i) =>
          accept(i.id) &&
          ((i.edge && nearEdge(i.edge, x, y)) || (contains(i.polygon, x, y) &&
          (!i.cloth ||
            i.cloth.faces.some((f) =>
              contains(
                f.indices.map((k) => i.cloth.points[k]),
                x,
                y,
              ),
            )))),
      )?.id,
    scale,
    frame: { scale, ox, oy },
  };
}
function nearEdge([a, b], x, y) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const t = edgePosition(a, b, x, y);
  return Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t) < 7;
}
function edgePosition(a, b, x, y) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  return Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
}
function hull(pts) {
  const sorted = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (arr) => {
    const out = [];
    for (const p of arr) {
      while (out.length >= 2) {
        const a = out.at(-2),
          b = out.at(-1);
        if ((b[0] - a[0]) * (p[1] - a[1]) > (b[1] - a[1]) * (p[0] - a[0]))
          break;
        out.pop();
      }
      out.push(p);
    }
    out.pop();
    return out;
  };
  return [...half(sorted), ...half([...sorted].reverse())];
}
function contains(pts, x, y) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i],
      b = pts[j];
    if (
      a[1] > y !== b[1] > y &&
      x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]
    )
      inside = !inside;
  }
  return inside;
}
