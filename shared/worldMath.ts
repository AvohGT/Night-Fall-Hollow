import type { BiomeId } from './types.ts';

export const CHUNK_SIZE = 32;
export const CORE_REGION_RADIUS = 96;

// Cave runs north from (0, -24) into the mountain ridge up to z = -76
export const CAVE_MOUTH_Z = -23;
export const CAVE_END_Z = -75;

export function worldToChunk(x: number, z: number): { cx: number; cz: number } {
  return {
    cx: Math.floor(x / CHUNK_SIZE),
    cz: Math.floor(z / CHUNK_SIZE),
  };
}

export function getChunkKey(cx: number, cz: number): string {
  return `${cx},${cz}`;
}

export interface VillageSite {
  id: string;
  name: string;
  x: number;
  z: number;
  biome: BiomeId;
}

export const VILLAGE_SITES: VillageSite[] = [
  { id: 'east_hamlet', name: 'Alderwood Outpost', x: 54, z: 22, biome: 'autumn_grove' },
  { id: 'south_settlement', name: 'Redrock Crossing', x: -46, z: 54, biome: 'highland_scrub' },
];

export const BIOME_LABELS: Record<BiomeId, string> = {
  meadow: 'Emerald Meadow',
  pine_forest: 'Whispering Pines',
  autumn_grove: 'Autumn Birch Grove',
  highland_scrub: 'Highland Scrub',
  alpine_cavern: 'Northern Cavern',
};

function hash2(ix: number, iz: number, seed: number): number {
  let n = ix * 374761393 + iz * 668265263 + seed * 1442695041;
  n = (n ^ (n >> 13)) * 1274126177;
  return ((n ^ (n >> 16)) >>> 0) / 4294967295;
}

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

export function valueNoise2D(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = smoothstep(x - ix);
  const fz = smoothstep(z - iz);

  const a = hash2(ix, iz, seed);
  const b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed);
  const d = hash2(ix + 1, iz + 1, seed);

  const ab = a + (b - a) * fx;
  const cd = c + (d - c) * fx;
  return ab + (cd - ab) * fz;
}

export function fbm2D(x: number, z: number, seed: number, octaves = 4): number {
  let total = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    total += valueNoise2D(x * freq, z * freq, seed + i * 97) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return total / norm;
}

/**
 * Determines the natural biome at world coordinates (x, z) across an infinite world.
 */
export function getBiomeAt(x: number, z: number, seed: number): BiomeId {
  if (z < -22 && z > -86 && Math.abs(x) < 36) return 'alpine_cavern';

  const warp = (fbm2D(x * 0.018 + 5, z * 0.018 + 5, seed + 19, 2) - 0.5) * 18;
  const wx = x + warp;
  const wz = z + warp * 0.7;
  const r = Math.hypot(wx, wz);

  if (r < 25) return 'meadow';
  if (r < 105) {
    if (wz > 30 && wx < 26) return 'highland_scrub';
    if (wx > 22 && wz > -20) return 'autumn_grove';
    if (wx < -18 || wz < -6) return 'pine_forest';
    return 'meadow';
  }

  // Infinite procedural climate bands beyond starter region
  const temp = fbm2D(wx * 0.0055 + 11, wz * 0.0055 + 11, seed + 101, 2);
  const moist = fbm2D(wx * 0.0065 - 23, wz * 0.0065 + 37, seed + 211, 2);

  if (temp < 0.38) return 'pine_forest';
  if (temp > 0.62 && moist < 0.48) return 'highland_scrub';
  if (moist > 0.56) return 'autumn_grove';
  return 'meadow';
}

/**
 * Centerline X of the cave corridor as a function of Z (for z in [-75, -20]).
 */
export function getCaveCenterX(z: number): number {
  if (z > -20) return 0;
  const t = Math.max(0, Math.min(1, (-20 - z) / 55));
  return Math.sin(t * Math.PI * 1.4) * 3.8;
}

/**
 * Half-width of the walkable cave corridor/cavern at given Z.
 */
export function getCaveHalfWidth(z: number): number {
  if (z > CAVE_MOUTH_Z + 2) return 5.5;
  if (z < -44) {
    const t = Math.min(1, (-44 - z) / 14);
    const bulge = Math.sin(t * Math.PI) * 9.5 + t * 5.0;
    return 5.6 + bulge;
  }
  return 5.2 + Math.sin((-z - 22) * 0.25) * 0.6;
}

/**
 * Floor elevation of the cave at (x, z).
 */
export function getCaveFloorHeight(x: number, z: number): number {
  const depth = Math.max(0, Math.min(1, (-21 - z) / 52));
  const baseSlope = 0.4 - depth * 5.2;
  const micro = (fbm2D(x * 0.14, z * 0.14, 711, 2) - 0.5) * 0.45;
  const cx = getCaveCenterX(z);
  const hw = getCaveHalfWidth(z);
  const sideRatio = Math.min(1, Math.abs(x - cx) / Math.max(1, hw));
  return baseSlope + micro + sideRatio * sideRatio * 0.5;
}

/**
 * Ceiling elevation of the cave at (x, z).
 */
export function getCaveCeilingHeight(x: number, z: number): number {
  const floor = getCaveFloorHeight(x, z);
  const cx = getCaveCenterX(z);
  const hw = getCaveHalfWidth(z);
  const sideRatio = Math.min(1, Math.abs(x - cx) / Math.max(1, hw));
  const arch = Math.sqrt(Math.max(0.05, 1 - sideRatio * sideRatio * 0.85));
  const heightSpan = z < -44 ? 8.6 : 5.6;
  return floor + heightSpan * arch;
}

/**
 * True if (x, z) is inside the subterranean cave region (beyond the mouth).
 */
export function isPointInCave(x: number, z: number): boolean {
  if (z > CAVE_MOUTH_Z || z < CAVE_END_Z) return false;
  const cx = getCaveCenterX(z);
  const hw = getCaveHalfWidth(z);
  return Math.abs(x - cx) <= hw;
}

/**
 * Creek depression in the eastern meadow (x in [16, 32], z in [6, 52]).
 */
export function getRiverDepression(x: number, z: number): number {
  if (z < 2 || z > 58 || x < 8 || x > 44) return 0;
  const riverCenterX = 24 + Math.sin(z * 0.08) * 5.5;
  const dist = Math.abs(x - riverCenterX);
  if (dist > 6.5) return 0;
  const t = 1 - dist / 6.5;
  const endFade = Math.min(1, (z - 2) / 8) * Math.min(1, (58 - z) / 8);
  return smoothstep(t) * endFade * 2.1;
}

/**
 * Surface terrain height (continuous infinite outdoor landscape, including northern cavern ridge & villages).
 */
export function getSurfaceHeight(x: number, z: number, seed: number): number {
  const distFromCenter = Math.hypot(x, z);
  const clearingBlend = Math.min(1, Math.max(0, (distFromCenter - 14) / 18));

  const macro = fbm2D(x * 0.0055 + 7, z * 0.0055 + 7, seed + 53, 2) - 0.5;
  const n1 = fbm2D(x * 0.022 + 10, z * 0.022 + 10, seed, 3) - 0.5;
  const n2 = fbm2D(x * 0.075 + 50, z * 0.075 + 50, seed + 31, 2) - 0.5;

  let h = (macro * 14.0 + n1 * 8.8 + n2 * 1.4) * clearingBlend;

  // Northern mountain massif housing the cavern (z in [-94, -22], x in [-64, 64])
  if (z < -22 && z > -98 && Math.abs(x) < 68) {
    const zSpan = z > -64 ? Math.min(1, (-22 - z) / 34) : Math.max(0, (z + 98) / 34);
    const xFalloff = Math.max(0, 1 - (Math.abs(x) / 68) ** 2);
    const gorgeMask = Math.exp(-(x * x) / 48) * Math.exp(-((z + 21) * (z + 21)) / 42);
    const mountainRise = Math.pow(Math.max(0, zSpan), 1.25) * xFalloff * 23 * (1 - gorgeMask * 0.92);
    h += mountainRise;
  }

  // Gentle plateau mesas in starter Highland Scrub
  if (z > 32 && z < 110 && x < 22 && x > -90) {
    const scrubT = Math.min(1, (z - 32) / 36) * Math.min(1, (110 - z) / 32);
    h += scrubT * 1.8;
  }

  // Smooth river banks and carve shallow creek bed
  const riverDep = getRiverDepression(x, z);
  if (riverDep > 0) {
    const bankBlend = Math.min(1, riverDep / 0.55);
    h = h * (1 - bankBlend * 0.85) + 0.35 * (bankBlend * 0.85);
    h -= riverDep;
  }

  // Flatten slightly around rare village sites so houses sit flush on natural ground
  for (const v of VILLAGE_SITES) {
    const vd = Math.hypot(x - v.x, z - v.z);
    if (vd < 16) {
      const targetY = 1.1;
      const blend = smoothstep(Math.max(0, (16 - vd) / 16));
      h = h * (1 - blend * 0.88) + targetY * (blend * 0.88);
    }
  }

  // Flatten slightly right around the cave mouth approach (-25 <= z <= -14, |x| <= 7)
  const mouthDist = Math.hypot(x, z + 20);
  if (mouthDist < 9) {
    const blend = smoothstep(Math.max(0, (9 - mouthDist) / 9));
    h = h * (1 - blend * 0.85) + 0.4 * (blend * 0.85);
  }

  return h;
}

/**
 * Effective walkable ground height for players/entities (handles seamless cave entry).
 */
export function getWalkableHeight(x: number, z: number, seed: number, currentlyInCave?: boolean): number {
  if (z <= CAVE_MOUTH_Z && z >= CAVE_END_Z) {
    const cx = getCaveCenterX(z);
    const hw = getCaveHalfWidth(z);
    if (Math.abs(x - cx) <= hw + 0.5) {
      if (currentlyInCave !== false) {
        return getCaveFloorHeight(x, z);
      }
    }
  }
  return getSurfaceHeight(x, z, seed);
}

/**
 * Clamps player/entity horizontal position inside the subterranean cave walls,
 * while allowing unrestricted exploration across the infinite outdoor world.
 */
export function clampToWorldBounds(
  x: number,
  z: number,
  wasInCave: boolean
): { x: number; z: number; inCave: boolean } {
  if (z <= CAVE_MOUTH_Z && z >= CAVE_END_Z - 4) {
    const cx = getCaveCenterX(z);
    const hw = getCaveHalfWidth(z) - 0.85;
    if (wasInCave || (z >= CAVE_MOUTH_Z - 5 && Math.abs(x - cx) <= hw)) {
      const clampedZ = Math.max(CAVE_END_Z + 1.5, z);
      const clampedCx = getCaveCenterX(clampedZ);
      const clampedHw = getCaveHalfWidth(clampedZ) - 0.85;
      const clampedX = Math.max(clampedCx - clampedHw, Math.min(clampedCx + clampedHw, x));
      return {
        x: clampedX,
        z: clampedZ,
        inCave: clampedZ <= CAVE_MOUTH_Z,
      };
    }
  }

  return { x, z, inCave: false };
}

export const DAY_FRACTION = 2 / 3; // 20 min day (0..0.667), 10 min night (0.667..1.0)

export function isNightTime(worldTime: number): boolean {
  return worldTime >= DAY_FRACTION;
}

export function formatWorldClock(worldTime: number): string {
  // Map 0..DAY_FRACTION -> 06:00..20:00 (14h daylight), DAY_FRACTION..1 -> 20:00..06:00 (10h night)
  const hoursFloat =
    worldTime < DAY_FRACTION
      ? 6 + (worldTime / DAY_FRACTION) * 14
      : (20 + ((worldTime - DAY_FRACTION) / (1 - DAY_FRACTION)) * 10) % 24;
  const h = Math.floor(hoursFloat);
  const m = Math.floor((hoursFloat - h) * 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
