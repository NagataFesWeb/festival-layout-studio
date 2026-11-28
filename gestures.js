import {
  corners,
  physicalLevels,
  isFurniture,
  normalizeAngle,
  MAX_LEVELS,
  MAX_INK_POINTS,
  popUnit,
  pushUnit,
  round,
} from "./model.js?v=2";

const clamp = (n, low, high) => Math.min(high, Math.max(low, n));
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
function nearLine(p, a, b, radius) {
  const dx = b[0] - a[0],
    dy = b[1] - a[1];
  const t = clamp(
    ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1),
    0,
    1,
  );
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy) <= radius;
}
export function installGestures(ui) {
  const { canvas, handle } = ui,
    pointers = new Map();
  let g = null;
  function local(e) {
    const rect = canvas.getBoundingClientRect();
    return [e.clientX - rect.left, e.clientY - rect.top];
  }
  function options() {
    return {
      target: g?.target,
      fixedFrame: g?.fixedFrame,
      handles:
        ui.state().tool === "select" && (!g?.moved || g.mode === "rotate"),
    };
  }
  function finish() {
    g = null;
    canvas.classList.remove("dragging");
    ui.label("");
    ui.paint();
  }
  function cancel() {
    if (!g) return;
    if (g.before) ui.restore(g.before, g.oldSelection);
    pointers.clear();
    finish();
  }
  function startPinch() {
    if (g?.before) ui.restore(g.before, g.oldSelection);
    const { project, selected } = ui.state(),
      [a, b] = [...pointers.values()];
    g = {
      mode: "pinch",
      before: JSON.stringify(project),
      oldSelection: selected,
      view: { ...project.view },
      distance: Math.max(1, distance(a, b)),
      center: mid(a, b),
    };
    ui.label("");
    ui.paint();
  }
  function start(e) {
    if (e.button > 2 || pointers.has(e.pointerId)) return;
    const { geometry, tool, selected, project, inkColor } = ui.state();
    if (!geometry) return;
    const pt = local(e);
    pointers.set(e.pointerId, pt);
    canvas.setPointerCapture(e.pointerId);
    e.preventDefault();
    if (pointers.size > 2) return;
    if (pointers.size === 2) {
      startPinch();
      return;
    }
    canvas.focus({ preventScroll: true });
    const onHandle = e.currentTarget === handle,
      modPan = e.button === 1 || e.shiftKey;
    const id = geometry.hit(...pt);
    let mode;
    if (onHandle) mode = "rotate";
    else if (modPan || tool === "pan") mode = "pan";
    else if (e.button === 2)
      mode = project.view.mode === "3d" ? "orbit" : "pan";
    else if (tool === "pen" || tool === "erase") mode = tool;
    else if (id) mode = "move";
    else mode = project.view.mode === "3d" ? "orbit" : "pan";
    g = {
      mode,
      pointer: e.pointerId,
      start: pt,
      last: pt,
      moved: false,
      oldSelection: selected,
      before: JSON.stringify(project),
      geometry,
      view: { ...project.view },
      id,
      source: id,
      clearOnTap: !onHandle && !id && tool === "select" && !modPan,
    };
    if (["move", "rotate", "pen", "erase"].includes(mode))
      g.fixedFrame = geometry.frame;
    if (mode === "move") {
      ui.select(id);
      const item = project.items.find((i) => i.id === id);
      g.origin = [item.x, item.y];
      g.worldStart = geometry.world(...pt);
    } else if (mode === "rotate") {
      const item = project.items.find((i) => i.id === selected);
      if (!item || !geometry.handle) {
        cancel();
        return;
      }
      g.id = selected;
      g.angle = item.angle;
      g.pivot = geometry.world(...geometry.handle.center);
      g.bearing = bearing(pt);
    } else if (mode === "pen") {
      const used = project.memos.reduce((n, s) => n + s.points.length, 0);
      if (used >= MAX_INK_POINTS || project.memos.length >= 2000) {
        cancel();
        ui.tell("メモが上限に達しました。不要な線を消してください");
        return;
      }
      g.remaining = MAX_INK_POINTS - used;
      g.stroke = {
        color: inkColor,
        width: clamp(round(2.8 / geometry.scale), 0.001, 1),
        points: [],
      };
      project.memos.push(g.stroke);
      inkPoint(pt);
    } else if (mode === "erase") erase(pt, pt);
    ui.paint();
  }
  function bearing(pt) {
    const p = g.geometry.world(...pt);
    return (Math.atan2(p[1] - g.pivot[1], p[0] - g.pivot[0]) * 180) / Math.PI;
  }
  function inkPoint(pt) {
    const points = g.stroke.points;
    if (points.length >= g.remaining) return;
    const point = g.geometry
      .world(...pt)
      .map((n) => clamp(round(n), -1000, 1000));
    if (
      !points.length ||
      distance(points.at(-1), point) * g.geometry.scale >= 1.3
    )
      points.push(point);
  }
  function erase(prev, pt) {
    const { project } = ui.state(),
      a = g.geometry.world(...prev),
      b = g.geometry.world(...pt);
    const steps = Math.max(1, Math.ceil(distance(prev, pt) / 8));
    project.memos = project.memos.filter((s) => {
      const radius = 9 / g.geometry.scale + s.width / 2;
      for (let k = 1; k <= steps; k++) {
        const p = [
          a[0] + ((b[0] - a[0]) * k) / steps,
          a[1] + ((b[1] - a[1]) * k) / steps,
        ];
        if (
          s.points.some((v, j) => nearLine(p, s.points[j - 1] ?? v, v, radius))
        )
          return false;
      }
      return true;
    });
  }
  function moveItem(pt) {
    const { project } = ui.state();
    let item = project.items.find((i) => i.id === g.id);
    if (!item) return;
    if (item.count > 1) {
      // Keep the grabbed unit under the finger when its support disappears.
      // In a plan view the height projects to zero and this offset vanishes.
      const top = physicalLevels(item).at(-1),
        projectPoint = g.geometry.screen;
      const base = projectPoint(item.x, item.y),
        raised = projectPoint(item.x, item.y, top.z);
      const ys = corners(top).flatMap(([x, y]) => [
        projectPoint(x, y)[1],
        projectPoint(x, y, top.height)[1],
      ]);
      const gripY = clamp(
        g.start[1] - (raised[1] - base[1]),
        Math.min(...ys),
        Math.max(...ys),
      );
      g.origin = g.geometry.world(base[0], base[1] + g.start[1] - gripY);
      item = popUnit(item);
      project.items.push(item);
      g.id = item.id;
      ui.select(item.id);
    }
    const world = g.geometry.world(...pt);
    const snap = (n) =>
      clamp(
        round(project.view.snap ? Math.round(n * 10) / 10 : n),
        -1000,
        1000,
      );
    item.x = snap(g.origin[0] + world[0] - g.worldStart[0]);
    item.y = snap(g.origin[1] + world[1] - g.worldStart[1]);
    g.target = null;
    if (isFurniture(item.type)) {
      const eligible = new Set(
        project.items
          .filter(
            (i) =>
              i.id !== item.id && isFurniture(i.type) && i.count < MAX_LEVELS,
          )
          .map((i) => i.id),
      );
      // The geometry from pointer-down contains the stationary piles only once;
      // the moving unit never obscures the drop target beneath the pointer.
      const hit = g.geometry.hit(...pt, (id) => eligible.has(id));
      const underCenter = project.items
        .filter((i) => eligible.has(i.id))
        .filter((i) => {
          const a = (i.angle * Math.PI) / 180,
            dx = item.x - i.x,
            dy = item.y - i.y;
          return (
            Math.abs(dx * Math.cos(a) + dy * Math.sin(a)) <= i.width / 2 &&
            Math.abs(-dx * Math.sin(a) + dy * Math.cos(a)) <= i.depth / 2
          );
        })
        .sort(
          (a, b) =>
            Math.hypot(item.x - a.x, item.y - a.y) -
            Math.hypot(item.x - b.x, item.y - b.y),
        )[0];
      g.target = hit ?? underCenter?.id;
    }
    const target = project.items.find((i) => i.id === g.target);
    ui.label(
      target
        ? "離すと上に積む · " + (target.count + 1) + "段"
        : g.source !== g.id
          ? "1個を取り出して移動"
          : "",
    );
  }
  function pinch() {
    const { project } = ui.state(),
      [a, b] = [...pointers.values()],
      m = mid(a, b);
    const view = project.view,
      base = g.view;
    view.zoom = clamp(round((base.zoom * distance(a, b)) / g.distance), 0.4, 5);
    const ratio = view.zoom / base.zoom,
      w = canvas.clientWidth,
      h = canvas.clientHeight;
    const cx = w * (0.5 + base.panX),
      cy = h * (0.5 + base.panY) + (h > 430 ? 5 : 0);
    view.panX = clamp(
      base.panX + (m[0] - cx - (g.center[0] - cx) * ratio) / w,
      -10,
      10,
    );
    view.panY = clamp(
      base.panY + (m[1] - cy - (g.center[1] - cy) * ratio) / h,
      -10,
      10,
    );
    g.moved = true;
    ui.paint();
  }
  function move(e) {
    if (!g || !pointers.has(e.pointerId)) return;
    const pt = local(e);
    pointers.set(e.pointerId, pt);
    if (g.mode === "pinch" && pointers.size === 2) {
      pinch();
      return;
    }
    if (e.pointerId !== g.pointer) return;
    if (!g.moved && distance(g.start, pt) < (e.pointerType === "touch" ? 5 : 3))
      return;
    const prev = g.last;
    g.last = pt;
    g.moved = true;
    const { project } = ui.state(),
      view = project.view;
    const dx = pt[0] - g.start[0],
      dy = pt[1] - g.start[1];
    switch (g.mode) {
      case "move":
        moveItem(pt);
        break;
      case "rotate": {
        const item = project.items.find((i) => i.id === g.id);
        let angle = g.angle + bearing(pt) - g.bearing;
        angle = e.shiftKey ? Math.round(angle / 15) * 15 : Math.round(angle);
        item.angle = normalizeAngle(angle);
        ui.label(item.angle + "°");
        break;
      }
      case "pan":
        view.panX = clamp(g.view.panX + dx / canvas.clientWidth, -10, 10);
        view.panY = clamp(g.view.panY + dy / canvas.clientHeight, -10, 10);
        break;
      case "orbit":
        view.angle = normalizeAngle(g.view.angle + dx * 0.45);
        view.elevation = clamp(round(g.view.elevation + dy * 0.23), 15, 75);
        break;
      case "pen":
        inkPoint(pt);
        break;
      case "erase":
        erase(prev, pt);
        break;
    }
    canvas.classList.toggle("dragging", !["pen", "erase"].includes(g.mode));
    ui.paint();
  }
  function end(e) {
    if (!g || !pointers.has(e.pointerId)) return;
    if (g.pointer === e.pointerId && distance(g.last, local(e)) > 0) move(e);
    pointers.delete(e.pointerId);
    if (g.mode === "pinch") {
      if (pointers.size >= 2) {
        startPinch();
        return;
      }
      ui.saveView();
      g = { mode: "wait" };
      if (!pointers.size) finish();
      return;
    }
    if (g.mode === "wait") {
      if (!pointers.size) finish();
      return;
    }
    if (g.pointer !== e.pointerId) return;
    const { project } = ui.state(),
      before = g.before;
    if (g.mode === "move" && g.moved) {
      const item = project.items.find((i) => i.id === g.id),
        target = project.items.find((i) => i.id === g.target);
      if (target && target.id === g.source) {
        ui.restore(before, g.source);
      } else if (target && pushUnit(target, item)) {
        project.items = project.items.filter((i) => i !== item);
        ui.select(target.id);
      } else if (project.items.length > 500) {
        ui.restore(before, g.source);
        ui.tell("500配置に達しています。別の山に重ねられます");
      }
    }
    if (g.mode === "rotate" && !g.moved) {
      const item = project.items.find((i) => i.id === g.id);
      item.angle = normalizeAngle(item.angle + 90);
    }
    if (g.clearOnTap && !g.moved) ui.select(null);
    const camera = g.mode === "pan" || g.mode === "orbit";
    finish();
    if (camera) {
      if (before !== JSON.stringify(project)) ui.saveView();
    } else ui.commit(before);
  }
  canvas.addEventListener("pointerdown", start);
  handle.addEventListener("pointerdown", start);
  handle.addEventListener("click", (e) => {
    if (e.detail === 0 && !g) ui.rotate90();
  });
  // WebKit can deliver touchend to the handle's original SVG child even
  // after capture transferred to the canvas. Route tracked pointers once.
  window.addEventListener("pointermove", move, true);
  window.addEventListener("pointerup", end, true);
  window.addEventListener(
    "pointercancel",
    (e) => {
      if (pointers.has(e.pointerId)) cancel();
    },
    true,
  );
  canvas.addEventListener("lostpointercapture", (e) => {
    if (pointers.has(e.pointerId)) cancel();
  });
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  window.addEventListener("blur", cancel);
  document.addEventListener(
    "pointerdown",
    (e) => {
      if (g && e.target !== canvas && !handle.contains(e.target)) cancel();
    },
    true,
  );
  return { options, cancel, active: () => Boolean(g) };
}
