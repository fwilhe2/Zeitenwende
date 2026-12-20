import assert from "node:assert/strict";
import { test } from "node:test";
import { PerspectiveCamera, Vector2, Vector3 } from "three";
import { dragTo, intersect, maxTilt, place, tiltBy, view, zoomAt, type View } from "./controls.ts";
import { latLonToVector, vectorToLatLon } from "./geo.ts";

const RAD = Math.PI / 180;

function rig(lat: number, lon: number, range: number, tilt = 0): { c: PerspectiveCamera; v: View } {
  const c = new PerspectiveCamera(40, 1.5, 0.001, 100);
  const v = view(lat, lon, range, tilt);
  place(c, v);
  return { c, v };
}

/** North ahead, no roll: the camera's right vector is the local east at the focus. */
function assertNorthAhead(c: PerspectiveCamera, v: View): void {
  const right = new Vector3(1, 0, 0).applyQuaternion(c.quaternion);
  const up = v.focus.clone().normalize();
  const east = new Vector3(0, 1, 0).cross(up).normalize();
  assert.ok(right.distanceTo(east) < 1e-6, `right ${right.toArray()} vs east ${east.toArray()}`);
}

test("latLon round trip", () => {
  for (const [lat, lon] of [[0, 0], [52.5, 13.4], [-33.9, -70.6], [10, 179.9]] as const) {
    const back = vectorToLatLon(latLonToVector(lat, lon));
    assert.ok(Math.abs(back.lat - lat) < 1e-9 && Math.abs(back.lon - lon) < 1e-9);
  }
});

test("the focus is in the centre of the view, tilted or not", () => {
  for (const tilt of [0, 30, 60]) {
    const { c } = rig(48, 11, 0.06, tilt);
    const hit = vectorToLatLon(intersect(c, new Vector2(0, 0))!);
    assert.ok(Math.abs(hit.lat - 48) < 1e-6 && Math.abs(hit.lon - 11) < 1e-6, `tilt ${tilt}`);
  }
});

test("tilted, the camera sits south of the focus, looking north", () => {
  const { c } = rig(48, 11, 0.06, 45);
  const below = vectorToLatLon(c.position);
  assert.ok(below.lat < 48);
  assert.ok(Math.abs(below.lon - 11) < 1e-6);
});

test("dragging keeps the grabbed point under the pointer, north ahead", () => {
  const cases: [number, number, number, number, [number, number], [number, number]][] = [
    [48, 11, 1.5, 0, [0.1, 0.1], [0.5, -0.3]],
    [10, -60, 0.5, 0, [-0.4, 0.2], [0.3, 0.1]],
    [-40, 150, 3, 0, [0, 0], [-0.2, -0.25]],
    [60, 0, 0.2, 0, [0.2, -0.5], [-0.6, -0.2]],
    [52, 13, 0.05, 50, [0.1, -0.3], [-0.3, -0.5]],
    [40, -4, 0.08, 30, [0.3, 0], [-0.2, 0.2]],
  ];
  for (const [lat, lon, range, tilt, from, to] of cases) {
    const { c, v } = rig(lat, lon, range, tilt);
    const grabbed = intersect(c, new Vector2(...from))!;
    assert.ok(dragTo(c, v, new Vector2(...to), grabbed));
    const now = intersect(c, new Vector2(...to))!;
    assert.ok(now.distanceTo(grabbed) < 1e-5, `${now.distanceTo(grabbed)} off (case ${lat},${lon})`);
    assert.ok(Math.abs(v.range - range) < 1e-12, "range unchanged");
    assertNorthAhead(c, v);
  }
});

test("a drag off the globe reports a miss", () => {
  const { c, v } = rig(0, 0, 2);
  assert.equal(dragTo(c, v, new Vector2(0.99, 0.99), latLonToVector(0, 0)), false);
});

test("zooming keeps the point under the pointer and clamps the range", () => {
  const { c, v } = rig(45, 5, 2);
  const ndc = new Vector2(0.3, 0.2);
  const p = intersect(c, ndc)!;
  zoomAt(c, v, ndc, 0.5, 0.03, 11);
  assert.ok(Math.abs(v.range - 1) < 1e-12);
  assert.ok(intersect(c, ndc)!.distanceTo(p) < 1e-5);
  for (let i = 0; i < 50; i++) zoomAt(c, v, ndc, 0.5, 0.03, 11);
  assert.ok(Math.abs(v.range - 0.03) < 1e-12);
  assertNorthAhead(c, v);
});

test("tilt is limited by the range and drops when zooming out", () => {
  assert.equal(maxTilt(3), 0);
  assert.ok(Math.abs(maxTilt(0.05) - 70 * RAD) < 1e-12);
  const { c, v } = rig(50, 10, 0.05);
  tiltBy(c, v, 2);
  assert.ok(Math.abs(v.tilt - 70 * RAD) < 1e-12);
  zoomAt(c, v, new Vector2(0, 0), 4, 0.03, 11);
  assert.ok(v.tilt <= maxTilt(v.range) + 1e-12);
  zoomAt(c, v, new Vector2(0, 0), 10, 0.03, 11);
  assert.equal(v.tilt, 0);
});

test("the focus never reaches the pole", () => {
  const { c, v } = rig(88, 0, 1);
  dragTo(c, v, new Vector2(0, -0.6), latLonToVector(88, 0));
  assert.ok(vectorToLatLon(v.focus).lat <= 89 + 1e-9);
  assertNorthAhead(c, v);
});
