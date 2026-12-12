import * as THREE from 'three';
import type {
  AnimalKind,
  ItemId,
  ResourceNodeKind,
  StructureState,
  VillagerLifeStage,
  VillagerProfession,
  ZombieVariant,
} from '../../shared/types.ts';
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
  shieldMount: THREE.Group;
  armorChestMount: THREE.Group;
  armorHelmMount: THREE.Group;
  flashlight: THREE.SpotLight | null;
  torchLight: THREE.PointLight | null;
  contactShadow: THREE.Mesh;
  currentWeaponId: ItemId | null;
  currentShieldId: ItemId | null;
  currentArmorId: ItemId | null;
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

export interface AnimalRig {
  root: THREE.Group;
  body: THREE.Group;
  head: THREE.Group;
  legs: THREE.Group[];
  adultFeature?: THREE.Group;
  loveBadge: THREE.Mesh;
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
  cookingVisualGroup?: THREE.Group;
}

export interface VillagerRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  headGroup: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  toolMount: THREE.Group;
  hpBarFill: THREE.Mesh;
  hpBarGroup: THREE.Group;
  contactShadow: THREE.Mesh;
}

export interface BoatRig {
  root: THREE.Group;
  hullGroup: THREE.Group;
  leftOar: THREE.Group;
  rightOar: THREE.Group;
  lanternGlow: THREE.Mesh;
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

    case 'wood_shield': {
      const board = new THREE.Mesh(
        getGeo('w_wshield_board', () => new THREE.CylinderGeometry(0.28, 0.28, 0.04, 12)),
        mats.timberPlankMat
      );
      board.rotation.x = Math.PI / 2;
      const rim = new THREE.Mesh(
        getGeo('w_wshield_rim', () => new THREE.TorusGeometry(0.28, 0.024, 6, 14)),
        darkMetal
      );
      const boss = new THREE.Mesh(
        getGeo('w_wshield_boss', () => new THREE.SphereGeometry(0.065, 7, 6)),
        copperMat
      );
      boss.position.z = 0.025;
      g.add(board, rim, boss);
      break;
    }

    case 'iron_shield': {
      const plate = new THREE.Mesh(
        getGeo('w_ishield_plate', () => new THREE.BoxGeometry(0.46, 0.62, 0.045)),
        steelMat
      );
      const trim = new THREE.Mesh(
        getGeo('w_ishield_trim', () => new THREE.BoxGeometry(0.5, 0.66, 0.025)),
        darkMetal
      );
      trim.position.z = -0.01;
      const crest = new THREE.Mesh(
        getGeo('w_ishield_crest', () => new THREE.OctahedronGeometry(0.07, 0)),
        mats.crystalOreMat
      );
      crest.position.z = 0.035;
      g.add(plate, trim, crest);
      break;
    }

    case 'berries': {
      const berryMat = getMat('w_berry_mat', () => new THREE.MeshStandardMaterial({ color: 0xe11d48, roughness: 0.4 }));
      const leafMat = getMat('w_berry_leaf', () => new THREE.MeshStandardMaterial({ color: 0x4d7c0f, roughness: 0.8 }));
      const bGeo = getGeo('w_berry_orb', () => new THREE.SphereGeometry(0.045, 6, 5));
      for (const [bx, by, bz] of [
        [0, 0.1, 0],
        [0.05, 0.07, 0.03],
        [-0.05, 0.08, 0.02],
        [0.01, 0.14, -0.04],
      ]) {
        const b = new THREE.Mesh(bGeo, berryMat);
        b.position.set(bx, by, bz);
        g.add(b);
      }
      const leaf = new THREE.Mesh(getGeo('w_berry_lf', () => new THREE.BoxGeometry(0.11, 0.02, 0.06)), leafMat);
      leaf.position.set(0, 0.16, 0);
      g.add(leaf);
      break;
    }

    case 'raw_meat':
    case 'cooked_meat':
    case 'jerky': {
      const isCooked = itemId !== 'raw_meat';
      const meatMat = getMat(`w_meat_${itemId}`, () =>
        new THREE.MeshStandardMaterial({
          color: itemId === 'jerky' ? 0x5c2c16 : isCooked ? 0x7c3f1d : 0xdc2626,
          roughness: 0.65,
        })
      );
      const slab = new THREE.Mesh(
        getGeo('w_meat_slab', () => new THREE.BoxGeometry(0.18, 0.065, 0.13)),
        meatMat
      );
      slab.position.y = 0.08;
      const bone = new THREE.Mesh(
        getGeo('w_meat_bone', () => new THREE.CylinderGeometry(0.018, 0.018, 0.12, 6)),
        getMat('w_bone_mat', () => new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.5 }))
      );
      bone.rotation.z = Math.PI / 2;
      bone.position.set(0.1, 0.08, 0);
      g.add(slab, bone);
      break;
    }

    case 'hearty_stew': {
      const bowl = new THREE.Mesh(
        getGeo('w_stew_bowl', () => new THREE.CylinderGeometry(0.12, 0.075, 0.1, 8)),
        handleMat
      );
      bowl.position.y = 0.08;
      const broth = new THREE.Mesh(
        getGeo('w_stew_broth', () => new THREE.CylinderGeometry(0.105, 0.105, 0.02, 8)),
        getMat('w_stew_mat', () => new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.3 }))
      );
      broth.position.y = 0.12;
      g.add(bowl, broth);
      break;
    }

    case 'fishing_rod': {
      const pole = new THREE.Mesh(
        getGeo('w_frod_pole', () => new THREE.CylinderGeometry(0.01, 0.022, 1.38, 6)),
        handleMat
      );
      pole.position.y = 0.66;
      const tip = new THREE.Mesh(
        getGeo('w_frod_tip', () => new THREE.CylinderGeometry(0.005, 0.01, 0.48, 5)),
        mats.crateMat
      );
      tip.position.set(0, 1.54, -0.04);
      tip.rotation.x = 0.18;
      const reel = new THREE.Mesh(
        getGeo('w_frod_reel', () => new THREE.CylinderGeometry(0.036, 0.036, 0.045, 7)),
        darkMetal
      );
      reel.rotation.z = Math.PI / 2;
      reel.position.set(0.03, 0.22, -0.02);
      const bobberHook = new THREE.Mesh(
        getGeo('w_frod_bob', () => new THREE.SphereGeometry(0.026, 6, 5)),
        getMat('w_frod_bob_mat', () => new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.35 }))
      );
      bobberHook.position.set(0, 1.72, -0.1);
      g.add(pole, tip, reel, bobberHook);
      break;
    }

    case 'raw_fish':
    case 'cooked_fish': {
      const fishMat = getMat(`w_fish_${itemId}`, () =>
        new THREE.MeshStandardMaterial({
          color: itemId === 'cooked_fish' ? 0xd97706 : 0x38bdf8,
          roughness: itemId === 'cooked_fish' ? 0.55 : 0.25,
          metalness: itemId === 'cooked_fish' ? 0.05 : 0.2,
        })
      );
      const body = new THREE.Mesh(
        getGeo('w_fish_body', () => new THREE.SphereGeometry(0.08, 7, 6)),
        fishMat
      );
      body.scale.set(0.62, 0.9, 1.85);
      body.position.y = 0.1;
      const tail = new THREE.Mesh(
        getGeo('w_fish_tail', () => new THREE.ConeGeometry(0.06, 0.1, 4)),
        fishMat
      );
      tail.rotation.x = Math.PI / 2;
      tail.position.set(0, 0.1, 0.16);
      g.add(body, tail);
      break;
    }

    case 'boat': {
      const hull = new THREE.Mesh(
        getGeo('w_boat_hull', () => new THREE.BoxGeometry(0.16, 0.08, 0.34)),
        mats.timberLogMat
      );
      hull.position.set(0, 0.1, -0.04);
      const seat = new THREE.Mesh(
        getGeo('w_boat_seat', () => new THREE.BoxGeometry(0.14, 0.025, 0.06)),
        mats.timberPlankMat
      );
      seat.position.set(0, 0.14, -0.04);
      const bow = new THREE.Mesh(
        getGeo('w_boat_bow', () => new THREE.ConeGeometry(0.085, 0.12, 4)),
        mats.timberLogMat
      );
      bow.rotation.x = Math.PI / 2;
      bow.rotation.y = Math.PI / 4;
      bow.position.set(0, 0.1, 0.17);
      const paddle = new THREE.Mesh(
        getGeo('w_boat_paddle', () => new THREE.CylinderGeometry(0.012, 0.012, 0.34, 6)),
        mats.timberPlankMat
      );
      paddle.rotation.z = 0.45;
      paddle.position.set(0.08, 0.16, 0);
      g.add(hull, seat, bow, paddle);
      break;
    }

    case 'hands':
    case 'arrow':
    case 'bolt':
    case 'ammo':
    case 'armor_leather':
    case 'armor_copper':
    case 'armor_iron':
    case 'armor_cobalt':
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
      roughness: 0.88,
      metalness: 0.0,
      envMapIntensity: 0.1,
    })
  );
  const helmetMat = getMat('p_helmet_matte', () =>
    new THREE.MeshStandardMaterial({
      color: 0x2b323c,
      roughness: 0.92,
      metalness: 0.04,
      envMapIntensity: 0.08,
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
  const armorChestMount = new THREE.Group();
  const armorHelmMount = new THREE.Group();
  bodyGroup.add(torso, belt, pack, armorChestMount);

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
    helmetMat
  );
  helmet.position.y = 0.18;
  const lampLens = new THREE.Mesh(
    getGeo('p_lamp_lens', () => new THREE.CylinderGeometry(0.035, 0.035, 0.04, 6)),
    lampMat
  );
  lampLens.rotation.x = Math.PI / 2;
  lampLens.position.set(0, 0.27, 0.16);
  headGroup.add(neck, skull, helmet, lampLens, armorHelmMount);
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

  const shieldMount = new THREE.Group();
  shieldMount.position.set(-0.08, -0.42, 0.14);
  leftArm.add(shieldMount);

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

    torchLight = new THREE.PointLight(0xff943d, 0, 26, 1.35);
    torchLight.position.set(0.32, 1.5, 0.55);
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
    shieldMount,
    armorChestMount,
    armorHelmMount,
    flashlight,
    torchLight,
    contactShadow,
    currentWeaponId: null,
    currentShieldId: null,
    currentArmorId: null,
  };
}

export function applyArmorVisual(
  rig: CharacterRig,
  armorId: ItemId | null,
  mats: MaterialLibrary
): void {
  if (rig.currentArmorId === armorId) return;
  rig.currentArmorId = armorId;
  rig.armorChestMount.clear();
  rig.armorHelmMount.clear();
  if (!armorId) return;

  const mat =
    armorId === 'armor_cobalt'
      ? mats.crystalOreMat
      : armorId === 'armor_iron'
        ? mats.ironOreMat
        : armorId === 'armor_copper'
          ? mats.copperOreMat
          : getMat('armor_hide_mat', () => new THREE.MeshStandardMaterial({ color: 0x854d0e, roughness: 0.85 }));

  const chest = new THREE.Mesh(
    getGeo('p_armor_chest', () => new THREE.BoxGeometry(0.49, 0.44, 0.36)),
    mat
  );
  chest.position.set(0, 1.17, 0);
  const pauldronGeo = getGeo('p_armor_pauldron', () => new THREE.SphereGeometry(0.11, 6, 5));
  const pL = new THREE.Mesh(pauldronGeo, mat);
  pL.position.set(-0.29, 1.41, 0);
  const pR = new THREE.Mesh(pauldronGeo, mat);
  pR.position.set(0.29, 1.41, 0);
  rig.armorChestMount.add(chest, pL, pR);

  const helmMat =
    armorId === 'armor_cobalt'
      ? getMat('armor_cobalt_helm', () =>
          new THREE.MeshStandardMaterial({
            color: 0x38bdf8,
            emissive: 0x0284c7,
            emissiveIntensity: 0.35,
            roughness: 0.58,
            metalness: 0.25,
            envMapIntensity: 0.16,
          })
        )
      : armorId === 'armor_iron'
        ? getMat('armor_iron_helm', () =>
            new THREE.MeshStandardMaterial({ color: 0x9aa6b5, roughness: 0.68, metalness: 0.35, envMapIntensity: 0.16 })
          )
        : armorId === 'armor_copper'
          ? getMat('armor_copper_helm', () =>
              new THREE.MeshStandardMaterial({ color: 0xc96a3a, roughness: 0.68, metalness: 0.32, envMapIntensity: 0.16 })
            )
          : mat;

  const helm = new THREE.Mesh(
    getGeo('p_armor_helm', () => new THREE.SphereGeometry(0.19, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.58)),
    helmMat
  );
  helm.position.set(0, 0.185, 0);
  rig.armorHelmMount.add(helm);
}

export function createFirstPersonRig(mats: MaterialLibrary): {
  group: THREE.Group;
  armGroup: THREE.Group;
  weaponMount: THREE.Group;
  shieldGroup: THREE.Group;
  shieldMount: THREE.Group;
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

  const shieldGroup = new THREE.Group();
  shieldGroup.position.set(-0.38, -0.34, -0.52);
  const shieldMount = new THREE.Group();
  shieldMount.rotation.y = 0.25;
  shieldGroup.add(shieldMount);

  group.add(armGroup, shieldGroup);

  group.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      o.castShadow = false;
      o.receiveShadow = false;
    }
  });

  void mats;
  return { group, armGroup, weaponMount, shieldGroup, shieldMount };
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
          : variant === 'golem'
            ? 1.52
            : variant === 'brute'
              ? 1.38
              : variant === 'howler'
                ? 1.12
                : variant === 'stalker'
                  ? 0.94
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
          : variant === 'golem'
            ? 0x333842
            : variant === 'howler'
              ? 0x94a3b8
              : variant === 'stalker'
                ? 0x1e1b2e
                : variant === 'spitter'
                  ? 0x3a6b43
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
          : variant === 'golem'
            ? 0x1f242c
            : variant === 'howler'
              ? 0x475569
              : variant === 'stalker'
                ? 0x110e1c
                : variant === 'spitter'
                  ? 0x1e3a24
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
          : variant === 'golem'
            ? 0xf97316
            : variant === 'howler'
              ? 0x38bdf8
              : variant === 'stalker'
                ? 0xc084fc
                : variant === 'spitter'
                  ? 0x22c55e
                  : variant === 'runner'
                    ? 0xff2e2e
                    : variant === 'brute'
                      ? 0xff9f1c
                      : 0xeab308;

  const skinMat = getMat(`z_skin_${variant}`, () =>
    new THREE.MeshStandardMaterial({
      color: skinColor,
      roughness: 0.78,
      metalness: variant === 'boss_t2' || variant === 'golem' ? 0.25 : 0.04,
    })
  );
  const clothMat = getMat(`z_cloth_${variant}`, () =>
    new THREE.MeshStandardMaterial({
      color: clothColor,
      roughness: 0.85,
      metalness: isBoss || variant === 'golem' ? 0.28 : 0.02,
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
  torso.rotation.x =
    variant === 'stalker' ? 0.36 : variant === 'runner' ? 0.28 : isBoss ? 0.1 : 0.16;
  const chest = new THREE.Mesh(
    getGeo('z_chest', () => new THREE.CapsuleGeometry(0.22, 0.42, 3, 7)),
    clothMat
  );
  chest.scale.set(
    isBoss || variant === 'golem' ? 1.38 : variant === 'brute' ? 1.25 : 1.0,
    1,
    isBoss || variant === 'golem' ? 0.82 : 0.72
  );
  chest.position.y = 0.3;
  torso.add(chest);

  if (variant === 'brute' || variant === 'golem' || isBoss) {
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

  if (isBoss || variant === 'golem') {
    const core = new THREE.Mesh(
      getGeo('z_boss_core', () => new THREE.OctahedronGeometry(0.11, 0)),
      eyeMat
    );
    core.position.set(0, 0.34, 0.18);
    torso.add(core);
  }

  if (variant === 'spitter') {
    const sacGeo = getGeo('z_spit_sac', () => new THREE.SphereGeometry(0.11, 6, 5));
    const sac1 = new THREE.Mesh(sacGeo, eyeMat);
    sac1.position.set(-0.08, 0.42, -0.15);
    const sac2 = new THREE.Mesh(sacGeo, eyeMat);
    sac2.position.set(0.1, 0.28, -0.14);
    torso.add(sac1, sac2);
  } else if (variant === 'stalker') {
    const spineGeo = getGeo('z_stalk_spine', () => new THREE.ConeGeometry(0.035, 0.16, 4));
    for (let i = 0; i < 3; i++) {
      const sp = new THREE.Mesh(spineGeo, eyeMat);
      sp.position.set(0, 0.25 + i * 0.14, -0.17);
      sp.rotation.x = -0.8;
      torso.add(sp);
    }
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

  if (isBoss || variant === 'howler') {
    const hornGeo = getGeo('z_boss_horn', () => new THREE.ConeGeometry(0.045, 0.24, 5));
    const hornMat =
      variant === 'boss_t3' || variant === 'howler'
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
        const glow = new THREE.PointLight(0x38bdf8, 0.75, 5.5, 1.8);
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

export function updateCampfireCookingVisual(
  rig: StructureRig,
  s: StructureState,
  mats: MaterialLibrary
): void {
  const group = rig.cookingVisualGroup;
  if (!group) return;
  group.clear();
  if (s.isBlueprint || !s.cooking) return;

  const isReady = Boolean(s.cooking.ready);
  const recipe = s.cooking.recipeId;

  if (recipe === 'hearty_stew') {
    const potMat = getMat('s_camp_pot_mat', () =>
      new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.65, metalness: 0.35 })
    );
    const stewMat = getMat(isReady ? 's_camp_stew_ready' : 's_camp_stew_raw', () =>
      new THREE.MeshStandardMaterial({
        color: isReady ? 0xea580c : 0xb91c1c,
        roughness: 0.5,
      })
    );
    const pot = new THREE.Mesh(
      getGeo('s_camp_pot', () => new THREE.CylinderGeometry(0.24, 0.2, 0.24, 8)),
      potMat
    );
    pot.position.y = -0.1;
    const broth = new THREE.Mesh(
      getGeo('s_camp_broth', () => new THREE.CylinderGeometry(0.21, 0.21, 0.04, 8)),
      stewMat
    );
    broth.position.y = 0.01;
    group.add(pot, broth);
    return;
  }

  if (recipe === 'cooked_fish') {
    const fishMat = getMat(isReady ? 's_camp_fish_cooked' : 's_camp_fish_raw', () =>
      new THREE.MeshStandardMaterial({
        color: isReady ? 0xd97706 : 0x7dd3fc,
        roughness: 0.65,
      })
    );
    const body = new THREE.Mesh(
      getGeo('s_camp_fish_body', () => new THREE.SphereGeometry(0.14, 7, 6)),
      fishMat
    );
    body.scale.set(2.1, 0.65, 0.85);
    const tail = new THREE.Mesh(
      getGeo('s_camp_fish_tail', () => new THREE.ConeGeometry(0.1, 0.16, 4)),
      fishMat
    );
    tail.rotation.z = -Math.PI / 2;
    tail.position.x = 0.3;
    group.add(body, tail);
    return;
  }

  if (recipe === 'jerky') {
    const jerkyMat = getMat(isReady ? 's_camp_jerky_cooked' : 's_camp_jerky_raw', () =>
      new THREE.MeshStandardMaterial({
        color: isReady ? 0x78350f : 0xdc2626,
        roughness: 0.78,
      })
    );
    const stripGeo = getGeo('s_camp_jerky_strip', () => new THREE.BoxGeometry(0.11, 0.26, 0.05));
    for (const sx of [-0.16, 0, 0.16]) {
      const strip = new THREE.Mesh(stripGeo, jerkyMat);
      strip.position.set(sx, -0.09, 0);
      group.add(strip);
    }
    return;
  }

  // Default: Steak / Roasted Meat cut skewered over the spit
  const meatMat = getMat(isReady ? 's_camp_steak_cooked' : 's_camp_steak_raw', () =>
    new THREE.MeshStandardMaterial({
      color: isReady ? 0x92400e : 0xef4444,
      roughness: 0.72,
    })
  );
  const steak = new THREE.Mesh(
    getGeo('s_camp_steak', () => new THREE.BoxGeometry(0.38, 0.18, 0.22)),
    meatMat
  );
  steak.castShadow = true;
  group.add(steak);
  void mats;
}

export function createStructureMesh(s: StructureState, mats: MaterialLibrary): StructureRig {
  const root = new THREE.Group();
  root.position.set(s.pos.x, s.pos.y, s.pos.z);
  root.rotation.y = s.rotY;

  let doorPivot: THREE.Group | undefined;
  let flameGroup: THREE.Group | undefined;
  let spinGroup: THREE.Group | undefined;
  let pointLight: THREE.PointLight | undefined;
  let cookingVisualGroup: THREE.Group | undefined;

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

    case 'stairs': {
      // Sloped 4m x 4m timber staircase ascending from +Z (y=0) to -Z (y=2.88)
      const stringerGeo = getGeo('s_stair_str', () => new THREE.BoxGeometry(0.18, 0.22, 4.82));
      const strAngle = Math.atan2(2.88, 3.85);
      for (const sx of [-1.76, 1.76]) {
        const stringer = new THREE.Mesh(stringerGeo, mats.timberLogMat);
        stringer.position.set(sx, 1.44, 0);
        stringer.rotation.x = strAngle;
        root.add(stringer);
      }
      const treadGeo = getGeo('s_stair_tread', () => new THREE.BoxGeometry(3.62, 0.16, 0.62));
      const riserGeo = getGeo('s_stair_riser', () => new THREE.BoxGeometry(3.52, 0.26, 0.1));
      for (let i = 0; i < 7; i++) {
        const frac = i / 6;
        const sz = 1.66 - frac * 3.32;
        const sy = 0.2 + frac * 2.52;
        const tread = new THREE.Mesh(treadGeo, mats.timberPlankMat);
        tread.position.set(0, sy, sz);
        const riser = new THREE.Mesh(riserGeo, mats.timberLogMat);
        riser.position.set(0, sy - 0.12, sz + 0.26);
        root.add(tread, riser);
      }
      const postGeo = getGeo('s_stair_post', () => new THREE.BoxGeometry(0.16, 0.92, 0.16));
      for (const sx of [-1.82, 1.82]) {
        const lowPost = new THREE.Mesh(postGeo, mats.timberLogMat);
        lowPost.position.set(sx, 0.46, 1.82);
        const highPost = new THREE.Mesh(postGeo, mats.timberLogMat);
        highPost.position.set(sx, 3.25, -1.82);
        const rail = new THREE.Mesh(
          getGeo('s_stair_rail', () => new THREE.CylinderGeometry(0.055, 0.055, 4.7, 6)),
          mats.timberPlankMat
        );
        rail.rotation.x = Math.PI / 2 - strAngle;
        rail.position.set(sx, 2.15, 0);
        root.add(lowPost, highPost, rail);
      }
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
      // Cooking spit posts & iron crossbar over flames
      const spitPostGeo = getGeo('s_camp_spit_post', () => new THREE.CylinderGeometry(0.045, 0.055, 1.05, 5));
      for (const sx of [-0.78, 0.78]) {
        const post = new THREE.Mesh(spitPostGeo, mats.timberLogMat);
        post.position.set(sx, 0.52, 0);
        root.add(post);
      }
      const spitBar = new THREE.Mesh(
        getGeo('s_camp_spit_bar', () => new THREE.CylinderGeometry(0.025, 0.025, 1.66, 6)),
        mats.darkIronMat
      );
      spitBar.rotation.z = Math.PI / 2;
      spitBar.position.set(0, 0.92, 0);
      root.add(spitBar);

      cookingVisualGroup = new THREE.Group();
      cookingVisualGroup.position.set(0, 0.92, 0);
      root.add(cookingVisualGroup);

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

      updateCampfireCookingVisual({ root, cookingVisualGroup }, s, mats);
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

    case 'bed': {
      const quiltMat = getMat(`s_bed_quilt_${s.claimedBy ? 'claimed' : 'open'}`, () =>
        new THREE.MeshStandardMaterial({
          color: s.claimedBy ? 0x2563eb : 0xb91c1c,
          roughness: 0.88,
          metalness: 0.02,
        })
      );
      const sheetMat = getMat('s_bed_sheet', () =>
        new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.88, metalness: 0.0 })
      );

      // Four timber posts & bed frame
      const postGeo = getGeo('s_bed_post', () => new THREE.BoxGeometry(0.14, 0.52, 0.14));
      for (const px of [-0.52, 0.52]) {
        for (const pz of [-0.92, 0.92]) {
          const post = new THREE.Mesh(postGeo, mats.timberLogMat);
          post.position.set(px, 0.26, pz);
          root.add(post);
        }
      }
      const frame = new THREE.Mesh(
        getGeo('s_bed_frame', () => new THREE.BoxGeometry(1.18, 0.14, 2.02)),
        mats.timberPlankMat
      );
      frame.position.set(0, 0.26, 0);
      const headboard = new THREE.Mesh(
        getGeo('s_bed_headboard', () => new THREE.BoxGeometry(1.2, 0.52, 0.12)),
        mats.timberLogMat
      );
      headboard.position.set(0, 0.58, -0.94);

      const mattress = new THREE.Mesh(
        getGeo('s_bed_mattress', () => new THREE.BoxGeometry(1.06, 0.16, 1.84)),
        sheetMat
      );
      mattress.position.set(0, 0.41, 0);

      const blanket = new THREE.Mesh(
        getGeo('s_bed_blanket', () => new THREE.BoxGeometry(1.1, 0.18, 1.24)),
        quiltMat
      );
      blanket.position.set(0, 0.42, 0.3);

      const pillow = new THREE.Mesh(
        getGeo('s_bed_pillow', () => new THREE.BoxGeometry(0.76, 0.14, 0.36)),
        sheetMat
      );
      pillow.position.set(0, 0.52, -0.68);
      root.add(frame, headboard, mattress, blanket, pillow);
      break;
    }
  }

  if (s.isBlueprint) {
    const bpMat = getMat('blueprint_holo_mat', () =>
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.36,
        depthWrite: false,
      })
    );
    root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        (obj as THREE.Mesh).material = bpMat;
        obj.castShadow = false;
        obj.receiveShadow = false;
      }
      if ((obj as THREE.Light).isLight) {
        obj.visible = false;
      }
    });
    if (flameGroup) flameGroup.visible = false;
    if (pointLight) {
      pointLight.intensity = 0;
      pointLight.visible = false;
    }
  } else {
    root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });
  }

  return { root, doorPivot, flameGroup, spinGroup, pointLight, cookingVisualGroup };
}

export function createAnimalRig(kind: AnimalKind, mats: MaterialLibrary): AnimalRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  const head = new THREE.Group();
  const legs: THREE.Group[] = [];
  let adultFeature: THREE.Group | undefined;

  if (kind === 'chicken') {
    const featherMat = getMat('a_chick_mat', () => new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.78 }));
    const beakMat = getMat('a_beak_mat', () => new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.5 }));
    const combMat = getMat('a_comb_mat', () => new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.6 }));

    const torsoMesh = new THREE.Mesh(
      getGeo('a_chick_body', () => new THREE.SphereGeometry(0.22, 8, 7)),
      featherMat
    );
    torsoMesh.scale.set(0.85, 0.9, 1.2);
    torsoMesh.position.y = 0.34;
    const wingGeo = getGeo('a_chick_wing', () => new THREE.BoxGeometry(0.06, 0.14, 0.22));
    const wL = new THREE.Mesh(wingGeo, featherMat);
    wL.position.set(-0.2, 0.36, 0);
    const wR = new THREE.Mesh(wingGeo, featherMat);
    wR.position.set(0.2, 0.36, 0);
    body.add(torsoMesh, wL, wR);

    head.position.set(0, 0.48, 0.18);
    const skull = new THREE.Mesh(getGeo('a_chick_head', () => new THREE.SphereGeometry(0.11, 7, 6)), featherMat);
    const beak = new THREE.Mesh(getGeo('a_chick_beak', () => new THREE.ConeGeometry(0.04, 0.1, 4)), beakMat);
    beak.rotation.x = Math.PI / 2;
    beak.position.set(0, -0.01, 0.12);
    const comb = new THREE.Mesh(getGeo('a_chick_comb', () => new THREE.BoxGeometry(0.03, 0.07, 0.1)), combMat);
    comb.position.set(0, 0.11, 0.01);
    head.add(skull, beak, comb);
    body.add(head);

    const legGeo = getGeo('a_chick_leg', () => new THREE.CylinderGeometry(0.016, 0.016, 0.2, 5));
    for (const lx of [-0.08, 0.08]) {
      const leg = new THREE.Group();
      leg.position.set(lx, 0.2, 0);
      const m = new THREE.Mesh(legGeo, beakMat);
      m.position.y = -0.1;
      leg.add(m);
      legs.push(leg);
      body.add(leg);
    }
  } else if (kind === 'deer') {
    const coatMat = getMat('a_deer_coat', () => new THREE.MeshStandardMaterial({ color: 0x9a6539, roughness: 0.82 }));
    const bellyMat = getMat('a_deer_belly', () => new THREE.MeshStandardMaterial({ color: 0xe7d3b6, roughness: 0.85 }));
    const hornMat = getMat('a_deer_horn', () => new THREE.MeshStandardMaterial({ color: 0xd6cfc2, roughness: 0.6 }));

    const torsoMesh = new THREE.Mesh(getGeo('a_deer_body', () => new THREE.CapsuleGeometry(0.26, 0.68, 4, 7)), coatMat);
    torsoMesh.rotation.x = Math.PI / 2;
    torsoMesh.position.y = 0.88;
    const tail = new THREE.Mesh(getGeo('a_deer_tail', () => new THREE.SphereGeometry(0.08, 6, 5)), bellyMat);
    tail.position.set(0, 0.94, -0.46);
    body.add(torsoMesh, tail);

    head.position.set(0, 1.02, 0.42);
    const neck = new THREE.Mesh(getGeo('a_deer_neck', () => new THREE.CylinderGeometry(0.09, 0.13, 0.42, 6)), coatMat);
    neck.rotation.x = 0.35;
    neck.position.set(0, 0.18, 0.08);
    const skull = new THREE.Mesh(getGeo('a_deer_head', () => new THREE.BoxGeometry(0.18, 0.18, 0.3)), coatMat);
    skull.position.set(0, 0.38, 0.22);
    head.add(neck, skull);

    adultFeature = new THREE.Group();
    adultFeature.position.set(0, 0.48, 0.16);
    const antGeo = getGeo('a_deer_ant', () => new THREE.CylinderGeometry(0.015, 0.025, 0.36, 5));
    const aL = new THREE.Mesh(antGeo, hornMat);
    aL.position.set(-0.09, 0.16, 0);
    aL.rotation.z = 0.42;
    const aR = new THREE.Mesh(antGeo, hornMat);
    aR.position.set(0.09, 0.16, 0);
    aR.rotation.z = -0.42;
    adultFeature.add(aL, aR);
    head.add(adultFeature);
    body.add(head);

    const legGeo = getGeo('a_deer_leg', () => new THREE.CylinderGeometry(0.042, 0.032, 0.72, 6));
    for (const [lx, lz] of [
      [-0.14, 0.32],
      [0.14, 0.32],
      [-0.14, -0.32],
      [0.14, -0.32],
    ]) {
      const leg = new THREE.Group();
      leg.position.set(lx, 0.72, lz);
      const m = new THREE.Mesh(legGeo, coatMat);
      m.position.y = -0.36;
      leg.add(m);
      legs.push(leg);
      body.add(leg);
    }
  } else {
    const boarMat = getMat('a_boar_mat', () => new THREE.MeshStandardMaterial({ color: 0x452a1e, roughness: 0.88 }));
    const snoutMat = getMat('a_snout_mat', () => new THREE.MeshStandardMaterial({ color: 0x8c5c4a, roughness: 0.75 }));
    const tuskMat = getMat('a_tusk_mat', () => new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 }));

    const torsoMesh = new THREE.Mesh(getGeo('a_boar_body', () => new THREE.CapsuleGeometry(0.32, 0.56, 4, 7)), boarMat);
    torsoMesh.rotation.x = Math.PI / 2;
    torsoMesh.position.y = 0.58;
    body.add(torsoMesh);

    head.position.set(0, 0.6, 0.44);
    const skull = new THREE.Mesh(getGeo('a_boar_head', () => new THREE.BoxGeometry(0.32, 0.3, 0.32)), boarMat);
    const snout = new THREE.Mesh(getGeo('a_boar_snout', () => new THREE.CylinderGeometry(0.09, 0.1, 0.12, 7)), snoutMat);
    snout.rotation.x = Math.PI / 2;
    snout.position.set(0, -0.04, 0.2);
    head.add(skull, snout);

    adultFeature = new THREE.Group();
    const tuskGeo = getGeo('a_boar_tusk', () => new THREE.ConeGeometry(0.025, 0.15, 5));
    const tL = new THREE.Mesh(tuskGeo, tuskMat);
    tL.position.set(-0.1, -0.02, 0.22);
    tL.rotation.x = -0.4;
    tL.rotation.z = 0.35;
    const tR = new THREE.Mesh(tuskGeo, tuskMat);
    tR.position.set(0.1, -0.02, 0.22);
    tR.rotation.x = -0.4;
    tR.rotation.z = -0.35;
    adultFeature.add(tL, tR);
    head.add(adultFeature);
    body.add(head);

    const legGeo = getGeo('a_boar_leg', () => new THREE.CylinderGeometry(0.058, 0.048, 0.4, 6));
    for (const [lx, lz] of [
      [-0.17, 0.25],
      [0.17, 0.25],
      [-0.17, -0.25],
      [0.17, -0.25],
    ]) {
      const leg = new THREE.Group();
      leg.position.set(lx, 0.4, lz);
      const m = new THREE.Mesh(legGeo, boarMat);
      m.position.y = -0.2;
      leg.add(m);
      legs.push(leg);
      body.add(leg);
    }
  }

  root.add(body);

  const loveBadge = new THREE.Mesh(
    getGeo('a_love_gem', () => new THREE.OctahedronGeometry(0.12, 0)),
    getMat('a_love_mat', () => new THREE.MeshBasicMaterial({ color: 0xf472b6 }))
  );
  loveBadge.position.set(0, kind === 'chicken' ? 0.88 : kind === 'deer' ? 1.75 : 1.15, 0.25);
  loveBadge.visible = false;
  root.add(loveBadge);

  const hpBarGroup = new THREE.Group();
  hpBarGroup.position.set(0, kind === 'chicken' ? 0.95 : kind === 'deer' ? 1.85 : 1.25, 0);
  hpBarGroup.visible = false;
  const bgMat = getMat('hp_bg_mat', () => new THREE.MeshBasicMaterial({ color: 0x0f172a, side: THREE.DoubleSide }));
  const fillMat = getMat('hp_fill_mat', () => new THREE.MeshBasicMaterial({ color: 0xef4444, side: THREE.DoubleSide }));
  const bg = new THREE.Mesh(getGeo('hp_bg_geo', () => new THREE.PlaneGeometry(0.84, 0.1)), bgMat);
  const hpBarFill = new THREE.Mesh(getGeo('hp_fill_geo', () => new THREE.PlaneGeometry(0.8, 0.06)), fillMat);
  hpBarFill.position.z = 0.01;
  hpBarGroup.add(bg, hpBarFill);
  root.add(hpBarGroup);

  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh && obj !== bg && obj !== hpBarFill) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });

  const contactShadow = makeContactShadowMesh(kind === 'chicken' ? 0.28 : 0.5, mats);
  root.add(contactShadow);

  return {
    root,
    body,
    head,
    legs,
    adultFeature,
    loveBadge,
    hpBarFill,
    hpBarGroup,
    contactShadow,
  };
}

export function createVillagerRig(
  profession: VillagerProfession,
  lifeStage: VillagerLifeStage,
  styleVariant: number,
  mats: MaterialLibrary
): VillagerRig {
  const root = new THREE.Group();
  const scale = lifeStage === 'youth' ? 0.78 : lifeStage === 'elder' ? 0.94 : 1.0;
  root.scale.setScalar(scale);

  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const variant = ((styleVariant % 4) + 4) % 4;
  const skinColors = [0xe2b493, 0xc68e6b, 0x8f5b3e, 0xf0c9ab];
  const hairColors = [0x3b281c, 0x6b4423, 0x1e1b18, 0x8d5524];

  const skinMat = getMat(`v_skin_${variant}`, () =>
    new THREE.MeshStandardMaterial({ color: skinColors[variant], roughness: 0.72 })
  );
  const hairColor = lifeStage === 'elder' ? 0xd8dee9 : hairColors[variant];
  const hairMat = getMat(`v_hair_${lifeStage === 'elder' ? 'elder' : variant}`, () =>
    new THREE.MeshStandardMaterial({ color: hairColor, roughness: 0.86 })
  );

  const tunicColor =
    profession === 'fisher'
      ? variant % 2 === 0
        ? 0x0f766e
        : 0x0369a1
      : profession === 'farmer'
        ? variant % 2 === 0
          ? 0x4d7c0f
          : 0x65a30d
        : variant % 2 === 0
          ? 0x334155
          : 0x475569;

  const apronColor =
    profession === 'fisher' ? 0xbae6fd : profession === 'farmer' ? 0xd97706 : 0x7c2d12;

  const tunicMat = getMat(`v_tunic_${profession}_${variant % 2}`, () =>
    new THREE.MeshStandardMaterial({ color: tunicColor, roughness: 0.8 })
  );
  const apronMat = getMat(`v_apron_${profession}`, () =>
    new THREE.MeshStandardMaterial({ color: apronColor, roughness: 0.82 })
  );
  const pantsMat = getMat('v_pants', () =>
    new THREE.MeshStandardMaterial({ color: 0x3b3026, roughness: 0.86 })
  );
  const strawMat = getMat('v_straw', () =>
    new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.84 })
  );

  const legGeo = getGeo('v_leg', () => new THREE.CapsuleGeometry(0.082, 0.56, 3, 6));
  const bootGeo = getGeo('v_boot', () => new THREE.BoxGeometry(0.13, 0.11, 0.2));

  const makeLeg = (lx: number) => {
    const leg = new THREE.Group();
    leg.position.set(lx, 0.78, 0);
    const mesh = new THREE.Mesh(legGeo, pantsMat);
    mesh.position.y = -0.36;
    const boot = new THREE.Mesh(bootGeo, mats.timberLogMat);
    boot.position.set(0, -0.72, 0.03);
    leg.add(mesh, boot);
    return leg;
  };
  const leftLeg = makeLeg(-0.13);
  const rightLeg = makeLeg(0.13);
  bodyGroup.add(leftLeg, rightLeg);

  const torso = new THREE.Mesh(
    getGeo('v_torso', () => new THREE.CapsuleGeometry(0.21, 0.42, 4, 8)),
    tunicMat
  );
  torso.scale.set(1.04, 1, 0.74);
  torso.position.y = 1.14;

  const apron = new THREE.Mesh(
    getGeo('v_apron', () => new THREE.BoxGeometry(0.36, 0.5, 0.06)),
    apronMat
  );
  apron.position.set(0, 1.0, 0.16);

  const sash = new THREE.Mesh(
    getGeo('v_sash', () => new THREE.CylinderGeometry(0.22, 0.225, 0.08, 8)),
    mats.timberLogMat
  );
  sash.scale.set(1.05, 1, 0.76);
  sash.position.y = 0.88;

  bodyGroup.add(torso, apron, sash);

  const headGroup = new THREE.Group();
  headGroup.position.set(0, 1.52, 0);

  const skull = new THREE.Mesh(
    getGeo('v_skull', () => new THREE.SphereGeometry(0.165, 9, 8)),
    skinMat
  );
  skull.position.y = 0.16;

  const nose = new THREE.Mesh(
    getGeo('v_nose', () => new THREE.BoxGeometry(0.055, 0.075, 0.07)),
    skinMat
  );
  nose.position.set(0, 0.14, 0.16);

  const hairCap = new THREE.Mesh(
    getGeo('v_haircap', () => new THREE.SphereGeometry(0.172, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.56)),
    hairMat
  );
  hairCap.position.y = 0.17;
  headGroup.add(skull, nose, hairCap);

  if (lifeStage === 'elder') {
    const beard = new THREE.Mesh(
      getGeo('v_beard', () => new THREE.ConeGeometry(0.11, 0.18, 6)),
      hairMat
    );
    beard.rotation.x = Math.PI;
    beard.position.set(0, 0.04, 0.11);
    headGroup.add(beard);
  }

  // Profession signature headgear
  if (profession === 'fisher') {
    const brim = new THREE.Mesh(
      getGeo('v_fhat_brim', () => new THREE.CylinderGeometry(0.32, 0.34, 0.035, 10)),
      strawMat
    );
    brim.position.y = 0.28;
    const cone = new THREE.Mesh(
      getGeo('v_fhat_cone', () => new THREE.ConeGeometry(0.2, 0.16, 10)),
      strawMat
    );
    cone.position.y = 0.37;
    const band = new THREE.Mesh(
      getGeo('v_fhat_band', () => new THREE.CylinderGeometry(0.19, 0.2, 0.04, 10)),
      tunicMat
    );
    band.position.y = 0.31;
    headGroup.add(brim, cone, band);
  } else if (profession === 'farmer') {
    const brim = new THREE.Mesh(
      getGeo('v_farm_brim', () => new THREE.CylinderGeometry(0.3, 0.31, 0.03, 10)),
      strawMat
    );
    brim.position.y = 0.28;
    const crown = new THREE.Mesh(
      getGeo('v_farm_crown', () => new THREE.CylinderGeometry(0.15, 0.18, 0.12, 9)),
      strawMat
    );
    crown.position.y = 0.35;
    headGroup.add(brim, crown);
  } else {
    // Forger brass goggles headband
    const band = new THREE.Mesh(
      getGeo('v_forg_band', () => new THREE.CylinderGeometry(0.178, 0.178, 0.045, 10)),
      mats.darkIronMat
    );
    band.position.y = 0.24;
    const lensGeo = getGeo('v_forg_lens', () => new THREE.CylinderGeometry(0.042, 0.042, 0.04, 8));
    const l1 = new THREE.Mesh(lensGeo, mats.copperOreMat);
    l1.rotation.x = Math.PI / 2;
    l1.position.set(-0.06, 0.24, 0.17);
    const l2 = new THREE.Mesh(lensGeo, mats.copperOreMat);
    l2.rotation.x = Math.PI / 2;
    l2.position.set(0.06, 0.24, 0.17);
    headGroup.add(band, l1, l2);
  }

  bodyGroup.add(headGroup);

  const upperArmGeo = getGeo('v_uarm', () => new THREE.CapsuleGeometry(0.068, 0.24, 3, 6));
  const foreArmGeo = getGeo('v_farm', () => new THREE.CapsuleGeometry(0.056, 0.22, 3, 6));
  const makeArm = (ax: number) => {
    const arm = new THREE.Group();
    arm.position.set(ax, 1.38, 0);
    const upper = new THREE.Mesh(upperArmGeo, tunicMat);
    upper.position.y = -0.15;
    const fore = new THREE.Mesh(foreArmGeo, skinMat);
    fore.position.y = -0.4;
    arm.add(upper, fore);
    return arm;
  };
  const leftArm = makeArm(-0.27);
  const rightArm = makeArm(0.27);
  const toolMount = new THREE.Group();
  toolMount.position.set(0, -0.52, 0.07);
  toolMount.rotation.x = Math.PI / 2;
  rightArm.add(toolMount);

  // Profession carried tool
  if (profession === 'fisher') {
    toolMount.add(createWeaponMesh('fishing_rod', mats));
  } else if (profession === 'farmer') {
    const hoe = new THREE.Group();
    const shaft = new THREE.Mesh(
      getGeo('v_hoe_shaft', () => new THREE.CylinderGeometry(0.018, 0.02, 0.72, 6)),
      mats.timberLogMat
    );
    shaft.position.y = 0.32;
    const blade = new THREE.Mesh(
      getGeo('v_hoe_blade', () => new THREE.BoxGeometry(0.16, 0.04, 0.08)),
      mats.ironOreMat
    );
    blade.position.set(0, 0.66, 0.05);
    hoe.add(shaft, blade);
    toolMount.add(hoe);
  } else {
    const hammer = new THREE.Group();
    const haft = new THREE.Mesh(
      getGeo('v_ham_haft', () => new THREE.CylinderGeometry(0.022, 0.024, 0.44, 6)),
      mats.timberLogMat
    );
    haft.position.y = 0.2;
    const head = new THREE.Mesh(
      getGeo('v_ham_head', () => new THREE.BoxGeometry(0.1, 0.1, 0.22)),
      mats.darkIronMat
    );
    head.position.set(0, 0.42, 0);
    hammer.add(haft, head);
    toolMount.add(hammer);
  }

  bodyGroup.add(leftArm, rightArm);

  const hpBarGroup = new THREE.Group();
  hpBarGroup.position.set(0, 2.08, 0);
  hpBarGroup.visible = false;
  const bgMat = getMat('hp_bg_mat', () => new THREE.MeshBasicMaterial({ color: 0x0f172a, side: THREE.DoubleSide }));
  const fillMat = getMat('v_hp_fill', () => new THREE.MeshBasicMaterial({ color: 0x34d399, side: THREE.DoubleSide }));
  const bg = new THREE.Mesh(getGeo('hp_bg_geo', () => new THREE.PlaneGeometry(0.84, 0.1)), bgMat);
  const hpBarFill = new THREE.Mesh(getGeo('hp_fill_geo', () => new THREE.PlaneGeometry(0.8, 0.06)), fillMat);
  hpBarFill.position.z = 0.01;
  hpBarGroup.add(bg, hpBarFill);
  root.add(hpBarGroup);

  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh && obj !== bg && obj !== hpBarFill) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });

  const contactShadow = makeContactShadowMesh(0.5, mats);
  root.add(contactShadow);

  return {
    root,
    bodyGroup,
    headGroup,
    leftLeg,
    rightLeg,
    leftArm,
    rightArm,
    toolMount,
    hpBarFill,
    hpBarGroup,
    contactShadow,
  };
}

export function createBoatMesh(mats: MaterialLibrary): BoatRig {
  const root = new THREE.Group();
  const hullGroup = new THREE.Group();
  root.add(hullGroup);

  const oakMat = getMat('boat_oak', () =>
    new THREE.MeshStandardMaterial({ color: 0x6b4423, roughness: 0.78, metalness: 0.04 })
  );
  const trimMat = getMat('boat_trim', () =>
    new THREE.MeshStandardMaterial({ color: 0x452a16, roughness: 0.84, metalness: 0.03 })
  );
  const benchMat = mats.timberPlankMat;
  const brassMat = mats.copperOreMat;

  // Main bottom deck (bow points toward +Z)
  const deck = new THREE.Mesh(
    getGeo('b_deck', () => new THREE.BoxGeometry(1.06, 0.1, 2.3)),
    oakMat
  );
  deck.position.set(0, -0.04, -0.08);
  hullGroup.add(deck);

  // Keel & floor ribs
  const keel = new THREE.Mesh(
    getGeo('b_keel', () => new THREE.BoxGeometry(0.14, 0.12, 2.85)),
    trimMat
  );
  keel.position.set(0, -0.1, 0.05);
  hullGroup.add(keel);

  const ribGeo = getGeo('b_rib', () => new THREE.BoxGeometry(1.02, 0.04, 0.07));
  for (const rz of [-0.9, -0.35, 0.2, 0.75]) {
    const rib = new THREE.Mesh(ribGeo, trimMat);
    rib.position.set(0, 0.02, rz);
    hullGroup.add(rib);
  }

  // Flared port & starboard side planks
  const sideGeo = getGeo('b_side', () => new THREE.BoxGeometry(0.1, 0.44, 2.24));
  const portSide = new THREE.Mesh(sideGeo, oakMat);
  portSide.position.set(-0.56, 0.14, -0.08);
  portSide.rotation.z = 0.22;

  const stbdSide = new THREE.Mesh(sideGeo, oakMat);
  stbdSide.position.set(0.56, 0.14, -0.08);
  stbdSide.rotation.z = -0.22;

  // Top gunwale rails
  const railGeo = getGeo('b_rail', () => new THREE.BoxGeometry(0.12, 0.07, 2.3));
  const portRail = new THREE.Mesh(railGeo, trimMat);
  portRail.position.set(-0.62, 0.36, -0.08);
  const stbdRail = new THREE.Mesh(railGeo, trimMat);
  stbdRail.position.set(0.62, 0.36, -0.08);

  // Tapered bow sides converging to +Z stempost
  const bowWallGeo = getGeo('b_bow_wall', () => new THREE.BoxGeometry(0.1, 0.44, 0.92));
  const portBow = new THREE.Mesh(bowWallGeo, oakMat);
  portBow.position.set(-0.32, 0.16, 1.32);
  portBow.rotation.y = 0.58;
  portBow.rotation.z = 0.18;

  const stbdBow = new THREE.Mesh(bowWallGeo, oakMat);
  stbdBow.position.set(0.32, 0.16, 1.32);
  stbdBow.rotation.y = -0.58;
  stbdBow.rotation.z = -0.18;

  const bowFloor = new THREE.Mesh(
    getGeo('b_bow_floor', () => new THREE.ConeGeometry(0.56, 0.85, 4)),
    oakMat
  );
  bowFloor.scale.set(1, 0.16, 1.1);
  bowFloor.rotation.x = Math.PI / 2;
  bowFloor.rotation.z = Math.PI / 4;
  bowFloor.position.set(0, -0.02, 1.36);

  const bowPost = new THREE.Mesh(
    getGeo('b_bow_post', () => new THREE.BoxGeometry(0.13, 0.56, 0.15)),
    trimMat
  );
  bowPost.position.set(0, 0.22, 1.72);
  bowPost.rotation.x = 0.24;

  // Squared stern transom (-Z)
  const stern = new THREE.Mesh(
    getGeo('b_stern', () => new THREE.BoxGeometry(1.18, 0.48, 0.12)),
    trimMat
  );
  stern.position.set(0, 0.16, -1.24);
  stern.rotation.x = -0.1;

  hullGroup.add(
    portSide,
    stbdSide,
    portRail,
    stbdRail,
    portBow,
    stbdBow,
    bowFloor,
    bowPost,
    stern
  );

  // Two thwart bench seats (driver fore + passenger aft)
  const benchGeo = getGeo('b_bench', () => new THREE.BoxGeometry(1.12, 0.06, 0.34));
  const foreBench = new THREE.Mesh(benchGeo, benchMat);
  foreBench.position.set(0, 0.22, 0.26);
  const aftBench = new THREE.Mesh(benchGeo, benchMat);
  aftBench.position.set(0, 0.22, -0.72);
  hullGroup.add(foreBench, aftBench);

  // Stern mooring post & lantern
  const lanternPost = new THREE.Mesh(
    getGeo('b_lpost', () => new THREE.CylinderGeometry(0.032, 0.036, 0.62, 6)),
    trimMat
  );
  lanternPost.position.set(0.45, 0.54, -1.16);
  const lanternGlow = new THREE.Mesh(
    getGeo('b_lglow', () => new THREE.OctahedronGeometry(0.085, 0)),
    getMat('b_lglow_mat', () => new THREE.MeshBasicMaterial({ color: 0xfde047 }))
  );
  lanternGlow.position.set(0.45, 0.86, -1.16);
  hullGroup.add(lanternPost, lanternGlow);

  // Brass oarlocks & animated oars
  const lockGeo = getGeo('b_oarlock', () => new THREE.CylinderGeometry(0.025, 0.03, 0.1, 6));
  const oarShaftGeo = getGeo('b_oar_shaft', () => new THREE.CylinderGeometry(0.022, 0.022, 1.48, 6));
  const oarBladeGeo = getGeo('b_oar_blade', () => new THREE.BoxGeometry(0.14, 0.024, 0.42));

  const makeOarSide = (side: -1 | 1) => {
    const lock = new THREE.Mesh(lockGeo, brassMat);
    lock.position.set(side * 0.64, 0.41, 0.14);
    hullGroup.add(lock);

    const oarPivot = new THREE.Group();
    oarPivot.position.set(side * 0.64, 0.42, 0.14);

    const oarShaft = new THREE.Mesh(oarShaftGeo, benchMat);
    oarShaft.rotation.z = side * (Math.PI / 2 - 0.34);
    oarShaft.position.set(side * 0.56, -0.18, 0);

    const blade = new THREE.Mesh(oarBladeGeo, oakMat);
    blade.rotation.z = side * (Math.PI / 2 - 0.34);
    blade.rotation.y = Math.PI / 2;
    blade.position.set(side * 1.18, -0.4, 0);

    oarPivot.add(oarShaft, blade);
    hullGroup.add(oarPivot);
    return oarPivot;
  };

  const leftOar = makeOarSide(-1);
  const rightOar = makeOarSide(1);

  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh && obj !== lanternGlow) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });

  return { root, hullGroup, leftOar, rightOar, lanternGlow };
}

export function createGravestoneMesh(ownerColor: string, mats: MaterialLibrary): THREE.Group {
  const root = new THREE.Group();

  const plinth = new THREE.Mesh(
    getGeo('grave_plinth', () => new THREE.BoxGeometry(0.92, 0.22, 0.54)),
    mats.graniteMat
  );
  plinth.position.y = 0.11;

  const slab = new THREE.Mesh(
    getGeo('grave_slab', () => new THREE.BoxGeometry(0.68, 0.92, 0.24)),
    mats.graniteMat
  );
  slab.position.set(0, 0.66, -0.04);

  const archCap = new THREE.Mesh(
    getGeo('grave_cap', () => new THREE.CylinderGeometry(0.34, 0.34, 0.24, 10, 1, false, 0, Math.PI)),
    mats.graniteMat
  );
  archCap.rotation.z = Math.PI / 2;
  archCap.rotation.y = Math.PI / 2;
  archCap.position.set(0, 1.12, -0.04);

  const trimMat = getMat(`grave_trim_${ownerColor}`, () =>
    new THREE.MeshBasicMaterial({ color: new THREE.Color(ownerColor) })
  );
  const crossV = new THREE.Mesh(
    getGeo('grave_cv', () => new THREE.BoxGeometry(0.08, 0.42, 0.04)),
    trimMat
  );
  crossV.position.set(0, 0.78, 0.09);
  const crossH = new THREE.Mesh(
    getGeo('grave_ch', () => new THREE.BoxGeometry(0.28, 0.08, 0.04)),
    trimMat
  );
  crossH.position.set(0, 0.88, 0.09);

  const moss = new THREE.Mesh(
    getGeo('grave_moss', () => new THREE.BoxGeometry(0.74, 0.06, 0.42)),
    mats.oakCanopyMat
  );
  moss.position.set(0, 0.23, 0.05);

  root.add(plinth, slab, archCap, crossV, crossH, moss);
  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh && obj !== crossV && obj !== crossH) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });
  return root;
}
