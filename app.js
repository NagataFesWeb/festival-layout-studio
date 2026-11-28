import {
  KEY,
  makeProject,
  makeItem,
  types,
  names,
  units,
  round,
  totals,
  corners,
  placementIssue,
  stackHeight,
  validateProject,
} from "./model.js";
import { drawScene, drawThumb } from "./drawing.js";

const $ = (id) => document.getElementById(id);
const icon = (name) =>
  '<svg class="icon" aria-hidden="true"><use href="icons.svg#' +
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
let project = makeProject(),
  selected = null,
  panel = "parts",
  tool = "select",
  geometry,
  frame = 0,
  gesture = null;
let saveProblem = false,
  loadProblem = false,
  toastTimeout,
  dialogSubmit;
const back = [],
  forward = [];
try {
  const raw = localStorage.getItem(KEY);
  if (raw) project = validateProject(JSON.parse(raw));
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
  back.push(before);
  if (back.length > 45) back.shift();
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
  selected = null;
  panel = "parts";
  save();
  render();
}
const getSelected = () => project.items.find((i) => i.id === selected);
const small = () => window.matchMedia("(max-width:760px)").matches;
function drawer(open) {
  const visible = Boolean(open) && small();
  document.body.classList.toggle("drawer", visible);
  $("mobile-parts").setAttribute("aria-expanded", visible);
}
function paint() {
  if (frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    geometry = drawScene($("scene"), project, selected);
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
  $("project-name").textContent = room.name;
  $("room-kind").textContent = room.kind === "classroom" ? "教室" : "屋外";
  $("room-icon").innerHTML = icon(
    room.kind === "classroom" ? "warehouse" : "sun",
  );
  $("room-size").textContent =
    meters(room.width) + " × " + meters(room.depth) + " m";
  for (const type of types) $(type + "-total").textContent = format(t[type]);
  $("tape-total").textContent = format(t.tape, 3);
  $("tape-settings").title =
    "固定 " +
    t.anchors +
    " 箇所・予備 " +
    project.tape.extraPercent +
    "% 込み・" +
    t.rolls +
    " 巻。見積条件を編集";
  for (const [id, active] of [
    ["view-2d", view.mode === "2d"],
    ["view-3d", view.mode === "3d"],
    ["select-tool", tool === "select"],
    ["pan-tool", tool === "pan"],
  ]) {
    $(id).classList.toggle("active", active);
    $(id).setAttribute("aria-pressed", active);
  }
  $("orbit").disabled = view.mode === "2d";
  $("zoom-level").textContent = Math.round(view.zoom * 100) + "%";
  $("zoom-out").disabled = view.zoom <= 0.4;
  $("zoom-in").disabled = view.zoom >= 5;
  $("undo").disabled = !back.length;
  $("redo").disabled = !forward.length;
  $("scene").classList.toggle("panning", tool === "pan");
  $("view-status").textContent =
    view.mode === "2d" ? "平面図" : "アイソメトリック表示";
  $("snap-status").innerHTML =
    icon("magnet") + (view.snap ? "スナップ 10 cm" : "スナップ オフ");
  $("mobile-parts").querySelector("span").textContent = selected
    ? "編集"
    : "パーツ";
  const warnings = project.items.filter((i) => placementIssue(project, i));
  $("issue-chip").hidden = !warnings.length;
  $("issue-chip").textContent = "範囲を確認 · " + warnings.length + " 件";
  $("issue-chip").title = "該当する配置を一覧で確認";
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
function partsPanel() {
  return (
    '<section class="side-section"><div class="section-head"><h2>パーツライブラリ</h2></div><div class="parts">' +
    types
      .map(
        (type) =>
          '<button class="part" data-add="' +
          type +
          '" aria-label="' +
          names[type] +
          'を追加"><span class="thumb ' +
          type +
          '"><canvas aria-hidden="true" data-thumb="' +
          type +
          '"></canvas></span><span class="part-copy"><b>' +
          { desk: "学校机", chair: "学校椅子", person: "人物モデル" }[type] +
          "</b><small>" +
          {
            desk: "W70 × D50 cm",
            chair: "W42 × D46 cm",
            person: "身長 165 cm",
          }[type] +
          "</small></span>" +
          icon("plus") +
          "</button>",
      )
      .join("") +
    '</div><p class="section-note">クリックで追加、ドラッグで移動</p></section>' +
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
function itemName(item) {
  let n = 0;
  for (const i of project.items) {
    if (i.type === item.type) n++;
    if (i.id === item.id) break;
  }
  return names[item.type] + " " + String(n).padStart(2, "0");
}
function listPanel(issues = false) {
  const counts = { desk: 0, chair: 0, person: 0 };
  const list = project.items
    .map((i) => {
      const n = ++counts[i.type],
        warning = placementIssue(project, i);
      if (issues && !warning) return "";
      return (
        '<button class="list-row ' +
        i.type +
        (warning ? " warn" : "") +
        '" data-select="' +
        escape(i.id) +
        '"><span class="swatch"></span>' +
        names[i.type] +
        " " +
        String(n).padStart(2, "0") +
        "<small>" +
        (warning || format(i.count) + " " + units[i.type]) +
        "</small></button>"
      );
    })
    .join("");
  return (
    '<section class="side-section list-section"><div class="section-head"><h2>' +
    (issues ? "範囲の確認" : "配置したパーツ") +
    "</h2></div>" +
    (list || '<p class="hint">該当するパーツはありません。</p>') +
    "</section>"
  );
}
function inspector(i) {
  const furniture = i.type !== "person",
    f = (label, k, min, max, step = "any") =>
      numberField(label, k, i[k], min, max, step);
  const warning = placementIssue(project, i);
  return (
    '<section class="side-section inspector"><button class="crumb" data-action="parts">' +
    icon("component") +
    'パーツライブラリへ</button><div class="section-head"><h2>' +
    itemName(i) +
    "</h2>" +
    icon(furniture ? "box" : "person-standing") +
    "</div>" +
    '<p class="issue-note" ' +
    (warning ? "" : "hidden") +
    ">" +
    icon("triangle-alert") +
    " <span>" +
    warning +
    "</span></p>" +
    '<fieldset><legend>配置</legend><div class="fields">' +
    f("X 座標 (m)", "x", -1000, 1000) +
    f("Y 座標 (m)", "y", -1000, 1000) +
    f("回転 (°)", "angle", -360, 360) +
    "</div></fieldset>" +
    '<fieldset><legend>パーツ寸法</legend><div class="fields">' +
    f("幅 (m)", "width", 0.05, 20) +
    f("奥行 (m)", "depth", 0.05, 20) +
    f(i.type === "person" ? "身長 (m)" : "高さ (m)", "height", 0.05, 10) +
    "</div></fieldset>" +
    (furniture
      ? '<fieldset><legend>積み重ね</legend><div class="fields">' +
        f("段数", "count", 1, 30, 1) +
        f("1段の高さ増分 (m)", "pitch", 0, 10) +
        '</div><div class="stack-result">全高 <b>' +
        format(stackHeight(i), 3) +
        " m</b></div></fieldset>" +
        '<fieldset><legend>固定テープ</legend><div class="fields">' +
        f("この山の固定箇所数", "anchors", 0, 500, 1) +
        "</div></fieldset>"
      : "") +
    '<div class="row-actions"><button class="mini-action" data-action="rotate">' +
    icon("rotate-cw") +
    '90°</button><button class="mini-action" data-action="duplicate">' +
    icon("copy") +
    '複製</button><button class="mini-action danger" data-action="delete">' +
    icon("trash-2") +
    "削除</button></div></section>"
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
  for (const c of document.querySelectorAll("[data-thumb]"))
    drawThumb(c, c.dataset.thumb);
}
function render() {
  renderMain();
  renderSide();
}
function showParts(p = "parts") {
  selected = null;
  panel = p;
  render();
  $("side-content").scrollTop = 0;
}
function select(id) {
  selected = id;
  render();
  $("side-content").scrollTop = 0;
}
function locate(type, template) {
  const { room } = project;
  const base = makeItem(
    type,
    room.width / 2,
    room.depth / 2,
    template ? { ...template, id: crypto.randomUUID() } : {},
  );
  const spanX = Math.min(room.width / 2, base.width / 2),
    spanY = Math.min(room.depth / 2, base.depth / 2);
  const bounds = (i) => {
    const c = corners(i);
    return [
      Math.min(...c.map((p) => p[0])),
      Math.max(...c.map((p) => p[0])),
      Math.min(...c.map((p) => p[1])),
      Math.max(...c.map((p) => p[1])),
    ];
  };
  const occupied = project.items.map(bounds);
  const positions = [],
    step = Math.max(0.25, Math.max(room.width, room.depth) / 45);
  const origin = template
    ? [template.x, template.y]
    : [room.width / 2, room.depth / 2];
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
    const [l, r, t, d] = bounds(base);
    if (
      !occupied.some(
        ([bl, br, bt, bd]) =>
          l < br + 0.025 && r > bl - 0.025 && t < bd + 0.025 && d > bt - 0.025,
      )
    )
      return base;
  }
  [base.x, base.y] = fallback ?? [room.width / 2, room.depth / 2];
  return base;
}
function add(type, template) {
  if (project.items.length >= 500) {
    tell("1ファイルにつき500配置まで追加できます");
    return;
  }
  const i = locate(type, template);
  update(() => {
    project.items.push(i);
    selected = i.id;
    panel = "parts";
    tool = "select";
  });
  drawer(false);
  tell(template ? "複製しました" : names[type] + "を追加しました");
}
function remove() {
  const i = getSelected();
  if (i)
    update(() => {
      project.items = project.items.filter((k) => k.id !== i.id);
      selected = null;
    });
}
function rotateItem() {
  const i = getSelected();
  if (i)
    update(() => {
      i.angle = (i.angle + 90) % 360;
    });
}
function viewChange(values) {
  Object.assign(project.view, values);
  save();
  renderMain();
}
function changeTool(next) {
  tool = next;
  renderMain();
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
  if (b.dataset.add) add(b.dataset.add);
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
    case "duplicate": {
      const i = getSelected();
      if (i) add(i.type, i);
      break;
    }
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
  if (!el.reportValidity()) {
    el.value = i[el.name];
    return;
  }
  const before = snapshot();
  i[el.name] = round(el.valueAsNumber);
  el.value = i[el.name];
  remember(before);
  renderMain();
  const warning = placementIssue(project, i),
    note = $("side-content").querySelector(".issue-note");
  note.hidden = !warning;
  note.querySelector("span").textContent = warning;
  const stack = $("side-content").querySelector(".stack-result b");
  if (stack) stack.textContent = format(stackHeight(i), 3) + " m";
});
$("undo").onclick = () => history(back, forward);
$("redo").onclick = () => history(forward, back);
$("view-2d").onclick = () => viewChange({ mode: "2d", panX: 0, panY: 0 });
$("view-3d").onclick = () => viewChange({ mode: "3d", panX: 0, panY: 0 });
$("orbit").onclick = () =>
  viewChange({ angle: (project.view.angle + 90) % 360 });
$("fit").onclick = () => viewChange({ zoom: 1, panX: 0, panY: 0 });
$("select-tool").onclick = () => changeTool("select");
$("pan-tool").onclick = () => changeTool("pan");
$("zoom-in").onclick = () => zoom(1.2);
$("zoom-out").onclick = () => zoom(1 / 1.2);
$("issue-chip").onclick = () => {
  showParts("issues");
  drawer(true);
};

const canvas = $("scene");
function local(e) {
  const r = canvas.getBoundingClientRect();
  return [e.clientX - r.left, e.clientY - r.top];
}
canvas.addEventListener("pointerdown", (e) => {
  if (!geometry || gesture || e.button > 1) return;
  const [x, y] = local(e),
    pan = tool === "pan" || e.button === 1 || e.shiftKey,
    id = !pan && geometry.hit(x, y);
  const item = project.items.find((i) => i.id === id);
  gesture = {
    pointer: e.pointerId,
    x,
    y,
    point: geometry.world(x, y),
    world: geometry.world,
    pan,
    id,
    before: snapshot(),
    moved: false,
    startX: item?.x,
    startY: item?.y,
    panX: project.view.panX,
    panY: project.view.panY,
  };
  canvas.setPointerCapture(e.pointerId);
  canvas.focus({ preventScroll: true });
  if (id) select(id);
  else if (!pan) showParts();
});
canvas.addEventListener("pointermove", (e) => {
  const g = gesture;
  if (!g || e.pointerId !== g.pointer) return;
  const [x, y] = local(e);
  if (Math.hypot(x - g.x, y - g.y) < 3 && !g.moved) return;
  g.moved = true;
  canvas.classList.add("dragging");
  if (g.pan) {
    project.view.panX = bounded(
      g.panX + (x - g.x) / canvas.clientWidth,
      -10,
      10,
    );
    project.view.panY = bounded(
      g.panY + (y - g.y) / canvas.clientHeight,
      -10,
      10,
    );
  } else if (g.id) {
    const item = getSelected(),
      [wx, wy] = g.world(x, y);
    if (!item) return;
    const snap = (n) =>
      bounded(
        round(project.view.snap ? Math.round(n * 10) / 10 : n),
        -1000,
        1000,
      );
    item.x = snap(g.startX + wx - g.point[0]);
    item.y = snap(g.startY + wy - g.point[1]);
  }
  paint();
});
function endGesture(e) {
  if (!gesture || e.pointerId !== gesture.pointer) return;
  const g = gesture;
  gesture = null;
  canvas.classList.remove("dragging");
  if (g.moved) {
    if (g.pan) save();
    else remember(g.before);
    render();
  }
}
canvas.addEventListener("pointerup", endGesture);
canvas.addEventListener("pointercancel", endGesture);
canvas.addEventListener("lostpointercapture", endGesture);
canvas.addEventListener("dblclick", (e) => {
  const id = geometry?.hit(...local(e));
  if (id) {
    select(id);
    drawer(true);
  }
});
canvas.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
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
          selected = null;
          panel = "parts";
        });
        roomDialog();
      },
    );
}
$("room-settings").onclick = roomDialog;
function tapeDialog() {
  const t = project.tape;
  modal(
    "固定テープの見積もり",
    '<p>机や椅子を選び、ひとまとまりごとに固定箇所数を入力してください。</p><div class="fields" id="tape-fields">' +
      numberField("1箇所の使用量 (cm)", "lengthCm", t.lengthCm, 0, 1000) +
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
      "全 " +
      q.anchors +
      " 箇所の見積もり<br><b>" +
      format(q.tape, 3) +
      " m</b>　（" +
      format(q.rolls) +
      " 巻）";
  }
  $("tape-fields").oninput = calc;
  calc();
}
$("tape-settings").onclick = tapeDialog;
$("help").onclick = () =>
  modal(
    "使い方・ショートカット",
    '<h3>配置を作る</h3><ol class="help-list"><li>会場設定で教室・屋外、寸法、設置できる区画を入力します。「新規作成」で空の会場から始められます。</li><li>パーツを追加し、図の上をドラッグして移動します。配置一覧から選ぶと座標での移動や、寸法・角度の変更ができます。</li><li>机・椅子は段数と、1段追加したときの高さ増分を指定します。使用数には全段が含まれます。</li><li>固定箇所数を入力すると、画面下の固定テープに反映されます。そこを押すとテープの長さと巻数を確認できます。</li><li>「保存」でJSONを書き出し、「読み込み」で会場・配置・表示を復元します。</li></ol><h3>操作</h3><div class="help-keys"><kbd>V / H</kbd>選択 / 画面移動<kbd>R</kbd>選択パーツを90°回転<kbd>矢印</kbd>選択パーツを10 cm移動<kbd>Delete</kbd>選択パーツを削除<kbd>Ctrl / ⌘ + Z</kbd>元に戻す<kbd>ホイール</kbd>拡大・縮小</div>',
    '<button type="button" class="button primary" data-close>閉じる</button>',
  );
function exportFile() {
  const blob = new Blob([JSON.stringify(project, null, 2) + "\n"], {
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
    if (file.size > 4 * 1024 * 1024) throw new Error();
    const result = validateProject(JSON.parse(await file.text()));
    update(() => {
      project = result;
      selected = null;
      panel = "parts";
    });
    drawer(false);
    tell("配置を読み込みました");
  } catch {
    modal(
      "読み込めませんでした",
      "<p>FesPlanで保存した4 MB以下のJSONを選んでください。現在の配置は保持されています。</p>",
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
  if (mod || e.altKey) return;
  const i = getSelected();
  if (k === "escape") {
    drawer(false);
    showParts();
    return;
  }
  if (k === "v") changeTool("select");
  if (k === "h") changeTool("pan");
  if (!i) return;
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
  if (arrow) {
    e.preventDefault();
    update(() => {
      i.x = bounded(round(i.x + arrow[0]), -1000, 1000);
      i.y = bounded(round(i.y + arrow[1]), -1000, 1000);
    });
  }
});
new ResizeObserver(() => {
  paint();
  for (const c of document.querySelectorAll("[data-thumb]"))
    drawThumb(c, c.dataset.thumb);
}).observe($("drawing-area"));
window
  .matchMedia("(max-width:760px)")
  .addEventListener("change", () => drawer(false));
saveStatus();
render();
if (loadProblem)
  tell("端末の前回データを開けなかったため、サンプルを表示しています");
