import test from "node:test";
import assert from "node:assert/strict";
import {
  makeProject,
  makeItem,
  validateProject,
  totals,
  stackHeight,
  placementIssue,
  popUnit,
  pushUnit,
  resizePile,
  physicalLevels,
} from "../model.js";

test("counts include every unit; tape includes added levels and manual fixing points", () => {
  const p = makeProject(false);
  p.items.push(
    makeItem("desk", 2, 1, { count: 3, anchors: 4 }),
    makeItem("chair", 1, 2, { count: 5, anchors: 2 }),
    makeItem("person", 4, 2),
  );
  assert.equal(stackHeight(p.items[1]), 1.18);
  assert.deepEqual(totals(p), {
    desk: 3,
    chair: 5,
    person: 1,
    anchors: 6,
    deskSteps: 2,
    chairSteps: 4,
    box: 0,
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

test("mixed stacks retain each unit's dimensions, orientation and tape assignments", () => {
  const p = makeProject(false),
    desk = makeItem("desk", 2, 2, { count: 2, angle: 45, anchors: 3 });
  const chair = makeItem("chair", 3, 3, {
      angle: 155,
      width: 0.52,
      anchors: 4,
    }),
    desk2 = makeItem("desk", 4, 4, { width: 1.4, height: 0.9 });
  p.items = [desk];
  assert.ok(pushUnit(desk, chair));
  assert.ok(pushUnit(desk, desk2));
  assert.equal(desk.count, 4);
  assert.deepEqual(
    physicalLevels(desk).map((l) => l.z),
    [0, 0.72, 1.44, 2.22],
  );
  assert.equal(stackHeight(desk), 3.12);
  assert.equal(totals(p).desk, 3);
  assert.equal(totals(p).chair, 1);
  assert.equal(totals(p).anchors, 7);
  assert.deepEqual(validateProject(JSON.parse(JSON.stringify(p))), p);
  assert.equal(popUnit(desk).width, 1.4);
  const top = popUnit(desk);
  assert.equal(top.type, "chair");
  assert.equal(top.width, 0.52);
  assert.equal(top.angle, 155);
  assert.equal(top.anchors, 4);
  p.items.push(top);
  assert.equal(totals(p).chairSteps, 0);
  assert.equal(totals(p).anchors, 7);
  resizePile(desk, 1);
  assert.equal(desk.layers, undefined);
  assert.equal(totals(p).deskSteps, 0);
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
  assert.equal(next.version, 2);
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
