import test from "node:test";
import assert from "node:assert/strict";
import {
  makeProject,
  makeItem,
  validateProject,
  totals,
  stackHeight,
  placementIssue,
} from "../model.js";

test("counts include every level and tape is estimated per fixing point", () => {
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
    tape: 1.98,
    rolls: 1,
  });
  p.tape.rollM = 1;
  assert.equal(totals(p).rolls, 2);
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
  assert.throws(() => validateProject({ ...p, version: 2 }));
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
