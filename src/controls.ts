// Camera controls that feel like a map globe: the point you grab stays under the pointer, the
// wheel zooms toward the pointer, a flick keeps spinning and slows down, and close to the ground
// the view can tilt toward the horizon (right-drag or Ctrl+drag). North is always ahead/up.
//
// The camera's state is a View: the point on the ground it looks at (the focus), its distance
// from it (range) and the tilt away from straight down. Everything else follows from that.
import { EventDispatcher, Quaternion, Ray, Sphere, Vector2, Vector3, type PerspectiveCamera } from "three";
import { latLonToVector, vectorToLatLon } from "./geo.ts";

const EARTH = new Sphere(new Vector3(), 1);
const MAX_LAT = 89; // keeps the local north frame away from the poles' singularity
const RAD = Math.PI / 180;

export interface View {
  /** Unit vector of the point looked at. */
  focus: Vector3;
  /** Distance from the camera to the focus, in Earth radii. */
  range: number;
  /** Radians away from looking straight down; the camera sits south of the focus, looking north. */
  tilt: number;
}

export function view(lat: number, lon: number, range: number, tiltDeg = 0): View {
  return { focus: latLonToVector(lat, lon), range, tilt: tiltDeg * RAD };
}

/** The most tilt allowed at a range: none from far away, up to 70° near the ground. */
export function maxTilt(range: number): number {
  const t = (Math.log(0.8) - Math.log(range)) / (Math.log(0.8) - Math.log(0.05));
  return 70 * RAD * Math.max(0, Math.min(1, t));
}

/** Local frame at a unit vector: up, and north along the surface. */
function frame(focus: Vector3): { up: Vector3; north: Vector3 } {
  const up = focus.clone().normalize();
  const east = new Vector3(0, 1, 0).cross(up).normalize();
  return { up, north: up.clone().cross(east) };
}

function clampFocus(v: View): void {
  const { lat, lon } = vectorToLatLon(v.focus);
  if (Math.abs(lat) > MAX_LAT) v.focus.copy(latLonToVector(Math.sign(lat) * MAX_LAT, lon));
  else v.focus.normalize();
}

/** Put the camera where the view says. */
export function place(camera: PerspectiveCamera, v: View): void {
  clampFocus(v);
  const { up, north } = frame(v.focus);
  const toCamera = up.clone().multiplyScalar(Math.cos(v.tilt)).addScaledVector(north, -Math.sin(v.tilt));
  camera.position.copy(v.focus).addScaledVector(toCamera, v.range);
  camera.up.copy(up).multiplyScalar(Math.sin(v.tilt)).addScaledVector(north, Math.cos(v.tilt));
  camera.lookAt(v.focus);
  camera.updateMatrixWorld();
}

/** Where the ray through normalized device coordinates `ndc` meets the globe, or null. */
export function intersect(camera: PerspectiveCamera, ndc: Vector2): Vector3 | null {
  camera.updateMatrixWorld();
  const origin = camera.position.clone();
  const dir = new Vector3(ndc.x, ndc.y, 0.5).unproject(camera).sub(origin).normalize();
  return new Ray(origin, dir).intersectSphere(EARTH, new Vector3());
}

/**
 * Turn the view about the Earth's centre so that the ray through `ndc` hits `target` (a point
 * on the globe), keeping north ahead. Returns false if the ray misses the globe.
 */
export function dragTo(camera: PerspectiveCamera, v: View, ndc: Vector2, target: Vector3): boolean {
  const t = target.clone().normalize();
  // Rotating the whole rig by the rotation that takes the current hit to the target brings the
  // target under the pointer, up to the heading that place() restores; iterate. Cheap anyway.
  for (let i = 0; i < 20; i++) {
    place(camera, v);
    const hit = intersect(camera, ndc);
    if (!hit) return false;
    hit.normalize();
    if (hit.distanceTo(t) < 1e-7) break;
    v.focus.applyQuaternion(new Quaternion().setFromUnitVectors(hit, t));
  }
  place(camera, v);
  return true;
}

/** Change the range by `factor`, keeping the point under `ndc` (if any) where it is. */
export function zoomAt(camera: PerspectiveCamera, v: View, ndc: Vector2, factor: number, minRange: number, maxRange: number): void {
  place(camera, v);
  const before = intersect(camera, ndc);
  v.range = Math.min(maxRange, Math.max(minRange, v.range * factor));
  v.tilt = Math.min(v.tilt, maxTilt(v.range));
  place(camera, v);
  if (before) dragTo(camera, v, ndc, before);
}

/** Tilt about the focus, within what the range allows. */
export function tiltBy(camera: PerspectiveCamera, v: View, radians: number): void {
  v.tilt = Math.max(0, Math.min(maxTilt(v.range), v.tilt + radians));
  place(camera, v);
}

interface Sample { t: number; dir: Vector3 }

export class GlobeControls extends EventDispatcher<{ change: object; start: object; end: object }> {
  minRange = 0.03;
  maxRange = 11;
  /** Seconds for a flick's spin to fall to 1/e. */
  inertia = 0.35;
  /** Radians of tilt per pixel of vertical right-drag. */
  tiltSpeed = 0.4 * RAD;
  enabled = true;
  readonly view: View;

  private readonly camera: PerspectiveCamera;
  private readonly element: HTMLElement;
  private readonly pointers = new Map<number, Vector2>();
  private grab: Vector3 | null = null;
  private tilting: { y: number } | null = null;
  private pinch: { distance: number } | null = null;
  private samples: Sample[] = [];
  private spin: { axis: Vector3; speed: number } | null = null; // radians per second
  private lastUpdate = performance.now();

  constructor(camera: PerspectiveCamera, element: HTMLElement, initial: View) {
    super();
    this.camera = camera;
    this.element = element;
    this.view = initial;
    place(camera, this.view);
    element.addEventListener("pointerdown", this.onDown);
    element.addEventListener("pointermove", this.onMove);
    element.addEventListener("pointerup", this.onUp);
    element.addEventListener("pointercancel", this.onUp);
    element.addEventListener("wheel", this.onWheel, { passive: false });
    element.addEventListener("dblclick", this.onDoubleClick);
    element.addEventListener("contextmenu", (e) => e.preventDefault());
  }

  get altitude(): number {
    return this.camera.position.length() - 1;
  }

  /** The view as numbers: focus lat/lon (degrees), range, tilt (degrees). */
  get state(): { lat: number; lon: number; range: number; tilt: number } {
    return { ...vectorToLatLon(this.view.focus), range: this.view.range, tilt: this.view.tilt / RAD };
  }

  set(v: { focus?: Vector3; range?: number; tilt?: number }): void {
    if (v.focus) this.view.focus.copy(v.focus);
    if (v.range !== undefined) this.view.range = Math.min(this.maxRange, Math.max(this.minRange, v.range));
    if (v.tilt !== undefined) this.view.tilt = Math.min(maxTilt(this.view.range), Math.max(0, v.tilt));
    place(this.camera, this.view);
    this.dispatchEvent({ type: "change" });
  }

  /** Whether a flick is still turning the globe. */
  get spinning(): boolean {
    return this.spin !== null;
  }

  /** Stop any spin (e.g. when something else moves the camera). */
  stop(): void {
    this.spin = null;
    this.samples = [];
  }

  /** Advance the inertial spin; call once per frame. Returns whether the camera moved. */
  update(now = performance.now()): boolean {
    const dt = Math.min(0.1, (now - this.lastUpdate) / 1000);
    this.lastUpdate = now;
    if (!this.spin || this.grab || dt <= 0) return false;
    this.view.focus.applyQuaternion(new Quaternion().setFromAxisAngle(this.spin.axis, this.spin.speed * dt));
    place(this.camera, this.view);
    this.spin.speed *= Math.exp(-dt / this.inertia);
    if (this.spin.speed < 0.002) this.spin = null;
    this.dispatchEvent({ type: "change" });
    return true;
  }

  private ndc(x: number, y: number): Vector2 {
    const r = this.element.getBoundingClientRect();
    return new Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
  }

  private centre(): Vector2 {
    const c = new Vector2();
    for (const p of this.pointers.values()) c.add(p);
    return c.divideScalar(Math.max(1, this.pointers.size));
  }

  private spread(): number {
    const [a, b] = [...this.pointers.values()];
    return a && b ? a.distanceTo(b) : 0;
  }

  private record(): void {
    const t = performance.now();
    this.samples.push({ t, dir: this.view.focus.clone() });
    while (this.samples.length > 2 && t - this.samples[0]!.t > 80) this.samples.shift();
  }

  private readonly onDown = (e: PointerEvent): void => {
    if (!this.enabled) return;
    e.preventDefault();
    try {
      this.element.setPointerCapture(e.pointerId); // keep getting moves outside the canvas
    } catch {
      // Not an active pointer (synthetic, or already gone): dragging still works inside the canvas.
    }
    this.pointers.set(e.pointerId, new Vector2(e.clientX, e.clientY));
    this.stop();
    if (this.pointers.size === 1 && (e.button === 2 || e.ctrlKey || e.shiftKey)) {
      this.tilting = { y: e.clientY };
      this.grab = null;
    } else {
      this.tilting = null;
      this.regrab();
    }
    this.dispatchEvent({ type: "start" });
  };

  /** Grab the point under the pointers' centre (again, when a finger is added or lifted). */
  private regrab(): void {
    const c = this.centre();
    place(this.camera, this.view);
    this.grab = intersect(this.camera, this.ndc(c.x, c.y));
    this.pinch = this.pointers.size >= 2 ? { distance: this.spread() } : null;
    this.samples = [];
    this.record();
  }

  private readonly onMove = (e: PointerEvent): void => {
    if (!this.pointers.has(e.pointerId)) return;
    this.pointers.get(e.pointerId)!.set(e.clientX, e.clientY);
    if (this.tilting) {
      tiltBy(this.camera, this.view, (this.tilting.y - e.clientY) * this.tiltSpeed);
      this.tilting.y = e.clientY;
      this.dispatchEvent({ type: "change" });
      return;
    }
    const c = this.centre();
    const ndc = this.ndc(c.x, c.y);
    if (this.pinch) {
      const d = this.spread();
      if (d > 0 && this.pinch.distance > 0) zoomAt(this.camera, this.view, ndc, this.pinch.distance / d, this.minRange, this.maxRange);
      this.pinch.distance = d;
    }
    if (this.grab) {
      // Pointer left the globe: grab whatever is under it when it comes back.
      if (!dragTo(this.camera, this.view, ndc, this.grab)) this.grab = null;
    } else {
      place(this.camera, this.view);
      this.grab = intersect(this.camera, ndc);
    }
    this.record();
    this.dispatchEvent({ type: "change" });
  };

  private readonly onUp = (e: PointerEvent): void => {
    if (!this.pointers.delete(e.pointerId)) return;
    if (this.pointers.size > 0) { this.regrab(); return; }
    const wasTilting = this.tilting !== null;
    this.grab = null;
    this.pinch = null;
    this.tilting = null;
    // Spin on with the speed of the last ~80 ms of the drag (none if the pointer rested first).
    const first = this.samples[0], last = this.samples[this.samples.length - 1];
    const now = performance.now();
    if (!wasTilting && first && last && last !== first && now - last.t < 60) {
      const dt = (last.t - first.t) / 1000;
      const angle = first.dir.angleTo(last.dir);
      const axis = new Vector3().crossVectors(first.dir, last.dir);
      if (dt > 0 && angle > 1e-5 && axis.lengthSq() > 1e-12) this.spin = { axis: axis.normalize(), speed: angle / dt };
    }
    this.samples = [];
    this.lastUpdate = now;
    this.dispatchEvent({ type: "end" });
  };

  private readonly onWheel = (e: WheelEvent): void => {
    if (!this.enabled) return;
    e.preventDefault();
    this.stop();
    const lines = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
    const factor = Math.exp(Math.max(-100, Math.min(100, e.deltaY * lines)) * 0.0025);
    zoomAt(this.camera, this.view, this.ndc(e.clientX, e.clientY), factor, this.minRange, this.maxRange);
    this.dispatchEvent({ type: "change" });
  };

  private readonly onDoubleClick = (e: MouseEvent): void => {
    if (!this.enabled) return;
    const ndc = this.ndc(e.clientX, e.clientY);
    const start = performance.now();
    let done = 0;
    const step = () => {
      const t = Math.min(1, (performance.now() - start) / 300);
      const target = Math.log(0.45) * t; // zoom in to 45 % of the range
      zoomAt(this.camera, this.view, ndc, Math.exp(target - done), this.minRange, this.maxRange);
      done = target;
      this.dispatchEvent({ type: "change" });
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };
}
