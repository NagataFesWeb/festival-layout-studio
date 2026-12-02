import test from "node:test";
import assert from "node:assert/strict";
import { interferences, stageWarnings } from "../interference.js";
import {
  makeProject,
  makeItem,
  validateProject,
  totals,
  placementIssue,
  supportGraph,
  assembly,
  setPose,
  supportPoint,
  clothSurface,
  tapeSheet,
  tapedSheetSurface,
  setSheetPin,
  mountOnWall,
  hangCurtain,
  sheetPinPoint,
  rimHeight,
  curtainAcross,
  placeCurtainAcross,
  seatOn,
  stackRoot,
  rotationRoot,
  selectedStacks,
  copyStacks,
  corners,
  stackSelection,
  keepSharedCloths,
} from "../model.js";

test("hooks suspend a diagonal curtain along its length and keep their positions on reload", () => {
  const p = makeProject(false);
  const cloth = makeItem("curtain", 4, 3, { width: 1.2, depth: 3 });
  const wall = { side: 0, along: 0.5, height: 0.9 };
  const end = { x: 5.5, y: 1.5, z: 1.5 };
  mountOnWall(cloth, p.room, wall);
  p.items.push(cloth);
  assert.equal(hangCurtain(cloth, p.room, [wall, end]), "");
  assert.equal(cloth.wall, undefined);
  assert.ok(cloth.angle > 40 && cloth.angle < 50);
  assert.match(hangCurtain(cloth, p.room, [wall, { ...end, x: 7 }]), /暗幕の長さ/);
  assert.deepEqual(cloth.hooks, [wall, end]);
  const saved = validateProject(JSON.parse(JSON.stringify(p)));
  assert.deepEqual(saved.items[0].hooks, [wall, end]);
  const graph = supportGraph(saved.items, saved.room);
  const mesh = clothSurface(saved.items[0], graph);
  assert.deepEqual(mesh.hooks[1], [5.5, 1.5, 1.5]);
  assert.ok(Math.abs(mesh.min[2] - 0.3) < 1e-6);
  assert.equal(stageWarnings(saved.room, graph).floorCurtains.has(cloth.id), false);
  saved.items[0].width = 1.6;
  const longGraph = supportGraph(saved.items, saved.room);
  assert.equal(stageWarnings(saved.room, longGraph).floorCurtains.has(cloth.id), true);
  saved.items[0].depth = 2;
  assert.match(placementIssue(saved, saved.items[0]), /暗幕の長さ/);
});

test("counts include every unit; tape includes added levels and manual fixing points", () => {
  const p = makeProject(false);
  for (const [kind, count, anchors] of [
    ["desk", 3, 4],
    ["chair", 5, 2],
  ]) {
    let on;
    for (let i = 0; i < count; i++) {
      const item = makeItem(kind, 2, 1, {
        anchors: i === 0 ? anchors : 0,
        ...(on && { on }),
      });
      p.items.push(item);
      on = item.id;
    }
  }
  p.items.push(makeItem("person", 4, 2));
  assert.equal(supportGraph(p.items).levels.get(p.items.at(-2).id).z, 0.4);
  assert.deepEqual(totals(p), {
    desk: 3,
    chair: 5,
    person: 1,
    anchors: 6,
    deskSteps: 2,
    chairSteps: 4,
    box: 0,
    lectern: 0,
    locker: 0,
    curtain: 0,
    sheet: 0,
    fog: 0,
    light: 0,
    tape: 5.5,
    rolls: 1,
  });
  p.tape.rollM = 1;
  assert.equal(totals(p).rolls, 6);
});
test("a side sheet follows a rotated desk and saves together with the lighting preview", () => {
  const project = makeProject(false);
  const desk = makeItem("desk", 3, 3);
  const sheet = makeItem("sheet", 3, 3);
  tapeSheet(sheet, desk, 1);
  const fog = makeItem("fog", 4, 3, { active: false, strength: 35 });
  const light = makeItem("light", 5, 3, { color: "#ff8330", reach: 4 });
  project.items.push(desk, sheet, fog, light);
  project.view.dark = true;
  const before = tapedSheetSurface(sheet, supportGraph(project.items));
  assert.equal(before.tape.length, 2);
  assert.equal(before.max[2], desk.height);
  assert.equal(before.min[2], 0);
  assert.equal(totals(project).anchors, 2);
  assert.equal(totals(project).tape, 0.66);
  assert.equal(interferences(supportGraph(project.items)).pairs, 0);
  desk.angle = 90;
  desk.x = 4;
  const after = tapedSheetSurface(sheet, supportGraph(project.items));
  assert.ok(Math.abs(after.points[0][1] - (desk.y - desk.width / 2 - 0.012)) < 1e-8);
  assert.deepEqual(validateProject(JSON.parse(JSON.stringify(project))), project);
  delete sheet.on;
  assert.ok(tapedSheetSurface(sheet, supportGraph(project.items)).points.every((p) => p[2] === 0));
  assert.equal(totals(project).anchors, 0);
});
test("four independent sheet pins follow the furniture that holds each corner", () => {
  const project = makeProject(false);
  const a = makeItem("desk", 2, 2, { angle: 25 });
  const b = makeItem("desk", 3.25, 2.5, { angle: -35 });
  const sheet = makeItem("sheet", 3, 3);
  project.items.push(a, b, sheet);
  tapeSheet(sheet, a, 0);
  const settings = [
    [a.id, 0, 0.82, 1], [b.id, 1, 0.15, 1],
    [a.id, 0, 0.82, 0.12], [b.id, 1, 0.35, 0.18],
  ];
  for (const [index, [base, side, along, height]] of settings.entries()) {
    const graph = supportGraph(project.items);
    setSheetPin(sheet, index, { base, side, along, height }, graph);
    assert.ok(tapedSheetSurface(sheet, graph).points.every((point) => point.every(Number.isFinite)));
  }
  assert.equal(sheet.on, undefined);
  assert.equal(totals(project).anchors, 4);
  assert.equal(totals(project).tape, 1.32);
  const surface = () => tapedSheetSurface(sheet, supportGraph(project.items));
  const initial = surface();
  const graph = supportGraph(project.items);
  for (const [index, pin] of sheet.pins.entries())
    assert.deepEqual(initial.rim[index], sheetPinPoint(pin, graph));
  b.x += 0.4;
  b.angle += 17;
  const moved = surface();
  assert.deepEqual(moved.rim[0], initial.rim[0]);
  assert.deepEqual(moved.rim[2], initial.rim[2]);
  assert.notDeepEqual(moved.rim[1], initial.rim[1]);
  assert.notDeepEqual(moved.rim[3], initial.rim[3]);
  assert.deepEqual(validateProject(JSON.parse(JSON.stringify(project))), project);
  sheet.width = 0.25;
  assert.match(placementIssue(project, sheet), /固定点/);
  setSheetPin(sheet, 3, null, supportGraph(project.items));
  assert.equal(totals(project).anchors, 3);
  assert.equal(surface().tape.length, 3);
});
test("sheet pins accept the dimension limit and reject wider, longer or diagonal moves without editing the sheet", () => {
  const left = makeItem("desk", 2, 2, { height: 1.2 });
  const right = makeItem("desk", 3.8, 2, { height: 1.2 });
  const farther = makeItem("desk", 4, 2, { height: 1.2 });
  const sheet = makeItem("sheet", 2, 2, { depth: 1 });
  const items = [left, right, farther, sheet];
  const graph = supportGraph(items);
  const pin = (base, height) => ({ base: base.id, side: 0, along: 0.5, height });
  assert.equal(setSheetPin(sheet, 0, pin(left, 1), graph), null);
  assert.equal(setSheetPin(sheet, 1, pin(right, 1), graph), null);
  const before = structuredClone(sheet);
  assert.equal(setSheetPin(sheet, 1, pin(farther, 1), graph).kind, "幅");
  assert.equal(setSheetPin(sheet, 2, pin(left, 0), graph).kind, "長さ");
  assert.equal(setSheetPin(sheet, 3, pin(farther, 0), graph).kind, "対角線");
  assert.deepEqual(sheet, before);
  assert.equal(setSheetPin(sheet, 2, pin(left, 0.25), graph), null);
  assert.equal(tapedSheetSurface(sheet, graph).tooShort, false);

  right.x += 0.2;
  const moved = supportGraph(items);
  assert.equal(tapedSheetSurface(sheet, moved).tooShort, true);
  assert.equal(setSheetPin(sheet, 1, null, moved), null);
  assert.equal(tapedSheetSurface(sheet, supportGraph(items)).tooShort, false);

  const sideSheet = makeItem("sheet", 2, 2, { width: 0.25, depth: 1 });
  tapeSheet(sideSheet, left);
  const legacy = structuredClone(sideSheet);
  assert.equal(setSheetPin(sideSheet, 1, pin(right, 1), graph).kind, "幅");
  assert.deepEqual(sideSheet, legacy);
});
test("a rotated footprint may span adjoining zones, but not a gap or an excluded strip", () => {
  const p = makeProject(false),
    obj = makeItem("desk", 4, 2, { angle: 45 });
  p.zones = [
    { x: 0, y: 0, width: 4, depth: 6, kind: "allowed" },
    { x: 4, y: 0, width: 4, depth: 6, kind: "allowed" },
  ];
  assert.equal(placementIssue(p, obj), "");
  p.zones[1].x = 4.1;
  assert.equal(placementIssue(p, obj), "設置可能範囲の外");
  p.zones[1].x = 4;
  p.zones.push({ x: 4.02, y: 1, width: 0.01, depth: 3, kind: "blocked" });
  assert.equal(placementIssue(p, obj), "除外範囲と重複");
  obj.x = 0;
  assert.equal(placementIssue(p, obj), "会場の外");
});
test("wall curtains and sheets restore their mount and can use wall and furniture pins together", () => {
  const project = makeProject(false);
  const desk = makeItem("desk", 3, 0.65);
  const curtain = makeItem("curtain", 3, 3, { depth: 1, on: desk.id });
  const sheet = makeItem("sheet", 3, 3);
  project.items = [desk, curtain, sheet];
  mountOnWall(curtain, project.room, { side: 0, along: 0.5, height: 1 });
  mountOnWall(sheet, project.room, { side: 1, along: 0.5, height: 1 });
  assert.deepEqual(validateProject(JSON.parse(JSON.stringify(project))), project);
  let graph = supportGraph(project.items, project.room);
  assert.equal(curtain.on, undefined);
  assert.equal(clothSurface(curtain, graph).max[2], 1.95);
  assert.equal(tapedSheetSurface(sheet, graph).tape.length, 2);
  assert.equal(totals(project).anchors, 2);
  assert.equal(placementIssue(project, sheet, graph), "");
  mountOnWall(sheet, project.room, { side: 0, along: 0.375, height: 1 });
  graph = supportGraph(project.items, project.room);
  assert.equal(setSheetPin(sheet, 2, { base: desk.id, side: 0, along: 0.5, height: 0.5 }, graph), null);
  assert.equal(sheet.pins[0].wall, 0);
  assert.equal(sheet.pins[2].base, desk.id);
  assert.deepEqual(validateProject(JSON.parse(JSON.stringify(project))), project);
  project.room.kind = "outdoor";
  assert.match(placementIssue(project, sheet), /壁がありません/);
});
test("restores the complete persisted project and rejects incompatible or malformed input", () => {
  const p = makeProject();
  p.view.mode = "2d";
  p.view.zoom = 1.7;
  p.items[0].angle = 37;
  assert.deepEqual(validateProject(JSON.parse(JSON.stringify(p))), p);
  assert.throws(() => validateProject({ ...p, version: 99 }));
  assert.throws(() =>
    validateProject({ ...p, items: [p.items[0], p.items[0]] }),
  );
  assert.throws(() =>
    validateProject({ ...p, items: [{ ...p.items[0], height: -1 }] }),
  );
  assert.throws(() =>
    validateProject({
      ...p,
      zones: [{ id: "zone", kind: "allowed", x: 0, y: 0, width: 9, depth: 1 }],
    }),
  );
});

test("legacy mixed piles migrate into individually supported parts", () => {
  const p = makeProject(false);
  p.version = 2;
  p.items = [
    makeItem("desk", 2, 2, {
      id: "desk",
      angle: 45,
      anchors: 3,
      count: 4,
      layers: [
        {
          type: "desk",
          width: 0.7,
          depth: 0.5,
          height: 0.72,
          pitch: 0.72,
          angle: 0,
          anchors: 0,
        },
        {
          type: "chair",
          width: 0.52,
          depth: 0.46,
          height: 0.78,
          pitch: 0.1,
          angle: 110,
          anchors: 4,
        },
        {
          type: "desk",
          width: 1.4,
          depth: 0.5,
          height: 0.9,
          pitch: 0.9,
          angle: 315,
          anchors: 0,
        },
      ],
    }),
  ];
  const migrated = validateProject(p);
  const graph = supportGraph(migrated.items);
  assert.deepEqual(
    migrated.items.map((i) => graph.levels.get(i.id).z),
    [0, 0.72, 1.44, 2.22],
  );
  assert.deepEqual(
    migrated.items.map((i) => i.angle),
    [45, 45, 155, 0],
  );
  assert.equal(totals(migrated).desk, 3);
  assert.equal(totals(migrated).chairSteps, 1);
  assert.equal(totals(migrated).anchors, 7);
  assert.deepEqual(validateProject(migrated), migrated);
});
test("two chairs occupy different positions at the same height and follow a rotated long desk", () => {
  const p = makeProject(false),
    desk = makeItem("desk", 4, 3, { width: 2 });
  const left = makeItem("chair", 3.3, 3, { on: desk.id }),
    right = makeItem("chair", 4.7, 3, { on: desk.id });
  p.items = [desk, left, right];
  const graph = supportGraph(p.items);
  assert.equal(graph.levels.get(left.id).z, 0.72);
  assert.equal(graph.levels.get(right.id).z, 0.72);
  setPose(assembly(graph, desk), 4, 3, 90);
  assert.deepEqual([left.x, left.y, right.x, right.y], [4, 2.3, 4, 3.7]);
  assert.deepEqual(supportPoint(desk, 4.1, 3.7), {
    x: 4.1,
    y: 3.7,
    inside: true,
  });
  delete left.on;
  assert.equal(totals(p).chairSteps, 1);
  assert.equal(right.on, desk.id);
  assert.deepEqual(validateProject(p), p);
});
test("cloth follows the actual height of its support and folds at both edges", () => {
  const p = makeProject(false),
    base = makeItem("desk", 2, 2),
    upper = makeItem("desk", 2, 2, { on: base.id }),
    cloth = makeItem("curtain", 2, 2, { on: upper.id, depth: 4 });
  p.items = [base, upper, cloth];
  const z = supportGraph(p.items).levels.get(cloth.id).z;
  assert.equal(z, 1.44);
  const {
    profile: section,
    min,
    max,
  } = clothSurface(cloth, supportGraph(p.items));
  assert.ok(section.some(([y, h]) => y === 0.25 && h === 1.44));
  assert.ok(section.some(([, h]) => h === 0));
  assert.ok(max[1] - min[1] < cloth.depth);
  assert.equal(totals(p).deskSteps, 1);
  assert.equal(totals(p).curtain, 1);
  assert.deepEqual(validateProject(p), p);
  base.on = upper.id;
  assert.throws(() => validateProject(p));
  delete base.on;
  cloth.on = "missing";
  assert.throws(() => validateProject(p));
});
test("one sheet bridges three independent stacks across gaps, in either list order and after JSON restore", () => {
  const p = makeProject(false);
  const bases = [0, 1, 2].map((n) =>
    makeItem("desk", 2 + n * 1.2, 3, {
      id: "base" + n,
      height: 0.7,
      pitch: 0.67,
    }),
  );
  const tops = bases.map((b, n) =>
    makeItem("desk", b.x, b.y, {
      id: "top" + n,
      height: n === 1 ? 0.75 : 0.7,
      on: b.id,
    }),
  );
  p.items = [...bases, ...tops];
  const g = supportGraph(p.items);
  assert.equal(g.levels.get(tops[0].id).z, 0.7);
  const sheet = curtainAcross(g, new Set(bases.map((i) => i.id)));
  assert.ok(sheet.depth > 3.0);
  p.items.push(sheet);
  for (const items of [p.items, [...validateProject(p).items].reverse()]) {
    const graph = supportGraph(items),
      { profile, contacts, beneath } = clothSurface(sheet, graph);
    assert.deepEqual(new Set(contacts), new Set(tops.map((i) => i.id)));
    assert.deepEqual(new Set(beneath), new Set(tops.map((i) => i.id)));
    const length = profile
      .slice(1)
      .reduce(
        (sum, b, i) =>
          sum + Math.hypot(b[0] - profile[i][0], b[1] - profile[i][1]),
        0,
      );
    assert.ok(Math.abs(length - sheet.depth) < 1e-6);
    for (const [y, h] of [
      [-1.2, 1.4],
      [0, 1.45],
      [1.2, 1.4],
    ])
      assert.ok(Math.abs(rimHeight(profile, y) - h) < 1e-6);
    for (const gap of [-0.6, 0.6]) {
      const sagged = rimHeight(profile, gap);
      assert.ok(sagged > 1.3 && sagged < 1.4, "the gap sags below both rims");
    }
  }
});
test("only the upper desk of each of sixteen three-desk stacks can carry the hallway curtains", () => {
  const p = makeProject(false),
    topIds = new Set();
  for (let row = 0; row < 2; row++) {
    const roots = [];
    for (let col = 0; col < 8; col++) {
      let parent;
      for (let level = 0; level < 3; level++) {
        const desk = makeItem(
          "desk",
          1 + col * 0.84,
          2 + row * 2,
          parent ? { on: parent.id } : {},
        );
        p.items.push(desk);
        if (!level) roots.push(desk.id);
        parent = desk;
      }
      topIds.add(parent.id);
    }
    const sheet = curtainAcross(supportGraph(p.items), roots);
    p.items.push(sheet);
    sheet.on = roots[0]; // Previously saved attachment to the bottom desk.
  }
  const restored = validateProject(p),
    g = supportGraph(restored.items);
  assert.deepEqual(g.curtainTops, topIds);
  for (const sheet of restored.items.filter((i) => i.type === "curtain")) {
    assert.ok(topIds.has(sheet.on));
    const mesh = clothSurface(sheet, g);
    assert.equal(mesh.contacts.length, 8);
    assert.ok(mesh.beneath.every((id) => topIds.has(id)));
    assert.equal(g.levels.get(sheet.id).z, 2.16);
    for (let col = 0; col < 7; col++) {
      const gapX = 1 + (col + 0.5) * 0.84;
      const t = sheet.x - gapX;
      // Longitude is signed by the sheet rotation. Check both directions.
      for (const y of [t, -t]) {
        const height = rimHeight(mesh.profile, y);
        assert.ok(height > 2.13 && height < 2.16);
      }
    }
    for (const [x, y, z] of mesh.points) {
      if (x > 0.66 && x < 7.22 && Math.abs(y - sheet.y) < 0.249)
        assert.ok(z > 2.13);
    }
  }
});
test("a short curtain falls from its mounting desk when it cannot reach the next top", () => {
  const base = makeItem("desk", 2, 2),
    far = makeItem("desk", 2, 3, { height: 2 }),
    cloth = makeItem("curtain", 2, 2.4, {
      on: base.id,
      supportRows: [base.id, far.id],
      depth: 1.7,
    });
  const graph = supportGraph([base, far, cloth]);
  const mesh = clothSurface(cloth, graph);
  assert.deepEqual(mesh.contacts, [base.id]);
  assert.equal(mesh.max[2], base.height);
  assert.ok(mesh.points.some(([, y, z]) => y > 2.25 && y < 2.28 && z < 0.01));

  far.height = base.height;
  assert.deepEqual(
    new Set(clothSurface(cloth, supportGraph([base, far, cloth])).contacts),
    new Set([base.id, far.id]),
  );
});
test("a tightly sized curtain keeps both tabletop contacts and only sags when there is spare length", () => {
  const a = makeItem("desk", 2, 2),
    b = makeItem("desk", 2, 3.6),
    cloth = makeItem("curtain", 2, 2.8, {
      depth: 2.1,
      on: a.id,
      supportRows: [a.id, b.id],
    });
  for (const depth of [2.1, 2.13, 2.3]) {
    cloth.depth = depth;
    const mesh = clothSurface(cloth, supportGraph([a, b, cloth]));
    const sag = a.height - rimHeight(mesh.profile, 0);
    assert.deepEqual(new Set(mesh.contacts), new Set([a.id, b.id]));
    assert.ok(depth === 2.1 ? Math.abs(sag) < 1e-7 : sag > 0 && sag <= 0.12);
    assert.ok(Math.abs(rimLength(mesh.profile) - depth) < 1e-7);
  }

  function rimLength(profile) {
    return profile.slice(1).reduce((length, [y, z], i) => {
      const [y0, z0] = profile[i];
      return length + Math.hypot(y - y0, z - z0);
    }, 0);
  }
});
test("a rotated corner under the width of a sheet supports it, while distant furniture does not", () => {
  const base = makeItem("desk", 3, 3, { height: 0.7 }),
    side = makeItem("desk", 4, 3, { angle: 35, height: 0.75 });
  const cloth = makeItem("curtain", 3.5, 3, {
    on: base.id,
    supportRows: [base.id, side.id],
    width: 2,
    depth: 3,
  });
  const far = makeItem("desk", 7, 3, { height: 2 });
  const surface = clothSurface(cloth, supportGraph([cloth, base, side, far]));
  assert.deepEqual(new Set(surface.contacts), new Set([side.id, base.id]));
  // The centre may be inside a single large face rather than at a vertex.
  const area = (a, b, x, y) =>
    (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]);
  for (const desk of [base, side]) {
    assert.ok(
      surface.faces.some((face) => {
        const p = face.map((i) => surface.points[i]);
        return (
          p.every((v) => Math.abs(v[2] - desk.height) < 1e-6) &&
          area(p[0], p[1], p[2][0], p[2][1]) > 1e-8 &&
          p.every((v, k) => area(v, p[(k + 1) % 3], desk.x, desk.y) >= -1e-8)
        );
      }),
      "the sheet rests on the centre of each top",
    );
  }
  assert.ok(!surface.beneath.includes(far.id));
});
test("sheets use a few panels and are rebuilt only when the nearby support geometry changes", () => {
  const base = makeItem("desk", 2, 2),
    top = makeItem("desk", 2, 2, { on: base.id });
  const cloth = makeItem("curtain", 2, 2, { on: top.id, angle: 20 });
  const other = makeItem("desk", 12, 8);
  const items = [base, top, cloth, other];
  const surface = () => clothSurface(cloth, supportGraph(items));
  const original = surface();
  assert.ok(original.faces.length < 100);
  other.x += 1;
  assert.equal(surface(), original);
  base.height += 0.2;
  assert.ok(Math.abs(surface().max[2] - original.max[2] - 0.2) < 1e-6);
  const raised = surface();
  other.x = 3;
  other.y = 2;
  other.height = 1.8;
  assert.equal(surface(), raised);
  cloth.supportRows = [base.id, other.id];
  assert.ok(surface().contacts.includes(other.id));
  delete cloth.on;
  const floor = surface();
  assert.equal(floor.faces.length, 2);
  assert.equal(floor.max[2], 0);
});
test("a rigid rotated footprint snaps within the edges while preserving travel along a long desk", () => {
  const base = makeItem("desk", 4, 3, { width: 2, depth: 0.6, angle: 90 });
  const unit = makeItem("chair", 0, 0, { angle: 93 });
  const left = seatOn(base, unit, 4.1, 2.05),
    right = seatOn(base, unit, 3.9, 3.96);
  assert.equal(left.angle, 90);
  assert.equal(right.angle, 90);
  assert.ok(right.y - left.y > 1.5);
  for (const pose of [left, right])
    for (const [x, y] of corners({ ...unit, ...pose }))
      assert.ok(supportPoint(base, x, y).inside);
  const big = makeItem("desk", 0, 0, { width: 3, depth: 0.6, angle: 90 });
  assert.deepEqual(seatOn(base, big, 4.2, 2.9), { x: 4, y: 3, angle: 90 });
});
test("copy and drag several full stacks preserve relative poses and remap each link exactly once", () => {
  const p = makeProject(false);
  const a = makeItem("desk", 1, 2),
    b = makeItem("desk", 2, 2);
  const chair = makeItem("chair", 1.1, 2.03, { on: a.id, angle: 31 });
  p.items = [a, chair, b];
  const g = supportGraph(p.items);
  const sheet = curtainAcross(g, [a.id, b.id]);
  p.items.push(sheet);
  const graph = supportGraph(p.items),
    roots = new Set([stackRoot(graph, chair.id).id, b.id, a.id]);
  const poses = selectedStacks(graph, roots),
    originals = structuredClone(p.items);
  const copies = copyStacks(poses, 1.1, 0.4);
  assert.equal(copies.length, 4);
  assert.deepEqual(p.items, originals);
  const byType = copies.find((i) => i.type === "chair");
  assert.equal(byType.angle, 31);
  assert.equal(byType.on, copies[0].id);
  assert.equal(
    copies.find((i) => i.type === "curtain").on,
    copies[poses.findIndex((p) => p.item.id === sheet.on)].id,
  );
  p.items.push(...copies);
  setPose(poses, 2, 3, a.angle);
  assert.equal(chair.x, 2.1);
  assert.equal(b.x, 3);
  assert.equal(copies[0].x, 2.1);
  assert.deepEqual(validateProject(p), p);
});
test("moving or removing the original hanging support leaves a shared sheet on the remaining desk", () => {
  const a = makeItem("desk", 2, 2),
    b = makeItem("desk", 3, 2);
  const cloth = curtainAcross(supportGraph([a, b]), [a.id, b.id]);
  const graph = supportGraph([a, b, cloth]),
    anchor = graph.byId.get(cloth.on),
    other = anchor === a ? b : a;
  const motion = stackSelection(graph, [anchor.id]);
  assert.deepEqual(
    motion.poses.map((p) => p.item.id),
    [anchor.id],
  );
  assert.equal(motion.retained.length, 1);
  const oldX = cloth.x,
    oldY = cloth.y;
  keepSharedCloths(motion);
  setPose(motion.poses, anchor.x, anchor.y + 3, anchor.angle);
  assert.deepEqual([cloth.x, cloth.y, cloth.on], [oldX, oldY, other.id]);
  const p = makeProject(false);
  p.items = [other, cloth];
  assert.deepEqual(validateProject(p), p);
  assert.deepEqual(clothSurface(cloth, supportGraph(p.items)).contacts, [
    other.id,
  ]);
});
test("v1 import preserves original manual tape totals and enables per-level rates", () => {
  const old = makeProject(false);
  old.version = 1;
  delete old.parts;
  delete old.memos;
  delete old.view.elevation;
  old.tape = { lengthCm: 30, rollM: 25, extraPercent: 10 };
  old.items = [makeItem("desk", 2, 2, { count: 3, anchors: 5 })];
  const next = validateProject(old);
  assert.equal(next.version, 3);
  assert.equal(totals(next).tape, 1.65);
  next.tape.deskM = 2;
  assert.equal(totals(next).tape, 6.05);
});
test("custom catalog and world-coordinate notes are preserved and validated", () => {
  const p = makeProject(false);
  p.parts = [
    { id: "platform", name: "展示台", width: 1.2, depth: 0.7, height: 0.8 },
  ];
  p.items = [
    makeItem("box", 2, 1, {
      partId: "platform",
      width: 1.2,
      depth: 0.7,
      height: 0.8,
    }),
  ];
  p.memos = [
    {
      color: "#255fc2",
      width: 0.02,
      points: [
        [1, 2],
        [2, 3],
      ],
    },
  ];
  assert.deepEqual(validateProject(p), p);
  assert.equal(totals(p).box, 1);
  assert.throws(() => validateProject({ ...p, parts: [] }));
  assert.throws(() =>
    validateProject({
      ...p,
      memos: [{ ...p.memos[0], points: [[Infinity, 0]] }],
    }),
  );
});
test("custom sheet templates and placed colors round-trip with fixed corners", () => {
  const project = makeProject(false);
  const part = {
    id: "backdrop", type: "sheet", name: "背景シート",
    width: 2, depth: 2.5, height: 0.008, color: "#246baa",
  };
  const desk = makeItem("desk", 3, 3);
  const { width, depth, height } = part;
  const sheet = makeItem("sheet", 3, 3, {
    partId: part.id, width, depth, height, color: "#aa2255",
  });
  project.parts.push(part);
  project.items.push(desk, sheet);
  setSheetPin(sheet, 0, { base: desk.id, side: 0, along: 0.5, height: 1 }, supportGraph(project.items));
  assert.deepEqual(validateProject(JSON.parse(JSON.stringify(project))), project);
  assert.equal(totals(project).sheet, 1);
  assert.equal(totals(project).anchors, 1);
  const invalid = structuredClone(project);
  invalid.parts[0].type = "box";
  invalid.parts[0].height = 0.5;
  assert.throws(() => validateProject(invalid));
  invalid.parts[0] = part;
  invalid.items[1].color = "red";
  assert.throws(() => validateProject(invalid));
});

test("rotating an offset upper desk turns its desk stack around the base", () => {
  const base = makeItem("desk", 2, 3, { width: 1.8 });
  const middle = makeItem("desk", 2.45, 3, { on: base.id });
  const top = makeItem("desk", 2.45, 3, { on: middle.id });
  const chair = makeItem("chair", 2.45, 3, { on: top.id });
  const adjacent = makeItem("desk", 3, 3);
  const graph = supportGraph([base, middle, top, chair, adjacent]);
  for (const desk of [base, middle, top])
    assert.equal(rotationRoot(graph, desk), base);
  assert.equal(rotationRoot(graph, chair), chair);
  const root = rotationRoot(graph, top);
  setPose(assembly(graph, root), root.x, root.y, 90);
  for (const item of [middle, top, chair]) {
    assert.deepEqual([item.x, item.y, item.angle], [2, 3.45, 90]);
  }
  assert.deepEqual([adjacent.x, adjacent.y, adjacent.angle], [3, 3, 0]);
});

test("an existing curtain keeps its dimensions when moved onto an L-shaped row or back to a straight row", () => {
  const desks = [[3, 3], [4, 3], [4, 4], [5, 3]].map(([x, y]) =>
    makeItem("desk", x, y),
  );
  const source = makeItem("desk", 1, 1);
  const cloth = makeItem("curtain", 1, 1, {
    on: source.id,
    width: 2.1,
    depth: 3.4,
  });
  const items = [source, ...desks, cloth];
  function move(indexes) {
    const roots = indexes.map((i) => desks[i].id);
    const fitted = placeCurtainAcross(cloth, supportGraph(items), roots);
    assert.ok(fitted.coversAll);
    Object.assign(cloth, fitted.placement);
    const result = clothSurface(cloth, supportGraph(items));
    assert.deepEqual(new Set(result.contacts), new Set(roots));
    assert.deepEqual([cloth.width, cloth.depth, items.length], [2.1, 3.4, 6]);
  }
  move([0, 1, 2]);
  assert.equal(cloth.bendAngle, 90);
  move([0, 1, 3]);
  assert.equal(cloth.bendAngle, undefined);
  const short = placeCurtainAcross(
    { ...cloth, depth: 0.1 },
    supportGraph(items),
    desks.slice(0, 3).map((i) => i.id),
  );
  assert.equal(short.coversAll, false);
  assert.equal(short.placement.on, desks[1].id);
});
test("a selected L-shaped row hangs from both arms even if stack heights differ", () => {
  for (const dy of [-1, 1]) {
    const units = [],
      roots = [],
      tops = [];
    for (const [x, y, count] of [
      [2, 2, 1],
      [3, 2, 3],
      [3, 2 + dy, 2],
    ]) {
      let on;
      for (let n = 0; n < count; n++) {
        const desk = makeItem("desk", x, y, on ? { on } : {});
        units.push(desk);
        if (!on) roots.push(desk.id);
        on = desk.id;
      }
      tops.push(on);
    }
    const chair = makeItem("chair", 2.4, 2 + dy * 0.65);
    const desk = makeItem("desk", 3.7, 2 + dy * 0.6);
    const graph = supportGraph([...units, chair, desk]);
    const sheet = curtainAcross(graph, roots);
    assert.equal(sheet.bendAngle, 90 * dy);
    assert.equal(interferences(supportGraph([...units, sheet])).pairs, 0);
    const mesh = clothSurface(sheet, graph);
    assert.deepEqual(new Set(mesh.contacts), new Set(tops));
    assert.ok(mesh.points.some(([x, , z]) => x < 2.15 && z < 0.01));
    assert.ok(mesh.points.some(([, y, z]) => (y - 2) * dy > 0.8 && z < 0.01));
    chair.x += 0.1;
    desk.x -= 0.2;
    assert.equal(clothSurface(sheet, supportGraph([...units, chair, desk])), mesh);
  }
});
