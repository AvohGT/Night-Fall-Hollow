import * as THREE from 'three';

export interface MaterialLibrary {
  terrainAlbedo: THREE.CanvasTexture;
  terrainBump: THREE.CanvasTexture;
  caveAlbedo: THREE.CanvasTexture;
  caveBump: THREE.CanvasTexture;
  barkMat: THREE.MeshStandardMaterial;
  birchBarkMat: THREE.MeshStandardMaterial;
  scrubWoodMat: THREE.MeshStandardMaterial;
  pineNeedlesMat: THREE.MeshStandardMaterial;
  oakCanopyMat: THREE.MeshStandardMaterial;
  autumnCanopyMat: THREE.MeshStandardMaterial;
  scrubFoliageMat: THREE.MeshStandardMaterial;
  graniteMat: THREE.MeshStandardMaterial;
  timberLogMat: THREE.MeshStandardMaterial;
  timberPlankMat: THREE.MeshStandardMaterial;
  crateMat: THREE.MeshStandardMaterial;
  shingleMat: THREE.MeshStandardMaterial;
  darkIronMat: THREE.MeshStandardMaterial;
  copperOreMat: THREE.MeshStandardMaterial;
  ironOreMat: THREE.MeshStandardMaterial;
  coalOreMat: THREE.MeshStandardMaterial;
  crystalOreMat: THREE.MeshStandardMaterial;
  waterTex: THREE.CanvasTexture;
  waterMat: THREE.MeshStandardMaterial;
  contactShadowMat: THREE.MeshBasicMaterial;
  dispose: () => void;
}

function makeCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function createTerrainTextures(maxAniso: number, texSize: number): {
  albedo: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
} {
  const [c, ctx] = makeCanvas(texSize);
  const [bc, bctx] = makeCanvas(texSize);

  // Neutral-light base so vertexColors paint each biome accurately
  ctx.fillStyle = '#c8cec2';
  ctx.fillRect(0, 0, texSize, texSize);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, texSize, texSize);

  const flecks = texSize === 256 ? 2600 : 5600;
  for (let i = 0; i < flecks; i++) {
    const x = Math.random() * texSize;
    const y = Math.random() * texSize;
    const r = 1 + Math.random() * 3.5;
    const v = 165 + Math.floor(Math.random() * 65);
    ctx.fillStyle = `rgba(${v}, ${v + 4}, ${v - 6}, 0.28)`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();

    const bv = 104 + Math.floor(Math.random() * 48);
    bctx.fillStyle = `rgba(${bv}, ${bv}, ${bv}, 0.4)`;
    bctx.fillRect(x, y, r, r);
  }

  const albedo = new THREE.CanvasTexture(c);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = THREE.RepeatWrapping;
  albedo.wrapT = THREE.RepeatWrapping;
  albedo.repeat.set(28, 28);
  albedo.anisotropy = maxAniso;

  const bump = new THREE.CanvasTexture(bc);
  bump.wrapS = THREE.RepeatWrapping;
  bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(28, 28);
  bump.anisotropy = maxAniso;

  return { albedo, bump };
}

function createCaveTextures(maxAniso: number, texSize: number): {
  albedo: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
} {
  const [c, ctx] = makeCanvas(texSize);
  const [bc, bctx] = makeCanvas(texSize);

  ctx.fillStyle = '#404856';
  ctx.fillRect(0, 0, texSize, texSize);
  bctx.fillStyle = '#707070';
  bctx.fillRect(0, 0, texSize, texSize);

  const bands = texSize === 256 ? 220 : 400;
  for (let i = 0; i < bands; i++) {
    const y = Math.random() * texSize;
    const h = 2 + Math.random() * 12;
    const v = 54 + Math.floor(Math.random() * 34);
    ctx.fillStyle = `rgba(${v}, ${v + 4}, ${v + 12}, 0.45)`;
    ctx.fillRect(0, y, texSize, h);

    const bv = 90 + Math.floor(Math.random() * 90);
    bctx.fillStyle = `rgba(${bv}, ${bv}, ${bv}, 0.4)`;
    bctx.fillRect(0, y, texSize, h);
  }

  const specks = texSize === 256 ? 1200 : 2600;
  for (let i = 0; i < specks; i++) {
    const x = Math.random() * texSize;
    const y = Math.random() * texSize;
    const s = 1 + Math.random() * 3;
    const v = 25 + Math.floor(Math.random() * 55);
    ctx.fillStyle = `rgba(${v}, ${v + 3}, ${v + 8}, 0.5)`;
    ctx.fillRect(x, y, s, s);
  }

  const albedo = new THREE.CanvasTexture(c);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = THREE.RepeatWrapping;
  albedo.wrapT = THREE.RepeatWrapping;
  albedo.repeat.set(8, 8);
  albedo.anisotropy = maxAniso;

  const bump = new THREE.CanvasTexture(bc);
  bump.wrapS = THREE.RepeatWrapping;
  bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(8, 8);
  bump.anisotropy = maxAniso;

  return { albedo, bump };
}

function createWoodTexture(baseHex: string, grainHex: string, maxAniso: number): THREE.CanvasTexture {
  const size = 256;
  const [c, ctx] = makeCanvas(size);
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = grainHex;
  for (let i = 0; i < 72; i++) {
    const y = Math.random() * size;
    ctx.lineWidth = 1 + Math.random() * 2.5;
    ctx.globalAlpha = 0.25 + Math.random() * 0.35;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(size * 0.3, y + (Math.random() - 0.5) * 8, size * 0.7, y + (Math.random() - 0.5) * 8, size, y);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  ctx.strokeStyle = 'rgba(20, 12, 8, 0.42)';
  ctx.lineWidth = 2;
  for (let y = 0; y < size; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size, y);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAniso;
  return tex;
}

function createBirchBarkTexture(maxAniso: number): THREE.CanvasTexture {
  const size = 256;
  const [c, ctx] = makeCanvas(size);
  ctx.fillStyle = '#ddd7cc';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 95; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const w = 10 + Math.random() * 28;
    const h = 2 + Math.random() * 4;
    ctx.fillStyle = i % 5 === 0 ? '#3a342c' : '#574f45';
    ctx.fillRect(x, y, w, h);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAniso;
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 64;
  const [c, ctx] = makeCanvas(size);
  const grad = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(6, 9, 14, 0.55)');
  grad.addColorStop(0.6, 'rgba(6, 9, 14, 0.24)');
  grad.addColorStop(1, 'rgba(6, 9, 14, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createWaterTexture(maxAniso: number): THREE.CanvasTexture {
  const size = 256;
  const [c, ctx] = makeCanvas(size);
  ctx.fillStyle = '#2983a8';
  ctx.fillRect(0, 0, size, size);

  // Seamless caustic & wave streaks (wrapped horizontally & vertically)
  for (let i = 0; i < 64; i++) {
    const x = ((i * 73) % size);
    const y = ((i * 41) % size);
    const rx = 18 + (i % 5) * 8;
    const ry = 6 + (i % 3) * 3;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(148, 226, 255, 0.22)' : 'rgba(18, 92, 128, 0.25)';
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        ctx.beginPath();
        ctx.ellipse(x + ox, y + oy, rx, ry, 0.25, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  ctx.strokeStyle = 'rgba(210, 245, 255, 0.24)';
  ctx.lineWidth = 1.6;
  for (let row = 16; row < size; row += 32) {
    ctx.beginPath();
    for (let x = 0; x <= size; x += 8) {
      const y = row + Math.sin((x / size) * Math.PI * 4 + row * 0.2) * 3.5;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAniso;
  return tex;
}

export function createMaterialLibrary(renderer: THREE.WebGLRenderer, isSoftwareGl: boolean): MaterialLibrary {
  const maxAniso = isSoftwareGl ? 1 : Math.min(2, renderer.capabilities.getMaxAnisotropy());
  const texSize = isSoftwareGl ? 256 : 512;

  const { albedo: terrainAlbedo, bump: terrainBump } = createTerrainTextures(maxAniso, texSize);
  const { albedo: caveAlbedo, bump: caveBump } = createCaveTextures(maxAniso, texSize);
  const barkTex = createWoodTexture('#4c3828', '#2a1d13', maxAniso);
  const birchTex = createBirchBarkTexture(maxAniso);
  const logTex = createWoodTexture('#785336', '#4a301d', maxAniso);
  const plankTex = createWoodTexture('#946b46', '#5e4026', maxAniso);
  const crateTex = createWoodTexture('#8a623c', '#452e1a', maxAniso);
  const shadowTex = createContactShadowTexture();
  const waterTex = createWaterTexture(maxAniso);

  const barkMat = new THREE.MeshStandardMaterial({
    map: barkTex,
    roughness: 0.92,
    metalness: 0.02,
    envMapIntensity: 0,
  });

  const birchBarkMat = new THREE.MeshStandardMaterial({
    map: birchTex,
    roughness: 0.85,
    metalness: 0.01,
    envMapIntensity: 0,
  });

  const scrubWoodMat = new THREE.MeshStandardMaterial({
    color: 0x6c5442,
    roughness: 0.94,
    metalness: 0.02,
    envMapIntensity: 0,
  });

  const pineNeedlesMat = new THREE.MeshStandardMaterial({
    color: 0x26422b,
    roughness: 0.85,
    metalness: 0.0,
    envMapIntensity: 0,
  });

  const oakCanopyMat = new THREE.MeshStandardMaterial({
    color: 0x3b592c,
    roughness: 0.82,
    metalness: 0.0,
    envMapIntensity: 0,
  });

  const autumnCanopyMat = new THREE.MeshStandardMaterial({
    color: 0xc26d27,
    roughness: 0.8,
    metalness: 0.0,
    envMapIntensity: 0,
  });

  const scrubFoliageMat = new THREE.MeshStandardMaterial({
    color: 0x6e7539,
    roughness: 0.88,
    metalness: 0.0,
    envMapIntensity: 0,
  });

  const graniteMat = new THREE.MeshStandardMaterial({
    map: caveAlbedo,
    bumpMap: isSoftwareGl ? null : caveBump,
    bumpScale: 0.08,
    color: 0x9aa4b2,
    roughness: 0.84,
    metalness: 0.06,
    envMapIntensity: 0,
  });

  const timberLogMat = new THREE.MeshStandardMaterial({
    map: logTex,
    roughness: 0.78,
    metalness: 0.04,
    envMapIntensity: 0,
  });

  const timberPlankMat = new THREE.MeshStandardMaterial({
    map: plankTex,
    roughness: 0.72,
    metalness: 0.05,
    envMapIntensity: 0,
  });

  const crateMat = new THREE.MeshStandardMaterial({
    map: crateTex,
    roughness: 0.76,
    metalness: 0.05,
    envMapIntensity: 0,
  });

  const shingleMat = new THREE.MeshStandardMaterial({
    color: 0x38414e,
    roughness: 0.86,
    metalness: 0.12,
    envMapIntensity: 0,
  });

  const darkIronMat = new THREE.MeshStandardMaterial({
    color: 0x2c333d,
    roughness: 0.45,
    metalness: 0.72,
    envMapIntensity: 0.25,
  });

  const copperOreMat = new THREE.MeshStandardMaterial({
    color: 0xd9733f,
    roughness: 0.38,
    metalness: 0.72,
    emissive: 0x3a1808,
    emissiveIntensity: 0.28,
    envMapIntensity: 0.3,
  });

  const ironOreMat = new THREE.MeshStandardMaterial({
    color: 0xaab6c4,
    roughness: 0.36,
    metalness: 0.78,
    envMapIntensity: 0.28,
  });

  const coalOreMat = new THREE.MeshStandardMaterial({
    color: 0x1e232b,
    roughness: 0.52,
    metalness: 0.28,
    envMapIntensity: 0.2,
  });

  const crystalOreMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0284c7,
    emissiveIntensity: 0.92,
    roughness: 0.16,
    metalness: 0.32,
    envMapIntensity: 0.35,
  });

  const waterMat = new THREE.MeshStandardMaterial({
    map: waterTex,
    color: 0x67c8ea,
    roughness: 0.26,
    metalness: 0.08,
    envMapIntensity: 0.15,
    transparent: true,
    opacity: 0.78,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  const contactShadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.85,
  });

  const disposables: Array<{ dispose: () => void }> = [
    terrainAlbedo,
    terrainBump,
    caveAlbedo,
    caveBump,
    barkTex,
    birchTex,
    logTex,
    plankTex,
    crateTex,
    shadowTex,
    waterTex,
    barkMat,
    birchBarkMat,
    scrubWoodMat,
    pineNeedlesMat,
    oakCanopyMat,
    autumnCanopyMat,
    scrubFoliageMat,
    graniteMat,
    timberLogMat,
    timberPlankMat,
    crateMat,
    shingleMat,
    darkIronMat,
    copperOreMat,
    ironOreMat,
    coalOreMat,
    crystalOreMat,
    waterMat,
    contactShadowMat,
  ];

  return {
    terrainAlbedo,
    terrainBump,
    caveAlbedo,
    caveBump,
    barkMat,
    birchBarkMat,
    scrubWoodMat,
    pineNeedlesMat,
    oakCanopyMat,
    autumnCanopyMat,
    scrubFoliageMat,
    graniteMat,
    timberLogMat,
    timberPlankMat,
    crateMat,
    shingleMat,
    darkIronMat,
    copperOreMat,
    ironOreMat,
    coalOreMat,
    crystalOreMat,
    waterTex,
    waterMat,
    contactShadowMat,
    dispose: () => disposables.forEach((d) => d.dispose()),
  };
}
