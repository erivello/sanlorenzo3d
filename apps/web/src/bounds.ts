import type { Vector3 } from "three";

/**
 * Walkable volume inside the church: a floor polygon (x, z in splat scene
 * coordinates) extruded between two heights. The camera and the orbit target
 * are kept inside it, so you cannot fly through the walls into the empty,
 * smeared space the capture never saw.
 */
export interface Bounds {
  yMin: number;
  yMax: number;
  polygon: Array<[number, number]>;
}

/** "ymin,ymax;x1,z1;x2,z2;x3,z3;…" → bounds; undefined (with a warning) if malformed. */
export function parseBounds(value?: string): Bounds | undefined {
  if (!value) return undefined;
  const [height, ...points] = value.split(";").map((p) => p.split(",").map(Number));
  const ok = (p: number[]) => p.length === 2 && p.every(Number.isFinite);
  if (!height || !ok(height) || height[0] >= height[1] || points.length < 3 || !points.every(ok)) {
    console.warn(`VITE_INTERIOR_BOUNDS ignored: expected "ymin,ymax;x,z;x,z;x,z…", got "${value}"`);
    return undefined;
  }
  return { yMin: height[0], yMax: height[1], polygon: points as Array<[number, number]> };
}

/** Move `p` (in place) to the nearest point inside the bounds; true if it moved. */
export function clampToBounds(p: Vector3, b: Bounds): boolean {
  let moved = false;
  const y = Math.min(b.yMax, Math.max(b.yMin, p.y));
  if (y !== p.y) (p.y = y), (moved = true);
  if (!inside(p.x, p.z, b.polygon)) {
    const [x, z] = nearestOnEdges(p.x, p.z, b.polygon);
    p.x = x;
    p.z = z;
    moved = true;
  }
  return moved;
}

function inside(x: number, z: number, poly: Array<[number, number]>): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) hit = !hit;
  }
  return hit;
}

function nearestOnEdges(x: number, z: number, poly: Array<[number, number]>): [number, number] {
  let best: [number, number] = poly[0];
  let bestD = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, az] = poly[j];
    const [bx, bz] = poly[i];
    const dx = bx - ax;
    const dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    const px = ax + t * dx;
    const pz = az + t * dz;
    const d = (px - x) ** 2 + (pz - z) ** 2;
    if (d < bestD) (bestD = d), (best = [px, pz]);
  }
  return best;
}
