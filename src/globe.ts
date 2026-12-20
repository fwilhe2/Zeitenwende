// The 3D scene: Earth (one shader does day/night, twilight, the clock-vs-sun overlay and grid lines),
// zone borders, atmosphere, and markers for the Sun and the Moon.
//
// Frame: Earth is fixed, y = north, lon 0° at +x, lon 90°E at −z (three's SphereGeometry
// with u = (lon + 180) / 360). The Sun and the Moon move around it.
import * as THREE from "three";
import { GlobeControls, view } from "./controls.ts";
import { latLonToVector, vectorToLatLon } from "./geo.ts";
import type { ZoneMap } from "./zones.ts";

export { latLonToVector, vectorToLatLon };

export const Overlay = { None: 0, SolarDeviation: 1, Offsets: 2, HoursOff: 3 } as const;

/** Colours of the "hours off the sun" bands, −2 h (and less) to +4 h (and more); sRGB. */
export const HOURS_OFF_COLORS: [number, string][] = [
  [-2, "#2b5fb8"], [-1, "#80b0e8"], [0, "#5cbf6b"], [1, "#f2c14f"], [2, "#e8733b"], [3, "#c7302b"], [4, "#7a1021"],
];
export type Overlay = (typeof Overlay)[keyof typeof Overlay];

const vertexShader = /* glsl */ `
out vec2 vUv;
out vec3 vNormalEarth;
out vec3 vWorldPos;
void main() {
  vUv = uv;
  vNormalEarth = normalize(position);
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorldPos = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

const fragmentShader = /* glsl */ `
precision highp float;
precision highp usampler2D;
in vec2 vUv;
in vec3 vNormalEarth;
in vec3 vWorldPos;
out vec4 fragColor;

uniform sampler2D dayA;
uniform sampler2D dayB;
uniform float dayMix;
uniform sampler2D night;
uniform usampler2D zoneIds;
uniform sampler2D zoneInfo;   // per id: r = offset (hours), g = 1 for ocean zones, b = 1 if selected
uniform vec3 sunDir;
uniform vec3 moonDir;
uniform float moonIllum;
uniform float eotHours;
uniform float subsolarLon;
uniform int overlay;
uniform float overlayAlpha;
uniform float useEot;
uniform float showGrid;
uniform float showTwilight;
uniform vec3 sunAhead[3];     // the sun's direction 1, 2 and 3 hours later
uniform float showAhead;
uniform float simpleLight;    // 1: plain day & night in clear bands

const float PI = 3.14159265358979;

// Textures are sampled as linear light; palette colours are written in sRGB and converted.
vec3 lin(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
vec3 toSrgb(vec3 c) { c = clamp(c, 0.0, 1.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }

// Antialiased line of width w (pixels) where f == 0; f must be continuous across the pixel.
float lineAt(float f, float w) {
  return 1.0 - smoothstep(0.0, fwidth(f) * w, abs(f));
}
// Line where f == 0 for an f that wraps (fract, wrap180): the pixel width comes from "scale", a
// continuous quantity changing at the same rate, so the wrap does not draw a line of its own.
float lineAtWrapped(float f, float scale, float w) {
  return 1.0 - smoothstep(0.0, fwidth(scale) * w, abs(f));
}
// Lines at every integer value of a continuous x.
float linesAt(float x, float w) {
  return lineAtWrapped(fract(x + 0.5) - 0.5, x, w);
}

vec3 diverging(float t) {           // t in [-1, 1]: blue (clock behind sun) .. white .. red (clock ahead)
  vec3 neg = vec3(0.17, 0.42, 0.85);
  vec3 mid = vec3(0.96, 0.95, 0.92);
  vec3 pos = vec3(0.85, 0.22, 0.17);
  return lin(t < 0.0 ? mix(mid, neg, -t) : mix(mid, pos, t));
}

vec3 hoursOffColor(int k) {         // sRGB, from HOURS_OFF_COLORS
${HOURS_OFF_COLORS.map(([k, hex]) => `  if (k <= ${k}) return vec3(${[1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(3)).join(", ")});`).join("\n")}
  return vec3(1.0);
}

vec3 hsv(float h, float s, float v) {
  vec3 k = clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);
  return v * mix(vec3(1.0), k, s);
}

float wrap180(float d) { return mod(d + 180.0, 360.0) - 180.0; }


void main() {
  vec3 n = normalize(vNormalEarth);
  float lat = (vUv.y - 0.5) * 180.0;
  float lon = vUv.x * 360.0 - 180.0;

  vec3 dayC = mix(texture(dayA, vUv).rgb, texture(dayB, vUv).rgb, dayMix);
  vec3 nightC = texture(night, vUv).rgb;

  float s = dot(n, sunDir);                       // sine of the sun's altitude (geocentric)
  float dayK = smoothstep(-0.105, 0.035, s);      // light fades through civil twilight (−6°..+2°)
  vec3 lit = dayC * (0.25 + 0.85 * smoothstep(-0.05, 0.6, s));
  float moonUp = max(dot(n, moonDir), 0.0);
  vec3 moonLit = dayC * 0.10 * moonIllum * moonUp;
  float lightsK = 1.0 - smoothstep(-0.21, 0.0, s);
  vec3 dark = dayC * 0.025 + moonLit + nightC * vec3(1.15, 1.0, 0.8) * lightsK;
  vec3 col = mix(dark, lit, dayK);

  if (simpleLight > 0.5) {
    // Day, civil, nautical and astronomical twilight, night: one brightness each, crisp edges.
    float alt = asin(clamp(s, -1.0, 1.0)) * 180.0 / PI;
    float w = fwidth(alt) * 0.75;
    float level = 0.05;                                            // night
    level = mix(level, 0.11, smoothstep(-18.0 - w, -18.0 + w, alt)); // astronomical twilight
    level = mix(level, 0.21, smoothstep(-12.0 - w, -12.0 + w, alt)); // nautical twilight
    level = mix(level, 0.38, smoothstep(-6.0 - w, -6.0 + w, alt));   // civil twilight
    level = mix(level, 1.00, smoothstep(-0.833 - w, -0.833 + w, alt)); // day: the sun is up
    vec3 nightTint = lin(vec3(0.55, 0.65, 1.0));
    vec3 tint = mix(nightTint, vec3(1.0), smoothstep(0.3, 1.0, level));
    col = dayC * level * tint * 1.05 + nightC * vec3(1.15, 1.0, 0.8) * (1.0 - smoothstep(0.07, 0.5, level)) * 0.9;
  }

  if (overlay > 0) {
    ivec2 size = textureSize(zoneIds, 0);
    ivec2 px = ivec2(clamp(vUv.x, 0.0, 0.99999) * float(size.x), clamp(1.0 - vUv.y, 0.0, 0.99999) * float(size.y));
    uint id = texelFetch(zoneIds, px, 0).r;
    vec4 info = texelFetch(zoneInfo, ivec2(int(id), 0), 0);
    float offH = info.r;
    float ocean = info.g;
    vec3 ov;
    float a = overlayAlpha;
    float contour = 0.0;
    if (overlay == 1) {
      // Clock minus solar time: positive = clock ahead of the sun (solar noon after 12:00).
      // Where clock and sun agree the overlay fades out, so the picture shows only the mismatch.
      float dev = offH - lon / 15.0 - useEot * eotHours;
      float t = clamp(dev / 3.0, -1.0, 1.0);
      ov = diverging(sign(t));
      a *= pow(min(1.0, abs(t) * 1.6), 0.8);  // continuous: no colour where clock and sun agree
      float half_ = dev * 2.0;  // contour every 30 minutes, on land only
      contour = linesAt(half_, 1.0) * (1.0 - smoothstep(0.3, 1.0, fwidth(half_))) * (1.0 - ocean);
    } else if (overlay == 3) {
      // Whole hours off the mean sun (longitude only, as zones are chosen for the whole year):
      // 0 within ±30 min, then one colour per hour, with a dark edge between bands.
      float dev = offH - lon / 15.0;
      float b = dev + 0.5;
      int k = clamp(int(sign(dev) * ceil(abs(dev) - 0.5)), -2, 4);  // as hoursOffSun: exactly 30 min still fits
      ov = lin(hoursOffColor(k));
      contour = linesAt(b, 1.2) * (1.0 - smoothstep(0.3, 1.0, fwidth(b))) * (1.0 - ocean);
    } else {
      ov = lin(hsv(fract((offH + 12.0) / 26.0 * 0.85), 0.55, 0.95));
      if (fract(offH) > 0.01) ov = mix(ov, vec3(1.0), 0.35);  // half- and quarter-hour zones
    }
    // Nautical zones at sea are not what this is about: no clock-vs-sun colour there.
    a *= overlay == 2 ? mix(1.0, 0.4, ocean) : 1.0 - ocean;
    // Lift the night side a little under the overlay so its colours stay readable.
    vec3 base = mix(col, max(col, dayC * 0.12), a);
    col = mix(base, ov * mix(0.35, 1.0, dayK), a);
    col = mix(col, col * 0.3, contour * 0.75 * step(0.001, overlayAlpha));  // dark, unlike the white meridians
    if (info.b > 0.5) col += vec3(0.10, 0.09, 0.02);
  }

  if (showGrid > 0.5) {
    float g = 0.0;
    g = max(g, linesAt(lon / 15.0, 0.9) * 0.3 * (1.0 - smoothstep(70.0, 85.0, abs(lat)))); // 15° meridians of ideal zones
    g = max(g, lineAt(lat, 1.0) * 0.4);                                    // equator
    g = max(g, lineAt(abs(lat) - 23.44, 0.8) * 0.25);                      // tropics
    g = max(g, lineAt(abs(lat) - 66.56, 0.8) * 0.25);                      // polar circles
    col = mix(col, vec3(1.0), g);
    // Solar noon (yellow) and midnight (blue) meridians.
    float dn = wrap180(lon - subsolarLon);
    float poleFade = 1.0 - smoothstep(80.0, 89.0, abs(lat));
    float noonLine = lineAtWrapped(dn, lon, 2.2) * poleFade;
    float midnightLine = lineAtWrapped(wrap180(dn + 180.0), lon, 1.6) * poleFade;
    col = mix(col, lin(vec3(1.0, 0.82, 0.2)), noonLine * 0.95);
    col = mix(col, lin(vec3(0.45, 0.6, 1.0)), midnightLine * 0.7);
  }

  if (showTwilight > 0.5) {
    col = mix(col, lin(vec3(1.0, 0.62, 0.25)), lineAt(s - sin(-0.833 * PI / 180.0), 1.6) * 0.9); // sunrise/sunset line
    col = mix(col, lin(vec3(0.75, 0.55, 0.9)), lineAt(s - sin(-6.0 * PI / 180.0), 1.0) * 0.6);   // civil
    col = mix(col, lin(vec3(0.5, 0.45, 0.9)), lineAt(s - sin(-12.0 * PI / 180.0), 1.0) * 0.45);  // nautical
    col = mix(col, lin(vec3(0.35, 0.35, 0.8)), lineAt(s - sin(-18.0 * PI / 180.0), 1.0) * 0.35); // astronomical
  }

  if (showAhead > 0.5) {
    // Where the sunrise/sunset line will be in 1, 2, 3 hours: dashed, fading with time.
    float h0 = sin(-0.833 * PI / 180.0);
    float dash = step(0.45, fract((lat + lon) * 0.9));
    for (int k = 0; k < 3; k++) {
      float line = lineAt(dot(n, sunAhead[k]) - h0, 1.3) * dash * (0.75 - 0.18 * float(k));
      col = mix(col, lin(vec3(1.0, 0.72, 0.35)), line);
    }
  }

  fragColor = vec4(toSrgb(col), 1.0);
}`;

const atmosphereFragment = /* glsl */ `
precision highp float;
in vec3 vNormalEarth;
in vec3 vWorldPos;
out vec4 fragColor;
uniform vec3 sunDir;
void main() {
  vec3 n = normalize(vNormalEarth);
  vec3 v = normalize(cameraPosition - vWorldPos);
  float rim = pow(1.0 - abs(dot(n, v)), 2.5);
  float sunny = smoothstep(-0.35, 0.3, dot(n, sunDir));
  vec3 c = mix(vec3(0.05, 0.08, 0.2), vec3(0.35, 0.6, 1.0), sunny);
  fragColor = vec4(c * rim * 1.4, rim);  // additive glow; written as-is
}`;

export interface GlobeOptions {
  overlay: Overlay;
  overlayAlpha: number;
  useEot: boolean;
  grid: boolean;
  twilight: boolean;
  borders: boolean;
  /** Dashed sunrise/sunset lines 1, 2 and 3 hours ahead. */
  ahead: boolean;
  /** Plain day & night in clear bands of light. */
  simpleLight: boolean;
}

export class Globe {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: GlobeControls;
  readonly earth: THREE.Mesh;
  private readonly material: THREE.ShaderMaterial;
  private readonly atmosphere: THREE.ShaderMaterial;
  private readonly zoneInfo: THREE.DataTexture;
  private readonly zoneInfoData: Float32Array;
  private borders: THREE.LineSegments | null = null;
  private legalBorders: THREE.LineSegments | null = null;
  private highlight: THREE.LineSegments | null = null;
  private bordersByZone = new Map<number, number[][]>();
  private readonly sunSprite: THREE.Sprite;
  private readonly moonMesh: THREE.Mesh;
  private readonly moonMaterial: THREE.MeshLambertMaterial;
  private readonly sunLight: THREE.DirectionalLight;
  private readonly marker: THREE.Mesh;
  private dirty = true;
  private readonly textureCache = new Map<string, Promise<THREE.Texture>>();
  private readonly blank: THREE.Texture;

  readonly container: HTMLElement;

  constructor(container: HTMLElement) {
    this.container = container;
    // preserveDrawingBuffer: the app renders only on change, so screenshots must find the last frame.
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    container.appendChild(this.renderer.domElement);
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.001, 1000);

    this.controls = new GlobeControls(this.camera, this.renderer.domElement, view(45, 10, 2.4));
    this.controls.addEventListener("change", () => (this.dirty = true));

    this.blank = new THREE.DataTexture(new Uint8Array([20, 30, 50, 255]), 1, 1);
    this.blank.needsUpdate = true;

    this.zoneInfoData = new Float32Array(4 * 1024);
    this.zoneInfo = new THREE.DataTexture(this.zoneInfoData, 1024, 1, THREE.RGBAFormat, THREE.FloatType);
    this.zoneInfo.needsUpdate = true;
    const emptyIds = new THREE.DataTexture(new Uint16Array(1), 1, 1, THREE.RedIntegerFormat, THREE.UnsignedShortType);
    emptyIds.internalFormat = "R16UI";
    emptyIds.needsUpdate = true;

    this.material = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader,
      fragmentShader,
      uniforms: {
        dayA: { value: this.blank },
        dayB: { value: this.blank },
        dayMix: { value: 0 },
        night: { value: this.blank },
        zoneIds: { value: emptyIds },
        zoneInfo: { value: this.zoneInfo },
        sunDir: { value: new THREE.Vector3(1, 0, 0) },
        moonDir: { value: new THREE.Vector3(0, 0, 1) },
        moonIllum: { value: 0.5 },
        eotHours: { value: 0 },
        subsolarLon: { value: 0 },
        overlay: { value: Overlay.SolarDeviation },
        overlayAlpha: { value: 0.55 },
        useEot: { value: 1 },
        showGrid: { value: 1 },
        showTwilight: { value: 1 },
        sunAhead: { value: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] },
        showAhead: { value: 1 },
        simpleLight: { value: 0 },
      },
    });
    this.earth = new THREE.Mesh(new THREE.SphereGeometry(1, 256, 128), this.material);
    this.scene.add(this.earth);

    this.atmosphere = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader,
      fragmentShader: atmosphereFragment,
      uniforms: { sunDir: this.material.uniforms["sunDir"]! },
      side: THREE.BackSide,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.scene.add(new THREE.Mesh(new THREE.SphereGeometry(1.06, 96, 48), this.atmosphere));

    // The Sun: a glow far out along its direction. The Moon: not to scale, a lit ball that shows its phase.
    this.sunSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xfff2c0, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.sunSprite.scale.setScalar(14);
    this.scene.add(this.sunSprite);
    this.sunLight = new THREE.DirectionalLight(0xffffff, 3);
    this.scene.add(this.sunLight, new THREE.AmbientLight(0xffffff, 0.04));
    this.moonMaterial = new THREE.MeshLambertMaterial({ color: 0xbbbbb5 });
    this.moonMesh = new THREE.Mesh(new THREE.SphereGeometry(0.12, 48, 24), this.moonMaterial);
    this.scene.add(this.moonMesh);

    this.marker = new THREE.Mesh(new THREE.RingGeometry(0.006, 0.0095, 32), new THREE.MeshBasicMaterial({ color: 0xffd23f, side: THREE.DoubleSide, depthTest: true }));
    this.marker.visible = false;
    this.scene.add(this.marker);

    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
  }

  get maxTextureSize(): number {
    return this.renderer.capabilities.maxTextureSize;
  }

  private resize(): void {
    const w = this.container.clientWidth, h = this.container.clientHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    this.dirty = true;
  }

  requestRender(): void {
    this.dirty = true;
  }

  /** Call every animation frame; renders only when something changed. Returns whether it rendered. */
  frame(): boolean {
    this.controls.update();
    if (!this.dirty) return false;
    const altitude = this.camera.position.length() - 1;
    this.marker.scale.setScalar(Math.max(0.05, Math.min(1, altitude * 0.8)));
    // Depth range from the surface to just past the far side (and the Sun's glow), for depth precision.
    const near = Math.max(0.0005, altitude * 0.5);
    if (Math.abs(this.camera.near - near) > near * 0.05) {
      this.camera.near = near;
      this.camera.far = 200;
      this.camera.updateProjectionMatrix();
    }
    this.dirty = false;
    this.renderer.render(this.scene, this.camera);
    return true;
  }

  /** Load an equirectangular image as a texture, scaled down to `maxWidth` (and the GPU's limit). */
  loadTexture(url: string, maxWidth: number): Promise<THREE.Texture> {
    let p = this.textureCache.get(url);
    if (!p) {
      p = (async () => {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
        // A dev server answers a missing file with its HTML page and status 200.
        const type = res.headers.get("content-type") ?? "";
        if (!type.startsWith("image/")) throw new Error(`${url}: not an image (${type || "no content type"})`);
        const full = await createImageBitmap(await res.blob());
        const width = Math.min(full.width, maxWidth, this.maxTextureSize);
        const height = Math.round((full.height * width) / full.width);
        // Scale and flip from the decoded bitmap: ImageBitmaps ignore the texture's flipY.
        const bitmap = await createImageBitmap(full, { resizeWidth: width, resizeHeight: height, resizeQuality: "high", imageOrientation: "flipY" });
        full.close();
        const tex = new THREE.Texture(bitmap);
        tex.flipY = false;
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
        tex.generateMipmaps = true;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.needsUpdate = true;
        return tex;
      })();
      this.textureCache.set(url, p);
    }
    return p;
  }

  /** Free cached textures other than these (day textures of other months). */
  keepTextures(urls: string[]): void {
    for (const [url, p] of this.textureCache) {
      if (urls.includes(url)) continue;
      this.textureCache.delete(url);
      void p.then((t) => t.dispose(), () => {});
    }
  }

  setDayTextures(a: THREE.Texture, b: THREE.Texture, mix: number): void {
    const u = this.material.uniforms;
    u["dayA"]!.value = a;
    u["dayB"]!.value = b;
    u["dayMix"]!.value = mix;
    this.dirty = true;
  }

  setNightTexture(t: THREE.Texture): void {
    this.material.uniforms["night"]!.value = t;
    this.dirty = true;
  }

  setZoneMap(map: ZoneMap): void {
    const tex = new THREE.DataTexture(map.ids, map.width, map.height, THREE.RedIntegerFormat, THREE.UnsignedShortType);
    tex.internalFormat = "R16UI";
    tex.minFilter = tex.magFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    tex.needsUpdate = true;
    this.material.uniforms["zoneIds"]!.value = tex;
    if (map.tzids.length + 1 > 1024) throw new Error("zone info texture too small");
    for (let i = 0; i < map.tzids.length; i++) this.zoneInfoData[(i + 1) * 4 + 1] = map.tzids[i]!.startsWith("Etc/") ? 1 : 0;
    this.dirty = true;
  }

  /** offsets[id] in minutes, for id 1..n (index 0 unused). */
  setZoneOffsets(offsets: ArrayLike<number>): void {
    for (let id = 1; id < offsets.length; id++) this.zoneInfoData[id * 4] = offsets[id]! / 60;
    this.zoneInfo.needsUpdate = true;
    this.dirty = true;
  }

  setSelectedZone(id: number): void {
    for (let i = 0; i < 1024; i++) this.zoneInfoData[i * 4 + 2] = i === id && id > 0 ? 1 : 0;
    this.zoneInfo.needsUpdate = true;
    if (this.highlight) {
      this.scene.remove(this.highlight);
      this.highlight.geometry.dispose();
      this.highlight = null;
    }
    const lines = this.bordersByZone.get(id);
    if (lines) {
      this.highlight = new THREE.LineSegments(lineGeometry(lines, 1.0012), new THREE.LineBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.95 }));
      this.scene.add(this.highlight);
    }
    this.dirty = true;
  }

  /**
   * Zone borders. Each line knows the zones on both sides; lines between a pair in `legalPairs`
   * (a territory and the country whose legal time it keeps) go in their own layer, hidden under legal time.
   */
  setBorders(lines: { tz: number; other: number; coords: number[] }[], legalPairs: [number, number][]): void {
    this.bordersByZone.clear();
    const isLegal = (l: { tz: number; other: number }) => legalPairs.some(([a, b]) => (l.tz === a && l.other === b) || (l.tz === b && l.other === a));
    for (const l of lines) {
      for (const side of [l.tz, l.other]) {
        let list = this.bordersByZone.get(side);
        if (!list) this.bordersByZone.set(side, (list = []));
        list.push(l.coords);
      }
    }
    const material = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.45 });
    this.borders = new THREE.LineSegments(lineGeometry(lines.filter((l) => !isLegal(l)).map((l) => l.coords), 1.0008), material);
    this.legalBorders = new THREE.LineSegments(lineGeometry(lines.filter(isLegal).map((l) => l.coords), 1.0008), material);
    this.borders.add(this.legalBorders);
    this.scene.add(this.borders);
    this.dirty = true;
  }

  /** Under legal time, the borders between a territory and its country's zone are not drawn. */
  setLegalTime(legal: boolean): void {
    if (this.legalBorders) this.legalBorders.visible = !legal;
    this.dirty = true;
  }

  setOptions(o: GlobeOptions): void {
    const u = this.material.uniforms;
    u["overlay"]!.value = o.overlay;
    u["overlayAlpha"]!.value = o.overlayAlpha;
    u["useEot"]!.value = o.useEot ? 1 : 0;
    u["showGrid"]!.value = o.grid ? 1 : 0;
    u["showTwilight"]!.value = o.twilight ? 1 : 0;
    u["showAhead"]!.value = o.ahead ? 1 : 0;
    u["simpleLight"]!.value = o.simpleLight ? 1 : 0;
    if (this.borders) this.borders.visible = o.borders;
    this.dirty = true;
  }

  setSky(sub: { lat: number; lon: number; eotMinutes: number }, moon: { lat: number; lon: number; illumination: number }): void {
    const u = this.material.uniforms;
    const sunDir = latLonToVector(sub.lat, sub.lon);
    const moonDir = latLonToVector(moon.lat, moon.lon);
    (u["sunDir"]!.value as THREE.Vector3).copy(sunDir);
    (u["moonDir"]!.value as THREE.Vector3).copy(moonDir);
    u["moonIllum"]!.value = moon.illumination;
    u["eotHours"]!.value = sub.eotMinutes / 60;
    u["subsolarLon"]!.value = sub.lon;
    // Over a few hours the declination barely changes: the sun just moves west 15° an hour.
    (u["sunAhead"]!.value as THREE.Vector3[]).forEach((v, k) => v.copy(latLonToVector(sub.lat, sub.lon - 15 * (k + 1))));
    this.sunSprite.position.copy(sunDir).multiplyScalar(120);
    this.sunLight.position.copy(sunDir).multiplyScalar(10);
    this.moonMesh.position.copy(moonDir).multiplyScalar(4.2);
    this.dirty = true;
  }

  setMarker(lat: number | null, lon = 0): void {
    if (lat === null) this.marker.visible = false;
    else {
      const p = latLonToVector(lat, lon, 1.0015);
      this.marker.position.copy(p);
      this.marker.lookAt(p.clone().multiplyScalar(2));
      this.marker.visible = true;
    }
    this.dirty = true;
  }

  /** Point on the globe under a client-space pixel, or null. */
  pick(clientX: number, clientY: number): { lat: number; lon: number } | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    const hit = ray.ray.intersectSphere(new THREE.Sphere(new THREE.Vector3(), 1), new THREE.Vector3());
    return hit ? vectorToLatLon(hit) : null;
  }

  /** Smoothly move the view to look down at (lat, lon), optionally from a new range (Earth radii). */
  flyTo(lat: number, lon: number, range = this.controls.view.range): void {
    this.controls.stop();
    const from = { focus: this.controls.view.focus.clone(), range: this.controls.view.range, tilt: this.controls.view.tilt };
    const to = latLonToVector(lat, lon);
    const start = performance.now();
    const ms = 900;
    const step = () => {
      const t = Math.min(1, (performance.now() - start) / ms);
      const e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
      this.controls.set({
        focus: from.focus.clone().lerp(to, e).normalize(),
        range: Math.exp(Math.log(from.range) + (Math.log(range) - Math.log(from.range)) * e),
        tilt: from.tilt * (1 - e),
      });
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  /** Screen position of a surface point, or null when it faces away or is off screen. */
  project(lat: number, lon: number): { x: number; y: number; facing: number } | null {
    const p = latLonToVector(lat, lon);
    const toCam = this.camera.position.clone().sub(p);
    const facing = p.dot(toCam.normalize());
    if (facing < 0.08) return null;
    const v = p.project(this.camera);
    if (v.z > 1 || Math.abs(v.x) > 1.05 || Math.abs(v.y) > 1.05) return null;
    const w = this.container.clientWidth, h = this.container.clientHeight;
    return { x: (v.x + 1) * 0.5 * w, y: (1 - v.y) * 0.5 * h, facing };
  }
}

/** Polylines [lon, lat, …] as line segments on a sphere of radius r; long steps are split so they follow the surface. */
function lineGeometry(polylines: number[][], r: number): THREE.BufferGeometry {
  const pos: number[] = [];
  for (const c of polylines) {
    for (let i = 0; i + 3 < c.length; i += 2) {
      const lon0 = c[i]!, lat0 = c[i + 1]!, lon1 = c[i + 2]!, lat1 = c[i + 3]!;
      if (Math.abs(lon1 - lon0) > 180) continue; // across the antimeridian
      const steps = Math.max(1, Math.ceil(Math.max(Math.abs(lon1 - lon0), Math.abs(lat1 - lat0)) / 0.5));
      let prev = latLonToVector(lat0, lon0, r);
      for (let k = 1; k <= steps; k++) {
        const t = k / steps;
        const next = latLonToVector(lat0 + (lat1 - lat0) * t, lon0 + (lon1 - lon0) * t, r);
        pos.push(prev.x, prev.y, prev.z, next.x, next.y, next.z);
        prev = next;
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  return g;
}

function glowTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.12, "rgba(255,245,200,0.95)");
  grad.addColorStop(0.3, "rgba(255,200,120,0.25)");
  grad.addColorStop(1, "rgba(255,180,80,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
