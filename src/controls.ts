// Camera controls that feel like a map globe: the point you grab stays under the pointer, the
// wheel zooms toward the pointer, a flick keeps spinning and slows down, north stays up.
// The camera always looks at the Earth's centre; its state is just its position.
import { EventDispatcher, Quaternion, Ray, Sphere, Vector2, Vector3, type PerspectiveCamera } from "three";

const EARTH = new Sphere(new Vector3(), 1);
const MAX_LAT = 89; // keeps lookAt away from the poles' singularity

/** Where the ray through normalized device coordinates `ndc` meets the globe, or null. */
export function intersect(camera: PerspectiveCamera, ndc: Vector2): Vector3 | null {
  camera.updateMatrixWorld();
  const origin = camera.position.clone();
  const dir = new Vector3(ndc.x, ndc.y, 0.5).unproject(camera).sub(origin).normalize();
  return new Ray(origin, dir).intersectSphere(EARTH, new Vector3());
}

/** Point the camera at the centre with north up, keeping its latitude off the poles. */
export function aim(camera: PerspectiveCamera): void {
  const r = camera.position.length();
  const lat = Math.asin(camera.position.y / r);
  const max = (MAX_LAT * Math.PI) / 180;
  if (Math.abs(lat) > max) {
    const flat = Math.hypot(camera.position.x, camera.position.z) || 1e-9;
    const k = (r * Math.cos(max)) / flat;
    camera.position.set(camera.position.x * k, Math.sign(lat) * r * Math.sin(max), camera.position.z * k);
  }
  camera.up.set(0, 1, 0);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
}

/**
 * Turn the camera about the centre so that the ray through `ndc` hits `target` (a point on the
 * globe), keeping north up. Returns false if the ray misses the globe.
 */
export function dragTo(camera: PerspectiveCamera, ndc: Vector2, target: Vector3): boolean {
  const t = target.clone().normalize();
  // Each step is exact up to the roll that aim() removes, so this converges fast; cheap anyway.
  for (let i = 0; i < 20; i++) {
    const hit = intersect(camera, ndc);
    if (!hit) return false;
    hit.normalize();
    if (hit.distanceTo(t) < 1e-7) break;
    // Rotating the camera by the rotation that takes the current hit to the target makes the
    // world appear to turn the other way, bringing the target under the pointer.
    const q = new Quaternion().setFromUnitVectors(hit, t);
    camera.position.applyQuaternion(q);
    aim(camera);
  }
  return true;
}

/** Change the altitude by `factor`, keeping the point under `ndc` (if any) where it is. */
export function zoomAt(camera: PerspectiveCamera, ndc: Vector2, factor: number, minAltitude: number, maxAltitude: number): void {
  const before = intersect(camera, ndc);
  const r = camera.position.length();
  const altitude = Math.min(maxAltitude, Math.max(minAltitude, (r - 1) * factor));
  camera.position.setLength(1 + altitude);
  aim(camera);
  if (before) dragTo(camera, ndc, before);
}

interface Sample { t: number; dir: Vector3 }

export class GlobeControls extends EventDispatcher<{ change: object; start: object; end: object }> {
  minAltitude = 0.03;
  maxAltitude = 11;
  /** Seconds for a flick's spin to fall to 1/e. */
  inertia = 0.35;
  enabled = true;

  private readonly camera: PerspectiveCamera;
  private readonly element: HTMLElement;
  private readonly pointers = new Map<number, Vector2>();
  private grab: Vector3 | null = null;
  private pinch: { distance: number } | null = null;
  private samples: Sample[] = [];
  private spin: { axis: Vector3; speed: number } | null = null; // radians per second
  private lastUpdate = performance.now();

  constructor(camera: PerspectiveCamera, element: HTMLElement) {
    super();
    this.camera = camera;
    this.element = element;
    aim(camera);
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
    const angle = this.spin.speed * dt;
    this.camera.position.applyQuaternion(new Quaternion().setFromAxisAngle(this.spin.axis, angle));
    aim(this.camera);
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
    this.samples.push({ t, dir: this.camera.position.clone().normalize() });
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
    this.regrab();
    this.dispatchEvent({ type: "start" });
  };

  /** Grab the point under the pointers' centre (again, when a finger is added or lifted). */
  private regrab(): void {
    const c = this.centre();
    this.grab = intersect(this.camera, this.ndc(c.x, c.y));
    this.pinch = this.pointers.size >= 2 ? { distance: this.spread() } : null;
    this.samples = [];
    this.record();
  }

  private readonly onMove = (e: PointerEvent): void => {
    if (!this.pointers.has(e.pointerId)) return;
    this.pointers.get(e.pointerId)!.set(e.clientX, e.clientY);
    const c = this.centre();
    const ndc = this.ndc(c.x, c.y);
    if (this.pinch) {
      const d = this.spread();
      if (d > 0 && this.pinch.distance > 0) zoomAt(this.camera, ndc, this.pinch.distance / d, this.minAltitude, this.maxAltitude);
      this.pinch.distance = d;
    }
    if (this.grab) {
      if (!dragTo(this.camera, ndc, this.grab)) {
        // Pointer left the globe: grab whatever is under it next time it returns.
        this.grab = null;
      }
    } else {
      this.grab = intersect(this.camera, ndc);
    }
    this.record();
    this.dispatchEvent({ type: "change" });
  };

  private readonly onUp = (e: PointerEvent): void => {
    if (!this.pointers.delete(e.pointerId)) return;
    if (this.pointers.size > 0) { this.regrab(); return; }
    this.grab = null;
    this.pinch = null;
    // Spin on with the speed of the last ~80 ms of the drag.
    const first = this.samples[0], last = this.samples[this.samples.length - 1];
    const now = performance.now();
    if (first && last && last !== first && now - last.t < 60) {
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
    zoomAt(this.camera, this.ndc(e.clientX, e.clientY), factor, this.minAltitude, this.maxAltitude);
    this.dispatchEvent({ type: "change" });
  };

  private readonly onDoubleClick = (e: MouseEvent): void => {
    if (!this.enabled) return;
    const ndc = this.ndc(e.clientX, e.clientY);
    const start = performance.now();
    let done = 0;
    const step = () => {
      const t = Math.min(1, (performance.now() - start) / 300);
      const target = Math.log(0.45) * t; // zoom in to 45 % of the altitude
      zoomAt(this.camera, ndc, Math.exp(target - done), this.minAltitude, this.maxAltitude);
      done = target;
      this.dispatchEvent({ type: "change" });
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };
}
