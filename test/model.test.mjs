import test from "node:test";
import assert from "node:assert/strict";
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
  clothProfile,
  clothFootprint,
} from "../model.js";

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
    tape: 5.5,
    rolls: 1,
  });
  p.tape.rollM = 1;
  assert.equal(totals(p).rolls, 6);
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
  const section = clothProfile(cloth, upper, z);
  assert.ok(section.some(([y, h]) => y === 0.25 && h > 1.44));
  assert.ok(section.some(([, h]) => h === 0.008));
  assert.ok(clothFootprint(cloth, section).depth < cloth.depth);
  assert.equal(totals(p).deskSteps, 1);
  assert.equal(totals(p).curtain, 1);
  assert.deepEqual(validateProject(p), p);
  base.on = upper.id;
  assert.throws(() => validateProject(p));
  delete base.on;
  cloth.on = "missing";
  assert.throws(() => validateProject(p));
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
