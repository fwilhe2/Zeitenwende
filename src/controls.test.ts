import assert from "node:assert/strict";
import { test } from "node:test";
import { PerspectiveCamera, Vector2, Vector3 } from "three";
import { aim, dragTo, intersect, zoomAt } from "./controls.ts";
import { latLonToVector, vectorToLatLon } from "./geo.ts";

function cameraAt(lat: number, lon: number, r: number): PerspectiveCamera {
  const c = new PerspectiveCamera(40, 1.5, 0.01, 100);
  c.position.copy(latLonToVector(lat, lon, r));
  aim(c);
  return c;
}

/** North stays up: the camera's right vector is horizontal (no roll). */
function assertNorthUp(c: PerspectiveCamera): void {
  const right = new Vector3(1, 0, 0).applyQuaternion(c.quaternion);
  assert.ok(Math.abs(right.y) < 1e-9, `roll ${right.y}`);
  const up = new Vector3(0, 1, 0).applyQuaternion(c.quaternion);
  assert.ok(up.y > 0, "north is up");
}

test("latLon round trip", () => {
  for (const [lat, lon] of [[0, 0], [52.5, 13.4], [-33.9, -70.6], [10, 179.9]] as const) {
    const back = vectorToLatLon(latLonToVector(lat, lon));
    assert.ok(Math.abs(back.lat - lat) < 1e-9 && Math.abs(back.lon - lon) < 1e-9);
  }
});

test("the centre of the view is below the camera", () => {
  const c = cameraAt(48, 11, 2.5);
  const hit = vectorToLatLon(intersect(c, new Vector2(0, 0))!);
  assert.ok(Math.abs(hit.lat - 48) < 1e-6 && Math.abs(hit.lon - 11) < 1e-6);
});

test("dragging keeps the grabbed point under the pointer, north up", () => {
  const cases: [number, number, number, [number, number], [number, number]][] = [
    [48, 11, 2.5, [0.1, 0.1], [0.5, -0.3]],
    [10, -60, 1.5, [-0.4, 0.2], [0.3, 0.1]],
    [-40, 150, 4, [0, 0], [-0.2, -0.25]],
    [60, 0, 1.2, [0.2, -0.5], [-0.6, -0.2]],
  ];
  for (const [lat, lon, r, from, to] of cases) {
    const c = cameraAt(lat, lon, r);
    const grabbed = intersect(c, new Vector2(...from))!;
    assert.ok(dragTo(c, new Vector2(...to), grabbed));
    const now = intersect(c, new Vector2(...to))!;
    assert.ok(now.distanceTo(grabbed) < 1e-5, `${now.distanceTo(grabbed)} off`);
    assert.ok(Math.abs(c.position.length() - r) < 1e-9, "distance unchanged");
    assertNorthUp(c);
  }
});

test("a drag off the globe reports a miss", () => {
  const c = cameraAt(0, 0, 3);
  assert.equal(dragTo(c, new Vector2(0.99, 0.99), latLonToVector(0, 0)), false);
});

test("zooming keeps the point under the pointer and clamps the altitude", () => {
  const c = cameraAt(45, 5, 3);
  const ndc = new Vector2(0.3, 0.2);
  const p = intersect(c, ndc)!;
  zoomAt(c, ndc, 0.5, 0.03, 11);
  assert.ok(Math.abs(c.position.length() - 2) < 1e-9);
  assert.ok(intersect(c, ndc)!.distanceTo(p) < 1e-5);
  for (let i = 0; i < 50; i++) zoomAt(c, ndc, 0.5, 0.03, 11);
  assert.ok(Math.abs(c.position.length() - 1.03) < 1e-9);
  assertNorthUp(c);
});

test("the camera never reaches the pole", () => {
  const c = cameraAt(88, 0, 2);
  dragTo(c, new Vector2(0, -0.6), latLonToVector(88, 0));
  assert.ok(vectorToLatLon(c.position).lat <= 89 + 1e-9);
  assertNorthUp(c);
});
