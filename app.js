import {
  KEY,
  OLD_KEYS,
  makeProject,
  makeItem,
  types,
  names,
  units,
  round,
  totals,
  corners,
  placementIssue,
  supportGraph,
  repairCurtainAnchors,
  assembly,
  setPose,
  supportPoint,
  seatOn,
  stacksAt,
  stackRoot,
  rotationRoot,
  remapCurtainRows,
  selectedStacks,
  stackMotion,
  keepSharedCloths,
  copyStacks,
  curtainAcross,
  placeCurtainAcross,
  clothSurface,
  defaults,
  partColors,
  MAX_ITEMS,
  MAX_LEVELS,
  isSupport,
  isEffect,
  canTapeTo,
  tapeSheet,
  sheetSides,
  sheetCorners,
  sheetPins,
  setSheetPin,
  tapedSheetSurface,
  wallNames,
  wallLength,
  mountOnWall,
  hangCurtain,
  CLASSROOM_WALL_HEIGHT,
  validateProject,
  isFurniture,
  normalizeAngle,
} from "./model.js?v=28";
import { interferences, stageWarnings } from "./interference.js?v=28";
import { drawScene, drawThumb } from "./drawing.js?v=28";
import { installGestures } from "./gestures.js?v=28";

const $ = (id) => document.getElementById(id);
const icon = (name) =>
  '<svg class="icon" aria-hidden="true"><use href="icons.svg?v=13#' +
  name +
  '"></use></svg>';
for (const el of document.querySelectorAll("[data-icon]"))
  el.innerHTML = icon(el.dataset.icon);
const escape = (text) =>
  String(text).replace(
    /[&<>"']/g,
    (ch) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        ch
      ],
  );
const format = (n, digits = 2) =>
  n.toLocaleString("ja-JP", { maximumFractionDigits: digits });
const meters = (n) => (Number.isInteger(n) ? n.toFixed(1) : format(n, 3));
const bounded = (n, min, max) => Math.max(min, Math.min(max, n));
const numberField = (label, key, value, min, max, step = "any") =>
  '<label class="field">' +
  label +
  '<input type="number" required name="' +
  key +
  '" value="' +
  value +
  '" min="' +
  min +
  '" max="' +
  max +
  '" step="' +
  step +
  '"></label>';
const colorField = (label, value) =>
  '<label class="field">' + label + '<input type="color" name="color" value="' +
  escape(value) + '"></label>';
let project = makeProject(),
  selected = null,
  roots = new Set(),
  activeIds = new Set(),
  panel = "parts",
  tool = "select",
  measurePoints = [],
  tapeCorner = 0,
  hookEnd = 0,
  draftHooks = [],
  geometry,
  frame = 0,
  interaction = null,
  inkColor = "#255fc2";
let saveProblem = false,
  loadProblem = false,
  toastTimeout,
  dialogSubmit;
const back = [],
  forward = [];
try {
  const current = localStorage.getItem(KEY);
  const raw =
    current ?? OLD_KEYS.map((k) => localStorage.getItem(k)).find(Boolean);
  if (raw) {
    project = validateProject(JSON.parse(raw));
    if (!current) save();
  }
} catch {
  loadProblem = true;
}
function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(project));
    saveProblem = false;
  } catch {
    saveProblem = true;
  }
  saveStatus();
}
function saveStatus() {
  $("save-state").innerHTML =
    icon(saveProblem ? "triangle-alert" : "circle-check") +
    (saveProblem ? "JSON保存を利用" : "端末に自動保存");
  $("save-state").title = saveProblem
    ? "端末への自動保存ができません。保存ボタンでJSONを保存してください。"
    : "このブラウザに編集内容を自動保存します";
}
function tell(message) {
  $("toast").textContent = message;
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => ($("toast").textContent = ""), 3000);
}
function snapshot() {
  return JSON.stringify(project);
}
function remember(before) {
  if (before === snapshot()) return false;
  repairCurtainAnchors(supportGraph(project.items, project.room));
  back.push(before);
  let chars = back.reduce((n, s) => n + s.length, 0);
  while (back.length > 1 && (back.length > 45 || chars > 8_000_000))
    chars -= back.shift().length;
  forward.length = 0;
  save();
  return true;
}
function update(action) {
  const before = snapshot();
  action();
  remember(before);
  render();
}
function history(from, to) {
  if (!from.length) return;
  to.push(snapshot());
  project = JSON.parse(from.pop());
  roots.clear();
  selected = null;
  if (tool === "fix-sheet" || tool === "hang-curtain") tool = "select";
  panel = "parts";
  save();
  render();
}
const getSelected = () => project.items.find((i) => i.id === selected);
const drawerQuery =
  "(max-width:760px), (pointer:coarse) and (max-height:550px)";
const small = () => window.matchMedia(drawerQuery).matches;
function drawer(open) {
  const visible = Boolean(open) && small();
  document.body.classList.toggle("drawer", visible);
  $("mobile-parts").setAttribute("aria-expanded", visible);
}
function paint() {
  if (frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    geometry = drawScene($("scene"), project, selected, {
      ...interaction?.options(),
      activeIds,
      measurePoints: tool === "measure" ? measurePoints : [],
      tapeCorner: tool === "fix-sheet" ? tapeCorner : undefined,
      curtainHooks: tool === "hang-curtain" ? draftHooks : undefined,
      hookEnd: tool === "hang-curtain" ? hookEnd : undefined,
    });
    if (geometry) {
      const chip = $("issue-chip"),
        pairs = geometry.collisions.pairs,
        ranges = geometry.rangeIssues,
        stage = geometry.stage;
      const parts = [];
      if (pairs) parts.push("干渉 " + pairs + "組");
      if (stage.floorCurtains.size) parts.push("暗幕の床接触 " + stage.floorCurtains.size + "件");
      const fogErrors = [...stage.fog.values()].filter((hit) => hit.type !== "sheet").length;
      if (fogErrors) parts.push("フォグ前方 " + fogErrors + "件");
      if (ranges) parts.push("範囲 " + ranges + "件");
      const message = parts.join(" · ");
      if (chip.textContent !== message) chip.textContent = message;
      chip.hidden = !message;
      chip.classList.toggle("collision", pairs > 0 || stage.floorCurtains.size > 0 || fogErrors > 0);
    }
    const handle = $("rotate-handle"),
      h = geometry?.handle;
    handle.hidden = !h;
    if (h) {
      handle.style.left = h.x + "px";
      handle.style.top = h.y + "px";
    }
    $("zoom-level").textContent = Math.round(project.view.zoom * 100) + "%";
    renderAxis();
  });
}
function renderAxis() {
  const a = (project.view.angle * Math.PI) / 180,
    plan = project.view.mode === "2d",
    ox = 30,
    oy = 31;
  const axes = plan
    ? [
        [20, 0, "X", "#bf745f"],
        [0, 15, "Y", "#4d8e76"],
      ]
    : [
        [Math.cos(a) * 22, Math.sin(a) * 12, "X", "#bf745f"],
        [-Math.sin(a) * 22, Math.cos(a) * 12, "Y", "#4d8e76"],
        [0, -20, "Z", "#5783b9"],
      ];
  $("axis").innerHTML =
    axes
      .map(
        ([x, y, l, c]) =>
          '<path d="M' +
          ox +
          " " +
          oy +
          "l" +
          x +
          " " +
          y +
          '" fill="none" stroke="' +
          c +
          '" stroke-width="1.7"/><text x="' +
          (ox + x * 1.32) +
          '" y="' +
          (oy + y * 1.32 + 3) +
          '" text-anchor="middle" fill="' +
          c +
          '" font-family="Bahnschrift,sans-serif" font-size="9" font-weight="600">' +
          l +
          "</text>",
      )
      .join("") + '<circle cx="30" cy="31" r="2.1" fill="#78909c"/>';
}
function renderMain() {
  const { room, view } = project,
    t = totals(project),
    area = project.zones.length;
  if (view.mode === "3d" && (tool === "pen" || tool === "erase"))
    tool = "select";
  $("project-name").textContent = room.name;
  $("room-kind").textContent = room.kind === "classroom" ? "教室" : "屋外";
  $("room-icon").innerHTML = icon(
    room.kind === "classroom" ? "warehouse" : "sun",
  );
  $("room-size").textContent =
    meters(room.width) + " × " + meters(room.depth) + " m";
  for (const type of ["desk", "chair", "person"])
    $(type + "-total").textContent = format(t[type]);
  const equipment = t.box + t.lectern + t.locker + t.curtain + t.sheet + t.fog + t.light;
  $("box-total").textContent = format(equipment);
  $("box-stat").hidden = !equipment;
  $("tape-total").textContent = format(t.tape, 3);
  $("tape-settings").title =
    "上に積んだ机 " +
    t.deskSteps +
    " 台・椅子 " +
    t.chairSteps +
    " 脚・予備 " +
    project.tape.extraPercent +
    "% 込み・" +
    t.rolls +
    " 巻。見積条件を編集";
  for (const [id, active] of [
    ["view-2d", view.mode === "2d"],
    ["view-3d", view.mode === "3d"],
    ["select-tool", tool === "select"],
    ["pan-tool", tool === "pan"],
    ["group-tool", tool === "multi"],
    ["measure-tool", tool === "measure"],
    ["dark-tool", view.mode === "3d" && Boolean(view.dark)],
  ]) {
    $(id).classList.toggle("active", active);
    $(id).setAttribute("aria-pressed", active);
  }
  const memo = tool === "pen" || tool === "erase";
  $("orbit").hidden = view.mode === "2d";
  $("memo-tool").hidden = view.mode !== "2d";
  $("dark-tool").hidden = view.mode !== "3d";
  $("ink-tools").hidden = !memo;
  $("measure-tools").hidden = tool !== "measure";
  $("measure-reset").hidden = !measurePoints.length;
  if (tool === "measure") {
    const [a, b] = measurePoints;
    const result = b
      ? (view.mode === "3d" ? "直線距離 " : "平面距離 ") +
        format(Math.hypot(...b.map((value, axis) => value - a[axis])), 3) + " m"
      : a ? "2点目を選択" : "1点目を選択";
    if ($("measure-result").textContent !== result) $("measure-result").textContent = result;
  }
  for (const [id, on] of [
    ["memo-tool", memo],
    ["ink-pen", tool === "pen"],
    ["ink-eraser", tool === "erase"],
  ]) {
    $(id).classList.toggle("active", on);
    $(id).setAttribute("aria-pressed", on);
  }
  for (const b of document.querySelectorAll("[data-color]"))
    b.setAttribute(
      "aria-pressed",
      b.dataset.color === inkColor && tool === "pen",
    );
  $("scene").classList.toggle("inking", memo);
  $("zoom-level").textContent = Math.round(view.zoom * 100) + "%";
  $("zoom-out").disabled = view.zoom <= 0.4;
  $("zoom-in").disabled = view.zoom >= 5;
  $("undo").disabled = !back.length;
  $("redo").disabled = !forward.length;
  $("scene").classList.toggle("panning", tool === "pan");
  $("view-status").textContent = memo
    ? tool === "pen"
      ? "メモ · 指で描く"
      : "消しゴム · 線をなぞる"
    : tool === "pan"
      ? "ドラッグで画面移動"
      : view.mode === "2d"
        ? "余白をドラッグして移動"
        : "余白をドラッグして視点回転";
  $("snap-status").innerHTML =
    icon("magnet") + (view.snap ? "スナップ 10 cm" : "スナップ オフ");
  $("mobile-parts").querySelector("span").textContent = selected
    ? "編集"
    : "パーツ";
  const graph = supportGraph(project.items, project.room);
  const item = graph.byId.get(selected);
  const fixing = tool === "fix-sheet" && item?.type === "sheet";
  $("sheet-fix-tools").hidden = !fixing;
  if (fixing) {
    const pins = sheetPins(item);
    $("sheet-fix-remove").disabled = !pins[tapeCorner];
    $("sheet-fix-warning").hidden = !tapedSheetSurface(item, graph).tooShort;
    for (const button of $("sheet-fix-tools").querySelectorAll("[data-fix-corner]")) {
      const index = Number(button.dataset.fixCorner);
      button.setAttribute("aria-pressed", index === tapeCorner);
      button.querySelector(".pin-state").classList.toggle("set", Boolean(pins[index]));
      button.setAttribute("aria-label", sheetCorners[index] + (pins[index] ? "、固定済み" : "、未固定"));
    }
    $("sheet-fix-instruction").textContent =
      sheetCorners[tapeCorner] + "をタップで指定 · ドラッグで" +
      (view.mode === "3d" ? "視点回転" : "画面移動");
  }
  const hanging = tool === "hang-curtain" && item?.type === "curtain";
  $("curtain-hooks-tools").hidden = !hanging;
  if (hanging) {
    $("hook-wall-option").hidden = view.mode !== "3d" || project.room.kind !== "classroom";
    $("hook-reset").hidden = !item.hooks && !item.wall;
    $("hook-instruction").textContent = "フック " + (hookEnd === 0 ? "A" : "B") +
      " の位置をタップ · ドラッグで" + (view.mode === "3d" ? "視点回転" : "画面移動");
    for (const button of $("curtain-hooks-tools").querySelectorAll("[data-hook-end]")) {
      const index = Number(button.dataset.hookEnd);
      button.setAttribute("aria-pressed", index === hookEnd);
      button.querySelector(".pin-state").classList.toggle("set", Boolean(draftHooks[index]));
      button.setAttribute("aria-label", "フック " + (index === 0 ? "A" : "B") +
        (draftHooks[index] ? "、設定済み" : "、未設定"));
    }
  }
  $("part-actions").hidden = tool !== "select" || !item;
  if (!$("part-actions").hidden) {
    $("part-rotate").hidden = Boolean(item.pins || item.wall || item.hooks);
    $("part-fix-sheet").hidden = item.type !== "sheet";
    $("part-hang-curtain").hidden = item.type !== "curtain";
    $("part-rotate").querySelector("span").textContent = item.type === "sheet" && item.on
      ? "貼る面を変更"
      : "90°回転";
    const stacked =
      graph.children.has(selected) &&
      stackMotion(graph, assembly(graph, item), selected).poses.length > 1;
    $("part-duplicate").querySelector("span").textContent = stacked
      ? "一括複製"
      : "複製";
    $("part-delete").querySelector("span").textContent = stacked
      ? "一括削除"
      : "削除";
  }
  const multi = tool === "multi";
  if (!multi) roots.clear();
  const poses = selectedStacks(graph, roots);
  activeIds = new Set(poses.map((p) => p.item.id));
  $("group-actions").parentElement.hidden = !multi;
  $("group-count").textContent = poses.length + "個";
  $("group-copy").disabled = !poses.length;
  const cloth = graph.byId.get(selected);
  const hasCurtain = cloth?.type === "curtain";
  const hasSupports = [...roots].some((id) =>
    isSupport(graph.byId.get(id)?.type),
  );
  $("group-drape").disabled = !hasCurtain || !hasSupports;
  $("group-drape").title = hasCurtain
    ? itemName(cloth) + "を選んだ家具に渡す"
    : "渡す暗幕を選択してください";
  if (multi)
    $("view-status").textContent = hasCurtain
      ? itemName(cloth) + " · 掛け先の家具を選択"
      : "タップ・囲んで選択 · 暗幕をタップすると渡す布を選択";
  if (tool === "select" && hasCurtain)
    $("view-status").textContent = cloth.hooks ? "「フックで掛ける」で位置を変更"
      : "「フックで掛ける」で上端の両端を指定";
  if (tool === "select" && view.mode === "3d" && project.room.kind === "classroom" &&
      cloth?.type === "sheet" && !cloth.pins)
    $("view-status").textContent = "壁にドラッグして貼る";
  if (fixing) $("view-status").textContent = view.mode === "3d"
    ? "家具や壁をタップして、選んだ角を留める"
    : "家具をタップして固定 · 壁は立体図で選択";
  if (tool === "measure")
    $("view-status").textContent = view.mode === "3d"
      ? "表面を2点タップ · ドラッグで視点回転"
      : "2点をタップ · ドラッグで画面移動";

  $("room-settings").title =
    "会場寸法・設置範囲を編集（指定範囲 " + area + " 件）";
  renderAxis();
  paint();
}
const displayRows = [
  ["grid", "grid-2x2", "床グリッド"],
  ["dims", "ruler", "寸法線"],
  ["zones", "scan-line", "設置範囲"],
  ["snap", "magnet", "グリッドに吸着"],
];
const longDesk = { width: 1.8, depth: 0.6, height: 0.7, pitch: 0.7 };
const catalog = ["desk", "longDesk", ...types.filter((t) => t !== "desk")];
function partsPanel() {
  return (
    '<section class="side-section"><div class="section-head"><h2>パーツライブラリ</h2></div><div class="parts">' +
    catalog
      .map((key) => {
        const type = key === "longDesk" ? "desk" : key,
          d = key === "longDesk" ? longDesk : defaults[type];
        const name =
          {
            desk: "学校机",
            longDesk: "長机",
            chair: "学校椅子",
            person: "人物モデル",
          }[key] ?? names[type];
        const size =
          type === "curtain" || type === "sheet"
            ? format(d.width) + " × " + format(d.depth) + " m"
            : type === "person"
              ? "身長 " + d.height * 100 + " cm"
              : "W" +
                format(d.width * 100) +
                " × D" +
                format(d.depth * 100) +
                " cm";
        return (
          '<button class="part" data-add="' +
          key +
          '" aria-label="' +
          name +
          'を追加"><span class="thumb ' +
          type +
          '"><canvas aria-hidden="true" data-thumb="' +
          type +
          '" data-preset="' +
          key +
          '"></canvas></span><span class="part-copy"><b>' +
          name +
          "</b><small>" +
          size +
          "</small></span>" +
          icon("plus") +
          "</button>"
        );
      })
      .join("") +
    project.parts
      .map((p) => {
        const type = p.type ?? "box";
        const size = format(p.width) + " × " + format(p.depth) +
          (type === "sheet" ? " m · テープ留め" : " × " + format(p.height) + " m");
        return `<button class="part" data-part="${escape(p.id)}"><span class="thumb ${type}"><canvas aria-hidden="true" data-thumb="${type}" data-template="${escape(p.id)}"></canvas></span><span class="part-copy"><b>${escape(p.name)}</b><small>${size}</small></span>${icon("plus")}</button>`;
      })
      .join("") +
    '</div><button class="new-part" data-action="new-part">' +
    icon("plus") +
    "独自パーツを作成</button></section>" +
    '<section class="side-section"><div class="section-head"><h2>表示・操作設定</h2></div>' +
    displayRows
      .map(
        ([k, ic, label]) =>
          '<label class="display-row">' +
          icon(ic) +
          label +
          '<input type="checkbox" role="switch" data-view="' +
          k +
          '" ' +
          (project.view[k] ? "checked" : "") +
          "></label>",
      )
      .join("") +
    "</section>"
  );
}
function partName(item) {
  return item.partId
    ? (project.parts.find((p) => p.id === item.partId)?.name ?? names[item.type])
    : names[item.type];
}
function itemName(item) {
  let n = 0;
  for (const i of project.items) {
    if (i.type === item.type) n++;
    if (i.id === item.id) break;
  }
  return partName(item) + " " + String(n).padStart(2, "0");
}
function warningText(i, graph) {
  const range = placementIssue(project, i, graph),
    record = interferences(graph).members.get(i.id);
  const { floorCurtains, fog } = stageWarnings(project.room, graph);
  const warnings = [range];
  if (floorCurtains.has(i.id)) warnings.push("暗幕が床に触れています");
  const ahead = fog.get(i.id);
  if (ahead?.type === "wall") warnings.push("フォグの噴出方向に教室の壁があります");
  if (ahead?.type === "curtain") warnings.push("フォグの噴出方向に " + itemName(graph.byId.get(ahead.id)) + " があります");
  if (!record) return warnings.filter(Boolean).join(" ／ ");
  if (!graph.itemLabels) {
    graph.itemLabels = new Map();
    const numbers = new Map();
    for (const part of graph.byId.values()) {
      const n = (numbers.get(part.type) ?? 0) + 1;
      numbers.set(part.type, n);
      graph.itemLabels.set(
        part.id,
        partName(part) + " " + String(n).padStart(2, "0"),
      );
    }
  }
  const partners = record.ids.map((id) => graph.itemLabels.get(id)).join("、");
  const rest = record.count - record.ids.length;
  return [partners + (rest ? " ほか" + rest + "個" : "") + "と干渉", ...warnings]
    .filter(Boolean)
    .join(" ／ ");
}
function listPanel(issues = false) {
  const counts = Object.fromEntries([...types, "box"].map((t) => [t, 0])),
    graph = supportGraph(project.items, project.room);
  const list = project.items
    .map((i) => {
      const n = ++counts[i.type],
        warning = warningText(i, graph);
      if (issues && !warning) return "";
      return (
        '<button class="list-row ' +
        i.type +
        (warning ? " warn" : "") +
        '" data-select="' +
        escape(i.id) +
        '"><span class="swatch"></span>' +
        escape(partName(i)) +
        " " +
        String(n).padStart(2, "0") +
        "<small>" +
        (escape(warning) ||
          (i.on || i.pins
            ? ({ curtain: "掛けた暗幕", sheet: "テープ留め済み" })[i.type] ??
              graph.levels.get(i.id).depth + "段目"
            : "1 " + units[i.type])) +
        "</small></button>"
      );
    })
    .join("");
  return (
    '<section class="side-section list-section"><div class="section-head"><h2>' +
    (issues ? "配置の警告" : "配置したパーツ") +
    "</h2></div>" +
    (list || '<p class="hint">該当するパーツはありません。</p>') +
    "</section>"
  );
}
function inspector(i) {
  const furniture = isFurniture(i.type),
    f = (label, k, min, max, step = "any") =>
      numberField(label, k, i[k], min, max, step);
  const graph = supportGraph(project.items, project.room),
    warning = warningText(i, graph);
  const mounted = i.on ? graph.byId.get(i.on) : null;
  const sheet = i.type === "sheet", cloth = sheet || i.type === "curtain";
  return (
    '<section class="side-section inspector"><button class="crumb" data-action="parts">' +
    icon("component") +
    'パーツライブラリへ</button><div class="section-head"><h2>' +
    escape(itemName(i)) +
    "</h2>" +
    icon(i.type === "person" ? "person-standing" : "box") +
    "</div>" +
    '<p class="issue-note" ' +
    (warning ? "" : "hidden") +
    ">" +
    icon("triangle-alert") +
    " <span>" +
    escape(warning) +
    "</span></p>" +
    (i.wall || i.hooks || (sheet && i.pins)
      ? ""
      : sheet && mounted
      ? '<fieldset><legend>貼る面</legend><div class="row-actions">' +
        sheetSides.map((label, side) => '<button class="mini-action" data-sheet-side="' + side +
          '" aria-pressed="' + (side === (i.side ?? 0)) + '">' + label + '</button>').join("") +
        '</div></fieldset>'
      : '<fieldset><legend>配置</legend><div class="fields">' +
    f("X 座標 (m)", "x", -1000, 1000) +
    f("Y 座標 (m)", "y", -1000, 1000) +
    f("回転 (°)", "angle", -360, 360) +
    "</div></fieldset>") +
    "<fieldset><legend>" +
    (cloth ? "広げた寸法" : "パーツ寸法") +
    '</legend><div class="fields">' +
    f("幅 (m)", "width", 0.05, 20) +
    f(cloth ? "長さ (m)" : "奥行 (m)", "depth", 0.05, 20) +
    (cloth
      ? ""
      : f(i.type === "person" ? "身長 (m)" : "高さ (m)", "height", 0.05, 10)) +
    (partColors[i.type] ? colorField("色", i.color ?? partColors[i.type]) : "") +
    "</div></fieldset>" +
    (sheet ? '<button class="new-part" data-action="fix-sheet">' + icon("magnet") +
      '4点固定を編集</button>' + (i.on || i.pins || i.wall
        ? '<p class="section-note">' + sheetPins(i, graph).map((pin, index) => {
          const base = graph.byId.get(pin?.base);
          return sheetCorners[index] + " " + (pin?.wall !== undefined
            ? wallNames[pin.wall] : base ? escape(itemName(base)) : "未固定");
        }).join("<br>") + "</p>" : "") : "") +
    (cloth && project.room.kind === "classroom"
      ? '<button class="new-part" data-action="mount-wall">' + icon("magnet") +
        (i.wall ? "壁の取り付け位置を変更" : sheet ? "壁に貼る" : "壁に掛ける") +
        "</button>" : "") +
    (i.wall ? '<p class="section-note">' + wallNames[i.wall.side] + " · 高さ " +
      meters(i.wall.height * CLASSROOM_WALL_HEIGHT) +
      ' m</p><button class="mini-action" data-action="unmount-wall">壁から外す</button>' : "") +
    (i.type === "curtain" ? '<button class="new-part" data-action="hang-curtain">' + icon("magnet") +
      (i.hooks ? "フックの位置を変更" : "フックで掛ける") + '</button>' +
      (i.hooks ? '<button class="mini-action" data-action="unhook-curtain">フックを外す</button>' : "") : "") +
    (isEffect(i.type)
      ? '<fieldset><legend>演出</legend><label class="display-row"><input type="checkbox" name="active"' +
        (i.active ? " checked" : "") + ">" + (i.type === "light" ? "ライトを点灯" : "フォグを出す") +
        '</label><div class="fields">' +
        f(i.type === "light" ? "明るさ (%)" : "濃さ (%)", "strength", 0, 100, 1) +
        f("届く距離 (m)", "reach", 0.3, 20) +
        (i.type === "light" ? colorField("光の色", i.color) : "") +
        '</div></fieldset>'
      : "") +
    (i.type === "curtain" && !i.wall && !i.hooks
      ? '<fieldset><legend>折り曲げ</legend><div class="fields">' +
        numberField("曲げ角度 (°)", "bendAngle", i.bendAngle ?? 0, -90, 90) +
        numberField("折り位置 (%)", "bendAt", i.bendAt ?? 50, 10, 90) +
        '</div><div class="row-actions"><button class="mini-action" data-bend="-90">左90°</button><button class="mini-action" data-bend="0">直線</button><button class="mini-action" data-bend="90">右90°</button></div></fieldset>'
      : "") +
    (mounted
      ? '<p class="section-note">' +
        (i.type === "curtain" ? "掛け先" : sheet ? "貼り付け先" : "載せ先") +
        "　" +
        (i.type === "curtain"
          ? clothSurface(i, graph)
              .contacts.map((id) => escape(itemName(graph.byId.get(id))))
              .join("・") || escape(itemName(mounted))
          : escape(itemName(mounted))) +
        "</p>"
      : "") +
    (i.type === "curtain" && mounted
      ? '<button class="new-part" data-action="refit-curtain">' +
        icon("rotate-cw") +
        "机の列に掛け直す</button>"
      : "") +
    (graph.curtainTops.has(i.id) && graph.levels.get(i.id).depth < MAX_LEVELS
      ? '<button class="new-part" data-action="drape">' +
        icon("plus") +
        "暗幕を掛ける</button>"
      : "") +
    (canTapeTo(i.type) && graph.levels.get(i.id).depth < MAX_LEVELS
      ? '<button class="new-part" data-action="tape-sheet">' + icon("plus") + '側面にシートを貼る</button>'
      : "") +
    (furniture
      ? '<fieldset><legend>固定テープ</legend><div class="fields">' +
        f("追加の固定箇所数", "anchors", 0, 500, 1) +
        "</div></fieldset>"
      : "") +
    '<div class="row-actions">' + (i.pins || i.wall || i.hooks ? "" : '<button class="mini-action" data-action="rotate">' +
    icon("rotate-cw") +
    '90°</button>') + '<button class="mini-action" data-action="duplicate">' +
    icon("copy") +
    (graph.children.has(i.id) ? "まとめて複製" : "複製") +
    '</button><button class="mini-action danger" data-action="delete">' +
    icon("trash-2") +
    (graph.children.has(i.id) ? "まとめて削除" : "削除") +
    "</button></div></section>"
  );
}
function thumbnails() {
  for (const c of document.querySelectorAll("[data-thumb]"))
    drawThumb(
      c,
      c.dataset.thumb,
      c.dataset.preset === "longDesk"
        ? longDesk
        : project.parts.find((p) => p.id === c.dataset.template),
    );
}
function renderSide() {
  const i = getSelected();
  if (!i) selected = null;
  $("parts-tab").classList.toggle("active", panel === "parts");
  $("list-tab").classList.toggle("active", panel !== "parts");
  $("side-content").innerHTML = i
    ? inspector(i)
    : panel === "parts"
      ? partsPanel()
      : listPanel(panel === "issues");
  thumbnails();
}
function render() {
  renderMain();
  renderSide();
}
function showParts(p = "parts") {
  if (tool === "fix-sheet" || tool === "hang-curtain") tool = "select";
  selected = null;
  panel = p;
  render();
  $("side-content").scrollTop = 0;
}
function select(id) {
  if (
    tool === "multi" &&
    id &&
    project.items.find((i) => i.id === id)?.type !== "curtain"
  ) {
    const ids = stacksAt(supportGraph(project.items, project.room), id),
      remove = ids.every((id) => roots.has(id));
    for (const root of ids) {
      if (remove) roots.delete(root);
      else roots.add(root);
    }
    render();
    return;
  }
  selected = id;
  render();
  $("side-content").scrollTop = 0;
}
function planBounds(points) {
  const xs = points.map(([x]) => x),
    ys = points.map(([, y]) => y);
  return [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
}
function spaceFree([l, r, t, b], occupied) {
  return !occupied.some(
    ([bl, br, bt, bb]) =>
      l < br + 0.025 && r > bl - 0.025 && t < bb + 0.025 && b > bt - 0.025,
  );
}
function locate(type, template) {
  const { room } = project;
  const base = makeItem(
    type,
    room.width / 2,
    room.depth / 2,
    template ? { ...structuredClone(template), id: crypto.randomUUID() } : {},
  );
  delete base.on;
  delete base.supportRows;
  delete base.pins;
  delete base.wall;
  delete base.hooks;
  const spanX = Math.min(room.width / 2, base.width / 2),
    spanY = Math.min(room.depth / 2, base.depth / 2);
  const occupied = project.items.map((i) => planBounds(corners(i)));
  const positions = [],
    step = Math.max(0.25, Math.max(room.width, room.depth) / 45);
  const origin = [template?.x ?? room.width / 2, template?.y ?? room.depth / 2];
  for (let y = spanY; y <= room.depth - spanY + 0.001; y += step)
    for (let x = spanX; x <= room.width - spanX + 0.001; x += step)
      positions.push([x, y]);
  positions.push([room.width / 2, room.depth / 2]);
  positions.sort(
    (a, b) =>
      Math.hypot(a[0] - origin[0], a[1] - origin[1]) -
      Math.hypot(b[0] - origin[0], b[1] - origin[1]),
  );
  let fallback = null;
  for (const [x, y] of positions) {
    base.x = round(project.view.snap ? Math.round(x * 10) / 10 : x);
    base.y = round(project.view.snap ? Math.round(y * 10) / 10 : y);
    if (placementIssue(project, base)) continue;
    fallback ??= [base.x, base.y];
    if (spaceFree(planBounds(corners(base)), occupied)) return base;
  }
  [base.x, base.y] = fallback ?? [room.width / 2, room.depth / 2];
  return base;
}
function add(type, template, newPart = null) {
  const graph = template?.id && supportGraph(project.items, project.room);
  const originals = graph
    ? stackMotion(graph, assembly(graph, template), template.id).poses
    : [];
  if (project.items.length + Math.max(1, originals.length) > MAX_ITEMS) {
    tell("配置数の上限に達しています");
    return;
  }
  const i = locate(type, template);
  update(() => {
    if (newPart) project.parts.push(newPart);
    project.items.push(i);
    if (originals.length > 1) {
      const ids = new Map([[template.id, i.id]]);
      for (const { item: orig } of originals.slice(1)) {
        const copy = {
          ...orig,
          id: crypto.randomUUID(),
          on: ids.get(orig.on),
          x: round(orig.x + i.x - template.x),
          y: round(orig.y + i.y - template.y),
        };
        remapCurtainRows(copy, ids);
        ids.set(orig.id, copy.id);
        project.items.push(copy);
      }
    }
    selected = i.id;
    panel = "parts";
    tool = "select";
  });
  drawer(false);
  tell(template?.id ? "複製しました" : partName(i) + "を追加しました");
}
function copyGroup() {
  const graph = supportGraph(project.items, project.room),
    poses = selectedStacks(graph, roots);
  if (!poses.length) return;
  if (project.items.length + poses.length > MAX_ITEMS)
    return tell("配置数の上限に達しています");
  const [l, r, t, b] = planBounds(poses.flatMap((p) => corners(p.item)));
  const w = round(r - l + 0.15),
    h = round(b - t + 0.15);
  const occupied = project.items.map((i) => planBounds(corners(i)));
  const candidates = [];
  for (let ring = 1; ring <= 4; ring++) {
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
      [1, 1],
      [-1, 1],
      [1, -1],
      [-1, -1],
    ]) {
      const x = ring * dx * w,
        y = ring * dy * h;
      if (
        l + x >= 0 &&
        r + x <= project.room.width &&
        t + y >= 0 &&
        b + y <= project.room.depth
      )
        candidates.push([x, y]);
    }
  }
  const offset = candidates.find(([x, y]) =>
    spaceFree([l + x, r + x, t + y, b + y], occupied),
  ) ??
    candidates[0] ?? [0.3, 0.3];
  const copies = copyStacks(poses, ...offset);
  update(() => {
    project.items.push(...copies);
    roots = new Set(copies.filter((i) => !i.on).map((i) => i.id));
  });
  tell(copies.length + "個をコピーしました。ドラッグで移動できます");
}
function drapeGroup() {
  const cloth = getSelected();
  if (cloth?.type !== "curtain") return;
  const result = placeCurtainAcross(cloth, supportGraph(project.items, project.room), roots);
  if (!result)
    return tell("この暗幕の寸法では掛けられません。幅か長さを調整してください");
  update(() => {
    delete cloth.wall;
    delete cloth.hooks;
    Object.assign(cloth, result.placement);
    tool = "select";
  });
  drawer(false);
  tell(
    result.coversAll
      ? "選んだ暗幕を渡しました"
      : "暗幕を渡しました。一部の掛け先には布が届いていません",
  );
}
function movingParts(graph, item) {
  const motion = stackMotion(graph, assembly(graph, item), item.id);
  keepSharedCloths(motion);
  return motion.poses;
}
function correctMounted(graph, item, detachOutside) {
  if (!item.on) return;
  const base = graph.byId.get(item.on);
  if (item.type === "sheet") {
    tapeSheet(item, base);
    return;
  }
  if (item.type === "curtain") {
    graph.cloths?.delete(item.id);
    const { contacts, beneath } = clothSurface(item, graph);
    if (!beneath.includes(base.id)) {
      const next = contacts.find(
        (id) => graph.levels.get(id).depth < MAX_LEVELS,
      );
      if (next) item.on = next;
      else delete item.on;
    }
  } else if (detachOutside && !supportPoint(base, item.x, item.y).inside)
    delete item.on;
  else {
    const pos = seatOn(base, item, item.x, item.y, item.angle, false);
    if (item.x !== pos.x || item.y !== pos.y)
      setPose(movingParts(graph, item), pos.x, pos.y, pos.angle);
  }
}
function remove() {
  const i = getSelected();
  if (i)
    update(() => {
      const ids = new Set(
        movingParts(supportGraph(project.items, project.room), i).map((p) => p.item.id),
      );
      project.items = project.items.filter((k) => !ids.has(k.id));
      const graph = supportGraph(project.items, project.room);
      for (const sheet of project.items) {
        if (!sheet.pins) continue;
        sheet.pins.forEach((pin, index) => {
          if (pin && ids.has(pin.base)) setSheetPin(sheet, index, null, graph);
        });
      }
      selected = null;
    });
}
function duplicateItem() {
  const item = getSelected();
  if (item) add(item.type, item);
}
function rotateSelection(graph, item, degrees) {
  if (item.pins || item.wall || item.hooks) return;
  if (item.type === "sheet" && item.on) {
    tapeSheet(item, graph.byId.get(item.on), ((item.side ?? 0) + Math.round(degrees / 90) + 4) % 4);
    return;
  }
  const root = rotationRoot(graph, item);
  setPose(
    movingParts(graph, root),
    root.x,
    root.y,
    normalizeAngle(root.angle + degrees),
  );
  correctMounted(graph, root, false);
}
function rotateItem() {
  const i = getSelected();
  if (i)
    update(() => {
      rotateSelection(supportGraph(project.items, project.room), i, 90);
    });
}
function viewChange(values) {
  if (values.mode && values.mode !== project.view.mode) measurePoints = [];
  Object.assign(project.view, values);
  save();
  renderMain();
}
function changeTool(next) {
  if (next === "multi" && getSelected()?.type !== "curtain") selected = null;
  tool = next;
  if (tool !== "measure") measurePoints = [];
  render();
}
function startCurtainHooks() {
  const cloth = getSelected();
  if (cloth?.type !== "curtain") return;
  draftHooks = cloth.hooks?.slice() ?? [null, null];
  const { room } = project;
  if (cloth.wall && room.kind === "classroom") {
    const half = cloth.width / (2 * wallLength(room, cloth.wall.side));
    draftHooks = [-half, half].map((offset) => ({
      ...cloth.wall,
      along: Math.max(0, Math.min(1, cloth.wall.along + offset)),
      height: Math.max(0.05 / CLASSROOM_WALL_HEIGHT, cloth.wall.height),
    }));
  }
  hookEnd = 0;
  $("hook-height").value = draftHooks[0]?.z ?? CLASSROOM_WALL_HEIGHT;
  $("hook-wall").checked = draftHooks[0]?.side !== undefined || !draftHooks[0];
  $("hook-error").textContent = "";
  drawer(false);
  changeTool("hang-curtain");
  $("curtain-hooks-tools").querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
}
function pickCurtainHook(geometry, pt) {
  const cloth = getSelected();
  if (cloth?.type !== "curtain") return;
  const error = $("hook-error");
  const { room } = project;
  const wall = $("hook-wall").checked ? geometry.wallMountAt(...pt) : null;
  let hook;
  if (wall) {
    hook = { ...wall, height: Math.max(0.05 / CLASSROOM_WALL_HEIGHT, wall.height) };
  } else {
    const [x, y] = geometry.world(...pt), input = $("hook-height");
    if (x < -1e-6 || x > room.width + 1e-6 || y < -1e-6 || y > room.depth + 1e-6) {
      error.textContent = "壁面、または室内の床を選んでください";
      return;
    }
    if (!input.reportValidity() || !Number.isFinite(input.valueAsNumber)) {
      error.textContent = "室内の高さを 0.05～10 m で入力してください";
      return;
    }
    hook = {
      x: Math.max(0, Math.min(room.width, round(x))),
      y: Math.max(0, Math.min(room.depth, round(y))),
      z: input.valueAsNumber,
    };
  }
  const next = draftHooks.slice();
  next[hookEnd] = hook;
  const before = snapshot();
  error.textContent = next.every(Boolean) ? hangCurtain(cloth, room, next) : "";
  if (error.textContent) return;
  draftHooks = next;
  if (!next[1 - hookEnd]) hookEnd = 1 - hookEnd;
  remember(before);
  render();
}
function startSheetFix() {
  const sheet = getSelected();
  if (sheet?.type !== "sheet") return;
  tapeCorner = Math.max(0, sheetPins(sheet).findIndex((pin) => !pin));
  $("sheet-fix-error").textContent = "";
  drawer(false);
  changeTool("fix-sheet");
  $("sheet-fix-tools").querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
}
function applySheetFix(pin) {
  const sheet = getSelected();
  if (sheet?.type !== "sheet") return "";
  const before = snapshot();
  const problem = setSheetPin(sheet, tapeCorner, pin, supportGraph(project.items, project.room));
  if (problem) {
    const distance = format(problem.distance, 4);
    const limit = format(problem.limit, 4);
    return sheetCorners[problem.corner] + "から遠すぎます。" +
      problem.kind + "の上限 " + limit + " m（指定位置まで " + distance + " m）";
  }
  $("sheet-fix-error").textContent = "";
  if (pin) {
    const pins = sheetPins(sheet);
    const next = [1, 2, 3].map((offset) => (tapeCorner + offset) % 4).find((index) => !pins[index]);
    if (next !== undefined) tapeCorner = next;
  }
  remember(before);
  render();
  return "";
}
function zoom(mult) {
  viewChange({ zoom: bounded(round(project.view.zoom * mult), 0.4, 5) });
}
$("parts-tab").onclick = () => showParts();
$("list-tab").onclick = () => showParts("list");
$("mobile-parts").onclick = () => {
  drawer(true);
  renderSide();
};
$("drawer-shade").onclick = $("close-drawer").onclick = () => drawer(false);
$("side-content").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.add === "longDesk") add("desk", longDesk);
  else if (b.dataset.add) add(b.dataset.add);
  if (b.dataset.action === "fix-sheet") startSheetFix();
  if (b.dataset.action === "hang-curtain") startCurtainHooks();
  if (b.dataset.action === "unhook-curtain") {
    const item = getSelected();
    if (item?.hooks) update(() => { delete item.hooks; });
  }
  if (b.dataset.action === "mount-wall") wallMountDialog();
  if (b.dataset.action === "unmount-wall") {
    const item = getSelected();
    if (item?.wall) update(() => { delete item.wall; });
  }
  if (b.dataset.sheetSide !== undefined) {
    const sheet = getSelected();
    const base = project.items.find((item) => item.id === sheet?.on);
    if (sheet?.type === "sheet" && base)
      update(() => tapeSheet(sheet, base, Number(b.dataset.sheetSide)));
  }
  if (b.dataset.action === "tape-sheet") {
    const base = getSelected();
    if (project.items.length >= MAX_ITEMS) return tell("配置数の上限に達しています");
    if (base && canTapeTo(base.type)) {
      const sheet = makeItem("sheet", base.x, base.y);
      tapeSheet(sheet, base);
      update(() => {
        project.items.push(sheet);
        selected = sheet.id;
      });
      drawer(false);
      tell("シートをテープ2か所で貼りました");
    }
  }
  if (b.dataset.bend !== undefined && getSelected()?.type === "curtain")
    update(() => {
      delete getSelected().autoBend;
      getSelected().bendAngle = Number(b.dataset.bend);
    });
  if (b.dataset.action === "refit-curtain") {
    const cloth = getSelected();
    if (cloth?.on && cloth.type === "curtain") {
      const graph = supportGraph(project.items, project.room);
      const ids = cloth.supportRows ?? [
        ...new Set(
          [cloth.on, ...clothSurface(cloth, graph).contacts].map(
            (id) => stackRoot(graph, id).id,
          ),
        ),
      ];
      const fitted = curtainAcross(graph, ids);
      if (fitted) {
        update(() =>
          Object.assign(cloth, {
            bendAngle: undefined,
            bendAt: undefined,
            autoBend: undefined,
            ...fitted,
            id: cloth.id,
            anchors: cloth.anchors,
          }),
        );
        drawer(false);
        tell("暗幕の寸法を机の列と床までの高さに合わせました");
      } else tell("この列に合う暗幕の寸法を設定できません");
    }
  }
  if (b.dataset.action === "drape") {
    const base = getSelected();
    if (
      base &&
      project.items.length < MAX_ITEMS &&
      supportGraph(project.items, project.room).curtainTops.has(base.id)
    ) {
      const cloth = makeItem("curtain", base.x, base.y, {
        on: base.id,
        angle: base.angle,
      });
      update(() => {
        project.items.push(cloth);
        selected = cloth.id;
      });
      drawer(false);
      tell("暗幕を掛けました");
    }
  }
  if (b.dataset.part) {
    const p = project.parts.find((p) => p.id === b.dataset.part);
    if (p) addCustomPart(p);
  }
  if (b.dataset.action === "new-part") customDialog();
  if (b.dataset.select) select(b.dataset.select);
  switch (b.dataset.action) {
    case "parts":
      showParts();
      break;
    case "rotate":
      rotateItem();
      break;
    case "delete":
      remove();
      break;
    case "duplicate":
      duplicateItem();
      break;
  }
});
$("side-content").addEventListener("change", (e) => {
  const el = e.target;
  if (el.dataset.view) {
    viewChange({ [el.dataset.view]: el.checked });
    return;
  }
  const i = getSelected();
  if (!i || !el.name) return;
  if (el.name === "active" || el.name === "color") {
    const before = snapshot();
    i[el.name] = el.name === "active" ? el.checked : el.value;
    remember(before);
    renderMain();
    return;
  }
  if (!el.reportValidity()) {
    el.value = i[el.name];
    return;
  }
  const before = snapshot();
  const previousSupport = i.on,
    value = round(el.valueAsNumber),
    graph = supportGraph(project.items, project.room);
  if (el.name === "angle") {
    rotateSelection(graph, i, value - i.angle);
  } else if (["x", "y"].includes(el.name)) {
    const next = { ...i, [el.name]: value };
    setPose(movingParts(graph, i), next.x, next.y, next.angle);
    correctMounted(graph, i, true);
  } else {
    if (el.name === "height" && i.type === "desk" && i.pitch === i.height)
      i.pitch = value;
    if (el.name === "bendAngle" || el.name === "bendAt") delete i.autoBend;
    i[el.name] = value;
    if (["width", "depth"].includes(el.name)) {
      correctMounted(graph, i, false);
      for (const child of graph.children.get(i.id) ?? [])
        correctMounted(graph, child, false);
    }
  }
  el.value = i[el.name];
  remember(before);
  renderMain();
  const warning = warningText(i, supportGraph(project.items, project.room)),
    note = $("side-content").querySelector(".issue-note");
  note.hidden = !warning;
  note.querySelector("span").textContent = warning;
  if (previousSupport !== i.on || i.on || graph.children.has(i.id))
    renderSide();
});
$("undo").onclick = () => history(back, forward);
$("redo").onclick = () => history(forward, back);
$("view-2d").onclick = () => viewChange({ mode: "2d", panX: 0, panY: 0 });
$("dark-tool").onclick = () => viewChange({ dark: !project.view.dark });
$("view-3d").onclick = () => {
  if (tool === "pen" || tool === "erase") tool = "select";
  viewChange({ mode: "3d", panX: 0, panY: 0 });
};
$("memo-tool").onclick = () => {
  selected = null;
  changeTool(tool === "pen" || tool === "erase" ? "select" : "pen");
  renderSide();
};
$("ink-pen").onclick = () => changeTool("pen");
$("ink-eraser").onclick = () => changeTool("erase");
$("ink-done").onclick = () => changeTool("select");
for (const b of document.querySelectorAll("[data-color]"))
  b.onclick = () => {
    inkColor = b.dataset.color;
    changeTool("pen");
  };
$("orbit").onclick = () =>
  viewChange({ angle: (project.view.angle + 90) % 360 });
$("fit").onclick = () => viewChange({ zoom: 1, panX: 0, panY: 0 });
$("select-tool").onclick = () => changeTool("select");
$("pan-tool").onclick = () => changeTool("pan");
$("group-tool").onclick = () =>
  changeTool(tool === "multi" ? "select" : "multi");
$("group-done").onclick = () => changeTool("select");
$("measure-tool").onclick = () => {
  measurePoints = [];
  drawer(false);
  changeTool("measure");
};
$("measure-reset").onclick = () => {
  measurePoints = [];
  renderMain();
  $("scene").focus({ preventScroll: true });
};
$("measure-done").onclick = () => {
  changeTool("select");
  $("canvas-tools").querySelector("summary").focus({ preventScroll: true });
};
const canvasTools = $("canvas-tools");
const toolsSummary = canvasTools.querySelector("summary");
canvasTools.addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button || button.id === "zoom-in" || button.id === "zoom-out") return;
  canvasTools.open = false;
  if (button.id === "measure-tool") $("scene").focus({ preventScroll: true });
  else toolsSummary.focus({ preventScroll: true });
});
document.addEventListener("pointerdown", (event) => {
  if (!canvasTools.contains(event.target)) canvasTools.open = false;
});
$("group-copy").onclick = copyGroup;
$("group-drape").onclick = drapeGroup;
$("part-rotate").onclick = rotateItem;
$("part-fix-sheet").onclick = startSheetFix;
$("part-hang-curtain").onclick = startCurtainHooks;
$("curtain-hooks-tools").onclick = (event) => {
  const button = event.target.closest("[data-hook-end]");
  if (!button) return;
  hookEnd = Number(button.dataset.hookEnd);
  const hook = draftHooks[hookEnd];
  if (hook) {
    $("hook-wall").checked = hook.side !== undefined;
    if (hook.z !== undefined) $("hook-height").value = hook.z;
  }
  $("hook-error").textContent = "";
  renderMain();
};
$("hook-done").onclick = () => {
  changeTool("select");
  $("part-hang-curtain").focus({ preventScroll: true });
};
$("hook-reset").onclick = () => {
  draftHooks = [null, null];
  hookEnd = 0;
  $("hook-wall").checked = true;
  $("hook-error").textContent = "";
  renderMain();
  $("curtain-hooks-tools").querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
};
$("part-duplicate").onclick = duplicateItem;
$("part-delete").onclick = () => {
  remove();
  $("undo").focus({ preventScroll: true });
  tell("削除しました。「元に戻す」で復元できます");
};
$("sheet-fix-tools").onclick = (event) => {
  const button = event.target.closest("[data-fix-corner]");
  if (button) {
    tapeCorner = Number(button.dataset.fixCorner);
    $("sheet-fix-error").textContent = "";
    renderMain();
  }
};
$("sheet-fix-done").onclick = () => {
  changeTool("select");
  $("part-fix-sheet").focus({ preventScroll: true });
};
$("sheet-fix-remove").onclick = () => applySheetFix(null);
$("zoom-in").onclick = () => zoom(1.2);
$("zoom-out").onclick = () => zoom(1 / 1.2);
$("issue-chip").onclick = () => {
  tool = "select";
  showParts("issues");
  drawer(true);
};

const canvas = $("scene");
interaction = installGestures({
  canvas,
  handle: $("rotate-handle"),
  state: () => ({ project, selected, roots, tool, geometry, inkColor }),
  selectStack: (id) => {
    roots = new Set([id]);
    changeTool("multi");
  },
  group: (next) => {
    roots = next;
    renderMain();
  },
  paint,
  tell,
  select: (id) => (id ? select(id) : showParts()),
  restore: (json, selection) => {
    project = JSON.parse(json);
    selected = selection;
    render();
  },
  commit: (before) => {
    remember(before);
    render();
  },
  saveView: () => {
    save();
    renderMain();
  },
  rotate90: rotateItem,
  hangCurtain: pickCurtainHook,
  fixSheet: (geometry, pt) => {
    const pin = geometry.sheetPin(...pt, tapeCorner);
    if (pin) $("sheet-fix-error").textContent = applySheetFix(pin);
    else tell("家具の天板・側面か、立体図で壁を選んでください");
  },
  measure: (geometry, pt) => {
    if (measurePoints.length === 2) measurePoints = [];
    measurePoints.push(geometry.measurePoint(...pt));
    renderMain();
  },
  label: (text) => {
    const el = $("gesture-label");
    if (el.textContent !== text) el.textContent = text;
    el.hidden = !text;
  },
});
canvas.addEventListener("dblclick", (e) => {
  if (tool !== "select") return;
  const rect = canvas.getBoundingClientRect(),
    id = geometry?.hit(e.clientX - rect.left, e.clientY - rect.top);
  if (id) {
    select(id);
    drawer(true);
  }
});
canvas.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    if (interaction.active()) return;
    zoom(e.deltaY < 0 ? 1.1 : 1 / 1.1);
  },
  { passive: false },
);

function modal(title, content, footer, submit) {
  $("dialog-title").textContent = title;
  $("dialog-content").innerHTML =
    content + '<p class="dialog-error" id="dialog-error" role="alert"></p>';
  $("dialog-foot").innerHTML = footer;
  dialogSubmit = submit;
  if (!$("dialog").open) $("dialog").showModal();
}
const cancelButton =
  '<button type="button" class="button secondary" data-close>キャンセル</button>';
const applyButton =
  '<button type="submit" class="button primary">適用</button>';
function wallMountDialog() {
  const item = getSelected();
  const { room } = project;
  if (!item || room.kind !== "classroom") return;
  const side = item.wall?.side ?? 0;
  const max = wallLength(room, side);
  modal(
    item.type === "sheet" ? "壁にシートを貼る" : "壁に暗幕を掛ける",
    '<div class="fields"><label class="field wide">壁<select id="mount-wall-side">' +
      wallNames.map((name, i) => '<option value="' + i + '"' +
        (i === side ? " selected" : "") + '>' + name + "</option>").join("") +
      "</select></label>" +
      numberField("左端から中央まで (m)", "wall-along", round((item.wall?.along ?? 0.5) * max), 0, max) +
      numberField("床から上端まで (m)", "wall-height", round((item.wall?.height ?? 1) * CLASSROOM_WALL_HEIGHT), 0.05, CLASSROOM_WALL_HEIGHT) +
      '</div><p class="hint">平面図の座標が小さい方を壁の左端とします。</p>',
    cancelButton + applyButton,
    () => {
      const side = Number($("mount-wall-side").value);
      update(() => mountOnWall(item, room, {
        side,
        along: along.valueAsNumber / wallLength(room, side),
        height: $("dialog-form").elements["wall-height"].valueAsNumber / CLASSROOM_WALL_HEIGHT,
      }));
      $("dialog").close();
    },
  );
  const along = $("dialog-form").elements["wall-along"];
  $("mount-wall-side").onchange = (event) => {
    along.max = wallLength(room, Number(event.target.value));
    along.value = Math.min(along.valueAsNumber || 0, Number(along.max));
  };
}
$("sheet-fix-input").onclick = () => {
  const sheet = getSelected();
  if (sheet?.type !== "sheet") return;
  const current = sheetPins(sheet, supportGraph(project.items, project.room))[tapeCorner];
  const supports = project.items.filter((item) => canTapeTo(item.type));
  const walls = project.room.kind === "classroom" ? wallNames.map((name, side) =>
    '<option data-wall="' + side + '"' + (side === current?.wall ? " selected" : "") +
    '>' + name + '</option>').join("") : "";
  if (!supports.length && !walls) return tell("先に机などを配置してください");
  modal(sheetCorners[tapeCorner] + "の固定位置",
    '<div class="fields">' +
    '<label class="field wide">貼り付け先<select id="pin-base">' + supports.map((item) =>
      '<option value="' + escape(item.id) + '"' + (item.id === current?.base ? " selected" : "") +
      '>' + escape(itemName(item)) + '</option>').join("") + walls + '</select></label>' +
    '<label class="field wide" id="pin-side-field">貼る面<select id="pin-side">' + sheetSides.map((label, index) =>
      '<option value="' + index + '"' + (index === current?.side ? " selected" : "") + '>' + label + '</option>').join("") + '</select></label>' +
    numberField("面の横位置 (%)", "pin-along", round(100 * (current?.along ?? 0.5)), 0, 100) +
    numberField("面の高さ (%)", "pin-height", round(100 * (current?.height ?? (tapeCorner < 2 ? 1 : 0.08))), 0, 100) +
    '</div><p class="hint">高さは家具や壁の下端が0%、上端が100%です。</p>',
    cancelButton + applyButton,
    () => {
      const form = $("dialog-form");
      const option = $("pin-base").selectedOptions[0];
      const target = option.dataset.wall === undefined
        ? { base: option.value, side: Number($("pin-side").value) }
        : { wall: Number(option.dataset.wall) };
      const error = applySheetFix({ ...target,
        along: form.elements["pin-along"].valueAsNumber / 100,
        height: form.elements["pin-height"].valueAsNumber / 100 });
      $("dialog-error").textContent = error;
      if (error) return;
      $("dialog").close();
    });
  const syncSide = () => {
    $("pin-side-field").hidden = $("pin-base").selectedOptions[0].dataset.wall !== undefined;
  };
  $("pin-base").onchange = syncSide;
  syncSide();
};
$("dialog-form").onsubmit = (e) => {
  e.preventDefault();
  dialogSubmit?.();
};
$("dialog-close").onclick = () => $("dialog").close();
$("dialog").addEventListener("click", (e) => {
  if (e.target.closest("[data-close]")) $("dialog").close();
});
function zoneRow(z) {
  return (
    '<div class="zone-row" data-id="' +
    escape(z.id) +
    '"><div class="zone-top"><select name="kind" aria-label="範囲の種類"><option value="allowed" ' +
    (z.kind === "allowed" ? "selected" : "") +
    '>設置可能</option><option value="blocked" ' +
    (z.kind === "blocked" ? "selected" : "") +
    '>設置除外</option></select><button class="icon-btn" type="button" data-zone-remove title="範囲を削除" aria-label="範囲を削除">' +
    icon("trash-2") +
    '</button></div><div class="fields">' +
    numberField("X (m)", "x", z.x, 0, 200) +
    numberField("Y (m)", "y", z.y, 0, 200) +
    numberField("幅 (m)", "width", z.width, 0.01, 200) +
    numberField("奥行 (m)", "depth", z.depth, 0.01, 200) +
    "</div></div>"
  );
}
function roomDialog() {
  const r = project.room;
  modal(
    "会場設定",
    '<div class="fields" id="room-fields"><label class="field wide">レイアウト名<input required name="name" maxlength="80" value="' +
      escape(r.name) +
      '"></label><label class="field wide">会場の種類<select name="kind"><option value="classroom" ' +
      (r.kind === "classroom" ? "selected" : "") +
      '>教室</option><option value="outdoor" ' +
      (r.kind === "outdoor" ? "selected" : "") +
      ">屋外</option></select></label>" +
      numberField("会場の幅 (m)", "width", r.width, 1, 200) +
      numberField("会場の奥行 (m)", "depth", r.depth, 1, 200) +
      "</div>" +
      '<div class="zone-heading"><h3>設置範囲</h3><button class="mini-action" type="button" id="add-zone">' +
      icon("plus") +
      '範囲を追加</button></div><p>初期設定は会場全体です。平面図の左上を原点に、設置可能な区画や、通路などの除外区画を指定できます。</p><div id="zones">' +
      project.zones.map(zoneRow).join("") +
      "</div>",
    '<button type="button" id="new-layout" class="mini-action left">' +
      icon("plus") +
      "新規作成</button>" +
      cancelButton +
      applyButton,
    () => {
      const fields = $("room-fields"),
        get = (n) => fields.querySelector('[name="' + n + '"]').value;
      const room = {
        name: get("name").trim(),
        kind: get("kind"),
        width: Number(get("width")),
        depth: Number(get("depth")),
      };
      if (!room.name) {
        $("dialog-error").textContent = "レイアウト名を入力してください。";
        return;
      }
      const zones = [...$("zones").children].map((el) => {
        const data = Object.fromEntries(
          [...el.querySelectorAll("input")].map((input) => [
            input.name,
            input.valueAsNumber,
          ]),
        );
        return {
          id: el.dataset.id,
          kind: el.querySelector("select").value,
          ...data,
        };
      });
      if (
        zones.some(
          (z) =>
            z.x + z.width > room.width + 1e-6 ||
            z.y + z.depth > room.depth + 1e-6,
        )
      ) {
        $("dialog-error").textContent =
          "区画の右端・下端が会場に収まるよう、位置または寸法を調整してください。";
        return;
      }
      update(() => {
        project.room = room;
        project.zones = zones;
      });
      $("dialog").close();
      tell("会場設定を適用しました");
    },
  );
  $("add-zone").onclick = () => {
    if ($("zones").children.length >= 50) {
      $("dialog-error").textContent = "範囲は50件まで追加できます。";
      return;
    }
    const width =
        Number($("room-fields").querySelector("[name=width]").value) || r.width,
      depth =
        Number($("room-fields").querySelector("[name=depth]").value) || r.depth;
    $("zones").insertAdjacentHTML(
      "beforeend",
      zoneRow({
        id: crypto.randomUUID(),
        kind: "allowed",
        x: 0,
        y: 0,
        width,
        depth,
      }),
    );
    $("zones").lastElementChild.scrollIntoView({ block: "nearest" });
  };
  $("zones").onclick = (e) => {
    e.target.closest("[data-zone-remove]")?.closest(".zone-row").remove();
  };
  $("new-layout").onclick = () =>
    modal(
      "新しいレイアウト",
      "<p>空の会場から始めます。現在の配置は「元に戻す」で復元できます。</p>",
      cancelButton +
        '<button type="submit" class="button primary">空の会場を作成</button>',
      () => {
        update(() => {
          project = makeProject(false);
          roots.clear();
          tool = "select";
          selected = null;
          panel = "parts";
        });
        roomDialog();
      },
    );
}
$("room-settings").onclick = roomDialog;
function addCustomPart(part, register = false) {
  const { width, depth, height, color, type = "box" } = part;
  add(
    type,
    { partId: part.id, width, depth, height, ...(color && { color }) },
    register ? part : null,
  );
}
function customDialog() {
  if (project.parts.length >= 100 || project.items.length >= MAX_ITEMS) {
    tell("パーツの登録・配置数が上限に達しています");
    return;
  }
  modal(
    "独自パーツを作成",
    '<div class="fields"><label class="field wide">種類<select id="custom-part-type"><option value="box">箱形</option><option value="sheet">テープ留めシート</option></select></label>' +
      '<label class="field wide">パーツ名<input name="name" required maxlength="60" placeholder="例：展示台"></label></div>' +
      '<fieldset class="fields" id="custom-box-fields">' +
      numberField("幅 (m)", "width", 1, 0.05, 20) +
      numberField("奥行 (m)", "depth", 0.6, 0.05, 20) +
      numberField("高さ (m)", "height", 0.8, 0.05, 10) +
      colorField("色", partColors.box) + '</fieldset>' +
      '<fieldset class="fields" id="custom-sheet-fields" disabled hidden>' +
      numberField("幅 (m)", "width", defaults.sheet.width, 0.05, 20) +
      numberField("長さ (m)", "depth", defaults.sheet.depth, 0.05, 20) +
      colorField("色", partColors.sheet) + '</fieldset>',
    cancelButton +
      '<button type="submit" class="button primary">登録して配置</button>',
    () => {
      const type = $("custom-part-type").value;
      const inputs = $("custom-" + type + "-fields");
      const name = $("dialog-form").elements.namedItem("name").value.trim();
      if (!name) {
        $("dialog-error").textContent = "パーツ名を入力してください。";
        return;
      }
      const dims = Object.fromEntries(
        [...inputs.querySelectorAll("[type=number]")].map((i) => [
          i.name,
          i.valueAsNumber,
        ]),
      );
      addCustomPart(
        {
          id: crypto.randomUUID(),
          name,
          type,
          height: defaults.sheet.height,
          ...dims,
          color: inputs.querySelector('[name="color"]').value,
        },
        true,
      );
      $("dialog").close();
    },
  );
  $("custom-part-type").onchange = (event) => {
    for (const type of ["box", "sheet"]) {
      const fields = $("custom-" + type + "-fields");
      fields.disabled = fields.hidden = event.target.value !== type;
    }
  };
}
function tapeDialog() {
  const t = project.tape;
  modal(
    "固定テープの見積もり",
    '<p>床の上が1段目です。2段目から、上に載せた家具1個につき下の長さを加算します。</p><div class="fields" id="tape-fields">' +
      numberField("机を1段積むごと (m)", "deskM", t.deskM, 0, 100) +
      numberField("椅子を1段積むごと (m)", "chairM", t.chairM, 0, 100) +
      numberField("追加の固定1箇所 (cm)", "lengthCm", t.lengthCm, 0, 1000) +
      numberField("予備 (%)", "extraPercent", t.extraPercent, 0, 100) +
      numberField("1巻の長さ (m)", "rollM", t.rollM, 0.1, 1000) +
      '</div><div class="calc" id="tape-calc"></div><p class="fixed-note">テープ量は資材の概算です。積み方や固定方法は、実物の仕様と学校の指示に合わせてください。</p>',
    cancelButton + applyButton,
    () => {
      update(() => {
        project.tape = read();
      });
      $("dialog").close();
    },
  );
  const read = () =>
    Object.fromEntries(
      [...$("tape-fields").querySelectorAll("input")].map((i) => [
        i.name,
        i.valueAsNumber,
      ]),
    );
  function calc() {
    const el = $("tape-calc");
    if (
      ![...$("tape-fields").querySelectorAll("input")].every(
        (i) => i.validity.valid,
      )
    ) {
      el.textContent = "見積条件を入力してください。";
      return;
    }
    const q = totals({ ...project, tape: read() });
    el.innerHTML =
      "積んだ机 " +
      q.deskSteps +
      " 台・椅子 " +
      q.chairSteps +
      " 脚" +
      (q.anchors ? " ／ 追加固定 " + q.anchors + " 箇所" : "") +
      "<br><b>" +
      format(q.tape, 3) +
      " m</b>　（" +
      format(q.rolls) +
      " 巻）";
  }
  $("tape-fields").oninput = calc;
  calc();
}
$("tape-settings").onclick = tapeDialog;
$("box-stat").onclick = () => {
  const t = totals(project);
  t.sheet = project.items.filter((item) => item.type === "sheet" && !item.partId).length;
  const counts = ["lectern", "locker", "curtain", "sheet", "fog", "light"]
    .filter((k) => t[k])
    .map((k) => names[k] + "　" + t[k] + units[k]);
  for (const p of project.parts) {
    const n = project.items.filter((i) => i.partId === p.id).length;
    if (n) counts.push(escape(p.name) + "　" + n + (p.type === "sheet" ? "枚" : "個"));
  }
  modal(
    "備品の使用数",
    "<ul class='help-list'>" +
      counts.map((s) => "<li>" + s + "</li>").join("") +
      "</ul>",
    '<button type="button" class="button primary" data-close>閉じる</button>',
  );
};
$("help").onclick = () =>
  modal(
    "使い方・ショートカット",
    '<h3>スマホ・マウスの操作</h3><ul class="help-list"><li>立体図の余白をドラッグすると視点が回ります。平面図の余白や手のツールでは画面を移動します。2本指で平行移動と拡大・縮小ができます。</li><li>パーツをタップし、青い回転ハンドルをドラッグして向きを変えます。ハンドルを押すと90°回転します。</li><li>机・椅子を別の机・椅子に重ね、緑色の枠が出たら指を離します。離した位置に載るので、長い天板の左右に分けて置けます。積んだ机はどの段を回しても組全体が回ります。机を長押しすると一組をまとめて選べます。上の物をドラッグすれば個別に取り出せます。下の家具を動かすと、その上の物も一緒に動きます。</li><li>配置済みの暗幕を選び、「複数選択」で掛け先の机を選んで「暗幕を渡す」を押すと、その暗幕を元の幅と長さで掛け直せます。「コピー」やドラッグで選んだ積み重ねを一括操作できます。</li><li>暗幕を天板にドラッグすると、その家具に掛かります。家具の編集欄にある「暗幕を掛ける」でも追加できます。L字の並びには、掛け先を「複数選択」して「暗幕を渡す」を使います。</li><li>赤い破線は物体の干渉を示します。「干渉」を押すと相手の名前が分かります。</li><li>平面図の「メモ」で手書きできます。消しゴムは触れた線を消します。</li><li>「独自パーツを作成」で箱形やテープ留めシートの名前・寸法・色を登録します。同じパーツはライブラリから追加できます。</li><li>画面下の「固定テープ」で机・椅子を積むごとの使用量を決めます。机3段なら上に載せた机2台分です。</li><li>会場設定で実寸と区画を入力できます。「保存」と「読み込み」でメモを含む配置を共有できます。</li></ul><h3>キーボード</h3><div class="help-keys"><kbd>V / H</kbd>選択 / 画面移動<kbd>R</kbd>選択パーツを90°回転<kbd>矢印</kbd>選択パーツを10 cm移動<kbd>Delete</kbd>選択パーツを削除<kbd>Ctrl / ⌘ + Z</kbd>元に戻す<kbd>ホイール</kbd>拡大・縮小</div>',
    '<button type="button" class="button primary" data-close>閉じる</button>',
  );
function exportFile() {
  const blob = new Blob([JSON.stringify(project) + "\n"], {
      type: "application/json",
    }),
    url = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = url;
  a.download =
    (project.room.name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_") ||
      "fesplan") + ".json";
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  tell("配置をJSONに書き出しました");
}
$("export").onclick = exportFile;
$("import").onclick = () => $("file").click();
$("file").onchange = async () => {
  const file = $("file").files[0];
  $("file").value = "";
  if (!file) return;
  try {
    if (file.size > 16 * 1024 * 1024) throw new Error();
    const result = validateProject(JSON.parse(await file.text()));
    update(() => {
      project = result;
      roots.clear();
      tool = "select";
      selected = null;
      panel = "parts";
    });
    drawer(false);
    tell("配置を読み込みました");
  } catch {
    modal(
      "読み込めませんでした",
      "<p>FesPlanで保存した16 MB以下のJSONを選んでください。現在の配置は保持されています。</p>",
      '<button type="button" class="button primary" data-close>閉じる</button>',
    );
  }
};
document.addEventListener("keydown", (e) => {
  if (
    $("dialog").open ||
    e.target.closest('input,select,textarea,[contenteditable="true"]')
  )
    return;
  if (interaction.active()) {
    if (e.key === "Escape") interaction.cancel();
    return;
  }
  const k = e.key.toLowerCase(),
    mod = e.ctrlKey || e.metaKey;
  if (mod && k === "z") {
    e.preventDefault();
    e.shiftKey ? history(forward, back) : history(back, forward);
    return;
  }
  if (mod && k === "y") {
    e.preventDefault();
    history(forward, back);
    return;
  }
  if (mod && k === "s") {
    e.preventDefault();
    exportFile();
    return;
  }
  if (mod && k === "d" && tool === "multi") {
    e.preventDefault();
    copyGroup();
    return;
  }
  if (mod || e.altKey) return;
  const i = getSelected();
  if (k === "escape") {
    if (canvasTools.open) {
      canvasTools.open = false;
      toolsSummary.focus({ preventScroll: true });
      return;
    }
    if (tool === "measure") return $("measure-done").click();
    if (tool === "hang-curtain") return $("hook-done").click();
    if (tool === "fix-sheet") return changeTool("select");
    drawer(false);
    changeTool("select");
    showParts();
    return;
  }
  if (k === "v") changeTool("select");
  if (k === "h") changeTool("pan");
  if (!i || tool === "fix-sheet" || tool === "hang-curtain" || tool === "measure") return;
  if (k === "r") rotateItem();
  if (k === "delete" || k === "backspace") {
    e.preventDefault();
    remove();
  }
  const arrow = {
    arrowleft: [-0.1, 0],
    arrowright: [0.1, 0],
    arrowup: [0, -0.1],
    arrowdown: [0, 0.1],
  }[k];
  if (arrow && !i.pins && !i.wall && !i.hooks) {
    e.preventDefault();
    update(() => {
      const graph = supportGraph(project.items, project.room);
      setPose(movingParts(graph, i), i.x + arrow[0], i.y + arrow[1], i.angle);
      correctMounted(graph, i, true);
    });
  }
});
new ResizeObserver(() => {
  paint();
  thumbnails();
}).observe($("drawing-area"));
window.matchMedia(drawerQuery).addEventListener("change", () => drawer(false));
saveStatus();
render();
if (loadProblem)
  tell("端末の前回データを開けなかったため、サンプルを表示しています");
