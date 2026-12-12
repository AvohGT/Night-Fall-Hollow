import type { BiomeId } from './types.ts';

export const CHUNK_SIZE = 32;
export const CORE_REGION_RADIUS = 96;
export const WATER_LEVEL = -0.35;
export const CAVE_CELL_SIZE = 144;

export type CaveTier = 'small' | 'medium' | 'deep';

export interface CaveSpec {
  id: string;
  cellX: number;
  cellZ: number;
  tier: CaveTier;
  mouthX: number;
  mouthZ: number;
  mouthY: number;
  yaw: number;
  dirX: number;
  dirZ: number;
  length: number;
  baseWidth: number;
  depthDrop: number;
  heightSpan: number;
  bendAmp: number;
  bendFreq: number;
  bendPhase: number;
  seedOffset: number;
}

export interface CaveSample {
  cave: CaveSpec;
  along: number;
  lateral: number;
  halfWidth: number;
  depthFactor: number;
}

export function worldToChunk(x: number, z: number): { cx: number; cz: number } {
  return {
    cx: Math.floor(x / CHUNK_SIZE),
    cz: Math.floor(z / CHUNK_SIZE),
  };
}

export function getChunkKey(cx: number, cz: number): string {
  return `${cx},${cz}`;
}

export const BIOME_LABELS: Record<BiomeId, string> = {
  meadow: 'Emerald Meadow',
  pine_forest: 'Whispering Pines',
  autumn_grove: 'Autumn Birch Grove',
  highland_scrub: 'Highland Scrub',
  alpine_cavern: 'Subterranean Cavern',
};

function hash2(ix: number, iz: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1442695041);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function smoothstep(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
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

export interface ClimateSample {
  temperature: number; // 0..1 (0 = cold, 1 = hot)
  moisture: number; // 0..1 (0 = dry, 1 = wet)
  zone: 'temperate' | 'boreal' | 'arid' | 'highland';
}

/**
 * Minecraft-inspired continuous continentalness factor:
 *   < 0.38 = ocean / deep sea
 *   0.38..0.45 = coastline / beaches / shelves
 *   > 0.45 = broad continuous inland continents
 */
export function getContinentalness(x: number, z: number, seed: number): number {
  const wx = x + (fbm2D(x * 0.0018 + 13, z * 0.0018 - 7, seed + 601, 2) - 0.5) * 90;
  const wz = z + (fbm2D(x * 0.0018 - 19, z * 0.0018 + 23, seed + 613, 2) - 0.5) * 90;
  return fbm2D(wx * 0.00115 + 31, wz * 0.00115 - 17, seed + 701, 3);
}

/**
 * Legacy helper kept for compatibility — smoothly maps continentalness to 0..1 land factor.
 */
export function getContinentMask(x: number, z: number, seed: number): number {
  const cont = getContinentalness(x, z, seed);
  return smoothstep((cont - 0.35) / 0.18);
}

/**
 * Continuous meandering Minecraft-style rivers along zero-contours of low-frequency noise.
 */
export function getRiverDepression(x: number, z: number, seed = 104729, continentMask?: number): number {
  const mask = continentMask ?? getContinentMask(x, z, seed);
  if (mask < 0.55) return 0;

  const wx = x + (fbm2D(x * 0.004 + 17, z * 0.004 - 11, seed + 509, 2) - 0.5) * 58;
  const wz = z + (fbm2D(x * 0.004 - 29, z * 0.004 + 41, seed + 521, 2) - 0.5) * 58;

  const bandA = Math.abs(fbm2D(wx * 0.0021 + 71, wz * 0.0021 - 39, seed + 503, 3) - 0.5);
  const bandB = Math.abs(fbm2D(wx * 0.0024 - 61, wz * 0.0024 + 83, seed + 547, 2) - 0.5);
  const riverBand = Math.min(bandA, bandB);

  const width = 0.021;
  if (riverBand >= width) return 0;

  const edge = 1 - riverBand / width;
  const inlandFade = Math.min(1, (mask - 0.55) / 0.2);
  return smoothstep(edge) * inlandFade * 2.45;
}

/**
 * Deterministic inland lake & pond depressions.
 */
export function getLakeDepression(x: number, z: number, seed: number, continentMask?: number): number {
  const mask = continentMask ?? getContinentMask(x, z, seed);
  if (mask < 0.72) return 0;

  const lakeNoise = fbm2D(x * 0.0095 - 31, z * 0.0095 + 47, seed + 409, 2);
  if (lakeNoise >= 0.31) return 0;

  const bowlT = Math.min(1, (0.31 - lakeNoise) / 0.12);
  const landFade = Math.min(1, (mask - 0.72) / 0.15);
  return smoothstep(bowlT) * landFade * 2.85;
}

/**
 * Base Minecraft-style continuous heightfield BEFORE subterranean cave bluff carving.
 */
export function getBaseTerrainHeight(x: number, z: number, seed: number): number {
  const cont = getContinentalness(x, z, seed);
  const erosion = fbm2D(x * 0.0017 - 43, z * 0.0017 + 19, seed + 733, 3);
  const weirdness = fbm2D(x * 0.0038 + 29, z * 0.0038 - 37, seed + 761, 3);
  const ridged = 1 - Math.abs(weirdness * 2 - 1);
  const detail = fbm2D(x * 0.022 + 10, z * 0.022 + 10, seed, 3) - 0.5;
  const micro = fbm2D(x * 0.075 + 50, z * 0.075 + 50, seed + 31, 2) - 0.5;

  // Sea/shore/inland transition spline inspired by Minecraft continentalness
  const seaFloor = -5.6 + (fbm2D(x * 0.007 + 3, z * 0.007 - 9, seed + 809, 2) - 0.5) * 1.4;
  const landFactor = smoothstep((cont - 0.37) / 0.12); // ~0 ocean, ~0.5 beach, ~1.0 mainland
  const inlandFactor = smoothstep((cont - 0.48) / 0.16);

  // Low erosion -> dramatic hills & peaks; high erosion -> gentle rolling plains
  const hilliness = smoothstep((0.68 - erosion) / 0.42);
  const mountainBoost = Math.pow(Math.max(0, ridged - 0.42) / 0.58, 1.55) * (6 + hilliness * 22) * inlandFactor;
  const rollingHills = (detail * (2.6 + hilliness * 5.8) + micro * 1.1) * landFactor;
  const plateauLift = Math.max(0, cont - 0.52) * 14;

  let h = seaFloor * (1 - landFactor) + (0.95 + plateauLift) * landFactor + rollingHills + mountainBoost;

  // Rivers & inland ponds carve cleanly down into channels
  const mask = landFactor;
  const riverDep = getRiverDepression(x, z, seed, mask);
  const lakeDep = getLakeDepression(x, z, seed, mask);
  const waterDep = Math.max(riverDep, lakeDep);
  if (waterDep > 0) {
    // Only carve rivers when not on extreme alpine peaks, or cut dramatic gorges
    const gorgeCut = Math.min(waterDep, Math.max(waterDep, h * 0.45));
    const bankBlend = Math.min(1, waterDep / 0.55);
    h = h * (1 - bankBlend * 0.85) + 0.15 * (bankBlend * 0.85);
    h -= gorgeCut;
  }

  return h;
}

// Memoized cave cell lookup per seed to keep hot terrain/physics loops super fast
const caveCellCache = new Map<string, CaveSpec | null>();

function getCaveInCell(cellX: number, cellZ: number, seed: number): CaveSpec | null {
  const key = `${seed}:${cellX},${cellZ}`;
  const cached = caveCellCache.get(key);
  if (cached !== undefined) return cached;

  if (caveCellCache.size > 4096) {
    caveCellCache.clear();
  }

  const spawnRoll = hash2(cellX * 19 + 3, cellZ * 29 + 7, seed + 911);
  if (spawnRoll > 0.72) {
    caveCellCache.set(key, null);
    return null;
  }

  const localX = 34 + hash2(cellX * 37 + 11, cellZ * 17 + 5, seed + 919) * (CAVE_CELL_SIZE - 68);
  const localZ = 34 + hash2(cellX * 13 + 23, cellZ * 41 + 9, seed + 929) * (CAVE_CELL_SIZE - 68);
  const mouthX = cellX * CAVE_CELL_SIZE + localX;
  const mouthZ = cellZ * CAVE_CELL_SIZE + localZ;

  // Ensure cave entrance starts on solid dry land
  const mouthY = getBaseTerrainHeight(mouthX, mouthZ, seed);
  if (mouthY < WATER_LEVEL + 0.95) {
    caveCellCache.set(key, null);
    return null;
  }
  if (
    getBaseTerrainHeight(mouthX + 6, mouthZ, seed) < WATER_LEVEL + 0.35 ||
    getBaseTerrainHeight(mouthX - 6, mouthZ, seed) < WATER_LEVEL + 0.35 ||
    getBaseTerrainHeight(mouthX, mouthZ + 6, seed) < WATER_LEVEL + 0.35 ||
    getBaseTerrainHeight(mouthX, mouthZ - 6, seed) < WATER_LEVEL + 0.35
  ) {
    caveCellCache.set(key, null);
    return null;
  }

  const tierRoll = hash2(cellX * 53 + 17, cellZ * 61 + 19, seed + 941);
  const tier: CaveTier = tierRoll < 0.42 ? 'small' : tierRoll < 0.78 ? 'medium' : 'deep';
  const sizeVar = hash2(cellX * 71 + 29, cellZ * 79 + 31, seed + 953);

  let length: number;
  let baseWidth: number;
  let depthDrop: number;
  let heightSpan: number;
  let bendAmp: number;
  let bendFreq: number;

  if (tier === 'small') {
    length = 18 + sizeVar * 12; // 18..30m shallow grotto
    baseWidth = 3.4 + sizeVar * 1.4;
    depthDrop = 1.6 + sizeVar * 1.8;
    heightSpan = 3.8 + sizeVar * 1.1;
    bendAmp = 1.8 + sizeVar * 1.6;
    bendFreq = 1.1;
  } else if (tier === 'medium') {
    length = 40 + sizeVar * 22; // 40..62m winding cavern
    baseWidth = 4.3 + sizeVar * 1.6;
    depthDrop = 4.6 + sizeVar * 2.8;
    heightSpan = 5.0 + sizeVar * 1.6;
    bendAmp = 4.0 + sizeVar * 2.6;
    bendFreq = 1.8;
  } else {
    length = 76 + sizeVar * 34; // 76..110m deep mineral chasm
    baseWidth = 5.0 + sizeVar * 1.9;
    depthDrop = 8.4 + sizeVar * 4.2;
    heightSpan = 6.2 + sizeVar * 2.2;
    bendAmp = 6.4 + sizeVar * 3.8;
    bendFreq = 2.4;
  }

  const yaw = hash2(cellX * 83 + 41, cellZ * 89 + 43, seed + 967) * Math.PI * 2;
  const bendPhase = hash2(cellX * 97 + 47, cellZ * 101 + 53, seed + 977) * Math.PI * 2;
  const seedOffset = Math.floor(hash2(cellX * 107, cellZ * 113, seed + 991) * 50000);

  const spec: CaveSpec = {
    id: `cave_${cellX}_${cellZ}`,
    cellX,
    cellZ,
    tier,
    mouthX,
    mouthZ,
    mouthY,
    yaw,
    dirX: Math.sin(yaw),
    dirZ: Math.cos(yaw),
    length,
    baseWidth,
    depthDrop,
    heightSpan,
    bendAmp,
    bendFreq,
    bendPhase,
    seedOffset,
  };

  caveCellCache.set(key, spec);
  return spec;
}

export function getNearbyCaves(x: number, z: number, seed: number, radius = 150): CaveSpec[] {
  const minCx = Math.floor((x - radius - 110) / CAVE_CELL_SIZE);
  const maxCx = Math.floor((x + radius + 110) / CAVE_CELL_SIZE);
  const minCz = Math.floor((z - radius - 110) / CAVE_CELL_SIZE);
  const maxCz = Math.floor((z + radius + 110) / CAVE_CELL_SIZE);
  const list: CaveSpec[] = [];
  for (let cx = minCx; cx <= maxCx; cx++) {
    for (let cz = minCz; cz <= maxCz; cz++) {
      const cave = getCaveInCell(cx, cz, seed);
      if (!cave) continue;
      // Quick bounding box / circle check around cave center
      const midX = cave.mouthX + cave.dirX * cave.length * 0.5;
      const midZ = cave.mouthZ + cave.dirZ * cave.length * 0.5;
      const reach = cave.length * 0.55 + cave.baseWidth * 2.5 + cave.bendAmp + radius;
      if (Math.hypot(x - midX, z - midZ) <= reach) {
        list.push(cave);
      }
    }
  }
  return list;
}

export function getCaveCenterOffset(along: number, cave: CaveSpec): number {
  if (along <= 0) return 0;
  const t = Math.max(0, Math.min(1, along / cave.length));
  const wave = Math.sin(t * Math.PI * cave.bendFreq + cave.bendPhase) * Math.sin(t * Math.PI);
  const detail = (fbm2D(along * 0.045, cave.seedOffset * 0.01, cave.seedOffset + 13, 2) - 0.5) * 2.6 * Math.sin(t * Math.PI);
  return wave * cave.bendAmp + detail;
}

export function getCaveHalfWidthAt(along: number, cave: CaveSpec): number {
  const t = Math.max(0, Math.min(1, along / cave.length));
  const rockNoise = (fbm2D(along * 0.09, cave.seedOffset * 0.02, cave.seedOffset + 37, 2) - 0.5) * 2.2;

  let chamberBoost = 0;
  if (cave.tier === 'small') {
    chamberBoost = Math.sin(t * Math.PI) * 1.8;
  } else if (cave.tier === 'medium') {
    // Two organic caverns joined by a narrower passage
    chamberBoost = Math.pow(Math.sin(t * Math.PI), 0.8) * 2.8 + Math.sin(t * Math.PI * 2.2) * 1.4;
  } else {
    // Deep multi-vault cavern with wide final crystal chamber
    const midVault = Math.exp(-Math.pow((t - 0.45) / 0.16, 2)) * 4.4;
    const endVault = Math.exp(-Math.pow((t - 0.82) / 0.14, 2)) * 6.8;
    chamberBoost = midVault + endVault;
  }

  // Smooth taper at far dead-end
  const endTaper = t > 0.88 ? Math.max(0.35, 1 - (t - 0.88) / 0.14) : 1;
  return Math.max(2.4, (cave.baseWidth + chamberBoost + rockNoise) * endTaper);
}

function projectOntoCave(
  x: number,
  z: number,
  cave: CaveSpec
): { along: number; lateral: number; halfWidth: number; depthFactor: number } {
  const dx = x - cave.mouthX;
  const dz = z - cave.mouthZ;
  const along = dx * cave.dirX + dz * cave.dirZ;
  const perp = dx * cave.dirZ - dz * cave.dirX;
  const centerOff = getCaveCenterOffset(along, cave);
  const lateral = perp - centerOff;
  const halfWidth = getCaveHalfWidthAt(along, cave);
  const depthFactor = Math.max(0, Math.min(1, along / cave.length));
  return { along, lateral, halfWidth, depthFactor };
}

export function getCaveInfoAt(x: number, z: number, seed: number): CaveSample | null {
  const minCx = Math.floor((x - 130) / CAVE_CELL_SIZE);
  const maxCx = Math.floor((x + 130) / CAVE_CELL_SIZE);
  const minCz = Math.floor((z - 130) / CAVE_CELL_SIZE);
  const maxCz = Math.floor((z + 130) / CAVE_CELL_SIZE);

  for (let cx = minCx; cx <= maxCx; cx++) {
    for (let cz = minCz; cz <= maxCz; cz++) {
      const cave = getCaveInCell(cx, cz, seed);
      if (!cave) continue;
      const proj = projectOntoCave(x, z, cave);
      if (proj.along >= 0 && proj.along <= cave.length && Math.abs(proj.lateral) <= proj.halfWidth) {
        return {
          cave,
          ...proj,
        };
      }
    }
  }
  return null;
}

export function getCaveFloorHeight(x: number, z: number, seed = 104729, explicitCave?: CaveSpec): number {
  const cave = explicitCave ?? getCaveInfoAt(x, z, seed)?.cave;
  if (!cave) return getBaseTerrainHeight(x, z, seed);
  const proj = projectOntoCave(x, z, cave);
  const t = proj.depthFactor;
  const slope = cave.mouthY - cave.depthDrop * Math.pow(t, 0.92);
  const micro = (fbm2D(x * 0.16, z * 0.16, seed + cave.seedOffset + 71, 2) - 0.5) * 0.52;
  const sideRatio = Math.min(1, Math.abs(proj.lateral) / Math.max(1, proj.halfWidth));
  return slope + micro + sideRatio * sideRatio * 0.65;
}

export function getCaveCeilingHeight(x: number, z: number, seed = 104729, explicitCave?: CaveSpec): number {
  const cave = explicitCave ?? getCaveInfoAt(x, z, seed)?.cave;
  if (!cave) return getBaseTerrainHeight(x, z, seed) + 4;
  const proj = projectOntoCave(x, z, cave);
  const floor = getCaveFloorHeight(x, z, seed, cave);
  const sideRatio = Math.min(1, Math.abs(proj.lateral) / Math.max(1, proj.halfWidth));
  const rockArch = Math.sqrt(Math.max(0.08, 1 - sideRatio * sideRatio * 0.88));
  const rough = (fbm2D(x * 0.22, z * 0.22, seed + cave.seedOffset + 109, 2) - 0.5) * 1.15;
  const chamberLift =
    cave.tier === 'deep'
      ? Math.exp(-Math.pow((proj.depthFactor - 0.8) / 0.18, 2)) * 2.4
      : cave.tier === 'medium'
        ? Math.sin(proj.depthFactor * Math.PI) * 1.2
        : 0;
  return floor + (cave.heightSpan + chamberLift) * rockArch + rough;
}

export function isPointInCave(x: number, z: number, seed = 104729): boolean {
  return getCaveInfoAt(x, z, seed) !== null;
}

/**
 * Full surface terrain height including rocky hillside bluffs covering procedural caves.
 */
export function getSurfaceHeight(x: number, z: number, seed: number): number {
  let h = getBaseTerrainHeight(x, z, seed);

  const minCx = Math.floor((x - 135) / CAVE_CELL_SIZE);
  const maxCx = Math.floor((x + 135) / CAVE_CELL_SIZE);
  const minCz = Math.floor((z - 135) / CAVE_CELL_SIZE);
  const maxCz = Math.floor((z + 135) / CAVE_CELL_SIZE);

  for (let cx = minCx; cx <= maxCx; cx++) {
    for (let cz = minCz; cz <= maxCz; cz++) {
      const cave = getCaveInCell(cx, cz, seed);
      if (!cave) continue;
      const proj = projectOntoCave(x, z, cave);

      // Gentle dry clearing pad directly in front of the cave mouth
      if (proj.along >= -8 && proj.along <= 2.5 && Math.abs(proj.lateral) < cave.baseWidth + 5) {
        const dMouth = Math.hypot(proj.along + 2.5, proj.lateral);
        if (dMouth < 7.5) {
          const blend = smoothstep((7.5 - dMouth) / 7.5);
          h = h * (1 - blend * 0.7) + (cave.mouthY + 0.1) * (blend * 0.7);
        }
      }

      // Raise natural rocky hillside dome over the subterranean cavern behind its mouth
      if (proj.along > 1.2 && proj.along < cave.length + 14) {
        const latSpan = proj.halfWidth + 14;
        if (Math.abs(proj.lateral) < latSpan) {
          const alongCover =
            proj.along < 8
              ? smoothstep((proj.along - 1.2) / 6.8)
              : proj.along > cave.length - 4
                ? smoothstep((cave.length + 14 - proj.along) / 18)
                : 1;
          const latCover = smoothstep((latSpan - Math.abs(proj.lateral)) / 13);
          const coverMask = alongCover * latCover;
          if (coverMask > 0.01) {
            const ceilY = getCaveCeilingHeight(x, z, seed, cave);
            const ridgeBump =
              (fbm2D(x * 0.04, z * 0.04, seed + cave.seedOffset + 211, 2) - 0.3) * 5.2 + 3.2;
            const targetCover = ceilY + Math.max(1.8, ridgeBump);
            if (targetCover > h) {
              h = h + (targetCover - h) * coverMask;
            }
          }
        }
      }
    }
  }

  return h;
}

export function getClimateAt(x: number, z: number, seed: number): ClimateSample {
  const temperature = fbm2D(x * 0.0022 + 11, z * 0.0022 + 11, seed + 101, 2);
  const moisture = fbm2D(x * 0.0026 - 23, z * 0.0026 + 37, seed + 211, 2);
  let zone: ClimateSample['zone'] = 'temperate';
  if (temperature < 0.36) {
    zone = 'boreal';
  } else if (temperature > 0.62 && moisture < 0.48) {
    zone = 'arid';
  } else if (temperature < 0.48 && moisture < 0.45) {
    zone = 'highland';
  }
  return { temperature, moisture, zone };
}

/**
 * Continuous Minecraft-inspired biome assignment across infinite terrain.
 */
export function getBiomeAt(x: number, z: number, seed: number): BiomeId {
  if (isPointInCave(x, z, seed)) return 'alpine_cavern';

  const warp = (fbm2D(x * 0.012 + 5, z * 0.012 + 5, seed + 19, 2) - 0.5) * 28;
  const wx = x + warp;
  const wz = z - warp * 0.7;
  const climate = getClimateAt(wx, wz, seed);

  if (climate.temperature < 0.37) return 'pine_forest';
  if (climate.temperature > 0.61 && climate.moisture < 0.49) return 'highland_scrub';
  if (climate.moisture > 0.55) return 'autumn_grove';
  return 'meadow';
}

export function getWaterDepth(x: number, z: number, seed: number): number {
  if (isPointInCave(x, z, seed)) return 0;
  return Math.max(0, WATER_LEVEL - getSurfaceHeight(x, z, seed));
}

export function isWaterAt(x: number, z: number, seed: number): boolean {
  return getWaterDepth(x, z, seed) > 0.08;
}

export function getWalkableHeight(
  x: number,
  z: number,
  seed: number,
  currentlyInCave?: boolean
): number {
  const sample = getCaveInfoAt(x, z, seed);
  if (sample && currentlyInCave !== false) {
    return getCaveFloorHeight(x, z, seed, sample.cave);
  }
  return getSurfaceHeight(x, z, seed);
}

/**
 * Clamps player/entity movement smoothly inside any procedural cave walls,
 * while letting players walk freely into/out of cave mouths and anywhere outdoors.
 */
export function clampToWorldBounds(
  x: number,
  z: number,
  wasInCave: boolean,
  seed = 104729
): { x: number; z: number; inCave: boolean } {
  const minCx = Math.floor((x - 130) / CAVE_CELL_SIZE);
  const maxCx = Math.floor((x + 130) / CAVE_CELL_SIZE);
  const minCz = Math.floor((z - 130) / CAVE_CELL_SIZE);
  const maxCz = Math.floor((z + 130) / CAVE_CELL_SIZE);

  for (let cx = minCx; cx <= maxCx; cx++) {
    for (let cz = minCz; cz <= maxCz; cz++) {
      const cave = getCaveInCell(cx, cz, seed);
      if (!cave) continue;

      const proj = projectOntoCave(x, z, cave);
      const mouthMatch = proj.along >= 0 && proj.along <= 5.5 && Math.abs(proj.lateral) <= proj.halfWidth - 0.6;
      const insideSpan = proj.along >= -0.2 && proj.along <= cave.length + 3 && Math.abs(proj.lateral) <= proj.halfWidth + 5.5;

      if ((wasInCave && insideSpan) || (!wasInCave && mouthMatch)) {
        if (proj.along < 0) {
          // Exited back outdoors cleanly through the mouth
          return { x, z, inCave: false };
        }
        const clampedAlong = Math.max(0, Math.min(cave.length - 1.5, proj.along));
        const maxLat = Math.max(1.2, getCaveHalfWidthAt(clampedAlong, cave) - 0.85);
        const clampedLat = Math.max(-maxLat, Math.min(maxLat, proj.lateral));
        const perpTarget = getCaveCenterOffset(clampedAlong, cave) + clampedLat;
        const clampedX = cave.mouthX + cave.dirX * clampedAlong + cave.dirZ * perpTarget;
        const clampedZ = cave.mouthZ + cave.dirZ * clampedAlong - cave.dirX * perpTarget;
        return {
          x: clampedX,
          z: clampedZ,
          inCave: clampedAlong >= 0.4,
        };
      }
    }
  }

  return { x, z, inCave: false };
}

/**
 * Finds a random seed-determined dry flat land spawn anywhere in the world
 * (strictly never in caves, air, or water — Minecraft-style dry surface spawn).
 */
export function findRandomWorldSpawn(seed: number): { x: number; y: number; z: number } {
  const originAngle = hash2(17, 31, seed + 123) * Math.PI * 2;
  const originDist = 280 + hash2(43, 59, seed + 456) * 2600;
  const baseX = Math.round(Math.cos(originAngle) * originDist);
  const baseZ = Math.round(Math.sin(originAngle) * originDist);

  const isValidDrySpot = (x: number, z: number): { ok: boolean; h: number; relief: number } => {
    if (isPointInCave(x, z, seed)) return { ok: false, h: -99, relief: 99 };
    // Avoid spawning directly on top of a cave bluff/mouth
    const nearby = getNearbyCaves(x, z, seed, 24);
    for (const c of nearby) {
      const dx = x - c.mouthX;
      const dz = z - c.mouthZ;
      const along = dx * c.dirX + dz * c.dirZ;
      const lat = Math.abs(dx * c.dirZ - dz * c.dirX - getCaveCenterOffset(along, c));
      if (along >= -10 && along <= c.length + 12 && lat <= getCaveHalfWidthAt(along, c) + 12) {
        return { ok: false, h: -99, relief: 99 };
      }
    }

    const h = getSurfaceHeight(x, z, seed);
    if (h < WATER_LEVEL + 0.85 || h > 9.5) return { ok: false, h, relief: 99 };

    let minN = h;
    let maxN = h;
    const offsets: Array<[number, number]> = [
      [5, 0],
      [-5, 0],
      [0, 5],
      [0, -5],
      [11, 0],
      [-11, 0],
      [0, 11],
      [0, -11],
    ];
    for (const [ox, oz] of offsets) {
      if (isPointInCave(x + ox, z + oz, seed)) return { ok: false, h, relief: 99 };
      const nh = getSurfaceHeight(x + ox, z + oz, seed);
      if (nh < WATER_LEVEL + 0.45) return { ok: false, h, relief: 99 };
      if (nh < minN) minN = nh;
      if (nh > maxN) maxN = nh;
    }

    const relief = maxN - minN;
    return { ok: relief <= 1.85, h, relief };
  };

  let best: { x: number; y: number; z: number; score: number } | null = null;
  // Spiral search around seed-chosen world anchor, then wider ocean-hop steps if needed
  for (let ring = 0; ring <= 48; ring++) {
    const radius = ring * 28;
    const steps = ring === 0 ? 1 : Math.min(20, 6 + ring);
    for (let i = 0; i < steps; i++) {
      const ang = (i / steps) * Math.PI * 2 + ring * 0.37;
      const x = Math.round(baseX + Math.cos(ang) * radius);
      const z = Math.round(baseZ + Math.sin(ang) * radius);
      const res = isValidDrySpot(x, z);
      if (!res.ok) continue;
      const score = res.relief * 4 + ring * 0.15;
      if (!best || score < best.score) {
        best = { x, y: res.h, z, score };
      }
    }
    if (best && best.score < 2.2) break;
  }

  if (best) return { x: best.x, y: best.y, z: best.z };

  // Guaranteed wide fallback jump across continental coordinates
  for (let step = 0; step < 300; step++) {
    const x = Math.round(baseX + Math.cos(step * 2.399) * (step * 42));
    const z = Math.round(baseZ + Math.sin(step * 2.399) * (step * 42));
    const res = isValidDrySpot(x, z);
    if (res.ok) return { x, y: res.h, z };
    const h = getSurfaceHeight(x, z, seed);
    if (h >= WATER_LEVEL + 0.65 && !isPointInCave(x, z, seed)) {
      return { x, y: h, z };
    }
  }

  return { x: baseX, y: Math.max(WATER_LEVEL + 0.9, getSurfaceHeight(baseX, baseZ, seed)), z: baseZ };
}

export const DAY_FRACTION = 2 / 3; // 20 min day (0..0.667), 10 min night (0.667..1.0)

export function isNightTime(worldTime: number): boolean {
  return worldTime >= DAY_FRACTION;
}

export function formatWorldClock(worldTime: number): string {
  const hoursFloat =
    worldTime < DAY_FRACTION
      ? 6 + (worldTime / DAY_FRACTION) * 14
      : (20 + ((worldTime - DAY_FRACTION) / (1 - DAY_FRACTION)) * 10) % 24;
  const h = Math.floor(hoursFloat);
  const m = Math.floor((hoursFloat - h) * 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
