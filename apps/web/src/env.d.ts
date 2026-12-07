/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** URL of the church splat (.sog/.spz/.ply). Defaults to Spark's demo splat. */
  readonly VITE_SPLAT_URL?: string;
  /** Interior start pose "px,py,pz,tx,ty,tz" (camera position, orbit target) in splat coordinates. */
  readonly VITE_INTERIOR_POSE?: string;
  /** Walkable volume "ymin,ymax;x1,z1;x2,z2;x3,z3;…" (floor polygon) in splat coordinates. */
  readonly VITE_INTERIOR_BOUNDS?: string;
  /** Google Maps Platform key with Map Tiles API enabled (referrer-restricted). */
  readonly VITE_GOOGLE_MAPS_API_KEY?: string;
}
