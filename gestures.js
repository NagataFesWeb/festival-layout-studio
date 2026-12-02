import {
  assembly,
  setPose,
  canPlaceOn,
  supportPoint,
  seatOn,
  tapeSheet,
  nearestSheetSide,
  tapedSheetPose,
  mountOnWall,
  wallLength,
  stackSelection,
  stackMotion,
  keepSharedCloths,
  stackRoot,
  rotationRoot,
  stacksAt,
  normalizeAngle,
  CLASSROOM_WALL_HEIGHT,
  MAX_LEVELS,
  MAX_INK_POINTS,
  round,
} from "./model.js?v=29";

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
  let g = null,
    holdTimer;
  function local(e) {
    const rect = canvas.getBoundingClientRect();
    return [e.clientX - rect.left, e.clientY - rect.top];
  }
  function options() {
    return {
      target: g?.target,
      wallTarget: g?.wallTarget,
      dragged: g?.id,
      marquee: g?.mode === "marquee" && g.moved ? [g.start, g.last] : null,
      fixedFrame: g?.fixedFrame,
      handles:
        ui.state().tool === "select" && (!g?.moved || g.mode === "rotate"),
    };
  }
  function finish() {
    clearTimeout(holdTimer);
    g = null;
    canvas.classList.remove("dragging");
    ui.label("");
    ui.paint();
  }
  function cancel() {
    if (!g) return;
    if (g.before) ui.restore(g.before, g.oldSelection);
    if (g.previousRoots) ui.group(g.previousRoots);
    pointers.clear();
    finish();
  }
  function startPinch() {
    clearTimeout(holdTimer);
    if (g?.before) ui.restore(g.before, g.oldSelection);
    if (g?.previousRoots) ui.group(g.previousRoots);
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
    const id =
      tool === "multi" && selected
        ? geometry.hit(...pt, (id) => id !== selected) ?? geometry.hit(...pt)
        : geometry.hit(...pt);
    const hitItem = geometry.graph.byId.get(id);
    let mode;
    if (onHandle) mode = "rotate";
    else if (modPan || tool === "pan") mode = "pan";
    else if (e.button === 2)
      mode = project.view.mode === "3d" ? "orbit" : "pan";
    else if (tool === "pen" || tool === "erase") mode = tool;
    else if (tool === "fix-sheet") mode = "fixSheet";
    else if (tool === "hang-curtain") mode = "hangCurtain";
    else if (tool === "measure") mode = "measure";
    else if (tool === "multi" && !hitItem?.hooks) mode = id ? "stackMove" : "marquee";
    else if (hitItem) {
      const fixed = hitItem.pins || hitItem.hooks || (hitItem.wall && project.view.mode !== "3d");
      mode = fixed ? "fixed" : "move";
    } else mode = project.view.mode === "3d" ? "orbit" : "pan";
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
    if (
      ["move", "rotate", "pen", "erase", "marquee", "stackMove"].includes(mode)
    )
      g.fixedFrame = geometry.frame;
    if (mode === "fixed") ui.select(id);
    else if (mode === "stackMove") {
      g.roots = stacksAt(geometry.graph, id);
      g.previousRoots = new Set(ui.state().roots);
      g.worldStart = geometry.world(...pt);
    } else if (mode === "move") {
      ui.select(id);
      const item = project.items.find((i) => i.id === id);
      if (item.type === "curtain") g.curtain = { ...item };
      const graph = geometry.graph;
      g.motion = stackMotion(graph, assembly(graph, item), id);
      g.poses = g.motion.poses;
      const moving = new Set(g.poses.map((p) => p.item.id));
      const span =
        Math.max(...g.poses.map((p) => graph.levels.get(p.item.id).depth)) -
        graph.levels.get(id).depth +
        1;
      g.supports = project.items.filter(
        (base) =>
          !moving.has(base.id) &&
          canPlaceOn(item, base) &&
          (item.type !== "curtain" || graph.curtainTops.has(base.id)) &&
          graph.levels.get(base.id).depth + span <= MAX_LEVELS,
      );
      g.eligible = new Set(g.supports.map((i) => i.id));
      const pose = item.type === "sheet" && item.on
        ? tapedSheetPose(item, graph.byId.get(item.on)) : item;
      g.origin = [pose.x, pose.y];
      if (item.on) {
        const elevation = graph.levels.get(id).z;
        g.origin = geometry.world(
          ...geometry.screen(pose.x, pose.y, elevation),
        );
      }
      g.worldStart = geometry.world(...pt);
      if (item.wall) g.origin = g.worldStart;
      if (item.type === "desk") {
        holdTimer = setTimeout(() => {
          const root = stackRoot(graph, id).id;
          g.mode = "stackMove";
          g.roots = [root];
          g.longPressed = true;
          g.poses = null;
          g.motion = null;
          ui.selectStack(root);
        }, 500);
      }
      const grab = geometry.world(...pt, graph.levels.get(id).z + item.height);
      const grip = supportPoint(item, ...grab);
      g.grip = [grip.x - item.x, grip.y - item.y];
    } else if (mode === "rotate") {
      const item = rotationRoot(
        geometry.graph,
        geometry.graph.byId.get(selected),
      );
      if (!item || !geometry.handle) {
        cancel();
        return;
      }
      g.id = item.id;
      g.angle = item.angle;
      g.motion = stackMotion(
        geometry.graph,
        assembly(geometry.graph, item),
        item.id,
      );
      g.poses = g.motion.poses;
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
    const origin = g.poses[0],
      item = origin.item,
      geometry = g.geometry;
    const [wx, wy] = geometry.world(...pt),
      snap = (n) =>
        clamp(round(g.view.snap ? Math.round(n * 10) / 10 : n), -1000, 1000);
    let x = snap(g.origin[0] + wx - g.worldStart[0]),
      y = snap(g.origin[1] + wy - g.worldStart[1]);
    const accepts = (id) => g.eligible.has(id);
    const surface = geometry.surface(...pt, accepts);
    const hit = surface ?? geometry.hit(...pt, accepts);
    let target = geometry.graph.byId.get(hit);
    const canMountWall = item.type === "curtain" || item.type === "sheet";
    const wall = !target && canMountWall ? geometry.wallMountAt(...pt) : null;
    g.wallTarget = wall?.side;
    if (wall) {
      const { room } = ui.state().project;
      const margin = Math.min(0.5, item.width / (2 * wallLength(room, wall.side)));
      const mount = {
        side: wall.side,
        along: clamp(wall.along, margin, 1 - margin),
        height: Math.max(0.05 / CLASSROOM_WALL_HEIGHT, wall.height),
      };
      mountOnWall(item, room, mount);
      g.target = undefined;
      ui.label(item.type === "curtain" ? "離すとこの壁に掛ける" : "離すとこの壁に貼る");
      return;
    }
    delete item.wall;
    if (!target) {
      for (const base of g.supports) {
        if (
          supportPoint(base, x, y).inside &&
          (!target ||
            geometry.graph.levels.get(base.id).z >
              geometry.graph.levels.get(target.id).z)
        )
          target = base;
      }
    }
    let angle = origin.angle;
    if (g.curtain) {
      const { supportRows, autoBend, bendAngle, bendAt } = g.curtain;
      const root = stackRoot(geometry.graph, target?.id)?.id;
      const sameRow =
        root && supportRows?.some((id) => stackRoot(geometry.graph, id)?.id === root);
      if (sameRow) item.supportRows = supportRows;
      else delete item.supportRows;
      if (autoBend) {
        if (sameRow) Object.assign(item, { autoBend, bendAngle, bendAt });
        else {
          delete item.autoBend;
          delete item.bendAngle;
          delete item.bendAt;
        }
      } else if (bendAngle !== undefined) {
        item.bendAngle = bendAngle;
        if (bendAt !== undefined) item.bendAt = bendAt;
      }
    }
    if (target) {
      const z = geometry.graph.levels.get(target.id).z + target.height;
      const at = hit ? geometry.world(pt[0], pt[1], z) : [x, y];
      if (item.type === "sheet") {
        tapeSheet(item, target, nearestSheetSide(target, ...at));
        ({ x, y, angle } = item);
      } else if (item.type === "curtain") {
        x = snap(at[0]);
        y = snap(at[1]);
      } else {
        const candidate = hit ? [at[0] - g.grip[0], at[1] - g.grip[1]] : at;
        const pos = seatOn(
          target,
          item,
          snap(candidate[0]),
          snap(candidate[1]),
          item.type === "desk" && target.type === "desk"
            ? target.angle
            : origin.angle,
          g.view.snap,
        );
        x = pos.x;
        y = pos.y;
        angle = pos.angle;
      }
      item.on = target.id;
      ui.label(
        { curtain: "離すとこの位置に掛ける", sheet: "離すとこの面に貼る" }[item.type] ??
          "離すとこの位置に載せる",
      );
    } else {
      delete item.on;
      ui.label("");
    }
    g.target = target?.id;
    setPose(g.poses, x, y, angle);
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
    if (g.mode === "fixSheet" || g.mode === "hangCurtain" || g.mode === "measure")
      g.mode = g.view.mode === "3d" ? "orbit" : "pan";
    clearTimeout(holdTimer);
    const prev = g.last;
    g.last = pt;
    g.moved = true;
    const { project } = ui.state(),
      view = project.view;
    const dx = pt[0] - g.start[0],
      dy = pt[1] - g.start[1];
    if (g.motion) keepSharedCloths(g.motion);
    switch (g.mode) {
      case "fixed":
        ui.label(g.geometry.graph.byId.get(g.id).hooks
          ? "「フックで掛ける」で位置を変更"
          : "取り付け位置は編集欄で変更できます");
        break;
      case "stackMove": {
        if (!g.poses) {
          const { roots } = ui.state();
          if (g.roots.some((id) => !roots.has(id)))
            ui.group(new Set([...roots, ...g.roots]));
          g.motion = stackSelection(g.geometry.graph, ui.state().roots);
          keepSharedCloths(g.motion);
          g.poses = g.motion.poses;
        }
        const [x, y] = g.geometry.world(...pt);
        const snap = (n) => (g.view.snap ? Math.round(n * 10) / 10 : n);
        const first = g.poses[0];
        setPose(
          g.poses,
          snap(first.x + x - g.worldStart[0]),
          snap(first.y + y - g.worldStart[1]),
          first.angle,
        );
        ui.label(g.poses.length + "個を移動");
        break;
      }
      case "move":
        moveItem(pt);
        break;
      case "rotate": {
        const item = project.items.find((i) => i.id === g.id);
        let angle = g.angle + bearing(pt) - g.bearing;
        angle = e.shiftKey ? Math.round(angle / 15) * 15 : Math.round(angle);
        setPose(g.poses, item.x, item.y, normalizeAngle(angle));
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
    if (g.mode === "fixSheet" || g.mode === "hangCurtain" || g.mode === "measure") {
      const { mode, geometry, start } = g;
      finish();
      ui[mode](geometry, start);
      return;
    }
    if (g.mode === "rotate" && !g.moved) {
      keepSharedCloths(g.motion);
      const item = project.items.find((i) => i.id === g.id);
      setPose(g.poses, item.x, item.y, normalizeAngle(item.angle + 90));
    }
    if (g.mode === "rotate") {
      const item = g.poses[0].item;
      if (item.on && item.type !== "curtain" && item.type !== "sheet") {
        const pos = seatOn(
          g.geometry.graph.byId.get(item.on),
          item,
          item.x,
          item.y,
          item.angle,
          false,
        );
        setPose(g.poses, pos.x, pos.y, pos.angle);
      }
    }
    if (g.clearOnTap && !g.moved) ui.select(null);
    if (g.mode === "stackMove" && !g.moved && !g.longPressed) {
      if (g.geometry.graph.byId.get(g.id)?.type === "curtain") {
        ui.select(g.id);
      } else {
        const next = new Set(ui.state().roots);
        const remove = g.roots.every((id) => next.has(id));
        for (const id of g.roots) {
          if (remove) next.delete(id);
          else next.add(id);
        }
        ui.group(next);
      }
    } else if (g.mode === "marquee") {
      const ids = g.moved ? g.geometry.inRect(g.start, g.last) : [];
      const roots = g.moved ? new Set(ui.state().roots) : new Set();
      for (const id of ids)
        for (const root of stacksAt(g.geometry.graph, id)) roots.add(root);
      ui.group(roots);
    }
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
