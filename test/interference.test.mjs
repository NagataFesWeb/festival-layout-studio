import test from "node:test";
import assert from "node:assert/strict";
import {
  makeItem,
  makeProject,
  supportGraph,
  clothSurface,
  validateProject,
  curtainAcross,
  tapeSheet,
  setSheetPin,
  tapedSheetSurface,
} from "../model.js";
import { interferences, stageWarnings } from "../interference.js";
import { body, clothFaces, faceThroughBox } from "../shape.js";

const collisions = (...items) => interferences(supportGraph(items));
test("mounted sheets move within tape clearance to avoid a nearby desk and keep deeper collisions", () => {
  const left = makeItem("desk", 2.4, 3, { width: 0.45 });
  const right = makeItem("desk", 4.3, 3, { width: 0.45 });
  for (const pinned of [false, true]) {
    const sheet = makeItem("sheet", 2.4, 3, { width: 4, depth: 2 });
    const items = [left, right, sheet];
    if (pinned) {
      for (const [index, base] of [left, right].entries()) {
        const pin = { base: base.id, side: 0, along: 0.5, height: 1 };
        assert.equal(setSheetPin(sheet, index, pin, supportGraph(items)), null);
      }
    } else tapeSheet(sheet, left, 0);
    const saved = structuredClone(sheet);
    const original = tapedSheetSurface(sheet, supportGraph(items));
    const desk = makeItem("desk", 3.35, 3.02);
    const near = supportGraph([...items, desk]);
    const adjusted = tapedSheetSurface(sheet, near);
    const moved = adjusted.points[0][1] - original.points[0][1];
    assert.ok(moved > 0 && moved <= 0.05);
    assert.equal(interferences(near).pairs, 0);
    assert.deepEqual(adjusted.tape.map(([anchor]) => anchor), original.tape.map(([anchor]) => anchor));
    assert.deepEqual(sheet, saved);

    desk.y = 3.15;
    const deep = supportGraph([...items, desk]);
    assert.deepEqual(tapedSheetSurface(sheet, deep).points, original.points);
    assert.ok(interferences(deep).members.get(sheet.id)?.ids.includes(desk.id));
  }
});

test("a sheet wraps around rotated fixing desks and still collides with unrelated furniture", () => {
  const a = makeItem("desk", 2.6, 2.55, { angle: 14, height: 0.95 });
  const b = makeItem("desk", 4.05, 2.95, { angle: -31, height: 1.12 });
  const sheet = makeItem("sheet", 3, 3);
  const items = [a, b, sheet];
  const graph = supportGraph(items);
  for (const [index, [base, along, height]] of [
    [a.id, 0.65, 0.95], [b.id, 0.45, 0.95],
    [a.id, 0.65, 0.18], [b.id, 0.45, 0.22],
  ].entries()) setSheetPin(sheet, index, { base, side: 0, along, height }, graph);
  const faces = clothFaces(tapedSheetSurface(sheet, graph));
  for (const desk of [a, b]) {
    assert.ok(body(desk, 0).boxes.every((box) => faces.every((face) => !faceThroughBox(face, box))));
  }
  assert.equal(interferences(graph).pairs, 0);
  const box = makeItem("box", 3.55, 3.04, { width: 0.28, depth: 0.5 });
  assert.ok(collisions(...items, box).members.get(sheet.id)?.ids.includes(box.id));
});

test("fog reports the first curtain or classroom wall within its range unless a sheet comes first", () => {
  const { room } = makeProject(false);
  const fog = makeItem("fog", 3, 1, { reach: 5, active: false });
  const far = makeItem("desk", 3, 4.5, { width: 2 });
  const curtain = makeItem("curtain", 3, 4.5, { on: far.id });
  const near = makeItem("desk", 3, 2.7, { width: 2 });
  const shield = makeItem("sheet", 3, 2.7, { on: near.id });
  const obstacle = (...items) => stageWarnings(room, supportGraph([fog, ...items])).fog.get(fog.id);
  assert.equal(obstacle().type, "wall");
  assert.equal(obstacle(far, curtain).id, curtain.id);
  assert.equal(obstacle(far, curtain, near, shield).id, shield.id);
  assert.equal(obstacle(near, shield).id, shield.id);
  near.y = 5.3;
  assert.equal(obstacle(far, curtain, near, shield).id, curtain.id);
  near.y = 2.7;
  shield.depth = 0.2;
  assert.equal(obstacle(far, curtain, near, shield).id, curtain.id);
  fog.reach = 1;
  assert.equal(obstacle(far, curtain), undefined);
  fog.reach = 5;
  fog.angle = 180;
  room.kind = "outdoor";
  assert.equal(obstacle(far, curtain), undefined);
});

test("only curtains reaching the floor get the floor contact warning", () => {
  const { room } = makeProject(false);
  const desk = makeItem("desk", 3, 3);
  const long = makeItem("curtain", 3, 3, { on: desk.id });
  const short = makeItem("curtain", 3, 3, { on: desk.id, width: 1, depth: 1 });
  const loose = makeItem("curtain", 7, 4);
  const sheet = makeItem("sheet", 3, 3, { on: desk.id });
  const graph = supportGraph([desk, long, short, loose, sheet]);
  assert.deepEqual(stageWarnings(room, graph).floorCurtains, new Set([long.id, loose.id]));
});
test("positive volume overlap is distinguished from touching surfaces, vertical clearance and chair nesting", () => {
  const a = makeItem("box", 2, 2, { width: 1, depth: 1, height: 1 }),
    b = makeItem("box", 3, 2);
  assert.equal(collisions(a, b).pairs, 0);
  b.x = 2.997;
  assert.equal(collisions(a, b).pairs, 1);
  b.x = 2;
  b.on = a.id;
  assert.equal(collisions(a, b).pairs, 0);
  const chair = makeItem("chair", 2, 2),
    up = makeItem("chair", 2, 2, { on: chair.id }),
    third = makeItem("chair", 2, 2, { on: up.id });
  assert.equal(collisions(chair, up, third).pairs, 0);
  const desk = makeItem("desk", 2, 2);
  const box = makeItem("box", 2, 2, { width: 0.2, depth: 0.14, height: 0.3 });
  assert.equal(
    collisions(desk, box).pairs,
    0,
    "under the desktop between the legs",
  );
  box.x += desk.width * 0.415;
  box.y += desk.depth * 0.39;
  assert.equal(collisions(desk, box).pairs, 1);
});
test("rotated narrow boxes can have overlapping world bounds but no collision", () => {
  const a = makeItem("box", 2, 2, { width: 2, depth: 0.12, angle: 45 });
  const b = { ...a, id: "other", x: 1.8, y: 2.2 };
  assert.equal(collisions(a, b).pairs, 0);
  b.angle = -45;
  assert.equal(collisions(a, b).pairs, 1);
});
test("a short sheet stays on its mounting desk even if an unreachable locker touches its footprint", () => {
  const desk = makeItem("desk", 2, 2, { width: 0.4, depth: 0.4 });
  const tall = makeItem("locker", 2.276, 2, { width: 0.15, height: 2.8 });
  const sheet = makeItem("curtain", 2.13, 2, {
    width: 0.4,
    depth: 0.5,
    on: desk.id,
  });
  const graph = supportGraph([desk, tall, sheet]),
    mesh = clothSurface(sheet, graph);
  assert.deepEqual(mesh.contacts, [desk.id]);
  assert.equal(mesh.max[2], desk.height);
  assert.ok(interferences(graph).members.get(sheet.id)?.ids.includes(tall.id));
});
test("a mounted sheet ignores adjacent desks and chairs as supports but still reports overlap", () => {
  const base = makeItem("desk", 2, 2),
    sheet = makeItem("curtain", 2, 2, { on: base.id }),
    nextDesk = makeItem("desk", 2.76, 2),
    chair = makeItem("chair", 1.42, 2);
  const original = clothSurface(sheet, supportGraph([base, sheet]));
  for (const x of [1.42, 1.46]) {
    chair.x = x;
    const graph = supportGraph([base, sheet, nextDesk, chair]);
    const mesh = clothSurface(sheet, graph);
    assert.equal(mesh, original);
    assert.deepEqual(mesh.contacts, [base.id]);
    assert.deepEqual(
      interferences(graph).members.get(sheet.id)?.ids ?? [],
      x === 1.42 ? [] : [chair.id],
    );
  }
});
test("crossing sheets register interference in the space between their desks", () => {
  const desks = [
    [2, 3, 0.72],
    [4, 3, 0.72],
    [3, 2, 0.65],
    [3, 4, 0.8],
  ].map(([x, y, h]) =>
    makeItem("desk", x, y, { width: 0.45, depth: 0.5, height: h }),
  );
  const graph = supportGraph(desks);
  const sheets = [desks.slice(0, 2), desks.slice(2)].map((row) =>
    curtainAcross(
      graph,
      row.map((i) => i.id),
    ),
  );
  const report = collisions(...desks, ...sheets);
  assert.equal(report.pairs, 1);
  assert.deepEqual(report.members.get(sheets[0].id).ids, [sheets[1].id]);
});
test("a row curtain covers both sides of staggered stacks and does not attach to adjacent chairs", () => {
  const p = makeProject(false),
    roots = [],
    topIds = [];
  for (let i = 0; i < 3; i++) {
    let parent;
    for (let k = 0; k < 3; k++) {
      parent = makeItem(
        "desk",
        2 + i * 0.83 + k * 0.03,
        3 + (i === 2 ? k * 0.018 : 0),
        { angle: 5 * k, ...(parent ? { on: parent.id } : {}) },
      );
      if (!k) roots.push(parent.id);
      p.items.push(parent);
    }
    topIds.push(parent.id);
    p.items.push(makeItem("chair", 2 + i * 0.83, 3.65));
  }
  const endChair = makeItem("chair", 4.7, 3.03);
  p.items.push(endChair);
  const sheet = curtainAcross(supportGraph(p.items), roots);
  p.items.push(sheet);
  const restored = validateProject(JSON.parse(JSON.stringify(p))),
    g = supportGraph(restored.items),
    mesh = clothSurface(g.byId.get(sheet.id), g);
  assert.deepEqual(new Set(mesh.contacts), new Set(topIds));
  assert.equal(interferences(g).pairs, 0);
  for (const sign of [-1, 1]) {
    const low = mesh.points.filter(
      ([x, y, z]) => z < 0.08 && (y - sheet.y) * sign > 0.2,
    );
    assert.ok(
      Math.max(...low.map((p) => p[0])) - Math.min(...low.map((p) => p[0])) > 2,
      "a continuous full-length hem on each side",
    );
  }
  const frontChair = p.items.find((i) => i.type === "chair");
  frontChair.y = mesh.max[1];
  assert.ok(
    collisions(...p.items)
      .members.get(frontChair.id)
      ?.ids.includes(sheet.id),
    "a real collision with a chair is still reported",
  );
});
test("a ninety-degree curtain reaches the desks around the corner and survives JSON restore", () => {
  for (const sign of [-1, 1]) {
    const desks = [[4,2],[4,3],[4-sign,3]].map(([x,y])=>makeItem("desk",x,y));
    const sheet=makeItem("curtain",4,3,{on:desks[1].id,supportRows:desks.map(d=>d.id),width:2,depth:2.6,bendAngle:90*sign,bendAt:50});
    const p=makeProject(false);
    p.items=[...desks,sheet];
    const restored=validateProject(JSON.parse(JSON.stringify(p)));
    assert.deepEqual(restored,p);
    const g=supportGraph(restored.items),mesh=clothSurface(restored.items.at(-1),g);
    assert.deepEqual(new Set(mesh.contacts),new Set(sheet.supportRows));
    assert.equal(interferences(g).pairs,0);
    sheet.bendAt=30;
    assert.notDeepEqual(clothSurface(sheet,supportGraph(p.items)).points,mesh.points);
  }
});
test("a collision reports both partners and clears after moving one object or restoring a layout", () => {
  const a = makeItem("locker", 2, 2),
    b = makeItem("person", 2, 2),
    c = makeItem("desk", 2, 2);
  const p = makeProject(false);
  p.items = [a, b, c];
  const report = collisions(...validateProject(p).items);
  assert.equal(report.pairs, 3);
  assert.deepEqual(
    new Set(report.members.get(a.id).ids),
    new Set([b.id, c.id]),
  );
  b.x = 4;
  c.x = 6;
  assert.equal(collisions(...p.items).pairs, 0);
});
test("the width overhang folds down a single desk, and the same sheet rests at floor level after detachment", () => {
  const base = makeItem("desk", 2, 2),
    cloth = makeItem("curtain", 2, 2, { on: base.id, width: 1.5, depth: 2.5 });
  let g = supportGraph([base, cloth]),
    mesh = clothSurface(cloth, g);
  const side = mesh.points.filter(
    ([x, y]) => x > 2.35 && x < 2.42 && Math.abs(y - 2) < 0.24,
  );
  assert.ok(side.some((p) => Math.abs(p[2] - 0.32) < 0.006));
  assert.ok(
    mesh.points
      .filter((p) => Math.abs(p[2] - 0.72) < 1e-6)
      .every(
        ([x, y]) => Math.abs(x - 2) <= 0.35001 && Math.abs(y - 2) <= 0.25001,
      ),
  );
  assert.equal(interferences(g).pairs, 0);
  delete cloth.on;
  mesh = clothSurface(cloth, supportGraph([base, cloth]));
  assert.ok(mesh.points.every((p) => p[2] === 0));
  assert.equal(collisions(base, cloth).pairs, 0);
});
test("a wrapped sheet makes contact around rotated supports without interference; a person passing through it is flagged", () => {
  for (const type of ["desk", "chair", "lectern", "locker", "box"]) {
    const base = makeItem(type, 2, 2, { angle: 35 }),
      sheet = makeItem("curtain", 2, 2, { on: base.id });
    const g = supportGraph([base, sheet]),
      mesh = clothSurface(sheet, g);
    assert.ok(mesh.contacts.includes(base.id));
    assert.equal(interferences(g).pairs, 0, type);
  }
  const left = makeItem("desk", 2, 3),
    right = makeItem("desk", 4, 3);
  const sheet = curtainAcross(supportGraph([left, right]), [left.id, right.id]);
  const person = makeItem("person", 3, 3, { height: 1.3 });
  assert.deepEqual(
    collisions(left, right, sheet, person).members.get(person.id).ids,
    [sheet.id],
  );
  person.height = 0.18;
  assert.equal(collisions(left, right, sheet, person).pairs, 0);
});
