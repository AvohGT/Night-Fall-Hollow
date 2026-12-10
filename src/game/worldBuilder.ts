import * as THREE from 'three';
import {
  CAVE_END_Z,
  CAVE_MOUTH_Z,
  CHUNK_SIZE,
  fbm2D,
  getBiomeAt,
  getCaveCeilingHeight,
  getCaveCenterX,
  getCaveFloorHeight,
  getCaveHalfWidth,
  getChunkKey,
  getRiverDepression,
  getSurfaceHeight,
  VILLAGE_SITES,
  worldToChunk,
} from '../../shared/worldMath.ts';
import type { MaterialLibrary } from './textures.ts';

export type QualityPreset = 'low' | 'medium' | 'high';

export interface WorldEnvironmentMeshes {
  group: THREE.Group;
  caveLights: THREE.PointLight[];
  skyDome: THREE.Mesh;
  stars: THREE.Points;
  updateAroundPlayer: (playerX: number, playerZ: number, renderDistance: number) => void;
  animateEnvironment: (elapsed: number, isNight: boolean, duskFactor: number, inCave: boolean) => void;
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
  grassInst: THREE.InstancedMesh | null;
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
    bumpMap: quality === 'low' ? null : mats.terrainBump,
    bumpScale: 0.12,
    vertexColors: true,
    roughness: 0.9,
    metalness: 0.02,
  });
  materialsToDispose.push(terrainMat);

  const grassBladeGeo = new THREE.ConeGeometry(0.14, 0.58, 3);
  grassBladeGeo.translate(0, 0.29, 0);
  geometriesToDispose.push(grassBladeGeo);

  const grassMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.85,
    metalness: 0.0,
  });
  materialsToDispose.push(grassMat);

  const cMeadowGrass = new THREE.Color('#66884b');
  const cMeadowMoss = new THREE.Color('#4a6638');
  const cPineFloor = new THREE.Color('#3b5235');
  const cAutumnFloor = new THREE.Color('#8f7c3c');
  const cAutumnLeaves = new THREE.Color('#a66533');
  const cScrubSand = new THREE.Color('#9e7c52');
  const cScrubDry = new THREE.Color('#7c7648');
  const cDirt = new THREE.Color('#6b5844');
  const cRiverSand = new THREE.Color('#9e8d6c');
  const cRock = new THREE.Color('#5d6570');
  const cSnow = new THREE.Color('#b6c2cf');
  const tmpColor = new THREE.Color();
  const gTint = new THREE.Color();
  const dummy = new THREE.Object3D();

  const chunkRoot = new THREE.Group();
  group.add(chunkRoot);

  const activeChunks = new Map<string, TerrainChunkEntry>();
  const chunkSegs = quality === 'low' ? 12 : quality === 'medium' ? 16 : 20;
  const grassPerChunk = quality === 'low' ? 8 : quality === 'medium' ? 15 : 24;

  const createChunk = (cx: number, cz: number): TerrainChunkEntry => {
    const key = getChunkKey(cx, cz);
    const chunkGroup = new THREE.Group();
    const centerX = cx * CHUNK_SIZE + CHUNK_SIZE * 0.5;
    const centerZ = cz * CHUNK_SIZE + CHUNK_SIZE * 0.5;
    chunkGroup.position.set(centerX, 0, centerZ);

    const terrainGeo = new THREE.PlaneGeometry(CHUNK_SIZE, CHUNK_SIZE, chunkSegs, chunkSegs);
    terrainGeo.rotateX(-Math.PI / 2);

    const posAttr = terrainGeo.attributes.position as THREE.BufferAttribute;
    const normAttr = terrainGeo.attributes.normal as THREE.BufferAttribute;
    const colors = new Float32Array(posAttr.count * 3);

    for (let i = 0; i < posAttr.count; i++) {
      const lx = posAttr.getX(i);
      const lz = posAttr.getZ(i);
      const x = centerX + lx;
      const z = centerZ + lz;
      const y = getSurfaceHeight(x, z, seed);
      posAttr.setY(i, y);

      // Analytical central-difference normals ensure zero lighting seams across chunk borders
      const hxPlus = getSurfaceHeight(x + 1.2, z, seed);
      const hxMinus = getSurfaceHeight(x - 1.2, z, seed);
      const hzPlus = getSurfaceHeight(x, z + 1.2, seed);
      const hzMinus = getSurfaceHeight(x, z - 1.2, seed);
      const dX = (hxPlus - hxMinus) / 2.4;
      const dZ = (hzPlus - hzMinus) / 2.4;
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

      const pathDist = Math.abs(x) + (z < -4 && z > -24 ? 0 : Math.abs(z + 12) * 0.35);
      if (z <= 4 && z >= -25 && Math.abs(x) < 4.5) {
        const pathT = Math.max(0, 1 - pathDist / 5.2);
        tmpColor.lerp(cDirt, pathT * 0.65);
      }

      for (const v of VILLAGE_SITES) {
        const vd = Math.hypot(x - v.x, z - v.z);
        if (vd < 11) {
          tmpColor.lerp(cDirt, Math.max(0, (11 - vd) / 11) * 0.62);
        }
      }

      const riverDep = getRiverDepression(x, z);
      if (riverDep > 0.06) {
        tmpColor.lerp(cRiverSand, Math.min(1, riverDep / 0.95) * 0.85);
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

    terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const chunkMesh = new THREE.Mesh(terrainGeo, terrainMat);
    chunkMesh.receiveShadow = true;
    chunkGroup.add(chunkMesh);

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
        if (wz < -18 && wz > -96 && Math.abs(wx) < 58) continue;
        if (getRiverDepression(wx, wz) > 0.25) continue;

        const wy = getSurfaceHeight(wx, wz, seed);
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
        chunkGroup.add(grassInst);
      } else {
        grassInst.dispose();
        grassInst = null;
      }
    }

    chunkRoot.add(chunkGroup);
    return { cx, cz, key, chunkGroup, terrainGeo, grassInst };
  };

  const evictChunk = (entry: TerrainChunkEntry) => {
    chunkRoot.remove(entry.chunkGroup);
    entry.terrainGeo.dispose();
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

  // Eastern Creek Water Surface
  const waterGeo = new THREE.PlaneGeometry(24, 54, 1, 1);
  waterGeo.rotateX(-Math.PI / 2);
  geometriesToDispose.push(waterGeo);
  const waterMesh = new THREE.Mesh(waterGeo, mats.waterMat);
  waterMesh.position.set(24, -0.22, 30);
  waterMesh.receiveShadow = true;
  group.add(waterMesh);

  // 2. Sculpted 3D Subterranean Cave Tunnel & Grand Mineral Cavern
  const caveMat = new THREE.MeshStandardMaterial({
    map: mats.caveAlbedo,
    bumpMap: quality === 'low' ? null : mats.caveBump,
    bumpScale: 0.16,
    color: 0x5c6675,
    roughness: 0.88,
    metalness: 0.08,
    side: THREE.DoubleSide,
  });
  materialsToDispose.push(caveMat);

  const zSteps = quality === 'low' ? 36 : 52;
  const uSteps = quality === 'low' ? 14 : 20;
  const cavePositions: number[] = [];
  const caveUvs: number[] = [];
  const caveIndices: number[] = [];

  for (let iz = 0; iz <= zSteps; iz++) {
    const tZ = iz / zSteps;
    const z = CAVE_MOUTH_Z + 1.5 - tZ * (CAVE_MOUTH_Z + 1.5 - CAVE_END_Z);
    const cx = getCaveCenterX(z);
    const hw = getCaveHalfWidth(z);

    for (let iu = 0; iu <= uSteps; iu++) {
      const frac = iu / uSteps;
      let px = cx;
      let py = 0;

      if (frac <= 0.65) {
        const aFrac = frac / 0.65;
        const theta = Math.PI * (1 - aFrac);
        const rx = Math.cos(theta) * hw;
        px = cx + rx;
        const floorY = getCaveFloorHeight(px, z);
        const ceilY = getCaveCeilingHeight(px, z);
        const archLift = Math.sin(theta);
        const rockRough = (fbm2D(px * 0.45, z * 0.45, 901, 2) - 0.5) * 0.65;
        py = floorY + (ceilY - floorY) * archLift + rockRough * archLift;
      } else {
        const fFrac = (frac - 0.65) / 0.35;
        px = cx + hw * (1 - 2 * fFrac);
        py = getCaveFloorHeight(px, z);
      }

      cavePositions.push(px, py, z);
      caveUvs.push(frac * 4, tZ * 6);
    }
  }

  const rowStride = uSteps + 1;
  for (let iz = 0; iz < zSteps; iz++) {
    for (let iu = 0; iu < uSteps; iu++) {
      const a = iz * rowStride + iu;
      const b = (iz + 1) * rowStride + iu;
      const c = (iz + 1) * rowStride + (iu + 1);
      const d = iz * rowStride + (iu + 1);
      caveIndices.push(a, b, d);
      caveIndices.push(b, c, d);
    }
  }

  const caveGeo = new THREE.BufferGeometry();
  caveGeo.setAttribute('position', new THREE.Float32BufferAttribute(cavePositions, 3));
  caveGeo.setAttribute('uv', new THREE.Float32BufferAttribute(caveUvs, 2));
  caveGeo.setIndex(caveIndices);
  caveGeo.computeVertexNormals();
  geometriesToDispose.push(caveGeo);

  const caveMesh = new THREE.Mesh(caveGeo, caveMat);
  caveMesh.receiveShadow = true;
  caveMesh.castShadow = true;
  group.add(caveMesh);

  const endCx = getCaveCenterX(CAVE_END_Z);
  const endHw = getCaveHalfWidth(CAVE_END_Z);
  const backCapGeo = new THREE.CircleGeometry(endHw + 1.5, 14);
  const backCap = new THREE.Mesh(backCapGeo, caveMat);
  backCap.position.set(endCx, getCaveFloorHeight(endCx, CAVE_END_Z) + 3.2, CAVE_END_Z);
  geometriesToDispose.push(backCapGeo);
  group.add(backCap);

  // 3. Stone Archway framing Cave Mouth + Stalactites
  const archGroup = new THREE.Group();
  const mouthFloor = getSurfaceHeight(0, CAVE_MOUTH_Z, seed);
  const archBoulderGeo = new THREE.DodecahedronGeometry(1.75, 0);
  geometriesToDispose.push(archBoulderGeo);

  for (let i = 0; i < 10; i++) {
    const t = i / 9;
    const angle = Math.PI * t;
    const bMesh = new THREE.Mesh(archBoulderGeo, mats.graniteMat);
    const sc = 0.9 + (i % 3) * 0.25;
    bMesh.scale.set(sc * 1.1, sc, sc * 0.95);
    bMesh.position.set(
      Math.cos(angle) * 6.4,
      mouthFloor + Math.sin(angle) * 5.3 + 0.3,
      CAVE_MOUTH_Z + 0.6 + ((i % 2) - 0.5) * 1.1
    );
    bMesh.rotation.set(i * 0.6, i * 1.1, 0);
    bMesh.castShadow = true;
    bMesh.receiveShadow = true;
    archGroup.add(bMesh);
  }
  group.add(archGroup);

  const stalactiteCount = quality === 'low' ? 20 : 32;
  const stalactiteGeo = new THREE.ConeGeometry(0.45, 2.2, 5);
  stalactiteGeo.rotateX(Math.PI);
  geometriesToDispose.push(stalactiteGeo);

  const stalactiteInst = new THREE.InstancedMesh(stalactiteGeo, mats.graniteMat, stalactiteCount);
  for (let i = 0; i < stalactiteCount; i++) {
    const z = -27 - (i / stalactiteCount) * 45;
    const cx = getCaveCenterX(z);
    const hw = getCaveHalfWidth(z) - 1.5;
    const x = cx + Math.sin(i * 2.7) * hw;
    const ceilY = getCaveCeilingHeight(x, z);
    dummy.position.set(x, ceilY - 0.6, z);
    dummy.scale.set(0.6 + (i % 4) * 0.25, 0.7 + (i % 3) * 0.45, 0.6 + (i % 4) * 0.25);
    dummy.rotation.set(0, i * 1.3, 0);
    dummy.updateMatrix();
    stalactiteInst.setMatrixAt(i, dummy.matrix);
  }
  stalactiteInst.instanceMatrix.needsUpdate = true;
  stalactiteInst.computeBoundingSphere();
  group.add(stalactiteInst);

  // Cave mineral point lights
  const caveLights: THREE.PointLight[] = [];
  const mouthLight = new THREE.PointLight(0xffa94d, 4.5, 18, 1.8);
  mouthLight.position.set(0, mouthFloor + 3.2, CAVE_MOUTH_Z - 2);
  group.add(mouthLight);
  caveLights.push(mouthLight);

  const deepCavernLight = new THREE.PointLight(0x38bdf8, 8.5, 32, 1.5);
  const deepCx = getCaveCenterX(-60);
  deepCavernLight.position.set(deepCx, getCaveFloorHeight(deepCx, -60) + 4.5, -60);
  group.add(deepCavernLight);
  caveLights.push(deepCavernLight);

  const midCaveLight = new THREE.PointLight(0x60a5fa, 3.8, 22, 1.6);
  const midCx = getCaveCenterX(-40);
  midCaveLight.position.set(midCx, getCaveFloorHeight(midCx, -40) + 3.5, -40);
  group.add(midCaveLight);
  caveLights.push(midCaveLight);

  // 4. Soaring Daytime Birds & Ambient Fireflies
  const birdGroup = new THREE.Group();
  const birds: BirdActor[] = [];
  const birdCount = quality === 'low' ? 3 : 6;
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
      centerX: (i % 2 === 0 ? 18 : -16) + (i - 2) * 5,
      centerZ: 12 + (i % 3) * 14,
      radius: 14 + i * 4.5,
      height: 15 + (i % 3) * 4,
      speed: 0.24 + (i % 3) * 0.07,
      phase: i * 1.4,
    });
  }
  group.add(birdGroup);

  const fireflyCount = quality === 'low' ? 28 : 68;
  const ffBase = new Float32Array(fireflyCount * 3);
  const ffPos = new Float32Array(fireflyCount * 3);
  for (let i = 0; i < fireflyCount; i++) {
    const nearCreek = i % 3 === 0;
    const fx = nearCreek ? 18 + Math.random() * 14 : (Math.random() - 0.5) * 110;
    const fz = nearCreek ? 6 + Math.random() * 44 : (Math.random() - 0.5) * 110;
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

  // 5. Player-centered Sky Dome & Night Starfield for infinite horizon
  const skyGeo = new THREE.SphereGeometry(320, 18, 12);
  const skyMat = new THREE.MeshBasicMaterial({
    color: 0x7cb0d8,
    side: THREE.BackSide,
    fog: false,
  });
  geometriesToDispose.push(skyGeo);
  materialsToDispose.push(skyMat);
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  group.add(skyDome);

  const starCount = quality === 'low' ? 220 : 420;
  const starPos = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.random() * Math.PI * 0.45;
    const r = 295;
    starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    starPos[i * 3 + 1] = r * Math.cos(phi) + 15;
    starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  const starMat = new THREE.PointsMaterial({
    color: 0xe2e8f0,
    size: 1.55,
    transparent: true,
    opacity: 0,
    fog: false,
  });
  geometriesToDispose.push(starGeo);
  materialsToDispose.push(starMat);
  const stars = new THREE.Points(starGeo, starMat);
  group.add(stars);

  let lastUpdateChunkKey = '';
  let lastRenderDistUsed = -1;

  const updateAroundPlayer = (playerX: number, playerZ: number, renderDistance: number) => {
    skyDome.position.set(playerX, 0, playerZ);
    stars.position.set(playerX, 0, playerZ);

    const { cx: pcx, cz: pcz } = worldToChunk(playerX, playerZ);
    const chunkRadius = Math.max(2, Math.ceil(renderDistance / CHUNK_SIZE));
    const evictSpan = chunkRadius + 1;
    const curKey = getChunkKey(pcx, pcz);

    // Evict chunks outside render distance + 1 buffer
    if (curKey !== lastUpdateChunkKey || renderDistance !== lastRenderDistUsed) {
      lastUpdateChunkKey = curKey;
      lastRenderDistUsed = renderDistance;
      for (const entry of Array.from(activeChunks.values())) {
        if (
          Math.abs(entry.cx - pcx) > evictSpan ||
          Math.abs(entry.cz - pcz) > evictSpan
        ) {
          evictChunk(entry);
        }
      }
    }

    // Collect missing chunks inside circular render distance and build up to 2 per frame nearest-first
    const missing: Array<{ cx: number; cz: number; distSq: number }> = [];
    const maxChunkDistSq = (chunkRadius + 0.6) * (chunkRadius + 0.6);
    for (let dcx = -chunkRadius; dcx <= chunkRadius; dcx++) {
      for (let dcz = -chunkRadius; dcz <= chunkRadius; dcz++) {
        const dSq = dcx * dcx + dcz * dcz;
        if (dSq > maxChunkDistSq) continue;
        const cx = pcx + dcx;
        const cz = pcz + dcz;
        const key = getChunkKey(cx, cz);
        if (!activeChunks.has(key)) {
          missing.push({ cx, cz, distSq: dSq });
        }
      }
    }

    if (missing.length > 0) {
      missing.sort((a, b) => a.distSq - b.distSq);
      const immediate = !activeChunks.has(curKey) ? 4 : 2;
      const budget = Math.min(immediate, missing.length);
      for (let i = 0; i < budget; i++) {
        const m = missing[i];
        activeChunks.set(getChunkKey(m.cx, m.cz), createChunk(m.cx, m.cz));
      }
    }
  };

  const animateEnvironment = (
    elapsed: number,
    isNight: boolean,
    duskFactor: number,
    inCave: boolean
  ) => {
    waterMesh.position.y = -0.22 + Math.sin(elapsed * 1.4) * 0.025;

    const showBirds = !isNight && !inCave;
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
      !inCave && (isNight || duskFactor > 0.25) ? (isNight ? 0.85 : duskFactor * 0.75) : 0;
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
      geometriesToDispose.forEach((g) => g.dispose());
      materialsToDispose.forEach((m) => m.dispose());
    },
  };
}
