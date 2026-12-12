import * as THREE from 'three';
import {
  type CaveSpec,
  CHUNK_SIZE,
  fbm2D,
  getBiomeAt,
  getCaveCeilingHeight,
  getCaveCenterOffset,
  getCaveFloorHeight,
  getCaveHalfWidthAt,
  getChunkKey,
  getNearbyCaves,
  getRiverDepression,
  getSurfaceHeight,
  isPointInCave,
  WATER_LEVEL,
  worldToChunk,
} from '../../shared/worldMath.ts';
import type { Vec3, WeatherType } from '../../shared/types.ts';
import type { MaterialLibrary } from './textures.ts';

export type QualityPreset = 'very_low' | 'low' | 'medium' | 'high';

export interface WorldEnvironmentMeshes {
  group: THREE.Group;
  caveLights: THREE.PointLight[];
  skyDome: THREE.Mesh;
  stars: THREE.Points;
  updateAroundPlayer: (
    playerX: number,
    playerZ: number,
    renderDistance: number,
    lookYaw?: number
  ) => void;
  animateEnvironment: (
    elapsed: number,
    dt: number,
    isNight: boolean,
    duskFactor: number,
    inCave: boolean,
    weather: WeatherType,
    playerPos: Vec3
  ) => void;
  dispose: () => void;
}

interface BirdActor {
  pivot: THREE.Group;
  leftWing: THREE.Mesh;
  rightWing: THREE.Mesh;
  centerX: number;
  centerZ: number;
  radius: number;
  height: number;
  speed: number;
  phase: number;
}

interface TerrainChunkEntry {
  cx: number;
  cz: number;
  key: string;
  chunkGroup: THREE.Group;
  terrainGeo: THREE.BufferGeometry;
  waterGeo: THREE.BufferGeometry | null;
  waterMesh: THREE.Mesh | null;
  grassInst: THREE.InstancedMesh | null;
}

interface CaveRenderEntry {
  spec: CaveSpec;
  caveGroup: THREE.Group;
  tunnelGeo: THREE.BufferGeometry;
  backCapGeo: THREE.BufferGeometry;
  stalactiteInst: THREE.InstancedMesh | null;
  boulderInst: THREE.InstancedMesh | null;
}

function hashChunk(cx: number, cz: number, seed: number): number {
  let h = (seed ^ Math.imul(cx, 374761393) ^ Math.imul(cz, 668265263)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

export function buildWorldEnvironment(
  seed: number,
  mats: MaterialLibrary,
  quality: QualityPreset = 'medium',
  initialX = 0,
  initialZ = 0,
  initialRenderDistance = 128
): WorldEnvironmentMeshes {
  const group = new THREE.Group();
  const geometriesToDispose: THREE.BufferGeometry[] = [];
  const materialsToDispose: THREE.Material[] = [];

  // Shared terrain material & biome palette across all infinite chunks
  const terrainMat = new THREE.MeshStandardMaterial({
    map: mats.terrainAlbedo,
    bumpMap: quality === 'very_low' || quality === 'low' ? null : mats.terrainBump,
    bumpScale: 0.12,
    vertexColors: true,
    roughness: 0.9,
    metalness: 0.02,
    envMapIntensity: 0,
  });
  materialsToDispose.push(terrainMat);

  const grassBladeGeo = new THREE.ConeGeometry(0.14, 0.58, 3);
  grassBladeGeo.translate(0, 0.29, 0);
  geometriesToDispose.push(grassBladeGeo);

  const grassMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.85,
    metalness: 0.0,
    envMapIntensity: 0,
  });
  materialsToDispose.push(grassMat);

  const cMeadowGrass = new THREE.Color('#66884b');
  const cMeadowMoss = new THREE.Color('#4a6638');
  const cPineFloor = new THREE.Color('#3b5235');
  const cAutumnFloor = new THREE.Color('#8f7c3c');
  const cAutumnLeaves = new THREE.Color('#a66533');
  const cScrubSand = new THREE.Color('#9e7c52');
  const cScrubDry = new THREE.Color('#7c7648');
  const cRiverSand = new THREE.Color('#a89773');
  const cRiverSilt = new THREE.Color('#425658');
  const cRock = new THREE.Color('#5d6570');
  const cSnow = new THREE.Color('#b6c2cf');
  const tmpColor = new THREE.Color();
  const gTint = new THREE.Color();
  const dummy = new THREE.Object3D();

  const chunkRoot = new THREE.Group();
  group.add(chunkRoot);

  const activeChunks = new Map<string, TerrainChunkEntry>();
  const chunkSegs = quality === 'very_low' ? 8 : quality === 'low' ? 12 : quality === 'medium' ? 16 : 20;
  const grassPerChunk = quality === 'very_low' ? 0 : quality === 'low' ? 5 : quality === 'medium' ? 10 : 16;

  const createChunk = (cx: number, cz: number): TerrainChunkEntry => {
    const key = getChunkKey(cx, cz);
    const chunkGroup = new THREE.Group();
    const centerX = cx * CHUNK_SIZE + CHUNK_SIZE * 0.5;
    const centerZ = cz * CHUNK_SIZE + CHUNK_SIZE * 0.5;
    chunkGroup.position.set(centerX, 0, centerZ);
    chunkGroup.matrixAutoUpdate = false;
    chunkGroup.updateMatrix();

    const terrainGeo = new THREE.PlaneGeometry(CHUNK_SIZE, CHUNK_SIZE, chunkSegs, chunkSegs);
    terrainGeo.rotateX(-Math.PI / 2);

    const posAttr = terrainGeo.attributes.position as THREE.BufferAttribute;
    const normAttr = terrainGeo.attributes.normal as THREE.BufferAttribute;
    const colors = new Float32Array(posAttr.count * 3);

    const step = CHUNK_SIZE / chunkSegs;
    const gridW = chunkSegs + 3;
    const hGrid = new Float32Array(gridW * gridW);
    const startX = centerX - CHUNK_SIZE * 0.5 - step;
    const startZ = centerZ - CHUNK_SIZE * 0.5 - step;
    for (let gz = 0; gz < gridW; gz++) {
      const wz = startZ + gz * step;
      for (let gx = 0; gx < gridW; gx++) {
        hGrid[gz * gridW + gx] = getSurfaceHeight(startX + gx * step, wz, seed);
      }
    }

    const stride = chunkSegs + 1;
    for (let iz = 0; iz <= chunkSegs; iz++) {
      for (let ix = 0; ix <= chunkSegs; ix++) {
        const i = iz * stride + ix;
        const lx = posAttr.getX(i);
        const lz = posAttr.getZ(i);
        const x = centerX + lx;
        const z = centerZ + lz;
        const gx = ix + 1;
        const gz = iz + 1;
        const y = hGrid[gz * gridW + gx];
        posAttr.setY(i, y);

        const hxPlus = hGrid[gz * gridW + (gx + 1)];
        const hxMinus = hGrid[gz * gridW + (gx - 1)];
        const hzPlus = hGrid[(gz + 1) * gridW + gx];
        const hzMinus = hGrid[(gz - 1) * gridW + gx];
        const dX = (hxPlus - hxMinus) / (2 * step);
        const dZ = (hzPlus - hzMinus) / (2 * step);
        const invLen = 1 / Math.hypot(-dX, 1, -dZ);
        normAttr.setXYZ(i, -dX * invLen, invLen, -dZ * invLen);

        const slope = Math.hypot(dX, dZ);
        const moisture = fbm2D(x * 0.05 + 3, z * 0.05 + 3, seed + 17, 2);
        const biome = getBiomeAt(x, z, seed);

        if (biome === 'pine_forest') {
          tmpColor.copy(cPineFloor).lerp(cMeadowMoss, moisture * 0.55);
        } else if (biome === 'autumn_grove') {
          tmpColor.copy(cAutumnFloor).lerp(cAutumnLeaves, moisture * 0.72);
        } else if (biome === 'highland_scrub') {
          tmpColor.copy(cScrubSand).lerp(cScrubDry, moisture * 0.7);
        } else {
          tmpColor.copy(cMeadowGrass).lerp(cMeadowMoss, moisture * 0.65);
        }

        const riverDep = getRiverDepression(x, z, seed);
        if (riverDep > 0.06 || y < WATER_LEVEL + 0.36) {
          const shoreT =
            y < WATER_LEVEL + 0.36
              ? Math.min(1, (WATER_LEVEL + 0.36 - y) / 0.55)
              : Math.min(1, riverDep / 0.95) * 0.85;
          tmpColor.lerp(cRiverSand, shoreT * 0.9);
        }
        if (y < WATER_LEVEL - 0.35) {
          const siltT = Math.min(1, (WATER_LEVEL - 0.35 - y) / 1.1);
          tmpColor.lerp(cRiverSilt, siltT * 0.85);
        }

        if (slope > 0.42 || y > 8.0) {
          const rockT = Math.min(1, Math.max((slope - 0.38) * 1.8, (y - 8.0) / 6.5));
          tmpColor.lerp(cRock, rockT);
        }
        if (y > 19.5) {
          tmpColor.lerp(cSnow, Math.min(1, (y - 19.5) / 6));
        }

        colors[i * 3] = tmpColor.r;
        colors[i * 3 + 1] = tmpColor.g;
        colors[i * 3 + 2] = tmpColor.b;
      }
    }

    terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const chunkMesh = new THREE.Mesh(terrainGeo, terrainMat);
    chunkMesh.receiveShadow = quality !== 'very_low' && quality !== 'low';
    chunkMesh.matrixAutoUpdate = false;
    chunkMesh.updateMatrix();
    chunkGroup.add(chunkMesh);

    // Basin-fitted chunk water triangles (only emitted across cells below WATER_LEVEL)
    let waterGeo: THREE.BufferGeometry | null = null;
    let waterMesh: THREE.Mesh | null = null;
    const wPos: number[] = [];
    const wNorm: number[] = [];
    const wUv: number[] = [];
    const pushWaterTri = (ia: number, ib: number, ic: number) => {
      const ya = posAttr.getY(ia);
      const yb = posAttr.getY(ib);
      const yc = posAttr.getY(ic);
      if (ya >= WATER_LEVEL - 0.01 && yb >= WATER_LEVEL - 0.01 && yc >= WATER_LEVEL - 0.01) {
        return;
      }
      for (const idx of [ia, ib, ic]) {
        const lx = posAttr.getX(idx);
        const lz = posAttr.getZ(idx);
        wPos.push(lx, 0, lz);
        wNorm.push(0, 1, 0);
        wUv.push((centerX + lx) * 0.16, (centerZ + lz) * 0.16);
      }
    };
    for (let iz = 0; iz < chunkSegs; iz++) {
      for (let ix = 0; ix < chunkSegs; ix++) {
        const a = iz * stride + ix;
        const b = (iz + 1) * stride + ix;
        const c = (iz + 1) * stride + (ix + 1);
        const d = iz * stride + (ix + 1);
        pushWaterTri(a, b, d);
        pushWaterTri(b, c, d);
      }
    }
    if (wPos.length > 0) {
      waterGeo = new THREE.BufferGeometry();
      waterGeo.setAttribute('position', new THREE.Float32BufferAttribute(wPos, 3));
      waterGeo.setAttribute('normal', new THREE.Float32BufferAttribute(wNorm, 3));
      waterGeo.setAttribute('uv', new THREE.Float32BufferAttribute(wUv, 2));
      waterGeo.computeBoundingSphere();
      waterMesh = new THREE.Mesh(waterGeo, mats.waterMat);
      waterMesh.position.y = WATER_LEVEL;
      waterMesh.renderOrder = 2;
      chunkGroup.add(waterMesh);
    }

    // Per-chunk lightweight instanced grass tufts
    let grassInst: THREE.InstancedMesh | null = null;
    if (grassPerChunk > 0) {
      let s = hashChunk(cx, cz, seed);
      const nextRand = () => {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        return s / 4294967296;
      };

      grassInst = new THREE.InstancedMesh(grassBladeGeo, grassMat, grassPerChunk);
      let gIdx = 0;
      for (let i = 0; i < grassPerChunk; i++) {
        const lx = (nextRand() - 0.5) * (CHUNK_SIZE - 1.5);
        const lz = (nextRand() - 0.5) * (CHUNK_SIZE - 1.5);
        const wx = centerX + lx;
        const wz = centerZ + lz;
        if (isPointInCave(wx, wz, seed)) continue;

        const wy = getSurfaceHeight(wx, wz, seed);
        if (wy < WATER_LEVEL + 0.3 || wy > 14) continue;
        const sc = 0.72 + (i % 5) * 0.15;
        dummy.position.set(lx, wy - 0.04, lz);
        dummy.rotation.set(0.08, i * 0.7 + nextRand(), 0);
        dummy.scale.set(sc, sc * (0.85 + (i % 3) * 0.2), sc);
        dummy.updateMatrix();
        grassInst.setMatrixAt(gIdx, dummy.matrix);

        const biome = getBiomeAt(wx, wz, seed);
        if (biome === 'autumn_grove') gTint.setHex(i % 4 === 0 ? 0xd97706 : 0xa16207);
        else if (biome === 'highland_scrub') gTint.setHex(0x8c8749);
        else if (biome === 'pine_forest') gTint.setHex(0x3f6236);
        else gTint.setHex(i % 7 === 0 ? 0xeab308 : 0x5c8542);
        grassInst.setColorAt(gIdx, gTint);
        gIdx++;
      }

      if (gIdx > 0) {
        grassInst.count = gIdx;
        grassInst.instanceMatrix.needsUpdate = true;
        if (grassInst.instanceColor) grassInst.instanceColor.needsUpdate = true;
        grassInst.computeBoundingSphere();
        grassInst.matrixAutoUpdate = false;
        grassInst.updateMatrix();
        chunkGroup.add(grassInst);
      } else {
        grassInst.dispose();
        grassInst = null;
      }
    }

    chunkRoot.add(chunkGroup);
    return { cx, cz, key, chunkGroup, terrainGeo, waterGeo, waterMesh, grassInst };
  };

  const evictChunk = (entry: TerrainChunkEntry) => {
    chunkRoot.remove(entry.chunkGroup);
    entry.terrainGeo.dispose();
    entry.waterGeo?.dispose();
    entry.grassInst?.dispose();
    activeChunks.delete(entry.key);
  };

  // Pre-build immediate visible radius around spawn synchronously
  const initRadius = Math.max(2, Math.ceil(Math.min(initialRenderDistance, 112) / CHUNK_SIZE));
  const initCenter = worldToChunk(initialX, initialZ);
  for (let dcx = -initRadius; dcx <= initRadius; dcx++) {
    for (let dcz = -initRadius; dcz <= initRadius; dcz++) {
      const cx = initCenter.cx + dcx;
      const cz = initCenter.cz + dcz;
      const key = getChunkKey(cx, cz);
      if (!activeChunks.has(key)) {
        activeChunks.set(key, createChunk(cx, cz));
      }
    }
  }

  // 2. Dynamic Procedural Rocky Caves (small grottos, medium caverns & deep mineral chasms)
  const caveMat = new THREE.MeshStandardMaterial({
    map: mats.caveAlbedo,
    bumpMap: quality === 'very_low' || quality === 'low' ? null : mats.caveBump,
    bumpScale: 0.22,
    color: 0x5a6270,
    roughness: 0.95,
    metalness: 0.02,
    envMapIntensity: 0,
    side: THREE.DoubleSide,
  });
  materialsToDispose.push(caveMat);

  const stalactiteGeo = new THREE.ConeGeometry(0.42, 2.1, 5);
  stalactiteGeo.rotateX(Math.PI);
  geometriesToDispose.push(stalactiteGeo);

  const rockFormationGeo = new THREE.DodecahedronGeometry(1.35, 0);
  geometriesToDispose.push(rockFormationGeo);

  const caveRoot = new THREE.Group();
  group.add(caveRoot);
  const activeCaves = new Map<string, CaveRenderEntry>();

  // No bright built-in cave point lights — dark caves require a crafted Pitch Torch or Lantern Post
  const caveLights: THREE.PointLight[] = [];

  const createCaveEntry = (cave: CaveSpec): CaveRenderEntry => {
    const caveGroup = new THREE.Group();
    const alongSteps =
      cave.tier === 'small'
        ? quality === 'very_low'
          ? 14
          : 22
        : cave.tier === 'medium'
          ? quality === 'very_low'
            ? 24
            : 38
          : quality === 'very_low'
            ? 34
            : 56;
    const uSteps = quality === 'very_low' ? 10 : quality === 'low' ? 12 : 16;

    const cavePositions: number[] = [];
    const caveUvs: number[] = [];
    const caveIndices: number[] = [];

    for (let ia = 0; ia <= alongSteps; ia++) {
      const tA = ia / alongSteps;
      const along = -0.6 + tA * (cave.length + 0.6);
      const centerOff = getCaveCenterOffset(along, cave);
      const hw = getCaveHalfWidthAt(along, cave);

      const cx = cave.mouthX + cave.dirX * along + cave.dirZ * centerOff;
      const cz = cave.mouthZ + cave.dirZ * along - cave.dirX * centerOff;

      for (let iu = 0; iu <= uSteps; iu++) {
        const frac = iu / uSteps;
        let latOffset = 0;
        let px = cx;
        let py = 0;
        let pz = cz;

        if (frac <= 0.68) {
          // Jagged irregular cave roof & craggy walls (NOT an igloo dome)
          const aFrac = frac / 0.68;
          const theta = Math.PI * (1 - aFrac);
          const wallJagged =
            1 +
            (fbm2D(along * 0.25 + theta * 2.1, cave.seedOffset * 0.03, cave.seedOffset + 19, 2) - 0.5) * 0.34;
          latOffset = Math.cos(theta) * hw * wallJagged;
          px = cx + cave.dirZ * latOffset;
          pz = cz - cave.dirX * latOffset;

          const floorY = getCaveFloorHeight(px, pz, seed, cave);
          const ceilY = getCaveCeilingHeight(px, pz, seed, cave);
          const archLift = Math.pow(Math.sin(theta), 0.78);
          const cragBump =
            (fbm2D(px * 0.42, pz * 0.42, seed + cave.seedOffset + 311, 2) - 0.5) * 1.15;
          py = floorY + (ceilY - floorY) * archLift + cragBump * archLift;

          // Strictly clamp cave roof below surface terrain after mouth lip so nothing ever pokes into the sky
          if (along > 1.8) {
            const surfMax = getSurfaceHeight(px, pz, seed) - 0.26;
            if (py > surfMax) {
              py = surfMax;
            }
          }
        } else {
          // Uneven stone floor connecting base walls
          const fFrac = (frac - 0.68) / 0.32;
          latOffset = hw * (1 - 2 * fFrac);
          px = cx + cave.dirZ * latOffset;
          pz = cz - cave.dirX * latOffset;
          py = getCaveFloorHeight(px, pz, seed, cave);
        }

        cavePositions.push(px, py, pz);
        caveUvs.push(frac * 4, tA * (cave.length * 0.09));
      }
    }

    const rowStride = uSteps + 1;
    for (let ia = 0; ia < alongSteps; ia++) {
      for (let iu = 0; iu < uSteps; iu++) {
        const a = ia * rowStride + iu;
        const b = (ia + 1) * rowStride + iu;
        const c = (ia + 1) * rowStride + (iu + 1);
        const d = ia * rowStride + (iu + 1);
        caveIndices.push(a, b, d);
        caveIndices.push(b, c, d);
      }
    }

    const tunnelGeo = new THREE.BufferGeometry();
    tunnelGeo.setAttribute('position', new THREE.Float32BufferAttribute(cavePositions, 3));
    tunnelGeo.setAttribute('uv', new THREE.Float32BufferAttribute(caveUvs, 2));
    tunnelGeo.setIndex(caveIndices);
    tunnelGeo.computeVertexNormals();

    const tunnelMesh = new THREE.Mesh(tunnelGeo, caveMat);
    tunnelMesh.receiveShadow = quality !== 'very_low' && quality !== 'low';
    tunnelMesh.castShadow = false;
    tunnelMesh.matrixAutoUpdate = false;
    tunnelMesh.updateMatrix();
    caveGroup.add(tunnelMesh);

    // Back rock wall sealing the end of the cavern
    const endCenterOff = getCaveCenterOffset(cave.length, cave);
    const endHw = getCaveHalfWidthAt(cave.length, cave) + 1.4;
    const endX = cave.mouthX + cave.dirX * cave.length + cave.dirZ * endCenterOff;
    const endZ = cave.mouthZ + cave.dirZ * cave.length - cave.dirX * endCenterOff;
    const endFloor = getCaveFloorHeight(endX, endZ, seed, cave);
    const backCapGeo = new THREE.DodecahedronGeometry(endHw, 0);
    const backCap = new THREE.Mesh(backCapGeo, caveMat);
    backCap.scale.set(1.1, 0.72, 0.55);
    backCap.position.set(endX, endFloor + cave.heightSpan * 0.42, endZ);
    backCap.rotation.y = cave.yaw;
    backCap.matrixAutoUpdate = false;
    backCap.updateMatrix();
    caveGroup.add(backCap);

    // Rugged asymmetrical mouth boulders, interior rock formations, & stone pillars
    let rSeed = hashChunk(cave.cellX, cave.cellZ, seed + 555);
    const nextR = () => {
      rSeed = (Math.imul(rSeed, 1664525) + 1013904223) >>> 0;
      return rSeed / 4294967296;
    };

    const mouthBoulders = 9;
    const innerFormations = cave.tier === 'small' ? 5 : cave.tier === 'medium' ? 10 : 16;
    const totalBoulders = mouthBoulders + innerFormations;
    const boulderInst = new THREE.InstancedMesh(rockFormationGeo, mats.graniteMat, totalBoulders);

    // Frame mouth with irregular jagged granite crags (avoid uniform rainbow arch)
    for (let i = 0; i < mouthBoulders; i++) {
      const side = i < 4 ? -1 : i < 8 ? 1 : 0;
      const fracH = (i % 4) / 3.2;
      const lat =
        side === 0
          ? (nextR() - 0.5) * cave.baseWidth * 0.7
          : side * (cave.baseWidth * (0.95 - fracH * 0.32) + (nextR() - 0.5) * 0.9);
      const along = -0.3 + (nextR() - 0.5) * 1.4;
      const wx = cave.mouthX + cave.dirX * along + cave.dirZ * lat;
      const wz = cave.mouthZ + cave.dirZ * along - cave.dirX * lat;
      const floor = getCaveFloorHeight(wx, wz, seed, cave);
      const lift = side === 0 ? cave.heightSpan * 0.86 : fracH * cave.heightSpan * 0.78;
      const sc = 0.75 + nextR() * 0.7;
      dummy.position.set(wx, floor + lift, wz);
      dummy.rotation.set(nextR() * 3, nextR() * 3, nextR() * 3);
      dummy.scale.set(sc * (0.9 + nextR() * 0.4), sc * (0.75 + nextR() * 0.5), sc);
      dummy.updateMatrix();
      boulderInst.setMatrixAt(i, dummy.matrix);
    }

    // Scattered natural granite ledges, slabs, & stone outcrops inside the cavern walls
    for (let i = 0; i < innerFormations; i++) {
      const along = 3 + nextR() * (cave.length - 5);
      const hw = getCaveHalfWidthAt(along, cave);
      const centerOff = getCaveCenterOffset(along, cave);
      const side = nextR() > 0.5 ? 1 : -1;
      const lat = side * (0.62 + nextR() * 0.36) * hw;
      const wx = cave.mouthX + cave.dirX * along + cave.dirZ * (centerOff + lat);
      const wz = cave.mouthZ + cave.dirZ * along - cave.dirX * (centerOff + lat);
      const wy = getCaveFloorHeight(wx, wz, seed, cave);
      const sc = 0.55 + nextR() * 0.85;
      dummy.position.set(wx, wy + sc * 0.35, wz);
      dummy.rotation.set(nextR() * 2, nextR() * 6, nextR() * 2);
      dummy.scale.set(sc * 1.15, sc * (0.8 + nextR() * 0.9), sc);
      dummy.updateMatrix();
      boulderInst.setMatrixAt(mouthBoulders + i, dummy.matrix);
    }
    boulderInst.instanceMatrix.needsUpdate = true;
    boulderInst.computeBoundingSphere();
    boulderInst.matrixAutoUpdate = false;
    boulderInst.updateMatrix();
    caveGroup.add(boulderInst);

    // Ceiling stalactites scaled by cave size
    let stalactiteInst: THREE.InstancedMesh | null = null;
    const stalCount =
      quality === 'very_low'
        ? 4
        : cave.tier === 'small'
          ? 8
          : cave.tier === 'medium'
            ? 18
            : 28;
    if (stalCount > 0) {
      stalactiteInst = new THREE.InstancedMesh(stalactiteGeo, mats.graniteMat, stalCount);
      let sIdx = 0;
      for (let i = 0; i < stalCount; i++) {
        const along = 4 + ((i + 0.3 + nextR() * 0.4) / stalCount) * Math.max(4, cave.length - 6);
        const hw = Math.max(0.8, getCaveHalfWidthAt(along, cave) - 1.1);
        const centerOff = getCaveCenterOffset(along, cave);
        const lat = (nextR() - 0.5) * 1.5 * hw;
        const wx = cave.mouthX + cave.dirX * along + cave.dirZ * (centerOff + lat);
        const wz = cave.mouthZ + cave.dirZ * along - cave.dirX * (centerOff + lat);
        const rawCeil = getCaveCeilingHeight(wx, wz, seed, cave);
        const surfMax = getSurfaceHeight(wx, wz, seed) - 0.35;
        const ceilY = Math.min(rawCeil, surfMax);
        const floorY = getCaveFloorHeight(wx, wz, seed, cave);
        if (ceilY - floorY < 2.2) continue;
        dummy.position.set(wx, ceilY - 0.55, wz);
        dummy.scale.set(0.5 + nextR() * 0.45, 0.55 + nextR() * 0.75, 0.5 + nextR() * 0.45);
        dummy.rotation.set(0, nextR() * Math.PI * 2, 0);
        dummy.updateMatrix();
        stalactiteInst.setMatrixAt(sIdx++, dummy.matrix);
      }
      if (sIdx > 0) {
        stalactiteInst.count = sIdx;
        stalactiteInst.instanceMatrix.needsUpdate = true;
        stalactiteInst.computeBoundingSphere();
        stalactiteInst.matrixAutoUpdate = false;
        stalactiteInst.updateMatrix();
        caveGroup.add(stalactiteInst);
      } else {
        stalactiteInst.dispose();
        stalactiteInst = null;
      }
    }

    caveRoot.add(caveGroup);
    return {
      spec: cave,
      caveGroup,
      tunnelGeo,
      backCapGeo,
      stalactiteInst,
      boulderInst,
    };
  };

  const evictCave = (entry: CaveRenderEntry) => {
    caveRoot.remove(entry.caveGroup);
    entry.tunnelGeo.dispose();
    entry.backCapGeo.dispose();
    entry.stalactiteInst?.dispose();
    entry.boulderInst?.dispose();
    activeCaves.delete(entry.spec.id);
  };

  for (const cave of getNearbyCaves(initialX, initialZ, seed, Math.min(initialRenderDistance, 112))) {
    if (!activeCaves.has(cave.id)) {
      activeCaves.set(cave.id, createCaveEntry(cave));
    }
  }

  // 3. Soaring Daytime Birds & Ambient Fireflies anchored around initial player/spawn zone
  const birdGroup = new THREE.Group();
  const birds: BirdActor[] = [];
  const birdCount = quality === 'very_low' ? 0 : quality === 'low' ? 2 : 4;
  const wingGeo = new THREE.BoxGeometry(0.45, 0.03, 0.16);
  wingGeo.translate(0.22, 0, 0);
  const wingMat = new THREE.MeshBasicMaterial({ color: 0x1e293b });
  geometriesToDispose.push(wingGeo);
  materialsToDispose.push(wingMat);

  for (let i = 0; i < birdCount; i++) {
    const pivot = new THREE.Group();
    const leftWing = new THREE.Mesh(wingGeo, wingMat);
    const rightWing = new THREE.Mesh(wingGeo, wingMat);
    rightWing.scale.x = -1;
    pivot.add(leftWing, rightWing);
    birdGroup.add(pivot);
    birds.push({
      pivot,
      leftWing,
      rightWing,
      centerX: initialX + (i % 2 === 0 ? 18 : -16) + (i - 2) * 5,
      centerZ: initialZ + 8 + (i % 3) * 14,
      radius: 14 + i * 4.5,
      height: Math.max(14, getSurfaceHeight(initialX, initialZ, seed) + 14 + (i % 3) * 4),
      speed: 0.24 + (i % 3) * 0.07,
      phase: i * 1.4,
    });
  }
  group.add(birdGroup);

  const fireflyCount = quality === 'very_low' ? 0 : quality === 'low' ? 16 : 36;
  const ffBase = new Float32Array(fireflyCount * 3);
  const ffPos = new Float32Array(fireflyCount * 3);
  for (let i = 0; i < fireflyCount; i++) {
    const fx = initialX + (Math.random() - 0.5) * 110;
    const fz = initialZ + (Math.random() - 0.5) * 110;
    const fy = getSurfaceHeight(fx, fz, seed) + 0.9 + Math.random() * 2.1;
    ffBase[i * 3] = fx;
    ffBase[i * 3 + 1] = fy;
    ffBase[i * 3 + 2] = fz;
    ffPos[i * 3] = fx;
    ffPos[i * 3 + 1] = fy;
    ffPos[i * 3 + 2] = fz;
  }
  const ffGeo = new THREE.BufferGeometry();
  const ffAttr = new THREE.BufferAttribute(ffPos, 3);
  ffGeo.setAttribute('position', ffAttr);
  const ffMat = new THREE.PointsMaterial({
    color: 0xfde047,
    size: 0.28,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  geometriesToDispose.push(ffGeo);
  materialsToDispose.push(ffMat);
  const fireflies = new THREE.Points(ffGeo, ffMat);
  group.add(fireflies);

  // 4. Player-centered Sky Dome & Night Starfield
  const skyGeo = new THREE.SphereGeometry(180, 18, 12);
  const skyMat = new THREE.MeshBasicMaterial({
    color: 0x7cb0d8,
    side: THREE.BackSide,
    fog: false,
    depthWrite: false,
  });
  geometriesToDispose.push(skyGeo);
  materialsToDispose.push(skyMat);
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  skyDome.renderOrder = -10;
  skyDome.frustumCulled = false;
  group.add(skyDome);

  const starCount = quality === 'very_low' ? 90 : quality === 'low' ? 180 : 360;
  const starPos = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.random() * Math.PI * 0.45;
    const r = 165;
    starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    starPos[i * 3 + 1] = r * Math.cos(phi) + 8;
    starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  const starMat = new THREE.PointsMaterial({
    color: 0xe2e8f0,
    size: 1.05,
    transparent: true,
    opacity: 0,
    fog: false,
    depthWrite: false,
  });
  geometriesToDispose.push(starGeo);
  materialsToDispose.push(starMat);
  const stars = new THREE.Points(starGeo, starMat);
  stars.renderOrder = -9;
  stars.frustumCulled = false;
  group.add(stars);

  // 5. Pooled Weather Particle Field (Rain, Storm, Snow)
  const weatherCount = quality === 'very_low' ? 70 : quality === 'low' ? 140 : 280;
  const weatherPos = new Float32Array(weatherCount * 3);
  for (let i = 0; i < weatherCount; i++) {
    weatherPos[i * 3] = (Math.random() - 0.5) * 44;
    weatherPos[i * 3 + 1] = Math.random() * 20;
    weatherPos[i * 3 + 2] = (Math.random() - 0.5) * 44;
  }
  const weatherGeo = new THREE.BufferGeometry();
  const weatherAttr = new THREE.BufferAttribute(weatherPos, 3);
  weatherGeo.setAttribute('position', weatherAttr);
  const weatherMat = new THREE.PointsMaterial({
    color: 0xbae6fd,
    size: 0.22,
    transparent: true,
    opacity: 0.65,
    depthWrite: false,
  });
  geometriesToDispose.push(weatherGeo);
  materialsToDispose.push(weatherMat);
  const weatherPoints = new THREE.Points(weatherGeo, weatherMat);
  weatherPoints.visible = false;
  weatherPoints.frustumCulled = false;
  group.add(weatherPoints);

  let lastUpdateChunkKey = '';
  let lastRenderDistUsed = -1;

  const updateAroundPlayer = (
    playerX: number,
    playerZ: number,
    renderDistance: number,
    lookYaw?: number
  ) => {
    skyDome.position.set(playerX, 0, playerZ);
    stars.position.set(playerX, 0, playerZ);

    const { cx: pcx, cz: pcz } = worldToChunk(playerX, playerZ);
    const chunkRadius = Math.max(2, Math.ceil(renderDistance / CHUNK_SIZE));
    const evictSpan = chunkRadius + 1;
    const curKey = getChunkKey(pcx, pcz);

    const hasLook = typeof lookYaw === 'number' && Number.isFinite(lookYaw);
    const fwdX = hasLook ? -Math.sin(lookYaw!) : 0;
    const fwdZ = hasLook ? -Math.cos(lookYaw!) : -1;
    const immediateRadiusSq = 34 * 34;

    for (const entry of activeChunks.values()) {
      if (!hasLook) {
        entry.chunkGroup.visible = true;
        continue;
      }
      const dx = entry.cx * CHUNK_SIZE + CHUNK_SIZE * 0.5 - playerX;
      const dz = entry.cz * CHUNK_SIZE + CHUNK_SIZE * 0.5 - playerZ;
      const distSq = dx * dx + dz * dz;
      if (distSq <= immediateRadiusSq) {
        entry.chunkGroup.visible = true;
      } else {
        const dot = (dx * fwdX + dz * fwdZ) / Math.sqrt(distSq);
        entry.chunkGroup.visible = dot >= 0.05;
      }
    }

    if (curKey !== lastUpdateChunkKey || renderDistance !== lastRenderDistUsed) {
      lastUpdateChunkKey = curKey;
      lastRenderDistUsed = renderDistance;
      for (const entry of Array.from(activeChunks.values())) {
        if (Math.abs(entry.cx - pcx) > evictSpan || Math.abs(entry.cz - pcz) > evictSpan) {
          evictChunk(entry);
        }
      }

      // Stream & evict nearby procedural caves cleanly
      const caveEvictDist = renderDistance + 95;
      for (const entry of Array.from(activeCaves.values())) {
        const midX = entry.spec.mouthX + entry.spec.dirX * entry.spec.length * 0.5;
        const midZ = entry.spec.mouthZ + entry.spec.dirZ * entry.spec.length * 0.5;
        if (Math.hypot(midX - playerX, midZ - playerZ) > caveEvictDist + entry.spec.length * 0.5) {
          evictCave(entry);
        }
      }
      const nearbyCaves = getNearbyCaves(playerX, playerZ, seed, renderDistance + 25);
      for (const cave of nearbyCaves) {
        if (!activeCaves.has(cave.id)) {
          activeCaves.set(cave.id, createCaveEntry(cave));
        }
      }
    }

    const missing: Array<{ cx: number; cz: number; distSq: number }> = [];
    const maxChunkDistSq = (chunkRadius + 0.6) * (chunkRadius + 0.6);
    for (let dcx = -chunkRadius; dcx <= chunkRadius; dcx++) {
      for (let dcz = -chunkRadius; dcz <= chunkRadius; dcz++) {
        const dSq = dcx * dcx + dcz * dcz;
        if (dSq > maxChunkDistSq) continue;
        const cx = pcx + dcx;
        const cz = pcz + dcz;
        if (hasLook) {
          const dx = cx * CHUNK_SIZE + CHUNK_SIZE * 0.5 - playerX;
          const dz = cz * CHUNK_SIZE + CHUNK_SIZE * 0.5 - playerZ;
          const wDistSq = dx * dx + dz * dz;
          if (wDistSq > immediateRadiusSq) {
            const dot = (dx * fwdX + dz * fwdZ) / Math.sqrt(wDistSq);
            if (dot < -0.08) continue;
          }
        }
        const key = getChunkKey(cx, cz);
        if (!activeChunks.has(key)) {
          missing.push({ cx, cz, distSq: dSq });
        }
      }
    }

    if (missing.length > 0) {
      missing.sort((a, b) => a.distSq - b.distSq);
      const immediate = !activeChunks.has(curKey) ? 3 : 1;
      const budget = Math.min(immediate, missing.length);
      for (let i = 0; i < budget; i++) {
        const m = missing[i];
        activeChunks.set(getChunkKey(m.cx, m.cz), createChunk(m.cx, m.cz));
      }
    }
  };

  const animateEnvironment = (
    elapsed: number,
    dt: number,
    isNight: boolean,
    duskFactor: number,
    inCave: boolean,
    weather: WeatherType,
    playerPos: Vec3
  ) => {
    mats.waterTex.offset.set(elapsed * 0.028, elapsed * 0.016);
    const waveY = WATER_LEVEL + Math.sin(elapsed * 1.4) * 0.022;
    for (const entry of activeChunks.values()) {
      if (entry.waterMesh && entry.chunkGroup.visible) {
        entry.waterMesh.position.y = waveY;
      }
    }

    const showBirds = !isNight && !inCave && weather !== 'storm';
    birdGroup.visible = showBirds;
    if (showBirds) {
      for (const b of birds) {
        const ang = elapsed * b.speed + b.phase;
        b.pivot.position.set(
          b.centerX + Math.cos(ang) * b.radius,
          b.height + Math.sin(elapsed * 0.9 + b.phase) * 0.8,
          b.centerZ + Math.sin(ang) * b.radius
        );
        b.pivot.rotation.y = -ang;
        const flap = Math.sin(elapsed * 5.2 + b.phase) * 0.42;
        b.leftWing.rotation.z = flap;
        b.rightWing.rotation.z = -flap;
      }
    }

    const ffOpacity =
      !inCave && weather !== 'storm' && (isNight || duskFactor > 0.25) ? (isNight ? 0.85 : duskFactor * 0.75) : 0;
    fireflies.visible = ffOpacity > 0.02;
    if (fireflies.visible) {
      ffMat.opacity = ffOpacity;
      for (let i = 0; i < fireflyCount; i++) {
        ffPos[i * 3] = ffBase[i * 3] + Math.sin(elapsed * 0.8 + i) * 0.9;
        ffPos[i * 3 + 1] = ffBase[i * 3 + 1] + Math.sin(elapsed * 1.3 + i * 1.7) * 0.45;
        ffPos[i * 3 + 2] = ffBase[i * 3 + 2] + Math.cos(elapsed * 0.7 + i * 0.9) * 0.9;
      }
      ffAttr.needsUpdate = true;
    }

    const precip = !inCave && (weather === 'rain' || weather === 'storm' || weather === 'snow');
    weatherPoints.visible = precip;
    if (precip) {
      weatherPoints.position.set(playerPos.x, Math.max(0, playerPos.y - 2), playerPos.z);
      if (weather === 'snow') {
        weatherMat.color.setHex(0xf1f5f9);
        weatherMat.size = 0.28;
        weatherMat.opacity = 0.82;
      } else if (weather === 'storm') {
        weatherMat.color.setHex(0x93c5fd);
        weatherMat.size = 0.24;
        weatherMat.opacity = 0.75;
      } else {
        weatherMat.color.setHex(0xbae6fd);
        weatherMat.size = 0.2;
        weatherMat.opacity = 0.6;
      }
      const fallSpd = weather === 'snow' ? 3.2 : weather === 'storm' ? 21 : 15;
      const windX = weather === 'storm' ? 4.8 : weather === 'snow' ? 1.4 : 1.6;
      for (let i = 0; i < weatherCount; i++) {
        const idx = i * 3;
        weatherPos[idx] += (weather === 'snow' ? Math.sin(elapsed * 1.5 + i) * 0.9 : windX) * dt;
        weatherPos[idx + 1] -= fallSpd * dt;
        if (weatherPos[idx + 1] < 0) {
          weatherPos[idx + 1] = 20;
          weatherPos[idx] = (Math.random() - 0.5) * 44;
          weatherPos[idx + 2] = (Math.random() - 0.5) * 44;
        }
        if (weatherPos[idx] > 22) weatherPos[idx] -= 44;
        if (weatherPos[idx] < -22) weatherPos[idx] += 44;
      }
      weatherAttr.needsUpdate = true;
    }
  };

  return {
    group,
    caveLights,
    skyDome,
    stars,
    updateAroundPlayer,
    animateEnvironment,
    dispose: () => {
      for (const entry of Array.from(activeChunks.values())) {
        evictChunk(entry);
      }
      for (const caveEntry of Array.from(activeCaves.values())) {
        evictCave(caveEntry);
      }
      geometriesToDispose.forEach((g) => g.dispose());
      materialsToDispose.forEach((m) => m.dispose());
    },
  };
}
