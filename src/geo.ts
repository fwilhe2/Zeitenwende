// The globe's frame: Earth fixed at the origin with radius 1, y = north, lon 0° at +x,
// lon 90°E at −z (three's SphereGeometry with u = (lon + 180) / 360).
import { Vector3 } from "three";

const RAD = Math.PI / 180;

export function latLonToVector(lat: number, lon: number, r = 1): Vector3 {
  return new Vector3(
    r * Math.cos(lat * RAD) * Math.cos(lon * RAD),
    r * Math.sin(lat * RAD),
    -r * Math.cos(lat * RAD) * Math.sin(lon * RAD),
  );
}

export function vectorToLatLon(v: Vector3): { lat: number; lon: number } {
  const n = v.clone().normalize();
  return { lat: Math.asin(Math.max(-1, Math.min(1, n.y))) / RAD, lon: Math.atan2(-n.z, n.x) / RAD };
}
