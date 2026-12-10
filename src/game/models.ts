import * as THREE from 'three';
import type { ItemId, ResourceNodeKind, StructureState, ZombieVariant } from '../../shared/types.ts';
import type { MaterialLibrary } from './textures.ts';

export interface CharacterRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  headGroup: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  weaponMount: THREE.Group;
  flashlight: THREE.SpotLight | null;
  torchLight: THREE.PointLight | null;
  contactShadow: THREE.Mesh;
  currentWeaponId: ItemId | null;
}

export interface ZombieRig {
  root: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  hpBarFill: THREE.Mesh;
  hpBarGroup: THREE.Group;
  contactShadow: THREE.Mesh;
}

export interface StructureRig {
  root: THREE.Group;
  doorPivot?: THREE.Group;
  flameGroup?: THREE.Group;
  spinGroup?: THREE.Group;
  pointLight?: THREE.PointLight;
}

// Shared geometry & small constant-material pools so repeated trees, zombies, and walls
// reuse GPU buffers instead of allocating hundreds of duplicate geometries.
const geoPool = new Map<string, THREE.BufferGeometry>();
const matPool = new Map<string, THREE.Material>();

function getGeo<T extends THREE.BufferGeometry>(key: string, create: () => T): T {
  let g = geoPool.get(key) as T | undefined;
  if (!g) {
    g = create();
    geoPool.set(key, g);
  }
  return g;
}

function getMat<T extends THREE.Material>(key: string, create: () => T): T {
  let m = matPool.get(key) as T | undefined;
  if (!m) {
    m = create();
    matPool.set(key, m);
  }
  return m;
}

export function disposeModelCaches(): void {
  for (const g of geoPool.values()) g.dispose();
  for (const m of matPool.values()) m.dispose();
  geoPool.clear();
  matPool.clear();
}

function makeContactShadowMesh(radius: number, mats: MaterialLibrary): THREE.Mesh {
  const geo = getGeo('contact_shadow_disc', () => {
    const g = new THREE.CircleGeometry(1, 10);
    g.rotateX(-Math.PI / 2);
    return g;
  });
  const m = new THREE.Mesh(geo, mats.contactShadowMat);
  m.position.y = 0.03;
  m.scale.setScalar(radius);
  m.castShadow = false;
  m.receiveShadow = false;
  return m;
}

export function createWeaponMesh(itemId: ItemId, mats: MaterialLibrary): THREE.Group {
  const g = new THREE.Group();

  const handleMat = mats.timberLogMat;
  const steelMat = mats.ironOreMat;
  const darkMetal = mats.darkIronMat;
  const copperMat = mats.copperOreMat;

  switch (itemId) {
    case 'wood_hatchet': {
      const haft = new THREE.Mesh(
        getGeo('w_whatchet_haft', () => new THREE.CylinderGeometry(0.022, 0.026, 0.48, 7)),
        handleMat
      );
      haft.position.y = 0.22;
      const head = new THREE.Mesh(
        getGeo('w_whatchet_head', () => new THREE.BoxGeometry(0.14, 0.08, 0.036)),
        mats.timberPlankMat
      );
      head.position.set(0.06, 0.42, 0);
      const lash = new THREE.Mesh(
        getGeo('w_whatchet_lash', () => new THREE.CylinderGeometry(0.03, 0.03, 0.07, 7)),
        mats.crateMat
      );
      lash.position.y = 0.42;
      g.add(haft, head, lash);
      break;
    }

    case 'hatchet': {
      const haft = new THREE.Mesh(
        getGeo('w_hatchet_haft', () => new THREE.CylinderGeometry(0.022, 0.028, 0.52, 7)),
        handleMat
      );
      haft.position.y = 0.24;
      const collar = new THREE.Mesh(
        getGeo('w_hatchet_collar', () => new THREE.CylinderGeometry(0.032, 0.032, 0.07, 7)),
        darkMetal
      );
      collar.position.y = 0.45;
      const bladeGeo = getGeo('w_hatchet_blade', () => {
        const s = new THREE.Shape();
        s.moveTo(0, -0.05);
        s.lineTo(0.14, -0.08);
        s.lineTo(0.16, 0.07);
        s.lineTo(0, 0.04);
        s.closePath();
        const eg = new THREE.ExtrudeGeometry(s, {
          depth: 0.024,
          bevelEnabled: true,
          bevelThickness: 0.005,
          bevelSize: 0.004,
          bevelSegments: 1,
        });
        eg.translate(0, 0, -0.012);
        return eg;
      });
      const blade = new THREE.Mesh(bladeGeo, mats.graniteMat);
      blade.position.set(0.01, 0.45, 0);
      g.add(haft, collar, blade);
      break;
    }

    case 'wood_pickaxe':
    case 'stone_pickaxe':
    case 'copper_pickaxe':
    case 'pickaxe': {
      const haft = new THREE.Mesh(
        getGeo('w_pick_haft', () => new THREE.CylinderGeometry(0.024, 0.028, 0.68, 7)),
        handleMat
      );
      haft.position.y = 0.32;
      const headCore = new THREE.Mesh(
        getGeo('w_pick_core', () => new THREE.BoxGeometry(0.08, 0.06, 0.06)),
        itemId === 'wood_pickaxe' ? mats.crateMat : darkMetal
      );
      headCore.position.y = 0.62;
      const headMat =
        itemId === 'wood_pickaxe'
          ? mats.timberPlankMat
          : itemId === 'stone_pickaxe'
            ? mats.graniteMat
            : itemId === 'copper_pickaxe'
              ? copperMat
              : steelMat;
      const pickGeo = getGeo('w_pick_cone', () => new THREE.ConeGeometry(0.032, 0.24, 5));
      const leftPick = new THREE.Mesh(pickGeo, headMat);
      leftPick.rotation.z = Math.PI / 2 + 0.18;
      leftPick.position.set(-0.14, 0.6, 0);
      const rightPick = new THREE.Mesh(pickGeo, headMat);
      rightPick.rotation.z = -Math.PI / 2 - 0.18;
      rightPick.position.set(0.14, 0.6, 0);
      g.add(haft, headCore, leftPick, rightPick);
      break;
    }

    case 'wood_spear': {
      const shaft = new THREE.Mesh(
        getGeo('w_spear_shaft', () => new THREE.CylinderGeometry(0.02, 0.024, 1.45, 7)),
        handleMat
      );
      shaft.position.y = 0.62;
      const tip = new THREE.Mesh(
        getGeo('w_spear_tip', () => new THREE.ConeGeometry(0.042, 0.26, 4)),
        mats.crateMat
      );
      tip.position.y = 1.44;
      g.add(shaft, tip);
      break;
    }

    case 'spear': {
      const shaft = new THREE.Mesh(
        getGeo('w_spear_shaft', () => new THREE.CylinderGeometry(0.02, 0.024, 1.45, 7)),
        handleMat
      );
      shaft.position.y = 0.62;
      const wrap = new THREE.Mesh(
        getGeo('w_spear_wrap', () => new THREE.CylinderGeometry(0.027, 0.027, 0.14, 7)),
        copperMat
      );
      wrap.position.y = 1.26;
      const tip = new THREE.Mesh(
        getGeo('w_spear_tip', () => new THREE.ConeGeometry(0.042, 0.26, 4)),
        copperMat
      );
      tip.position.y = 1.44;
      g.add(shaft, wrap, tip);
      break;
    }

    case 'battleaxe': {
      const shaft = new THREE.Mesh(
        getGeo('w_baxe_shaft', () => new THREE.CylinderGeometry(0.026, 0.032, 0.92, 7)),
        darkMetal
      );
      shaft.position.y = 0.42;
      const pommel = new THREE.Mesh(
        getGeo('w_baxe_pommel', () => new THREE.SphereGeometry(0.04, 6, 6)),
        copperMat
      );
      pommel.position.y = 0.02;
      const crescentGeo = getGeo(
        'w_baxe_blade',
        () => new THREE.CylinderGeometry(0.18, 0.18, 0.025, 8, 1, false, -0.7, 1.4)
      );
      const crescent = new THREE.Mesh(crescentGeo, steelMat);
      crescent.rotation.z = Math.PI / 2;
      crescent.position.set(0.11, 0.78, 0);
      const backBlade = new THREE.Mesh(crescentGeo, steelMat);
      backBlade.rotation.z = Math.PI / 2;
      backBlade.rotation.y = Math.PI;
      backBlade.position.set(-0.11, 0.78, 0);
      g.add(shaft, pommel, crescent, backBlade);
      break;
    }

    case 'crystal_blade': {
      const grip = new THREE.Mesh(
        getGeo('w_cblade_grip', () => new THREE.CylinderGeometry(0.022, 0.025, 0.26, 7)),
        darkMetal
      );
      grip.position.y = 0.12;
      const guard = new THREE.Mesh(
        getGeo('w_cblade_guard', () => new THREE.BoxGeometry(0.24, 0.035, 0.05)),
        steelMat
      );
      guard.position.y = 0.26;
      const blade = new THREE.Mesh(
        getGeo('w_cblade_edge', () => new THREE.BoxGeometry(0.07, 0.84, 0.02)),
        mats.crystalOreMat
      );
      blade.position.y = 0.68;
      const tip = new THREE.Mesh(
        getGeo('w_cblade_tip', () => new THREE.ConeGeometry(0.038, 0.16, 4)),
        mats.crystalOreMat
      );
      tip.position.y = 1.18;
      g.add(grip, guard, blade, tip);
      break;
    }

    case 'bow': {
      const staveTop = new THREE.Mesh(
        getGeo('w_bow_limb', () => new THREE.CylinderGeometry(0.016, 0.022, 0.44, 6)),
        handleMat
      );
      staveTop.position.set(0, 0.34, -0.18);
      staveTop.rotation.x = 0.35;
      const staveBot = new THREE.Mesh(
        getGeo('w_bow_limb', () => new THREE.CylinderGeometry(0.016, 0.022, 0.44, 6)),
        handleMat
      );
      staveBot.position.set(0, -0.02, -0.18);
      staveBot.rotation.x = -0.35;
      const grip = new THREE.Mesh(
        getGeo('w_bow_grip', () => new THREE.CylinderGeometry(0.024, 0.024, 0.14, 7)),
        mats.crateMat
      );
      grip.position.set(0, 0.16, -0.25);
      const bowString = new THREE.Mesh(
        getGeo('w_bow_str', () => new THREE.CylinderGeometry(0.004, 0.004, 0.72, 4)),
        mats.graniteMat
      );
      bowString.position.set(0, 0.16, -0.09);
      g.add(staveTop, staveBot, grip, bowString);
      break;
    }

    case 'crossbow': {
      const stock = new THREE.Mesh(
        getGeo('w_xbow_stock', () => new THREE.BoxGeometry(0.06, 0.08, 0.62)),
        handleMat
      );
      stock.position.set(0, 0.06, -0.18);
      const rail = new THREE.Mesh(
        getGeo('w_xbow_rail', () => new THREE.BoxGeometry(0.04, 0.03, 0.56)),
        darkMetal
      );
      rail.position.set(0, 0.11, -0.22);
      const prodGeo = getGeo('w_xbow_prod', () => new THREE.BoxGeometry(0.32, 0.025, 0.04));
      const prodLeft = new THREE.Mesh(prodGeo, steelMat);
      prodLeft.position.set(-0.16, 0.11, -0.42);
      prodLeft.rotation.y = -0.35;
      const prodRight = new THREE.Mesh(prodGeo, steelMat);
      prodRight.position.set(0.16, 0.11, -0.42);
      prodRight.rotation.y = 0.35;
      const stringGeo = getGeo('w_xbow_str', () => {
        const sg = new THREE.CylinderGeometry(0.004, 0.004, 0.56, 4);
        sg.rotateZ(Math.PI / 2);
        return sg;
      });
      const stringMesh = new THREE.Mesh(stringGeo, copperMat);
      stringMesh.position.set(0, 0.11, -0.31);
      g.add(stock, rail, prodLeft, prodRight, stringMesh);
      break;
    }

    case 'rifle': {
      const stock = new THREE.Mesh(
        getGeo('w_rifle_stock', () => new THREE.BoxGeometry(0.055, 0.1, 0.34)),
        handleMat
      );
      stock.position.set(0, 0.05, 0.05);
      const receiver = new THREE.Mesh(
        getGeo('w_rifle_rec', () => new THREE.BoxGeometry(0.06, 0.09, 0.36)),
        darkMetal
      );
      receiver.position.set(0, 0.08, -0.22);
      const barrel = new THREE.Mesh(
        getGeo('w_rifle_barrel', () => new THREE.CylinderGeometry(0.018, 0.02, 0.44, 7)),
        steelMat
      );
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(0, 0.1, -0.58);
      const crystalCore = new THREE.Mesh(
        getGeo('w_rifle_core', () => new THREE.BoxGeometry(0.035, 0.035, 0.16)),
        mats.crystalOreMat
      );
      crystalCore.position.set(0, 0.135, -0.26);
      const grip = new THREE.Mesh(
        getGeo('w_rifle_grip', () => new THREE.BoxGeometry(0.042, 0.12, 0.05)),
        darkMetal
      );
      grip.rotation.x = 0.3;
      grip.position.set(0, -0.01, -0.06);
      g.add(stock, receiver, barrel, crystalCore, grip);
      break;
    }

    case 'torch': {
      const handle = new THREE.Mesh(
        getGeo('w_torch_handle', () => new THREE.CylinderGeometry(0.024, 0.02, 0.55, 7)),
        handleMat
      );
      handle.position.y = 0.25;
      const wrap = new THREE.Mesh(
        getGeo('w_torch_wrap', () => new THREE.CylinderGeometry(0.042, 0.032, 0.12, 7)),
        darkMetal
      );
      wrap.position.y = 0.54;
      const emberMat = getMat('w_torch_ember_mat', () => new THREE.MeshBasicMaterial({ color: 0xff8c24 }));
      const ember = new THREE.Mesh(
        getGeo('w_torch_ember', () => new THREE.ConeGeometry(0.05, 0.16, 6)),
        emberMat
      );
      ember.position.y = 0.65;
      g.add(handle, wrap, ember);
      break;
    }

    case 'totem_t1':
    case 'totem_t2':
    case 'totem_t3': {
      const isT1 = itemId === 'totem_t1';
      const isT2 = itemId === 'totem_t2';
      const isT3 = itemId === 'totem_t3';
      const shaftMat = isT1 ? handleMat : isT2 ? darkMetal : steelMat;
      const gemColor = isT1 ? 0xf59e0b : isT2 ? 0xef4444 : 0x38bdf8;
      const gemMat = getMat(`w_totem_gem_${itemId}`, () =>
        new THREE.MeshBasicMaterial({ color: gemColor })
      );
      const grip = new THREE.Mesh(
        getGeo('w_totem_grip', () => new THREE.CylinderGeometry(0.025, 0.032, 0.34, 7)),
        shaftMat
      );
      grip.position.y = 0.16;
      const cradle = new THREE.Mesh(
        getGeo('w_totem_cradle', () => new THREE.CylinderGeometry(0.08, 0.045, 0.12, 6)),
        isT1 ? copperMat : darkMetal
      );
      cradle.position.y = 0.36;
      const core = new THREE.Mesh(
        getGeo('w_totem_core', () => new THREE.OctahedronGeometry(0.075, 0)),
        gemMat
      );
      core.position.y = 0.48;
      const finGeo = getGeo('w_totem_fin', () => new THREE.BoxGeometry(0.022, 0.16, 0.035));
      for (let i = 0; i < 3; i++) {
        const ang = (i / 3) * Math.PI * 2;
        const fin = new THREE.Mesh(finGeo, isT3 ? mats.crystalOreMat : isT2 ? steelMat : copperMat);
        fin.position.set(Math.cos(ang) * 0.085, 0.44, Math.sin(ang) * 0.085);
        fin.rotation.y = -ang;
        g.add(fin);
      }
      g.add(grip, cradle, core);
      break;
    }

    case 'upgrade_stone': {
      const stoneMat = getMat('w_ustone_mat', () =>
        new THREE.MeshStandardMaterial({
          color: 0xfbbf24,
          emissive: 0xd97706,
          emissiveIntensity: 0.7,
          roughness: 0.25,
          metalness: 0.65,
        })
      );
      const gem = new THREE.Mesh(
        getGeo('w_ustone_geo', () => new THREE.OctahedronGeometry(0.09, 0)),
        stoneMat
      );
      gem.position.y = 0.14;
      g.add(gem);
      break;
    }

    case 'hands':
    case 'arrow':
    case 'bolt':
    case 'ammo':
      break;

    case 'medkit':
    default: {
      const boxMat = getMat('med_box_mat', () => new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.45 }));
      const crossMat = getMat('med_cross_mat', () => new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.4 }));
      const box = new THREE.Mesh(getGeo('w_med_box', () => new THREE.BoxGeometry(0.22, 0.16, 0.1)), boxMat);
      const crossV = new THREE.Mesh(getGeo('w_med_cv', () => new THREE.BoxGeometry(0.04, 0.1, 0.11)), crossMat);
      const crossH = new THREE.Mesh(getGeo('w_med_ch', () => new THREE.BoxGeometry(0.1, 0.04, 0.11)), crossMat);
      box.position.y = 0.1;
      crossV.position.y = 0.1;
      crossH.position.y = 0.1;
      g.add(box, crossV, crossH);
      break;
    }
  }

  g.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      obj.castShadow = true;
    }
  });
  return g;
}

export function createPlayerRig(
  colorHex: string,
  isLocal: boolean,
  mats: MaterialLibrary
): CharacterRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const jacketMat = getMat(`p_jacket_${colorHex}`, () =>
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(colorHex),
      roughness: 0.72,
      metalness: 0.08,
    })
  );
  const pantsMat = getMat('p_pants', () =>
    new THREE.MeshStandardMaterial({
      color: 0x2b313c,
      roughness: 0.85,
      metalness: 0.04,
    })
  );
  const skinMat = getMat('p_skin', () =>
    new THREE.MeshStandardMaterial({
      color: 0xd9a888,
      roughness: 0.68,
      metalness: 0.02,
    })
  );
  const lampMat = getMat('p_lamp', () => new THREE.MeshBasicMaterial({ color: 0xfef08a }));
  const bootMat = mats.darkIronMat;

  const thighGeo = getGeo('p_thigh', () => new THREE.CapsuleGeometry(0.095, 0.34, 3, 6));
  const shinGeo = getGeo('p_shin', () => new THREE.CapsuleGeometry(0.08, 0.34, 3, 6));
  const bootGeo = getGeo('p_boot', () => new THREE.BoxGeometry(0.14, 0.12, 0.22));

  const makeLeg = (xOff: number) => {
    const leg = new THREE.Group();
    leg.position.set(xOff, 0.82, 0);
    const thigh = new THREE.Mesh(thighGeo, pantsMat);
    thigh.position.y = -0.22;
    const shin = new THREE.Mesh(shinGeo, pantsMat);
    shin.position.y = -0.54;
    const boot = new THREE.Mesh(bootGeo, bootMat);
    boot.position.set(0, -0.76, 0.03);
    leg.add(thigh, shin, boot);
    return leg;
  };

  const leftLeg = makeLeg(-0.14);
  const rightLeg = makeLeg(0.14);
  bodyGroup.add(leftLeg, rightLeg);

  const torso = new THREE.Mesh(
    getGeo('p_torso', () => new THREE.CapsuleGeometry(0.22, 0.44, 4, 8)),
    jacketMat
  );
  torso.scale.set(1.05, 1, 0.72);
  torso.position.y = 1.16;
  const belt = new THREE.Mesh(
    getGeo('p_belt', () => new THREE.CylinderGeometry(0.22, 0.23, 0.09, 8)),
    bootMat
  );
  belt.scale.set(1.04, 1, 0.74);
  belt.position.y = 0.88;
  const pack = new THREE.Mesh(
    getGeo('p_pack', () => new THREE.BoxGeometry(0.32, 0.42, 0.18)),
    mats.timberLogMat
  );
  pack.position.set(0, 1.18, -0.2);
  bodyGroup.add(torso, belt, pack);

  const headGroup = new THREE.Group();
  headGroup.position.set(0, 1.54, 0);
  const neck = new THREE.Mesh(
    getGeo('p_neck', () => new THREE.CylinderGeometry(0.075, 0.085, 0.12, 6)),
    skinMat
  );
  neck.position.y = 0.02;
  const skull = new THREE.Mesh(
    getGeo('p_skull', () => new THREE.SphereGeometry(0.165, 9, 8)),
    skinMat
  );
  skull.position.y = 0.17;
  const helmet = new THREE.Mesh(
    getGeo('p_helmet', () => new THREE.SphereGeometry(0.178, 9, 6, 0, Math.PI * 2, 0, Math.PI * 0.56)),
    bootMat
  );
  helmet.position.y = 0.18;
  const lampLens = new THREE.Mesh(
    getGeo('p_lamp_lens', () => new THREE.CylinderGeometry(0.035, 0.035, 0.04, 6)),
    lampMat
  );
  lampLens.rotation.x = Math.PI / 2;
  lampLens.position.set(0, 0.27, 0.16);
  headGroup.add(neck, skull, helmet, lampLens);
  bodyGroup.add(headGroup);

  const upperGeo = getGeo('p_upper_arm', () => new THREE.CapsuleGeometry(0.072, 0.26, 3, 6));
  const foreGeo = getGeo('p_fore_arm', () => new THREE.CapsuleGeometry(0.06, 0.24, 3, 6));

  const makeArm = (xOff: number) => {
    const arm = new THREE.Group();
    arm.position.set(xOff, 1.4, 0);
    const upper = new THREE.Mesh(upperGeo, jacketMat);
    upper.position.y = -0.16;
    const fore = new THREE.Mesh(foreGeo, skinMat);
    fore.position.y = -0.44;
    arm.add(upper, fore);
    return arm;
  };

  const leftArm = makeArm(-0.29);
  const rightArm = makeArm(0.29);
  const weaponMount = new THREE.Group();
  weaponMount.position.set(0, -0.56, 0.08);
  weaponMount.rotation.x = Math.PI / 2;
  rightArm.add(weaponMount);
  bodyGroup.add(leftArm, rightArm);

  let flashlight: THREE.SpotLight | null = null;
  let torchLight: THREE.PointLight | null = null;

  if (isLocal) {
    flashlight = new THREE.SpotLight(0xfff5dc, 0, 34, Math.PI / 4.2, 0.55, 1.4);
    flashlight.position.set(0, 1.65, 0.1);
    const target = new THREE.Object3D();
    target.position.set(0, 1.5, 10);
    root.add(target);
    flashlight.target = target;
    root.add(flashlight);

    torchLight = new THREE.PointLight(0xff8c32, 0, 18, 1.6);
    torchLight.position.set(0.35, 1.45, 0.5);
    root.add(torchLight);
  }

  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });

  const contactShadow = makeContactShadowMesh(0.58, mats);
  root.add(contactShadow);

  return {
    root,
    bodyGroup,
    headGroup,
    leftLeg,
    rightLeg,
    leftArm,
    rightArm,
    weaponMount,
    flashlight,
    torchLight,
    contactShadow,
    currentWeaponId: null,
  };
}

export function createFirstPersonRig(mats: MaterialLibrary): {
  group: THREE.Group;
  armGroup: THREE.Group;
  weaponMount: THREE.Group;
} {
  const group = new THREE.Group();
  const armGroup = new THREE.Group();
  armGroup.position.set(0.34, -0.32, -0.54);

  const sleeveMat = getMat('fp_sleeve', () =>
    new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.78,
      metalness: 0.05,
    })
  );
  const skinMat = getMat('p_skin', () =>
    new THREE.MeshStandardMaterial({
      color: 0xd9a888,
      roughness: 0.65,
    })
  );

  const forearm = new THREE.Mesh(
    getGeo('fp_forearm', () => new THREE.CapsuleGeometry(0.055, 0.34, 3, 7)),
    sleeveMat
  );
  forearm.rotation.x = Math.PI / 2 - 0.15;
  forearm.position.set(0.02, -0.05, 0.18);

  const hand = new THREE.Mesh(
    getGeo('fp_hand', () => new THREE.SphereGeometry(0.055, 7, 6)),
    skinMat
  );
  hand.scale.set(0.95, 0.85, 1.2);
  hand.position.set(0, 0, -0.02);

  const weaponMount = new THREE.Group();
  weaponMount.position.set(0, 0.02, -0.05);

  armGroup.add(forearm, hand, weaponMount);
  group.add(armGroup);

  group.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      o.castShadow = false;
      o.receiveShadow = false;
    }
  });

  void mats;
  return { group, armGroup, weaponMount };
}

export function createZombieRig(variant: ZombieVariant, mats: MaterialLibrary): ZombieRig {
  const root = new THREE.Group();
  const isBoss = variant === 'boss_t1' || variant === 'boss_t2' || variant === 'boss_t3';
  const scale =
    variant === 'boss_t3'
      ? 2.35
      : variant === 'boss_t2'
        ? 2.02
        : variant === 'boss_t1'
          ? 1.72
          : variant === 'brute'
            ? 1.38
            : variant === 'runner'
              ? 0.96
              : 1.04;
  root.scale.setScalar(scale);

  const skinColor =
    variant === 'boss_t3'
      ? 0x1e293b
      : variant === 'boss_t2'
        ? 0x452b2b
        : variant === 'boss_t1'
          ? 0x3b4d34
          : variant === 'brute'
            ? 0x4b564b
            : variant === 'runner'
              ? 0x5c4a4a
              : 0x5e6b58;
  const clothColor =
    variant === 'boss_t3'
      ? 0x0f172a
      : variant === 'boss_t2'
        ? 0x331c1c
        : variant === 'boss_t1'
          ? 0x2d241b
          : variant === 'brute'
            ? 0x272a30
            : variant === 'runner'
              ? 0x422626
              : 0x353e42;
  const eyeColor =
    variant === 'boss_t3'
      ? 0x38bdf8
      : variant === 'boss_t2'
        ? 0xff3b3b
        : variant === 'boss_t1'
          ? 0xfbbf24
          : variant === 'runner'
            ? 0xff2e2e
            : variant === 'brute'
              ? 0xff9f1c
              : 0xeab308;

  const skinMat = getMat(`z_skin_${variant}`, () =>
    new THREE.MeshStandardMaterial({
      color: skinColor,
      roughness: 0.78,
      metalness: variant === 'boss_t2' ? 0.25 : 0.04,
    })
  );
  const clothMat = getMat(`z_cloth_${variant}`, () =>
    new THREE.MeshStandardMaterial({
      color: clothColor,
      roughness: 0.85,
      metalness: isBoss ? 0.28 : 0.02,
    })
  );
  const eyeMat = getMat(`z_eye_${variant}`, () => new THREE.MeshBasicMaterial({ color: eyeColor }));

  const zThighGeo = getGeo('z_thigh', () => new THREE.CapsuleGeometry(0.088, 0.34, 3, 6));
  const zShinGeo = getGeo('z_shin', () => new THREE.CapsuleGeometry(0.072, 0.34, 3, 6));
  const zFootGeo = getGeo('z_foot', () => new THREE.BoxGeometry(0.12, 0.09, 0.2));

  const makeLeg = (xOff: number) => {
    const leg = new THREE.Group();
    leg.position.set(xOff, 0.8, 0);
    const thigh = new THREE.Mesh(zThighGeo, clothMat);
    thigh.position.y = -0.22;
    const shin = new THREE.Mesh(zShinGeo, skinMat);
    shin.position.y = -0.54;
    const foot = new THREE.Mesh(zFootGeo, clothMat);
    foot.position.set(0, -0.75, 0.04);
    leg.add(thigh, shin, foot);
    return leg;
  };

  const leftLeg = makeLeg(-0.14);
  const rightLeg = makeLeg(0.14);
  root.add(leftLeg, rightLeg);

  const torso = new THREE.Group();
  torso.position.y = 0.85;
  torso.rotation.x = variant === 'runner' ? 0.28 : isBoss ? 0.1 : 0.16;
  const chest = new THREE.Mesh(
    getGeo('z_chest', () => new THREE.CapsuleGeometry(0.22, 0.42, 3, 7)),
    clothMat
  );
  chest.scale.set(isBoss ? 1.38 : variant === 'brute' ? 1.25 : 1.0, 1, isBoss ? 0.82 : 0.72);
  chest.position.y = 0.3;
  torso.add(chest);

  if (variant === 'brute' || isBoss) {
    const plateGeo = getGeo('z_brute_plate', () => new THREE.DodecahedronGeometry(0.18, 0));
    const armorMat =
      variant === 'boss_t3'
        ? mats.crystalOreMat
        : variant === 'boss_t2'
          ? mats.darkIronMat
          : variant === 'boss_t1'
            ? mats.barkMat
            : mats.graniteMat;
    const leftPlate = new THREE.Mesh(plateGeo, armorMat);
    leftPlate.position.set(-0.28, 0.5, 0);
    const rightPlate = new THREE.Mesh(plateGeo, armorMat);
    rightPlate.position.set(0.28, 0.5, 0);
    torso.add(leftPlate, rightPlate);
  }

  if (isBoss) {
    const core = new THREE.Mesh(
      getGeo('z_boss_core', () => new THREE.OctahedronGeometry(0.11, 0)),
      eyeMat
    );
    core.position.set(0, 0.34, 0.18);
    torso.add(core);
  }

  const head = new THREE.Group();
  head.position.set(0, 0.66, 0.08);
  const skull = new THREE.Mesh(
    getGeo('z_skull', () => new THREE.SphereGeometry(0.155, 8, 7)),
    skinMat
  );
  skull.scale.set(0.92, 1.08, 1.0);
  skull.position.y = 0.15;
  const jaw = new THREE.Mesh(
    getGeo('z_jaw', () => new THREE.BoxGeometry(0.16, 0.09, 0.15)),
    skinMat
  );
  jaw.position.set(0, 0.04, 0.04);
  const eyeGeo = getGeo('z_eye', () => new THREE.SphereGeometry(0.025, 5, 5));
  const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
  eyeL.position.set(-0.055, 0.17, 0.135);
  const eyeR = new THREE.Mesh(eyeGeo, eyeMat);
  eyeR.position.set(0.055, 0.17, 0.135);
  head.add(skull, jaw, eyeL, eyeR);

  if (isBoss) {
    const hornGeo = getGeo('z_boss_horn', () => new THREE.ConeGeometry(0.045, 0.24, 5));
    const hornMat =
      variant === 'boss_t3'
        ? mats.crystalOreMat
        : variant === 'boss_t2'
          ? mats.ironOreMat
          : mats.copperOreMat;
    const hornL = new THREE.Mesh(hornGeo, hornMat);
    hornL.position.set(-0.11, 0.31, 0);
    hornL.rotation.z = 0.42;
    const hornR = new THREE.Mesh(hornGeo, hornMat);
    hornR.position.set(0.11, 0.31, 0);
    hornR.rotation.z = -0.42;
    head.add(hornL, hornR);
    if (variant === 'boss_t3') {
      const crest = new THREE.Mesh(hornGeo, mats.crystalOreMat);
      crest.position.set(0, 0.36, -0.02);
      head.add(crest);
    }
  }
  torso.add(head);

  const zUpperGeo = getGeo('z_upper_arm', () => new THREE.CapsuleGeometry(0.068, 0.28, 3, 6));
  const zForeGeo = getGeo('z_fore_arm', () => new THREE.CapsuleGeometry(0.056, 0.26, 3, 6));

  const makeArm = (xOff: number) => {
    const arm = new THREE.Group();
    arm.position.set(xOff, 0.54, 0.04);
    arm.rotation.x = -Math.PI / 2.3;
    const upper = new THREE.Mesh(zUpperGeo, clothMat);
    upper.position.y = -0.17;
    const fore = new THREE.Mesh(zForeGeo, skinMat);
    fore.position.y = -0.45;
    arm.add(upper, fore);
    return arm;
  };

  const leftArm = makeArm(-0.28);
  const rightArm = makeArm(0.28);
  torso.add(leftArm, rightArm);
  root.add(torso);

  const hpBarGroup = new THREE.Group();
  hpBarGroup.position.set(0, 2.08, 0);
  hpBarGroup.visible = false;
  const bgMat = getMat('hp_bg_mat', () => new THREE.MeshBasicMaterial({ color: 0x0f172a, side: THREE.DoubleSide }));
  const fillMat = getMat('hp_fill_mat', () => new THREE.MeshBasicMaterial({ color: 0xef4444, side: THREE.DoubleSide }));
  const bg = new THREE.Mesh(
    getGeo('hp_bg_geo', () => new THREE.PlaneGeometry(0.84, 0.1)),
    bgMat
  );
  const hpBarFill = new THREE.Mesh(
    getGeo('hp_fill_geo', () => new THREE.PlaneGeometry(0.8, 0.06)),
    fillMat
  );
  hpBarFill.position.z = 0.01;
  hpBarGroup.add(bg, hpBarFill);
  root.add(hpBarGroup);

  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh && obj !== bg && obj !== hpBarFill) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });

  const contactShadow = makeContactShadowMesh(0.55, mats);
  root.add(contactShadow);

  return {
    root,
    torso,
    head,
    leftLeg,
    rightLeg,
    leftArm,
    rightArm,
    hpBarFill,
    hpBarGroup,
    contactShadow,
  };
}

export function createResourceNodeMesh(
  kind: ResourceNodeKind,
  scale: number,
  mats: MaterialLibrary,
  enableNodeLights = true
): THREE.Group {
  const g = new THREE.Group();
  g.scale.setScalar(scale);

  switch (kind) {
    case 'pine_tree': {
      const trunk = new THREE.Mesh(
        getGeo('n_pine_trunk', () => new THREE.CylinderGeometry(0.16, 0.34, 3.6, 7)),
        mats.barkMat
      );
      trunk.position.y = 1.75;
      const rootFlare = new THREE.Mesh(
        getGeo('n_pine_root', () => new THREE.CylinderGeometry(0.32, 0.56, 0.7, 6)),
        mats.barkMat
      );
      rootFlare.position.y = 0.32;
      g.add(trunk, rootFlare);

      const tiers = [
        { k: 'n_pine_c0', y: 2.8, r: 1.85, h: 2.4 },
        { k: 'n_pine_c1', y: 4.1, r: 1.48, h: 2.2 },
        { k: 'n_pine_c2', y: 5.3, r: 1.05, h: 1.9 },
        { k: 'n_pine_c3', y: 6.3, r: 0.62, h: 1.5 },
      ];
      for (const t of tiers) {
        const cone = new THREE.Mesh(
          getGeo(t.k, () => new THREE.ConeGeometry(t.r, t.h, 7)),
          mats.pineNeedlesMat
        );
        cone.position.y = t.y;
        g.add(cone);
      }
      break;
    }

    case 'oak_tree': {
      const trunk = new THREE.Mesh(
        getGeo('n_oak_trunk', () => new THREE.CylinderGeometry(0.24, 0.44, 2.8, 7)),
        mats.barkMat
      );
      trunk.position.y = 1.35;
      const branchGeo = getGeo('n_oak_branch', () => new THREE.CylinderGeometry(0.12, 0.18, 1.4, 6));
      const branch1 = new THREE.Mesh(branchGeo, mats.barkMat);
      branch1.position.set(0.45, 2.5, 0.2);
      branch1.rotation.z = -0.65;
      const branch2 = new THREE.Mesh(branchGeo, mats.barkMat);
      branch2.position.set(-0.42, 2.4, -0.2);
      branch2.rotation.z = 0.62;
      g.add(trunk, branch1, branch2);

      const lobeGeo = getGeo('n_canopy_lobe', () => new THREE.IcosahedronGeometry(1, 1));
      const lobes: Array<[number, number, number, number]> = [
        [0, 3.6, 0, 1.55],
        [0.9, 3.1, 0.4, 1.15],
        [-0.85, 3.05, -0.35, 1.18],
        [0.2, 3.2, -0.85, 1.05],
      ];
      for (const [lx, ly, lz, lr] of lobes) {
        const canopy = new THREE.Mesh(lobeGeo, mats.oakCanopyMat);
        canopy.position.set(lx, ly, lz);
        canopy.scale.setScalar(lr);
        g.add(canopy);
      }
      break;
    }

    case 'birch_tree': {
      const trunk = new THREE.Mesh(
        getGeo('n_birch_trunk', () => new THREE.CylinderGeometry(0.14, 0.24, 3.6, 7)),
        mats.birchBarkMat
      );
      trunk.position.y = 1.75;
      const branchGeo = getGeo('n_birch_branch', () => new THREE.CylinderGeometry(0.06, 0.1, 1.25, 5));
      const b1 = new THREE.Mesh(branchGeo, mats.birchBarkMat);
      b1.position.set(0.32, 2.75, 0.1);
      b1.rotation.z = -0.55;
      const b2 = new THREE.Mesh(branchGeo, mats.birchBarkMat);
      b2.position.set(-0.3, 2.55, -0.15);
      b2.rotation.z = 0.58;
      g.add(trunk, b1, b2);

      const lobeGeo = getGeo('n_canopy_lobe', () => new THREE.IcosahedronGeometry(1, 1));
      const lobes: Array<[number, number, number, number]> = [
        [0, 4.1, 0, 1.35],
        [0.75, 3.45, 0.25, 1.0],
        [-0.7, 3.35, -0.25, 1.02],
        [0.1, 3.55, 0.72, 0.92],
      ];
      for (const [lx, ly, lz, lr] of lobes) {
        const canopy = new THREE.Mesh(lobeGeo, mats.autumnCanopyMat);
        canopy.position.set(lx, ly, lz);
        canopy.scale.setScalar(lr);
        g.add(canopy);
      }
      break;
    }

    case 'scrub_tree': {
      const trunk = new THREE.Mesh(
        getGeo('n_scrub_trunk', () => new THREE.CylinderGeometry(0.13, 0.28, 2.1, 6)),
        mats.scrubWoodMat
      );
      trunk.position.y = 1.0;
      trunk.rotation.z = 0.12;
      const forkGeo = getGeo('n_scrub_fork', () => new THREE.CylinderGeometry(0.07, 0.11, 1.45, 5));
      const f1 = new THREE.Mesh(forkGeo, mats.scrubWoodMat);
      f1.position.set(0.45, 2.05, 0.18);
      f1.rotation.z = -0.78;
      const f2 = new THREE.Mesh(forkGeo, mats.scrubWoodMat);
      f2.position.set(-0.48, 1.98, -0.16);
      f2.rotation.z = 0.82;
      g.add(trunk, f1, f2);

      // Flat wide acacia-like canopy pads
      const padGeo = getGeo('n_scrub_pad', () => new THREE.CylinderGeometry(1.15, 0.85, 0.48, 7));
      const p1 = new THREE.Mesh(padGeo, mats.scrubFoliageMat);
      p1.position.set(0.55, 2.65, 0.2);
      const p2 = new THREE.Mesh(padGeo, mats.scrubFoliageMat);
      p2.position.set(-0.55, 2.52, -0.2);
      p2.scale.set(0.88, 0.9, 0.88);
      const p3 = new THREE.Mesh(padGeo, mats.scrubFoliageMat);
      p3.position.set(0, 2.88, 0);
      p3.scale.set(0.75, 0.85, 0.75);
      g.add(p1, p2, p3);
      break;
    }

    case 'supply_crate': {
      const box = new THREE.Mesh(
        getGeo('n_crate_box', () => new THREE.BoxGeometry(0.92, 0.72, 0.92)),
        mats.crateMat
      );
      box.position.y = 0.36;
      const bandTop = new THREE.Mesh(
        getGeo('n_crate_band', () => new THREE.BoxGeometry(0.97, 0.08, 0.97)),
        mats.darkIronMat
      );
      bandTop.position.y = 0.6;
      const bandBot = new THREE.Mesh(
        getGeo('n_crate_band', () => new THREE.BoxGeometry(0.97, 0.08, 0.97)),
        mats.darkIronMat
      );
      bandBot.position.y = 0.14;
      const lid = new THREE.Mesh(
        getGeo('n_crate_lid', () => new THREE.BoxGeometry(0.98, 0.07, 0.98)),
        mats.timberPlankMat
      );
      lid.position.y = 0.74;
      g.add(box, bandTop, bandBot, lid);
      break;
    }

    case 'boulder': {
      const mainGeo = getGeo('n_rock_main', () => new THREE.DodecahedronGeometry(0.95, 0));
      const main = new THREE.Mesh(mainGeo, mats.graniteMat);
      main.scale.set(1.2, 0.85, 1.05);
      main.position.y = 0.55;
      const side = new THREE.Mesh(mainGeo, mats.graniteMat);
      side.scale.setScalar(0.58);
      side.position.set(0.7, 0.35, 0.35);
      const small = new THREE.Mesh(mainGeo, mats.graniteMat);
      small.scale.setScalar(0.42);
      small.position.set(-0.62, 0.26, -0.28);
      g.add(main, side, small);
      break;
    }

    case 'fiber_bush': {
      const frondGeo = getGeo('n_bush_frond', () => new THREE.ConeGeometry(0.28, 0.85, 5));
      for (let i = 0; i < 5; i++) {
        const ang = (i / 5) * Math.PI * 2;
        const frond = new THREE.Mesh(frondGeo, mats.oakCanopyMat);
        frond.position.set(Math.cos(ang) * 0.28, 0.38, Math.sin(ang) * 0.28);
        frond.rotation.z = -Math.cos(ang) * 0.55;
        frond.rotation.x = Math.sin(ang) * 0.55;
        g.add(frond);
      }
      break;
    }

    case 'coal_vein':
    case 'copper_vein':
    case 'iron_vein':
    case 'crystal_vein': {
      const base = new THREE.Mesh(
        getGeo('n_vein_base', () => new THREE.DodecahedronGeometry(0.92, 0)),
        mats.graniteMat
      );
      base.scale.set(1.25, 0.72, 1.1);
      base.position.y = 0.42;
      g.add(base);

      const oreMat =
        kind === 'copper_vein'
          ? mats.copperOreMat
          : kind === 'iron_vein'
            ? mats.ironOreMat
            : kind === 'crystal_vein'
              ? mats.crystalOreMat
              : mats.coalOreMat;

      const shardGeo =
        kind === 'crystal_vein'
          ? getGeo('n_shard_crys', () => new THREE.OctahedronGeometry(0.28, 0))
          : getGeo('n_shard_ore', () => new THREE.DodecahedronGeometry(0.28, 0));

      for (let i = 0; i < 5; i++) {
        const ang = (i / 5) * Math.PI * 2 + 0.3;
        const shard = new THREE.Mesh(shardGeo, oreMat);
        shard.scale.set(0.8, 1.65, 0.8);
        shard.position.set(Math.cos(ang) * 0.48, 0.62 + (i % 2) * 0.16, Math.sin(ang) * 0.48);
        shard.rotation.set(Math.sin(ang) * 0.4, ang, -Math.cos(ang) * 0.4);
        g.add(shard);
      }

      if (kind === 'crystal_vein' && enableNodeLights) {
        const glow = new THREE.PointLight(0x38bdf8, 2.0, 8, 1.8);
        glow.position.y = 0.95;
        g.add(glow);
      }
      break;
    }
  }

  g.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });
  return g;
}

export function createStructureMesh(s: StructureState, mats: MaterialLibrary): StructureRig {
  const root = new THREE.Group();
  root.position.set(s.pos.x, s.pos.y, s.pos.z);
  root.rotation.y = s.rotY;

  let doorPivot: THREE.Group | undefined;
  let flameGroup: THREE.Group | undefined;
  let spinGroup: THREE.Group | undefined;
  let pointLight: THREE.PointLight | undefined;

  switch (s.type) {
    case 'foundation': {
      const plinth = new THREE.Mesh(
        getGeo('s_fnd_plinth', () => new THREE.BoxGeometry(4.0, 0.38, 4.0)),
        mats.graniteMat
      );
      plinth.position.y = 0.14;
      const deck = new THREE.Mesh(
        getGeo('s_fnd_deck', () => new THREE.BoxGeometry(3.92, 0.14, 3.92)),
        mats.timberPlankMat
      );
      deck.position.y = 0.4;
      root.add(plinth, deck);
      const postGeo = getGeo('s_fnd_post', () => new THREE.CylinderGeometry(0.11, 0.12, 0.56, 6));
      for (const sx of [-1.82, 1.82]) {
        for (const sz of [-1.82, 1.82]) {
          const post = new THREE.Mesh(postGeo, mats.timberLogMat);
          post.position.set(sx, 0.24, sz);
          root.add(post);
        }
      }
      break;
    }

    case 'wall': {
      const sill = new THREE.Mesh(
        getGeo('s_wall_sill', () => new THREE.BoxGeometry(4.0, 0.35, 0.38)),
        mats.graniteMat
      );
      sill.position.y = 0.175;
      root.add(sill);
      const logGeo = getGeo('s_wall_log', () => new THREE.CylinderGeometry(0.17, 0.17, 3.96, 6));
      for (let i = 0; i < 7; i++) {
        const log = new THREE.Mesh(logGeo, mats.timberLogMat);
        log.rotation.z = Math.PI / 2;
        log.position.y = 0.52 + i * 0.34;
        root.add(log);
      }
      const postGeo = getGeo('s_wall_post', () => new THREE.BoxGeometry(0.24, 2.95, 0.42));
      for (const sx of [-1.9, 1.9]) {
        const post = new THREE.Mesh(postGeo, mats.timberPlankMat);
        post.position.set(sx, 1.475, 0);
        root.add(post);
      }
      break;
    }

    case 'window_wall': {
      const sill = new THREE.Mesh(
        getGeo('s_wall_sill', () => new THREE.BoxGeometry(4.0, 0.35, 0.38)),
        mats.graniteMat
      );
      sill.position.y = 0.175;
      const lower = new THREE.Mesh(
        getGeo('s_win_lower', () => new THREE.BoxGeometry(3.9, 0.85, 0.3)),
        mats.timberLogMat
      );
      lower.position.y = 0.775;
      const upper = new THREE.Mesh(
        getGeo('s_win_upper', () => new THREE.BoxGeometry(3.9, 0.7, 0.3)),
        mats.timberLogMat
      );
      upper.position.y = 2.6;
      const sideGeo = getGeo('s_win_side', () => new THREE.BoxGeometry(1.15, 1.15, 0.32));
      const leftSide = new THREE.Mesh(sideGeo, mats.timberPlankMat);
      leftSide.position.set(-1.38, 1.75, 0);
      const rightSide = new THREE.Mesh(sideGeo, mats.timberPlankMat);
      rightSide.position.set(1.38, 1.75, 0);
      const sillTrim = new THREE.Mesh(
        getGeo('s_win_trim', () => new THREE.BoxGeometry(1.65, 0.08, 0.42)),
        mats.timberPlankMat
      );
      sillTrim.position.set(0, 1.22, 0);
      root.add(sill, lower, upper, leftSide, rightSide, sillTrim);
      break;
    }

    case 'doorway': {
      const jambGeo = getGeo('s_door_jamb', () => new THREE.BoxGeometry(1.3, 2.9, 0.34));
      const leftJamb = new THREE.Mesh(jambGeo, mats.timberLogMat);
      leftJamb.position.set(-1.35, 1.45, 0);
      const rightJamb = new THREE.Mesh(jambGeo, mats.timberLogMat);
      rightJamb.position.set(1.35, 1.45, 0);
      const lintel = new THREE.Mesh(
        getGeo('s_door_lintel', () => new THREE.BoxGeometry(1.4, 0.65, 0.36)),
        mats.timberLogMat
      );
      lintel.position.set(0, 2.58, 0);
      root.add(leftJamb, rightJamb, lintel);

      doorPivot = new THREE.Group();
      doorPivot.position.set(-0.65, 0, 0);
      const doorLeaf = new THREE.Mesh(
        getGeo('s_door_leaf', () => new THREE.BoxGeometry(1.26, 2.22, 0.1)),
        mats.timberPlankMat
      );
      doorLeaf.position.set(0.63, 1.11, 0);
      const strapGeo = getGeo('s_door_strap', () => new THREE.BoxGeometry(0.95, 0.08, 0.12));
      const strapTop = new THREE.Mesh(strapGeo, mats.darkIronMat);
      strapTop.position.set(0.48, 1.75, 0);
      const strapBot = new THREE.Mesh(strapGeo, mats.darkIronMat);
      strapBot.position.set(0.48, 0.55, 0);
      const handle = new THREE.Mesh(
        getGeo('s_door_handle', () => new THREE.SphereGeometry(0.06, 6, 6)),
        mats.copperOreMat
      );
      handle.position.set(1.12, 1.05, 0.08);
      doorPivot.add(doorLeaf, strapTop, strapBot, handle);
      doorPivot.rotation.y = s.doorOpen ? -Math.PI * 0.48 : 0;
      root.add(doorPivot);
      break;
    }

    case 'roof': {
      const beam = new THREE.Mesh(
        getGeo('s_roof_beam', () => new THREE.BoxGeometry(4.1, 0.18, 0.22)),
        mats.timberLogMat
      );
      beam.position.y = 0.95;
      const slopeGeo = getGeo('s_roof_slope', () => new THREE.BoxGeometry(4.2, 0.14, 2.45));
      const slopeL = new THREE.Mesh(slopeGeo, mats.shingleMat);
      slopeL.position.set(0, 0.48, -1.06);
      slopeL.rotation.x = 0.42;
      const slopeR = new THREE.Mesh(slopeGeo, mats.shingleMat);
      slopeR.position.set(0, 0.48, 1.06);
      slopeR.rotation.x = -0.42;
      root.add(beam, slopeL, slopeR);
      break;
    }

    case 'campfire': {
      const stoneGeo = getGeo('s_camp_stone', () => new THREE.DodecahedronGeometry(0.18, 0));
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2;
        const stone = new THREE.Mesh(stoneGeo, mats.graniteMat);
        stone.position.set(Math.cos(ang) * 0.65, 0.1, Math.sin(ang) * 0.65);
        root.add(stone);
      }
      const logGeo = getGeo('s_camp_log', () => new THREE.CylinderGeometry(0.08, 0.09, 0.95, 6));
      for (let i = 0; i < 3; i++) {
        const log = new THREE.Mesh(logGeo, mats.barkMat);
        log.position.y = 0.18;
        log.rotation.z = Math.PI / 2 - 0.35;
        log.rotation.y = (i / 3) * Math.PI;
        root.add(log);
      }
      flameGroup = new THREE.Group();
      flameGroup.position.y = 0.22;
      const outerMat = getMat('s_flame_out', () =>
        new THREE.MeshBasicMaterial({ color: 0xff6b1a, transparent: true, opacity: 0.85 })
      );
      const innerMat = getMat('s_flame_in', () => new THREE.MeshBasicMaterial({ color: 0xfef08a }));
      const outerFlame = new THREE.Mesh(
        getGeo('s_flame_out_geo', () => new THREE.ConeGeometry(0.24, 0.65, 6)),
        outerMat
      );
      outerFlame.position.y = 0.28;
      const innerFlame = new THREE.Mesh(
        getGeo('s_flame_in_geo', () => new THREE.ConeGeometry(0.13, 0.42, 5)),
        innerMat
      );
      innerFlame.position.y = 0.2;
      flameGroup.add(outerFlame, innerFlame);
      root.add(flameGroup);

      pointLight = new THREE.PointLight(0xff8c32, 5.5, 22, 1.5);
      pointLight.position.y = 0.9;
      root.add(pointLight);
      break;
    }

    case 'torch_post': {
      const post = new THREE.Mesh(
        getGeo('s_tpost', () => new THREE.CylinderGeometry(0.09, 0.12, 2.8, 6)),
        mats.timberLogMat
      );
      post.position.y = 1.4;
      const arm = new THREE.Mesh(
        getGeo('s_tarm', () => new THREE.BoxGeometry(0.55, 0.09, 0.09)),
        mats.darkIronMat
      );
      arm.position.set(0.24, 2.7, 0);
      const lanternMat = getMat('s_lantern_mat', () => new THREE.MeshBasicMaterial({ color: 0xfde047 }));
      const lantern = new THREE.Mesh(
        getGeo('s_tlantern', () => new THREE.CylinderGeometry(0.14, 0.11, 0.32, 6)),
        lanternMat
      );
      lantern.position.set(0.45, 2.48, 0);
      const cap = new THREE.Mesh(
        getGeo('s_tcap', () => new THREE.ConeGeometry(0.18, 0.14, 6)),
        mats.darkIronMat
      );
      cap.position.set(0.45, 2.68, 0);
      root.add(post, arm, lantern, cap);

      pointLight = new THREE.PointLight(0xffcf6e, 6.2, 24, 1.45);
      pointLight.position.set(0.45, 2.45, 0);
      root.add(pointLight);
      break;
    }

    case 'workbench': {
      const lv = s.level ?? 1;
      const top = new THREE.Mesh(
        getGeo('s_wb_top', () => new THREE.BoxGeometry(1.9, 0.14, 0.95)),
        lv >= 3 ? mats.darkIronMat : mats.timberPlankMat
      );
      top.position.y = 0.92;
      root.add(top);
      const legGeo = getGeo('s_wb_leg', () => new THREE.BoxGeometry(0.12, 0.9, 0.12));
      for (const lx of [-0.82, 0.82]) {
        for (const lz of [-0.38, 0.38]) {
          const leg = new THREE.Mesh(legGeo, lv >= 2 ? mats.graniteMat : mats.timberLogMat);
          leg.position.set(lx, 0.45, lz);
          root.add(leg);
        }
      }
      const anvil = new THREE.Mesh(
        getGeo('s_wb_anvil', () => new THREE.BoxGeometry(0.45, 0.24, 0.24)),
        lv >= 2 ? mats.ironOreMat : mats.darkIronMat
      );
      anvil.position.set(-0.42, 1.1, 0);
      const horn = new THREE.Mesh(
        getGeo('s_wb_horn', () => new THREE.ConeGeometry(0.1, 0.26, 5)),
        lv >= 2 ? mats.ironOreMat : mats.darkIronMat
      );
      horn.rotation.z = Math.PI / 2;
      horn.position.set(-0.72, 1.14, 0);
      const tool = new THREE.Mesh(
        getGeo('s_wb_tool', () => new THREE.CylinderGeometry(0.03, 0.03, 0.5, 5)),
        mats.ironOreMat
      );
      tool.rotation.z = Math.PI / 2;
      tool.position.set(0.35, 1.02, 0.12);
      root.add(anvil, horn, tool);

      if (lv >= 2) {
        const hearth = new THREE.Mesh(
          getGeo('s_wb_hearth', () => new THREE.BoxGeometry(0.55, 0.26, 0.55)),
          mats.graniteMat
        );
        hearth.position.set(0.48, 1.1, -0.14);
        const emberMat = getMat('s_wb_ember_mat', () => new THREE.MeshBasicMaterial({ color: 0xf97316 }));
        const ember = new THREE.Mesh(
          getGeo('s_wb_ember', () => new THREE.DodecahedronGeometry(0.14, 0)),
          emberMat
        );
        ember.position.set(0.48, 1.24, -0.14);
        root.add(hearth, ember);
      }

      if (lv >= 3) {
        const spire = new THREE.Mesh(
          getGeo('s_wb_spire', () => new THREE.OctahedronGeometry(0.18, 0)),
          mats.crystalOreMat
        );
        spire.position.set(0, 1.38, 0);
        spinGroup = new THREE.Group();
        spinGroup.position.set(0, 1.38, 0);
        spire.position.set(0, 0, 0);
        spinGroup.add(spire);
        root.add(spinGroup);

        pointLight = new THREE.PointLight(lv >= 4 ? 0xfbbf24 : 0x38bdf8, 4.2, 14, 1.6);
        pointLight.position.set(0, 1.6, 0);
        root.add(pointLight);
      }

      if (lv >= 4) {
        const rim = new THREE.Mesh(
          getGeo('s_wb_rim', () => new THREE.BoxGeometry(1.98, 0.06, 1.02)),
          mats.copperOreMat
        );
        rim.position.y = 0.88;
        const crownMat = getMat('s_wb_crown', () => new THREE.MeshBasicMaterial({ color: 0xfbbf24 }));
        const ring = new THREE.Mesh(
          getGeo('s_wb_ring', () => new THREE.TorusGeometry(0.28, 0.03, 6, 16)),
          crownMat
        );
        ring.rotation.x = Math.PI / 2;
        ring.position.set(0, 1.38, 0);
        root.add(rim, ring);
      }
      break;
    }

    case 'spike_trap': {
      const base = new THREE.Mesh(
        getGeo('s_spk_base', () => new THREE.BoxGeometry(2.4, 0.22, 0.55)),
        mats.timberLogMat
      );
      base.position.y = 0.11;
      root.add(base);
      const stakeGeo = getGeo('s_spk_stake', () => new THREE.CylinderGeometry(0.04, 0.085, 1.35, 6));
      const tipGeo = getGeo('s_spk_tip', () => new THREE.ConeGeometry(0.045, 0.22, 5));
      for (let i = -2; i <= 2; i++) {
        const stake = new THREE.Mesh(stakeGeo, mats.timberPlankMat);
        stake.position.set(i * 0.46, 0.65, 0.12);
        stake.rotation.x = 0.58;
        const tip = new THREE.Mesh(tipGeo, mats.ironOreMat);
        tip.position.set(i * 0.46, 1.15, 0.49);
        tip.rotation.x = 0.58;
        root.add(stake, tip);
      }
      break;
    }

    case 'shrine_t1':
    case 'shrine_t2':
    case 'shrine_t3': {
      const tier = s.type === 'shrine_t3' ? 3 : s.type === 'shrine_t2' ? 2 : 1;
      const baseMat = tier === 1 ? mats.graniteMat : tier === 2 ? mats.darkIronMat : mats.coalOreMat;
      const accentMat = tier === 1 ? mats.copperOreMat : tier === 2 ? mats.ironOreMat : mats.crystalOreMat;
      const glowColor = tier === 1 ? 0xf59e0b : tier === 2 ? 0xef4444 : 0x38bdf8;
      const glowMat = getMat(`shrine_glow_${tier}`, () => new THREE.MeshBasicMaterial({ color: glowColor }));

      const plinth = new THREE.Mesh(
        getGeo('s_shr_plinth', () => new THREE.CylinderGeometry(1.1, 1.28, 0.34, 8)),
        baseMat
      );
      plinth.position.y = 0.17;
      const pedestal = new THREE.Mesh(
        getGeo('s_shr_ped', () => new THREE.CylinderGeometry(0.36, 0.48, 0.92, 6)),
        accentMat
      );
      pedestal.position.y = 0.8;
      root.add(plinth, pedestal);

      const pillarGeo = getGeo('s_shr_pil', () => new THREE.BoxGeometry(0.18, 0.95, 0.18));
      for (let i = 0; i < 4; i++) {
        const ang = (i / 4) * Math.PI * 2 + Math.PI / 4;
        const pillar = new THREE.Mesh(pillarGeo, baseMat);
        pillar.position.set(Math.cos(ang) * 0.82, 0.72, Math.sin(ang) * 0.82);
        const cap = new THREE.Mesh(
          getGeo('s_shr_cap', () => new THREE.ConeGeometry(0.14, 0.24, 4)),
          glowMat
        );
        cap.position.set(Math.cos(ang) * 0.82, 1.32, Math.sin(ang) * 0.82);
        root.add(pillar, cap);
      }

      spinGroup = new THREE.Group();
      spinGroup.position.set(0, 1.65, 0);
      const relic = new THREE.Mesh(
        getGeo('s_shr_relic', () => new THREE.OctahedronGeometry(0.28, 0)),
        glowMat
      );
      const halo = new THREE.Mesh(
        getGeo('s_shr_halo', () => new THREE.TorusGeometry(0.42, 0.035, 6, 16)),
        accentMat
      );
      halo.rotation.x = Math.PI / 3;
      spinGroup.add(relic, halo);
      root.add(spinGroup);

      pointLight = new THREE.PointLight(glowColor, 5.5, 18, 1.5);
      pointLight.position.set(0, 1.7, 0);
      root.add(pointLight);
      break;
    }
  }

  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });

  return { root, doorPivot, flameGroup, spinGroup, pointLight };
}
