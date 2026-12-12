import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  ANIMAL_DEFINITIONS,
  BLUEPRINT_TO_STRUCTURE,
  ITEM_DEFINITIONS,
  NODE_REQUIRED_MINING_POWER,
  RESOURCE_LABELS,
  STRUCTURE_DEFINITIONS,
  VILLAGER_PROFESSIONS,
} from '../../shared/recipes.ts';
import type {
  AnimalState,
  AnimalKind,
  BiomeId,
  BoatState,
  CombatEvent,
  GravestoneSummary,
  HotbarEntry,
  ItemId,
  PlayerState,
  ResourceNodeState,
  ResourceType,
  StructureState,
  StructureType,
  Vec3,
  VillagerState,
  WeatherType,
  WorldSnapshot,
  ZombieState,
} from '../../shared/types.ts';
import {
  clampToWorldBounds,
  DAY_FRACTION,
  findRandomWorldSpawn,
  getBiomeAt,
  getCaveCeilingHeight,
  getCaveInfoAt,
  getWalkableHeight,
  isPointInCave,
  isWaterAt,
  WATER_LEVEL,
} from '../../shared/worldMath.ts';
import { soundEngine } from './audio.ts';
import {
  applyArmorVisual,
  createAnimalRig,
  createBoatMesh,
  createFirstPersonRig,
  createGravestoneMesh,
  createPlayerRig,
  createResourceNodeMesh,
  createStructureMesh,
  createVillagerRig,
  createWeaponMesh,
  createZombieRig,
  disposeModelCaches,
  updateCampfireCookingVisual,
  type AnimalRig,
  type BoatRig,
  type CharacterRig,
  type StructureRig,
  type VillagerRig,
  type ZombieRig,
} from './models.ts';
import { createMaterialLibrary, type MaterialLibrary } from './textures.ts';
import {
  buildWorldEnvironment,
  type QualityPreset,
  type WorldEnvironmentMeshes,
} from './worldBuilder.ts';

export type PovMode = 'first' | 'third';
export type { QualityPreset };

export interface CompassMarker {
  id: string;
  label: string;
  color: string;
  kind: 'player' | 'skull';
  relAngle: number;
  distance: number;
}

export interface HudTelemetry {
  hp: number;
  maxHp: number;
  hunger: number;
  oxygen: number;
  isSwimming: boolean;
  isUnderwater: boolean;
  fishingState: 'idle' | 'casting' | 'bite';
  equippedShield: ItemId | null;
  equippedArmor: ItemId | null;
  isBlocking: boolean;
  isSprinting: boolean;
  inCave: boolean;
  biome: BiomeId;
  nearCampfire: boolean;
  nearWorkbench: boolean;
  workbenchLevel: number;
  nearestWorkbenchId: string | null;
  nearAnimalId: string | null;
  nearAnimalKind: AnimalKind | null;
  nearVillagerId: string | null;
  nearVillagerLabel: string | null;
  nearBoatId: string | null;
  inBoat: boolean;
  weather: WeatherType;
  sleeping: boolean;
  sleepProgress: number;
  nearBedId: string | null;
  compassMarkers: CompassMarker[];
  interactPrompt: string | null;
  pointerLocked: boolean;
  pointerLockSupported: boolean;
  pos: Vec3;
}

interface FxParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
}

interface TracerLine {
  line: THREE.Line;
  life: number;
  maxLife: number;
}

export interface EngineCallbacks {
  onSendInput: (payload: {
    pos: Vec3;
    yaw: number;
    pitch: number;
    equippedItem: ItemId;
    isBlocking: boolean;
    flashlightOn: boolean;
    isMoving: boolean;
    isSprinting: boolean;
  }) => void;
  onAttack: (origin: Vec3, dir: Vec3, itemId: ItemId) => void;
  onPlaceStructure: (structureType: StructureType, pos: Vec3, rotY: number) => void;
  onSummonBoss: (totemId: 'totem_t1' | 'totem_t2' | 'totem_t3', pos: Vec3, rotY: number) => void;
  onInteractStructure: (
    structureId: string,
    action:
      | 'toggle_door'
      | 'repair'
      | 'demolish'
      | 'upgrade_workbench'
      | 'fill_blueprint'
      | 'collect_cooked'
  ) => void;
  onBedSleepStart?: (bedId: string) => void;
  onBedSleepStop?: () => void;
  onUseMedkit: () => void;
  onEatFood: (itemId: ItemId) => void;
  onFeedAnimal: (animalId: string) => void;
  onInteractVillager: (villagerId: string) => void;
  onDeployBoat: (pos: Vec3, yaw: number) => void;
  onBoardBoat: (boatId: string) => void;
  onDisembarkBoat: (pos: Vec3) => void;
  onControlBoat: (boatId: string, pos: Vec3, yaw: number, speed: number) => void;
  onFishCatch: (pos: Vec3) => void;
  onOpenCook?: (structureId: string) => void;
  onOpenForge?: (structureId: string, workbenchLevel: number) => void;
  onHudUpdate: (hud: HudTelemetry) => void;
  onTogglePov?: (pov: PovMode) => void;
}

// Module-scope reusable scratch math objects (Zero GC in render loop)
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _camForward = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _skyDay = new THREE.Color(0x88bae3);
const _skyDusk = new THREE.Color(0xd97d48);
const _skyNight = new THREE.Color(0x090f1d);
const _skyCave = new THREE.Color(0x030509);
const _skyUnderwater = new THREE.Color(0x0b3c58);
const _fogDay = new THREE.Color(0x9fc2d9);
const _fogDusk = new THREE.Color(0x8a5b4a);
const _fogNight = new THREE.Color(0x0c1322);
const _fogUnderwater = new THREE.Color(0x115374);
const _sunColorDay = new THREE.Color(0xfff1d6);
const _sunColorDusk = new THREE.Color(0xff9248);
const _moonColor = new THREE.Color(0x7ca2d6);
const _tmpColor = new THREE.Color();

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function detectDefaultQuality(isSoftwareGl: boolean): QualityPreset {
  if (isSoftwareGl) return 'very_low';
  const isTouch =
    typeof window !== 'undefined' &&
    (window.matchMedia?.('(pointer: coarse)').matches || navigator.maxTouchPoints > 0);
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
  if (isTouch || cores <= 12) return 'low';
  return 'medium';
}

export class GameEngine {
  private container: HTMLElement;
  private callbacks: EngineCallbacks;
  private isSoftwareGl: boolean;
  private qualityPreset: QualityPreset;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private envMapTex: THREE.Texture | null = null;
  private camera: THREE.PerspectiveCamera;
  private mats: MaterialLibrary;
  private envMeshes: WorldEnvironmentMeshes | null = null;

  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private fog: THREE.Fog;
  private renderDistance = 128;

  private seed = 100000;
  private localPlayerId: string | null = null;
  private worldTime = 0.1;
  private dayCount = 1;
  private isNight = false;
  private weather: WeatherType = 'clear';
  private lightningFlash = 0;

  // Local player physics & camera state
  private playerPos = new THREE.Vector3(0, 0.5, 4);
  private playerVelY = 0;
  private onGround = true;
  private inCave = false;
  private yaw = Math.PI;
  private pitch = -0.06;
  private hp = 100;
  private maxHp = 100;
  private hunger = 100;
  private oxygen = 10;
  private isSwimming = false;
  private isUnderwater = false;
  private touchDive = false;
  private lastSwimSound = 0;
  private lastBubbleAt = 0;
  private equippedShield: ItemId | null = null;
  private equippedArmor: ItemId | null = null;
  private alive = true;
  private povMode: PovMode = 'first';
  private povBlend = 0; // 0 = first-person, 1 = third-person
  private readonly lobbyFocus = findRandomWorldSpawn(124816);
  private activeSlot: HotbarEntry = { kind: 'item', id: 'hands' };
  private buildRotY = 0;
  private swingAnim = 0;
  private recoilAnim = 0;
  private blockAnim = 0;
  private walkCycle = 0;
  private lastStepSound = 0;
  private lastAttackTime = 0;

  // Fishing state
  private fishingPhase: 'idle' | 'waiting' | 'bite' = 'idle';
  private fishingBobberPos = new THREE.Vector3();
  private fishingBiteAt = 0;
  private fishingExpireAt = 0;
  private fishingBobberMesh: THREE.Group;
  private fishingLineMesh: THREE.Line;
  private fishingLinePosAttr: THREE.BufferAttribute;

  // Input state
  private keys = new Set<string>();
  private touchMoveX = 0;
  private touchMoveY = 0;
  private touchSprint = false;
  private sprintToggle = false;
  private touchBlock = false;
  private mouseBlock = false;
  private isDraggingLook = false;
  private pointerLocked = false;
  private pointerLockSupported = true;
  private lastMouseX: number | null = null;
  private lastMouseY: number | null = null;
  private isAiming = false;
  private modalOpen = false;
  private paused = false;
  private lookSensitivity = 1.0;
  private gyroEnabled = false;
  private lastGyroAlpha: number | null = null;
  private lastGyroPitchVal: number | null = null;
  private upgradeStoneCount = 0;

  // Entity registries
  private playerRigs = new Map<string, { rig: CharacterRig; targetPos: THREE.Vector3; targetYaw: number; state: PlayerState }>();
  private zombieRigs = new Map<string, { rig: ZombieRig; targetPos: THREE.Vector3; targetYaw: number; state: ZombieState }>();
  private animalRigs = new Map<string, { rig: AnimalRig; targetPos: THREE.Vector3; targetYaw: number; state: AnimalState }>();
  private villagerRigs = new Map<
    string,
    {
      rig: VillagerRig;
      targetPos: THREE.Vector3;
      targetYaw: number;
      state: VillagerState;
      styleKey: string;
    }
  >();
  private boatRigs = new Map<
    string,
    {
      rig: BoatRig;
      targetPos: THREE.Vector3;
      targetYaw: number;
      state: BoatState;
    }
  >();
  private seatedBoatId: string | null = null;
  private boatHeadingYaw = 0;
  private boatSpeed = 0;
  private lastBoatSend = 0;
  private lastOarSound = 0;
  private lastBoatWakeAt = 0;
  private disembarkIgnoreUntil = 0;
  private boatGhostMesh: THREE.Group | null = null;

  private structureRigs = new Map<string, { rig: StructureRig; state: StructureState }>();
  private gravestoneRigs = new Map<string, { mesh: THREE.Group; state: GravestoneSummary }>();
  private nodeMeshes = new Map<string, { mesh: THREE.Group; state: ResourceNodeState }>();
  private fpRig: {
    group: THREE.Group;
    armGroup: THREE.Group;
    weaponMount: THREE.Group;
    shieldGroup: THREE.Group;
    shieldMount: THREE.Group;
    currentId: ItemId | null;
    currentShieldId: ItemId | null;
  };
  private buildGhost: THREE.Group | null = null;
  private buildGhostMat: THREE.MeshBasicMaterial;
  private currentGhostType: StructureType | null = null;

  // FX
  private particles: FxParticle[] = [];
  private tracers: TracerLine[] = [];
  private particleGeo = new THREE.DodecahedronGeometry(0.06, 0);
  private particleMatCache = new Map<string, THREE.MeshBasicMaterial>();

  // Loop & timing
  private clock = new THREE.Clock();
  private frameId = 0;
  private disposed = false;
  private isPageHidden = typeof document !== 'undefined' ? document.hidden : false;
  private lastRenderAt = 0;
  private lastNetworkSend = 0;
  private lastHudSend = 0;
  private lastCullAt = 0;
  private lastCullYaw = 0;
  private lastEnvAt = 0;
  private lastEnvYaw = 0;
  private lastEnvChunkKey = '';
  private lastDuskFactor = 0;
  private demoAngle = 0;
  private lobbyMode = true;

  constructor(container: HTMLElement, callbacks: EngineCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareWebGL();
    this.qualityPreset = detectDefaultQuality(this.isSoftwareGl);
    this.renderDistance =
      this.qualityPreset === 'very_low'
        ? 72
        : this.qualityPreset === 'low'
          ? 96
          : this.qualityPreset === 'medium'
            ? 120
            : 152;

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl && this.qualityPreset !== 'very_low' && this.qualityPreset !== 'low',
      powerPreference: 'default',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping =
      this.qualityPreset === 'very_low' ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    this.renderer.domElement.style.touchAction = 'none';

    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.fog = new THREE.Fog(0x9fc2d9, this.renderDistance * 0.45, this.renderDistance * 1.04);
    this.scene.fog = this.fog;

    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    this.camera = new THREE.PerspectiveCamera(72, w / h, 0.08, Math.max(450, this.renderDistance + 240));
    this.scene.add(this.camera);

    // 3-point atmospheric lighting
    this.hemiLight = new THREE.HemisphereLight(0x9ed2ff, 0x3b4432, 0.72);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff1d6, 1.55);
    this.sunLight.position.set(42, 65, 28);
    const d = 36;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 150;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.025;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.mats = createMaterialLibrary(
      this.renderer,
      this.isSoftwareGl || this.qualityPreset === 'very_low' || this.qualityPreset === 'low'
    );

    // First-person viewmodel rig
    const fp = createFirstPersonRig(this.mats);
    this.fpRig = { ...fp, currentId: null, currentShieldId: null };
    this.camera.add(this.fpRig.group);
    this.fpRig.group.visible = false;

    this.buildGhostMat = new THREE.MeshBasicMaterial({
      color: 0x22c55e,
      transparent: true,
      opacity: 0.45,
      wireframe: false,
      depthWrite: false,
    });

    // 3D Fishing bobber & line
    this.fishingBobberMesh = new THREE.Group();
    const bobTop = new THREE.Mesh(
      new THREE.SphereGeometry(0.08, 8, 6),
      new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.3 })
    );
    bobTop.position.y = 0.04;
    const bobBot = new THREE.Mesh(
      new THREE.SphereGeometry(0.075, 8, 6),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35 })
    );
    bobBot.position.y = -0.02;
    this.fishingBobberMesh.add(bobTop, bobBot);
    this.fishingBobberMesh.visible = false;
    this.scene.add(this.fishingBobberMesh);

    const lineGeo = new THREE.BufferGeometry();
    const linePts = new Float32Array(6);
    this.fishingLinePosAttr = new THREE.BufferAttribute(linePts, 3);
    lineGeo.setAttribute('position', this.fishingLinePosAttr);
    this.fishingLineMesh = new THREE.Line(
      lineGeo,
      new THREE.LineBasicMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0.85 })
    );
    this.fishingLineMesh.frustumCulled = false;
    this.fishingLineMesh.visible = false;
    this.scene.add(this.fishingLineMesh);

    this.applyQualitySettings(false);

    // Build initial scenic backdrop for the lobby
    this.envMeshes = buildWorldEnvironment(
      124816,
      this.mats,
      this.qualityPreset,
      this.lobbyFocus.x,
      this.lobbyFocus.z,
      this.renderDistance
    );
    this.scene.add(this.envMeshes.group);

    if (!this.isSoftwareGl && this.qualityPreset !== 'very_low' && this.qualityPreset !== 'low') {
      this.renderer.compile(this.scene, this.camera);
    }

    this.bindEvents();
    this.startLoop();
  }

  public getQualityPreset(): QualityPreset {
    return this.qualityPreset;
  }

  public setQualityPreset(preset: QualityPreset): QualityPreset {
    this.qualityPreset = preset;
    this.applyQualitySettings(true);
    return this.qualityPreset;
  }

  public getRenderDistance(): number {
    return this.renderDistance;
  }

  public setRenderDistance(meters: number): number {
    const clamped = Math.max(64, Math.min(208, Math.round(meters / 8) * 8));
    this.renderDistance = clamped;
    this.camera.far = Math.max(450, clamped + 240);
    this.camera.updateProjectionMatrix();
    this.updateDistanceCulling();
    return this.renderDistance;
  }

  private applyQualitySettings(rebuildWorld: boolean): void {
    const dpr = window.devicePixelRatio || 1;
    const targetRatio =
      this.qualityPreset === 'very_low'
        ? Math.min(dpr, 0.7)
        : this.isSoftwareGl || this.qualityPreset === 'low'
          ? Math.min(dpr, 1.0)
          : this.qualityPreset === 'medium'
            ? Math.min(dpr, 1.15)
            : Math.min(dpr, 1.5);
    this.renderer.setPixelRatio(targetRatio);
    this.renderer.toneMapping =
      this.qualityPreset === 'very_low' ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;

    const useEnvMap =
      !this.isSoftwareGl && (this.qualityPreset === 'medium' || this.qualityPreset === 'high');
    if (useEnvMap) {
      if (!this.envMapTex) {
        const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
        this.envMapTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
        pmremGenerator.dispose();
      }
      this.scene.environment = this.envMapTex;
    } else {
      this.scene.environment = null;
    }

    const shadowsOn =
      !this.isSoftwareGl && this.qualityPreset !== 'very_low' && this.qualityPreset !== 'low';
    this.renderer.shadowMap.enabled = shadowsOn;
    this.sunLight.castShadow = shadowsOn;
    const shadowSize = this.qualityPreset === 'high' ? 1024 : 512;
    if (this.sunLight.shadow.mapSize.width !== shadowSize) {
      this.sunLight.shadow.mapSize.width = shadowSize;
      this.sunLight.shadow.mapSize.height = shadowSize;
      this.sunLight.shadow.map?.dispose();
      this.sunLight.shadow.map = null;
    }

    this.camera.far = Math.max(450, this.renderDistance + 240);
    this.camera.updateProjectionMatrix();

    // Show soft contact shadows on ground when real shadow maps are off
    for (const p of this.playerRigs.values()) {
      p.rig.contactShadow.visible = !shadowsOn;
    }
    for (const z of this.zombieRigs.values()) {
      z.rig.contactShadow.visible = !shadowsOn;
    }
    for (const a of this.animalRigs.values()) {
      a.rig.contactShadow.visible = !shadowsOn;
    }

    if (rebuildWorld) {
      if (this.envMeshes) {
        this.scene.remove(this.envMeshes.group);
        this.envMeshes.dispose();
      }
      const envSeed = this.lobbyMode ? 124816 : this.seed;
      const cx = this.lobbyMode ? this.lobbyFocus.x : this.playerPos.x;
      const cz = this.lobbyMode ? this.lobbyFocus.z : this.playerPos.z;
      this.envMeshes = buildWorldEnvironment(envSeed, this.mats, this.qualityPreset, cx, cz, this.renderDistance);
      this.scene.add(this.envMeshes.group);
      this.lastEnvChunkKey = '';
    }
  }

  private handleVisibilityChange = (): void => {
    this.isPageHidden = document.hidden;
    if (!this.isPageHidden) {
      this.clock.getDelta();
      this.lastRenderAt = 0;
    }
  };

  private bindEvents(): void {
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    document.addEventListener('pointerlockchange', this.handlePointerLockChange);
    document.addEventListener('pointerlockerror', this.handlePointerLockError);

    const canvas = this.renderer.domElement;
    canvas.addEventListener('mousedown', this.handleMouseDown);
    window.addEventListener('mouseup', this.handleMouseUp);
    window.addEventListener('mousemove', this.handleMouseMove);
    window.addEventListener('deviceorientation', this.handleDeviceOrientation);
    canvas.addEventListener('contextmenu', this.handleContextMenu);
    canvas.addEventListener('webglcontextlost', this.handleContextLost);
  }

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
  };

  private handleContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private handleResize = (): void => {
    if (this.disposed) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private handlePointerLockChange = (): void => {
    this.pointerLocked = document.pointerLockElement === this.renderer.domElement;
  };

  private handlePointerLockError = (): void => {
    this.pointerLocked = false;
    this.pointerLockSupported = false;
  };

  public requestLock(): void {
    if (this.modalOpen || this.lobbyMode || !this.pointerLockSupported) return;
    soundEngine.unlock();
    try {
      const maybePromise = this.renderer.domElement.requestPointerLock?.() as unknown as Promise<void> | undefined;
      if (maybePromise && typeof maybePromise.catch === 'function') {
        maybePromise.catch(() => {
          this.pointerLockSupported = false;
        });
      }
    } catch {
      this.pointerLockSupported = false;
    }
  }

  public releaseLock(): void {
    try {
      if (document.pointerLockElement) {
        document.exitPointerLock?.();
      }
    } catch {
      // Ignore
    }
  }

  public setModalOpen(open: boolean): void {
    this.modalOpen = open;
    if (open) {
      this.keys.clear();
      this.isDraggingLook = false;
      this.isAiming = false;
      this.mouseBlock = false;
      this.touchBlock = false;
      this.releaseLock();
    }
  }

  public setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) {
      this.touchMoveX = 0;
      this.touchMoveY = 0;
      this.touchSprint = false;
      this.touchBlock = false;
      this.mouseBlock = false;
      soundEngine.setMusicSituation({
        inLobby: false,
        paused: true,
        isBoss: false,
        isNight: this.isNight,
        inCave: this.inCave,
        weather: this.weather,
        onWater: Boolean(this.seatedBoatId) || this.isSwimming,
      });
    }
    this.setModalOpen(paused);
  }

  public exitToLobby(): void {
    this.paused = false;
    this.modalOpen = false;
    this.lobbyMode = true;
    this.localPlayerId = null;
    this.keys.clear();
    this.touchMoveX = 0;
    this.touchMoveY = 0;
    this.touchSprint = false;
    this.sprintToggle = false;
    this.touchBlock = false;
    this.mouseBlock = false;
    this.isDraggingLook = false;
    this.isAiming = false;
    this.equippedShield = null;
    this.equippedArmor = null;
    this.hunger = 100;
    this.oxygen = 10;
    this.isSwimming = false;
    this.isUnderwater = false;
    this.touchDive = false;
    this.seatedBoatId = null;
    this.boatSpeed = 0;
    this.cancelFishing();
    this.activeSlot = { kind: 'item', id: 'hands' };
    this.releaseLock();
    this.clearBuildGhost();
    if (this.boatGhostMesh) {
      this.scene.remove(this.boatGhostMesh);
      this.boatGhostMesh = null;
    }
    this.weather = 'clear';
    this.lightningFlash = 0;
    soundEngine.setMusicSituation({
      inLobby: true,
      paused: false,
      isBoss: false,
      isNight: false,
      inCave: false,
      weather: 'clear',
      onWater: false,
    });

    for (const p of this.playerRigs.values()) this.scene.remove(p.rig.root);
    this.playerRigs.clear();
    for (const z of this.zombieRigs.values()) this.scene.remove(z.rig.root);
    this.zombieRigs.clear();
    for (const a of this.animalRigs.values()) this.scene.remove(a.rig.root);
    this.animalRigs.clear();
    for (const v of this.villagerRigs.values()) this.scene.remove(v.rig.root);
    this.villagerRigs.clear();
    for (const b of this.boatRigs.values()) this.scene.remove(b.rig.root);
    this.boatRigs.clear();
    for (const s of this.structureRigs.values()) this.scene.remove(s.rig.root);
    this.structureRigs.clear();
    for (const g of this.gravestoneRigs.values()) this.scene.remove(g.mesh);
    this.gravestoneRigs.clear();
    for (const n of this.nodeMeshes.values()) this.scene.remove(n.mesh);
    this.nodeMeshes.clear();

    for (const p of this.particles) {
      this.scene.remove(p.mesh);
    }
    this.particles = [];
    for (const t of this.tracers) {
      this.scene.remove(t.line);
      t.line.geometry.dispose();
      (t.line.material as THREE.Material).dispose();
    }
    this.tracers = [];

    this.fpRig.group.visible = false;
    this.seed = 100000;
    this.worldTime = 0.08;
    this.dayCount = 1;
    this.isNight = false;
    this.inCave = false;
    this.camera.fov = 72;
    this.camera.updateProjectionMatrix();

    if (this.envMeshes) {
      this.scene.remove(this.envMeshes.group);
      this.envMeshes.dispose();
    }
    this.envMeshes = buildWorldEnvironment(
      124816,
      this.mats,
      this.qualityPreset,
      this.lobbyFocus.x,
      this.lobbyFocus.z,
      this.renderDistance
    );
    this.scene.add(this.envMeshes.group);
  }

  public setPovMode(mode: PovMode): void {
    this.povMode = mode;
  }

  public togglePov(): PovMode {
    this.povMode = this.povMode === 'first' ? 'third' : 'first';
    this.callbacks.onTogglePov?.(this.povMode);
    return this.povMode;
  }

  private getActiveBlueprintStructureType(): StructureType | null {
    if (this.activeSlot.kind !== 'item') return null;
    return BLUEPRINT_TO_STRUCTURE[this.activeSlot.id] ?? null;
  }

  private getActiveSummonShrineType(): StructureType | null {
    if (this.activeSlot.kind !== 'item') return null;
    if (this.activeSlot.id === 'totem_t1') return 'shrine_t1';
    if (this.activeSlot.id === 'totem_t2') return 'shrine_t2';
    if (this.activeSlot.id === 'totem_t3') return 'shrine_t3';
    return null;
  }

  private getActivePlacementStructureType(): StructureType | null {
    if (this.activeSlot.kind === 'build') return this.activeSlot.type;
    return this.getActiveBlueprintStructureType() ?? this.getActiveSummonShrineType();
  }

  public setUpgradeStoneCount(count: number): void {
    this.upgradeStoneCount = count;
  }

  public setActiveHotbarEntry(entry: HotbarEntry): void {
    this.activeSlot = entry;
    if (entry.kind !== 'item' || entry.id !== 'fishing_rod') {
      this.cancelFishing();
    }
    const placementType = this.getActivePlacementStructureType();
    if (placementType) {
      this.updateBuildGhost(placementType);
    } else {
      this.clearBuildGhost();
    }
    if (entry.kind === 'item' && entry.id === 'boat') {
      this.ensureBoatGhost();
    } else if (this.boatGhostMesh) {
      this.boatGhostMesh.visible = false;
    }
  }

  public setTouchMove(x: number, y: number, sprint: boolean): void {
    this.touchMoveX = x;
    this.touchMoveY = y;
    this.touchSprint = sprint;
  }

  public setTouchDive(active: boolean): void {
    this.touchDive = active;
  }

  public setSprintToggle(active: boolean): void {
    this.sprintToggle = active;
  }

  public toggleSprint(): boolean {
    this.sprintToggle = !this.sprintToggle;
    soundEngine.playUiClick();
    return this.sprintToggle;
  }

  public setTouchBlock(active: boolean): void {
    this.touchBlock = active;
  }

  public setLookSensitivity(val: number): void {
    this.lookSensitivity = Math.max(0.4, Math.min(2.2, val));
  }

  public setGyroEnabled(enabled: boolean): void {
    this.gyroEnabled = enabled;
    this.lastGyroAlpha = null;
    this.lastGyroPitchVal = null;
  }

  public calibrateGyro(): void {
    this.lastGyroAlpha = null;
    this.lastGyroPitchVal = null;
    this.pitch = -0.04;
  }

  public applyTouchLook(dx: number, dy: number): void {
    if (this.lobbyMode || this.modalOpen || this.paused) return;
    soundEngine.unlock();
    const sens = (this.isAiming ? 0.0024 : 0.0034) * this.lookSensitivity;
    this.yaw -= dx * sens;
    this.pitch = THREE.MathUtils.clamp(this.pitch - dy * sens, -1.35, 1.35);
  }

  public triggerJump(): void {
    if (!this.alive || this.lobbyMode || this.modalOpen || this.paused) return;
    soundEngine.unlock();
    if (this.seatedBoatId) {
      this.disembarkCurrentBoat();
      return;
    }
    if (this.isSwimming) {
      const floorY = getWalkableHeight(this.playerPos.x, this.playerPos.z, this.seed, this.inCave);
      if (floorY >= WATER_LEVEL - 0.55) {
        this.playerVelY = 6.0;
        this.onGround = false;
        soundEngine.playJump();
      } else if (this.playerPos.y < WATER_LEVEL - 1.02) {
        this.playerVelY = 2.1;
        soundEngine.playSwimStroke();
      }
      return;
    }
    if (this.onGround) {
      this.playerVelY = 6.8;
      this.onGround = false;
      soundEngine.playJump();
    }
  }

  public triggerInteractOrRepair(): void {
    if (!this.alive || this.lobbyMode || this.modalOpen || this.paused) return;
    soundEngine.unlock();
    if (this.seatedBoatId) {
      this.disembarkCurrentBoat();
      return;
    }
    if (this.getActivePlacementStructureType()) {
      this.buildRotY += Math.PI / 4;
      return;
    }

    const lookHit = this.findLookTarget(1.35);
    if (lookHit) {
      if (lookHit.kind === 'boat') {
        this.callbacks.onBoardBoat(lookHit.boat.id);
        soundEngine.playSplash(false);
        return;
      }
      if (lookHit.kind === 'villager') {
        this.callbacks.onInteractVillager(lookHit.villager.id);
        soundEngine.playVillagerGreet();
        return;
      }
      if (lookHit.kind === 'animal') {
        if (!lookHit.animal.isBaby && !lookHit.animal.inLove) {
          this.callbacks.onFeedAnimal(lookHit.animal.id);
        }
        return;
      }
      if (lookHit.kind === 'structure') {
        const st = lookHit.structure;
        if (st.isBlueprint) {
          this.callbacks.onInteractStructure(st.id, 'fill_blueprint');
          soundEngine.playBuildPlace();
          return;
        }
        if (st.type === 'bed') {
          this.callbacks.onBedSleepStart?.(st.id);
          soundEngine.playUiClick();
          return;
        }
        if (st.type === 'campfire') {
          if (st.cooking?.ready) {
            this.callbacks.onInteractStructure(st.id, 'collect_cooked');
            soundEngine.playEat();
          } else {
            this.callbacks.onOpenCook?.(st.id);
            soundEngine.playUiClick();
          }
          return;
        }
        if (st.type === 'workbench') {
          this.callbacks.onOpenForge?.(st.id, st.level ?? 1);
          soundEngine.playUiClick();
          return;
        }
        if (st.type === 'doorway') {
          this.callbacks.onInteractStructure(st.id, 'toggle_door');
          soundEngine.playDoorToggle();
          return;
        }
        if (st.hp < st.maxHp) {
          this.callbacks.onInteractStructure(st.id, 'repair');
          soundEngine.playBuildPlace();
          return;
        }
      }
    }

    const nearBoat = this.findNearestBoat(4.4);
    if (nearBoat) {
      this.callbacks.onBoardBoat(nearBoat.state.id);
      soundEngine.playSplash(false);
      return;
    }

    const nearVillager = this.findNearestVillager(4.4);
    if (nearVillager) {
      this.callbacks.onInteractVillager(nearVillager.state.id);
      soundEngine.playVillagerGreet();
      return;
    }

    const target = this.findNearestInteractableStructure();
    if (target) {
      const st = target.state;
      if (st.isBlueprint) {
        this.callbacks.onInteractStructure(st.id, 'fill_blueprint');
        soundEngine.playBuildPlace();
        return;
      }
      if (st.type === 'bed') {
        this.callbacks.onBedSleepStart?.(st.id);
        soundEngine.playUiClick();
        return;
      }
      if (st.type === 'campfire') {
        if (st.cooking?.ready) {
          this.callbacks.onInteractStructure(st.id, 'collect_cooked');
          soundEngine.playEat();
        } else {
          this.callbacks.onOpenCook?.(st.id);
          soundEngine.playUiClick();
        }
        return;
      }
      if (st.type === 'workbench') {
        this.callbacks.onOpenForge?.(st.id, st.level ?? 1);
        soundEngine.playUiClick();
        return;
      }
      if (st.type === 'doorway') {
        this.callbacks.onInteractStructure(st.id, 'toggle_door');
        soundEngine.playDoorToggle();
        return;
      }
      if (st.hp < st.maxHp) {
        this.callbacks.onInteractStructure(st.id, 'repair');
        soundEngine.playBuildPlace();
        return;
      }
    }

    const animal = this.findNearestAnimal(4.6);
    if (animal && !animal.state.isBaby && !animal.state.inLove) {
      this.callbacks.onFeedAnimal(animal.state.id);
      return;
    }

    for (const entry of this.structureRigs.values()) {
      if (!entry.state.isBlueprint && entry.state.type === 'campfire') {
        const d = Math.hypot(entry.state.pos.x - this.playerPos.x, entry.state.pos.z - this.playerPos.z);
        if (d <= 5.2) {
          if (entry.state.cooking?.ready) {
            this.callbacks.onInteractStructure(entry.state.id, 'collect_cooked');
            soundEngine.playEat();
          } else {
            this.callbacks.onOpenCook?.(entry.state.id);
            soundEngine.playUiClick();
          }
          return;
        }
      }
    }
  }

  public loadSnapshot(playerId: string, snapshot: WorldSnapshot): void {
    this.lobbyMode = false;
    this.localPlayerId = playerId;
    this.seed = snapshot.seed;
    this.worldTime = snapshot.worldTime;
    this.dayCount = snapshot.dayCount;
    this.isNight = snapshot.isNight;
    this.weather = snapshot.weather ?? 'clear';

    const me = snapshot.players.find((p) => p.id === playerId);
    const spawnX = me ? me.pos.x : 0;
    const spawnZ = me ? me.pos.z : 4;

    // Rebuild environment for room seed & current quality preset centered on player spawn
    if (this.envMeshes) {
      this.scene.remove(this.envMeshes.group);
      this.envMeshes.dispose();
    }
    this.envMeshes = buildWorldEnvironment(
      this.seed,
      this.mats,
      this.qualityPreset,
      spawnX,
      spawnZ,
      this.renderDistance
    );
    this.scene.add(this.envMeshes.group);

    // Clear existing entities
    for (const p of this.playerRigs.values()) this.scene.remove(p.rig.root);
    this.playerRigs.clear();
    for (const z of this.zombieRigs.values()) this.scene.remove(z.rig.root);
    this.zombieRigs.clear();
    for (const a of this.animalRigs.values()) this.scene.remove(a.rig.root);
    this.animalRigs.clear();
    for (const v of this.villagerRigs.values()) this.scene.remove(v.rig.root);
    this.villagerRigs.clear();
    for (const b of this.boatRigs.values()) this.scene.remove(b.rig.root);
    this.boatRigs.clear();
    for (const s of this.structureRigs.values()) this.scene.remove(s.rig.root);
    this.structureRigs.clear();
    for (const g of this.gravestoneRigs.values()) this.scene.remove(g.mesh);
    this.gravestoneRigs.clear();
    for (const n of this.nodeMeshes.values()) this.scene.remove(n.mesh);
    this.nodeMeshes.clear();

    this.seatedBoatId = null;
    this.boatSpeed = 0;

    for (const node of snapshot.nodes) {
      this.upsertNode(node);
    }
    for (const s of snapshot.structures) {
      this.upsertStructure(s);
    }
    this.syncGravestones(snapshot.gravestones ?? []);
    this.syncBoats(snapshot.boats ?? []);
    this.syncVillagers(snapshot.villagers ?? []);
    this.syncPlayers(snapshot.players);
    this.syncZombies(snapshot.zombies);
    this.syncAnimals(snapshot.animals ?? []);

    if (me) {
      this.playerPos.set(me.pos.x, me.pos.y, me.pos.z);
      this.yaw = me.yaw;
      this.pitch = me.pitch;
      this.hp = me.hp;
      this.maxHp = me.maxHp;
      this.hunger = me.hunger ?? 100;
      this.oxygen = me.oxygen ?? 10;
      this.seatedBoatId = me.boatId ?? null;
      this.isSwimming = false;
      this.isUnderwater = false;
      this.cancelFishing();
      this.equippedShield = me.equippedShield ?? null;
      this.equippedArmor = me.equippedArmor ?? null;
      this.alive = me.alive;
    }
    this.updateDistanceCulling();
  }

  public applyTick(payload: {
    dayCount: number;
    worldTime: number;
    isNight: boolean;
    weather?: WeatherType;
    players: PlayerState[];
    zombies: ZombieState[];
    animals: AnimalState[];
    villagers?: VillagerState[];
    boats?: BoatState[];
    gravestones?: GravestoneSummary[];
    events: CombatEvent[];
  }): void {
    this.dayCount = payload.dayCount;
    this.worldTime = payload.worldTime;
    this.isNight = payload.isNight;
    if (payload.weather) {
      this.weather = payload.weather;
    }
    this.syncGravestones(payload.gravestones ?? []);
    this.syncBoats(payload.boats ?? []);
    this.syncVillagers(payload.villagers ?? []);
    this.syncPlayers(payload.players);
    this.syncZombies(payload.zombies);
    this.syncAnimals(payload.animals ?? []);
    for (const ev of payload.events) {
      this.spawnCombatFx(ev);
    }
  }

  private syncPlayers(players: PlayerState[]): void {
    const activeIds = new Set<string>();
    const nowMs = performance.now();
    for (const p of players) {
      activeIds.add(p.id);
      if (p.id === this.localPlayerId) {
        this.hp = p.hp;
        this.maxHp = p.maxHp;
        if (Math.abs(p.hunger - this.hunger) > 1.8 || p.hunger > this.hunger) {
          this.hunger = p.hunger;
        }
        const srvOx = p.oxygen ?? 10;
        if (srvOx <= 0 || Math.abs(srvOx - this.oxygen) > 0.9 || srvOx > this.oxygen) {
          this.oxygen = srvOx;
        }
        if (nowMs >= this.disembarkIgnoreUntil) {
          const srvBoatId = p.boatId ?? null;
          if (srvBoatId && srvBoatId !== this.seatedBoatId) {
            this.seatedBoatId = srvBoatId;
            const boatEntry = this.boatRigs.get(srvBoatId);
            if (boatEntry) {
              this.boatHeadingYaw = boatEntry.state.yaw;
              this.boatSpeed = 0;
              this.playerPos.set(boatEntry.state.pos.x, WATER_LEVEL + 0.16, boatEntry.state.pos.z);
              this.playerVelY = 0;
              this.isSwimming = false;
            }
          } else if (!srvBoatId && this.seatedBoatId) {
            this.seatedBoatId = null;
            this.boatSpeed = 0;
          }
        }
        this.equippedShield = p.equippedShield ?? null;
        this.equippedArmor = p.equippedArmor ?? null;
        const wasAlive = this.alive;
        this.alive = p.alive;
        if (!wasAlive && p.alive) {
          this.playerPos.set(p.pos.x, p.pos.y, p.pos.z);
          this.hunger = 100;
          this.oxygen = 10;
          this.seatedBoatId = null;
          this.boatSpeed = 0;
          this.isSwimming = false;
          this.isUnderwater = false;
          this.cancelFishing();
          this.inCave = false;
        }
      }

      let entry = this.playerRigs.get(p.id);
      if (!entry) {
        const rig = createPlayerRig(p.color, p.id === this.localPlayerId, this.mats);
        rig.contactShadow.visible = !this.renderer.shadowMap.enabled;
        rig.root.position.set(p.pos.x, p.pos.y, p.pos.z);
        this.scene.add(rig.root);
        entry = {
          rig,
          targetPos: new THREE.Vector3(p.pos.x, p.pos.y, p.pos.z),
          targetYaw: p.yaw,
          state: p,
        };
        this.playerRigs.set(p.id, entry);
      } else {
        entry.targetPos.set(p.pos.x, p.pos.y, p.pos.z);
        entry.targetYaw = p.yaw;
        entry.state = p;
      }

      // Sync equipped 3D weapon on character rig
      if (entry.rig.currentWeaponId !== p.equippedItem) {
        entry.rig.weaponMount.clear();
        entry.rig.weaponMount.add(createWeaponMesh(p.equippedItem, this.mats));
        entry.rig.currentWeaponId = p.equippedItem;
      }
      // Sync 3rd-person shield
      if (entry.rig.currentShieldId !== (p.equippedShield ?? null)) {
        entry.rig.shieldMount.clear();
        if (p.equippedShield) {
          entry.rig.shieldMount.add(createWeaponMesh(p.equippedShield, this.mats));
        }
        entry.rig.currentShieldId = p.equippedShield ?? null;
      }
      // Sync 3rd-person armor
      applyArmorVisual(entry.rig, p.equippedArmor ?? null, this.mats);
      entry.rig.root.visible = p.alive;
    }

    for (const [id, entry] of this.playerRigs.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(entry.rig.root);
        this.playerRigs.delete(id);
      }
    }
  }

  private syncZombies(zombies: ZombieState[]): void {
    const activeIds = new Set<string>();
    for (const z of zombies) {
      activeIds.add(z.id);
      let entry = this.zombieRigs.get(z.id);
      if (!entry) {
        const rig = createZombieRig(z.variant, this.mats);
        rig.contactShadow.visible = !this.renderer.shadowMap.enabled;
        rig.root.position.set(z.pos.x, z.pos.y, z.pos.z);
        this.scene.add(rig.root);
        entry = {
          rig,
          targetPos: new THREE.Vector3(z.pos.x, z.pos.y, z.pos.z),
          targetYaw: z.yaw,
          state: z,
        };
        this.zombieRigs.set(z.id, entry);
      } else {
        entry.targetPos.set(z.pos.x, z.pos.y, z.pos.z);
        entry.targetYaw = z.yaw;
        entry.state = z;
      }

      const ratio = Math.max(0, z.hp / z.maxHp);
      entry.rig.hpBarGroup.visible = ratio < 0.99;
      entry.rig.hpBarFill.scale.x = Math.max(0.01, ratio);
      entry.rig.hpBarFill.position.x = -(1 - ratio) * 0.4;
    }

    for (const [id, entry] of this.zombieRigs.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(entry.rig.root);
        this.zombieRigs.delete(id);
      }
    }
  }

  private syncAnimals(animals: AnimalState[]): void {
    const activeIds = new Set<string>();
    for (const a of animals) {
      activeIds.add(a.id);
      let entry = this.animalRigs.get(a.id);
      if (!entry) {
        const rig = createAnimalRig(a.kind, this.mats);
        rig.contactShadow.visible = !this.renderer.shadowMap.enabled;
        rig.root.position.set(a.pos.x, a.pos.y, a.pos.z);
        this.scene.add(rig.root);
        entry = {
          rig,
          targetPos: new THREE.Vector3(a.pos.x, a.pos.y, a.pos.z),
          targetYaw: a.yaw,
          state: a,
        };
        this.animalRigs.set(a.id, entry);
      } else {
        entry.targetPos.set(a.pos.x, a.pos.y, a.pos.z);
        entry.targetYaw = a.yaw;
        entry.state = a;
      }

      entry.rig.root.scale.setScalar(a.isBaby ? 0.58 : 1.0);
      if (entry.rig.adultFeature) {
        entry.rig.adultFeature.visible = !a.isBaby;
      }
      entry.rig.loveBadge.visible = a.inLove;
      const ratio = Math.max(0, a.hp / a.maxHp);
      entry.rig.hpBarGroup.visible = ratio < 0.99;
      entry.rig.hpBarFill.scale.x = Math.max(0.01, ratio);
      entry.rig.hpBarFill.position.x = -(1 - ratio) * 0.4;
    }

    for (const [id, entry] of this.animalRigs.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(entry.rig.root);
        this.animalRigs.delete(id);
      }
    }
  }

  private syncVillagers(villagers: VillagerState[]): void {
    const activeIds = new Set<string>();
    for (const v of villagers) {
      activeIds.add(v.id);
      const styleKey = `${v.profession}_${v.lifeStage}_${v.styleVariant}`;
      let entry = this.villagerRigs.get(v.id);
      if (!entry || entry.styleKey !== styleKey) {
        if (entry) {
          this.scene.remove(entry.rig.root);
        }
        const rig = createVillagerRig(v.profession, v.lifeStage, v.styleVariant, this.mats);
        rig.contactShadow.visible = !this.renderer.shadowMap.enabled;
        rig.root.position.set(v.pos.x, v.pos.y, v.pos.z);
        rig.root.rotation.y = v.yaw;
        this.scene.add(rig.root);
        entry = {
          rig,
          targetPos: new THREE.Vector3(v.pos.x, v.pos.y, v.pos.z),
          targetYaw: v.yaw,
          state: v,
          styleKey,
        };
        this.villagerRigs.set(v.id, entry);
      } else {
        entry.targetPos.set(v.pos.x, v.pos.y, v.pos.z);
        entry.targetYaw = v.yaw;
        entry.state = v;
      }

      const ratio = Math.max(0, v.hp / v.maxHp);
      entry.rig.hpBarGroup.visible = ratio < 0.99;
      entry.rig.hpBarFill.scale.x = Math.max(0.01, ratio);
      entry.rig.hpBarFill.position.x = -(1 - ratio) * 0.4;
    }

    for (const [id, entry] of this.villagerRigs.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(entry.rig.root);
        this.villagerRigs.delete(id);
      }
    }
  }

  private syncBoats(boats: BoatState[]): void {
    const activeIds = new Set<string>();
    for (const b of boats) {
      activeIds.add(b.id);
      let entry = this.boatRigs.get(b.id);
      if (!entry) {
        const rig = createBoatMesh(this.mats);
        rig.root.position.set(b.pos.x, b.pos.y, b.pos.z);
        rig.root.rotation.y = b.yaw;
        this.scene.add(rig.root);
        entry = {
          rig,
          targetPos: new THREE.Vector3(b.pos.x, b.pos.y, b.pos.z),
          targetYaw: b.yaw,
          state: b,
        };
        this.boatRigs.set(b.id, entry);
      } else {
        if (!(this.seatedBoatId === b.id && b.driverId === this.localPlayerId)) {
          entry.targetPos.set(b.pos.x, b.pos.y, b.pos.z);
          entry.targetYaw = b.yaw;
        }
        entry.state = b;
      }
    }

    for (const [id, entry] of this.boatRigs.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(entry.rig.root);
        this.boatRigs.delete(id);
        if (this.seatedBoatId === id) {
          this.seatedBoatId = null;
          this.boatSpeed = 0;
        }
      }
    }
  }

  private syncGravestones(gravestones: GravestoneSummary[]): void {
    const activeIds = new Set<string>();
    for (const g of gravestones) {
      activeIds.add(g.id);
      let entry = this.gravestoneRigs.get(g.id);
      if (!entry) {
        const mesh = createGravestoneMesh(g.ownerColor, this.mats);
        mesh.position.set(g.pos.x, g.pos.y, g.pos.z);
        mesh.rotation.y = g.rotY;
        this.scene.add(mesh);
        entry = { mesh, state: g };
        this.gravestoneRigs.set(g.id, entry);
      } else {
        entry.state = g;
      }
    }

    for (const [id, entry] of this.gravestoneRigs.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(entry.mesh);
        this.gravestoneRigs.delete(id);
      }
    }
  }

  public upsertStructure(s: StructureState): void {
    const existing = this.structureRigs.get(s.id);
    if (existing) {
      if (
        (existing.state.level ?? 1) !== (s.level ?? 1) ||
        Boolean(existing.state.isBlueprint) !== Boolean(s.isBlueprint)
      ) {
        this.scene.remove(existing.rig.root);
        const upgradedRig = createStructureMesh(s, this.mats);
        upgradedRig.root.matrixAutoUpdate = false;
        upgradedRig.root.updateMatrix();
        this.scene.add(upgradedRig.root);
        this.structureRigs.set(s.id, { rig: upgradedRig, state: s });
      } else {
        existing.state = s;
        if (s.type === 'campfire' && !s.isBlueprint) {
          updateCampfireCookingVisual(existing.rig, s, this.mats);
        }
      }
      return;
    }
    const rig = createStructureMesh(s, this.mats);
    rig.root.matrixAutoUpdate = false;
    rig.root.updateMatrix();
    this.scene.add(rig.root);
    this.structureRigs.set(s.id, { rig, state: s });
  }

  public removeStructure(id: string): void {
    const existing = this.structureRigs.get(id);
    if (existing) {
      this.scene.remove(existing.rig.root);
      this.structureRigs.delete(id);
    }
  }

  public upsertNode(node: ResourceNodeState): void {
    const existing = this.nodeMeshes.get(node.id);
    if (existing) {
      existing.state = node;
      existing.mesh.visible = !node.depleted;
      return;
    }
    const mesh = createResourceNodeMesh(
      node.kind,
      node.scale,
      this.mats,
      this.qualityPreset !== 'very_low' && this.qualityPreset !== 'low'
    );
    mesh.position.set(node.pos.x, node.pos.y, node.pos.z);
    mesh.rotation.y = node.rotY;
    mesh.visible = !node.depleted;
    mesh.traverse((o) => {
      o.matrixAutoUpdate = false;
      o.updateMatrix();
    });
    this.scene.add(mesh);
    this.nodeMeshes.set(node.id, { mesh, state: node });
  }

  public upsertNodesBatch(nodes: ResourceNodeState[]): void {
    for (const node of nodes) {
      this.upsertNode(node);
    }
    this.updateDistanceCulling();
  }

  private getParticleMat(hex: string, transparent = false): THREE.MeshBasicMaterial {
    const key = `${hex}_${transparent ? 't' : 'o'}`;
    let mat = this.particleMatCache.get(key);
    if (!mat) {
      mat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(hex),
        transparent,
        opacity: transparent ? 0.85 : 1,
      });
      this.particleMatCache.set(key, mat);
    }
    return mat;
  }

  private spawnCombatFx(ev: CombatEvent): void {
    if (ev.kind === 'projectile' || ev.kind === 'lightning') {
      const isBolt = ev.kind === 'lightning';
      const geo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(ev.origin.x, ev.origin.y, ev.origin.z),
        new THREE.Vector3(ev.target.x, ev.target.y, ev.target.z),
      ]);
      const mat = new THREE.LineBasicMaterial({ color: ev.color, transparent: true, opacity: 0.95 });
      const line = new THREE.Line(geo, mat);
      this.scene.add(line);
      this.tracers.push({ line, life: isBolt ? 0.24 : 0.14, maxLife: isBolt ? 0.24 : 0.14 });
      if (isBolt) {
        this.lightningFlash = 1.0;
        soundEngine.playThunder();
      } else if (ev.playerId !== this.localPlayerId) {
        soundEngine.playRangedShot(ev.color === '#38bdf8');
      }
      return;
    }

    if (ev.kind === 'shield_block') {
      soundEngine.playShieldBlock();
    } else if (ev.kind === 'player_hurt') {
      if (ev.playerId === this.localPlayerId) {
        soundEngine.playHurt();
      }
    } else if (ev.kind === 'animal_breed') {
      soundEngine.playBreedChime();
    } else if (ev.kind === 'cook') {
      if (ev.playerId === this.localPlayerId) {
        soundEngine.playCook();
      }
    } else if (ev.kind === 'explosion') {
      soundEngine.playVictory();
    } else if (ev.kind === 'animal_hit') {
      soundEngine.playHitConfirm();
    } else if (ev.kind === 'fish_catch') {
      if (ev.playerId !== this.localPlayerId) {
        soundEngine.playSplash(false);
      }
    } else if (ev.kind === 'villager_trade') {
      soundEngine.playVillagerGreet();
    } else if (ev.kind === 'villager_birth') {
      soundEngine.playBreedChime();
    } else if (ev.kind === 'boat_splash') {
      soundEngine.playSplash(false);
    } else if (ev.kind === 'gravestone_break') {
      soundEngine.playBuildPlace();
    } else if (ev.kind === 'bed_sleep') {
      soundEngine.playBreedChime();
    }

    if (
      ev.kind === 'zombie_hit' ||
      ev.kind === 'harvest' ||
      ev.kind === 'explosion' ||
      ev.kind === 'shield_block' ||
      ev.kind === 'player_hurt' ||
      ev.kind === 'animal_hit' ||
      ev.kind === 'animal_breed' ||
      ev.kind === 'cook' ||
      ev.kind === 'fish_catch' ||
      ev.kind === 'villager_trade' ||
      ev.kind === 'villager_birth' ||
      ev.kind === 'boat_splash' ||
      ev.kind === 'gravestone_spawn' ||
      ev.kind === 'gravestone_break' ||
      ev.kind === 'bed_sleep'
    ) {
      const count = ev.kind === 'explosion' ? 14 : ev.kind === 'harvest' || ev.kind === 'shield_block' ? 7 : 5;
      const mat = this.getParticleMat(ev.color);
      for (let i = 0; i < count; i++) {
        const mesh = new THREE.Mesh(this.particleGeo, mat);
        mesh.position.set(ev.target.x, ev.target.y, ev.target.z);
        if (ev.kind === 'explosion') mesh.scale.setScalar(1.65);
        this.scene.add(mesh);
        const spread = ev.kind === 'explosion' ? 7.5 : 4.5;
        this.particles.push({
          mesh,
          vel: new THREE.Vector3(
            (Math.random() - 0.5) * spread,
            1.8 + Math.random() * (ev.kind === 'explosion' ? 5.5 : 3.5),
            (Math.random() - 0.5) * spread
          ),
          life: ev.kind === 'explosion' ? 0.72 : 0.42,
          maxLife: ev.kind === 'explosion' ? 0.72 : 0.42,
        });
      }
      if (ev.playerId === this.localPlayerId) {
        if (ev.kind === 'zombie_hit') soundEngine.playHitConfirm();
        else if (ev.kind === 'harvest') soundEngine.playHarvest(ev.color !== '#f59e0b');
      }
    }
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (this.lobbyMode || this.modalOpen || this.paused) return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

    this.keys.add(e.code);

    if (e.code === 'KeyV') {
      this.togglePov();
    } else if (e.code === 'KeyR') {
      if (this.getActivePlacementStructureType()) {
        this.buildRotY += Math.PI / 4;
      } else {
        const target = this.findNearestInteractableStructure();
        if (target && target.state.hp < target.state.maxHp) {
          this.callbacks.onInteractStructure(target.state.id, 'repair');
        }
      }
    } else if (e.code === 'KeyE') {
      this.triggerInteractOrRepair();
    } else if (e.code === 'KeyQ') {
      this.callbacks.onUseMedkit();
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private handleMouseDown = (e: MouseEvent): void => {
    if (this.lobbyMode || this.modalOpen || this.paused) return;
    soundEngine.unlock();
    this.lastMouseX = e.clientX;
    this.lastMouseY = e.clientY;

    if (e.button === 2) {
      this.isDraggingLook = true;
      const isRanged =
        this.activeSlot.kind === 'item' && ITEM_DEFINITIONS[this.activeSlot.id]?.category === 'ranged';
      if (!isRanged && this.equippedShield) {
        this.mouseBlock = true;
      } else {
        this.isAiming = true;
      }
      return;
    }

    if (e.button === 0) {
      if (!this.pointerLocked && this.pointerLockSupported) {
        this.requestLock();
      }
      this.triggerPrimaryAction();
    }
  };

  private handleMouseUp = (e: MouseEvent): void => {
    if (e.button === 2) {
      this.isAiming = false;
      this.mouseBlock = false;
      this.isDraggingLook = false;
      this.lastMouseX = null;
      this.lastMouseY = null;
    }
  };

  private handleMouseMove = (e: MouseEvent): void => {
    if (this.lobbyMode || this.modalOpen || this.paused) return;
    if (!this.pointerLocked && !this.isDraggingLook) return;

    const sens = (this.isAiming ? 0.0018 : 0.0024) * this.lookSensitivity;
    let dx = e.movementX;
    let dy = e.movementY;
    if (!this.pointerLocked && dx === 0 && dy === 0 && this.lastMouseX !== null && this.lastMouseY !== null) {
      dx = e.clientX - this.lastMouseX;
      dy = e.clientY - this.lastMouseY;
    }
    this.lastMouseX = e.clientX;
    this.lastMouseY = e.clientY;

    this.yaw -= dx * sens;
    this.pitch = THREE.MathUtils.clamp(this.pitch - dy * sens, -1.35, 1.35);
  };

  private handleDeviceOrientation = (e: DeviceOrientationEvent): void => {
    if (!this.gyroEnabled || this.lobbyMode || this.modalOpen || this.paused || !this.alive) {
      this.lastGyroAlpha = null;
      this.lastGyroPitchVal = null;
      return;
    }
    if (e.alpha === null || e.beta === null) return;
    const orient =
      window.screen?.orientation?.angle ??
      (window as unknown as { orientation?: number }).orientation ??
      0;
    const normAng = ((orient % 360) + 360) % 360;
    const curPitch =
      normAng === 90
        ? -(e.gamma ?? 0)
        : normAng === 270
          ? (e.gamma ?? 0)
          : normAng === 180
            ? -e.beta
            : e.beta;

    if (this.lastGyroAlpha === null || this.lastGyroPitchVal === null) {
      this.lastGyroAlpha = e.alpha;
      this.lastGyroPitchVal = curPitch;
      return;
    }
    let dAlpha = e.alpha - this.lastGyroAlpha;
    if (dAlpha > 180) dAlpha -= 360;
    if (dAlpha < -180) dAlpha += 360;
    const dPitch = curPitch - this.lastGyroPitchVal;
    this.lastGyroAlpha = e.alpha;
    this.lastGyroPitchVal = curPitch;

    // Ignore erratic sensor spikes
    if (Math.abs(dAlpha) > 25 || Math.abs(dPitch) > 25) return;
    const sens = 0.01745 * this.lookSensitivity * 0.95;
    this.yaw += dAlpha * sens;
    this.pitch = THREE.MathUtils.clamp(this.pitch + dPitch * sens, -1.35, 1.35);
  };

  private cancelFishing(): void {
    this.fishingPhase = 'idle';
    if (this.fishingBobberMesh) this.fishingBobberMesh.visible = false;
    if (this.fishingLineMesh) this.fishingLineMesh.visible = false;
  }

  private spawnWaterParticles(pos: THREE.Vector3, count = 8, bubble = false): void {
    const mat = this.getParticleMat(bubble ? '#bae6fd' : '#7dd3fc', true);
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(this.particleGeo, mat);
      mesh.position.set(
        pos.x + (Math.random() - 0.5) * 0.45,
        pos.y + 0.05,
        pos.z + (Math.random() - 0.5) * 0.45
      );
      this.scene.add(mesh);
      this.particles.push({
        mesh,
        vel: bubble
          ? new THREE.Vector3((Math.random() - 0.5) * 0.4, 1.4 + Math.random() * 0.9, (Math.random() - 0.5) * 0.4)
          : new THREE.Vector3((Math.random() - 0.5) * 3.2, 2.2 + Math.random() * 2.4, (Math.random() - 0.5) * 3.2),
        life: bubble ? 0.7 : 0.46,
        maxLife: bubble ? 0.7 : 0.46,
      });
    }
  }

  private findWaterCastTarget(strictOnly = false): THREE.Vector3 | null {
    if (this.inCave) return null;
    const eyeY = this.playerPos.y + 1.56;
    const dir = _v1.set(0, 0, -1).applyEuler(new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ')).normalize();
    if (dir.y < -0.04) {
      const t = (WATER_LEVEL - eyeY) / dir.y;
      if (t >= 1.5 && t <= 12.5) {
        const ix = this.playerPos.x + dir.x * t;
        const iz = this.playerPos.z + dir.z * t;
        if (isWaterAt(ix, iz, this.seed)) {
          return new THREE.Vector3(ix, WATER_LEVEL, iz);
        }
      }
    }
    if (strictOnly) return null;
    // Fallback check straight ahead along water surface when actively clicking to cast/launch
    const fwdX = -Math.sin(this.yaw);
    const fwdZ = -Math.cos(this.yaw);
    for (let dist = 3; dist <= 9.5; dist += 1.2) {
      const wx = this.playerPos.x + fwdX * dist;
      const wz = this.playerPos.z + fwdZ * dist;
      if (isWaterAt(wx, wz, this.seed)) {
        return new THREE.Vector3(wx, WATER_LEVEL, wz);
      }
    }
    return null;
  }

  public triggerPrimaryAction(): void {
    if (!this.alive || this.lobbyMode || this.modalOpen || this.paused) return;

    if (this.activeSlot.kind === 'build') {
      const placement = this.computeBuildPlacement(this.activeSlot.type);
      this.callbacks.onPlaceStructure(this.activeSlot.type, placement.pos, this.buildRotY);
      soundEngine.playBuildPlace();
      return;
    }

    const bpStruct = this.getActiveBlueprintStructureType();
    if (bpStruct) {
      const placement = this.computeBuildPlacement(bpStruct);
      this.callbacks.onPlaceStructure(bpStruct, placement.pos, this.buildRotY);
      soundEngine.playBuildPlace();
      return;
    }

    const itemId = this.activeSlot.id;
    const summonShrine = this.getActiveSummonShrineType();
    if (summonShrine && (itemId === 'totem_t1' || itemId === 'totem_t2' || itemId === 'totem_t3')) {
      const placement = this.computeBuildPlacement(summonShrine);
      this.callbacks.onSummonBoss(itemId, placement.pos, this.buildRotY);
      soundEngine.playBossSummon();
      return;
    }

    if (itemId === 'fishing_rod') {
      const now = performance.now() / 1000;
      if (this.fishingPhase === 'bite') {
        this.swingAnim = 0.85;
        soundEngine.playFishingCatch();
        this.spawnWaterParticles(this.fishingBobberPos, 10);
        this.callbacks.onFishCatch({
          x: this.fishingBobberPos.x,
          y: this.fishingBobberPos.y,
          z: this.fishingBobberPos.z,
        });
        this.cancelFishing();
        return;
      }
      if (this.fishingPhase === 'waiting') {
        this.swingAnim = 0.45;
        soundEngine.playSwing(false);
        this.cancelFishing();
        return;
      }
      const waterPt = this.findWaterCastTarget();
      if (waterPt) {
        this.fishingBobberPos.copy(waterPt);
        this.fishingPhase = 'waiting';
        this.fishingBiteAt = now + 2.2 + Math.random() * 2.2;
        this.fishingExpireAt = this.fishingBiteAt + 3.8;
        this.swingAnim = 0.8;
        soundEngine.playFishingCast();
        this.spawnWaterParticles(waterPt, 7);
      } else {
        this.swingAnim = 0.45;
        soundEngine.playSwing(false);
      }
      return;
    }

    if (itemId === 'boat') {
      const waterPt = this.findWaterCastTarget();
      if (waterPt) {
        this.callbacks.onDeployBoat(
          { x: waterPt.x, y: WATER_LEVEL, z: waterPt.z },
          this.yaw + Math.PI
        );
        this.swingAnim = 0.7;
        soundEngine.playSplash(true);
      } else {
        this.swingAnim = 0.35;
      }
      return;
    }

    if (itemId === 'medkit') {
      this.callbacks.onUseMedkit();
      return;
    }

    const def = ITEM_DEFINITIONS[itemId];
    if (!def) return;
    if (def.category === 'food') {
      this.callbacks.onEatFood(itemId);
      soundEngine.playEat();
      return;
    }
    if (
      def.category === 'relic' ||
      def.category === 'shield' ||
      def.category === 'armor' ||
      def.category === 'blueprint'
    )
      return;

    const now = performance.now() / 1000;
    if (now - this.lastAttackTime < def.cooldown) return;
    this.lastAttackTime = now;

    if (def.category === 'ranged') {
      this.recoilAnim = 1.0;
      soundEngine.playRangedShot(itemId === 'rifle');
    } else {
      this.swingAnim = 1.0;
      soundEngine.playSwing(itemId === 'battleaxe' || itemId === 'crystal_blade');
    }

    const origin = {
      x: this.playerPos.x,
      y: this.playerPos.y + 1.56,
      z: this.playerPos.z,
    };
    const dirVec = _v1.set(0, 0, -1).applyEuler(new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ')).normalize();
    this.callbacks.onAttack(origin, { x: dirVec.x, y: dirVec.y, z: dirVec.z }, itemId);
  }

  private clearBuildGhost(): void {
    if (this.buildGhost) {
      this.scene.remove(this.buildGhost);
      this.buildGhost = null;
      this.currentGhostType = null;
    }
  }

  private updateBuildGhost(type: StructureType): void {
    if (this.currentGhostType === type && this.buildGhost) return;
    this.clearBuildGhost();
    this.currentGhostType = type;
    const dummyState: StructureState = {
      id: 'ghost',
      type,
      pos: { x: 0, y: 0, z: 0 },
      rotY: 0,
      hp: 100,
      maxHp: 100,
      ownerId: 'local',
      doorOpen: false,
    };
    const rig = createStructureMesh(dummyState, this.mats);
    rig.root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        (obj as THREE.Mesh).material = this.buildGhostMat;
        obj.castShadow = false;
        obj.receiveShadow = false;
      }
      if ((obj as THREE.Light).isLight) {
        obj.visible = false;
      }
    });
    this.buildGhost = rig.root;
    this.scene.add(this.buildGhost);
  }

  private computeBuildPlacement(type: StructureType): { pos: Vec3 } {
    const forwardX = -Math.sin(this.yaw);
    const forwardZ = -Math.cos(this.yaw);
    const rawX = this.playerPos.x + forwardX * 4.2;
    const rawZ = this.playerPos.z + forwardZ * 4.2;

    const snap =
      type === 'foundation' ||
      type === 'wall' ||
      type === 'doorway' ||
      type === 'window_wall' ||
      type === 'roof' ||
      type === 'stairs';
    const x = snap ? Math.round(rawX / 2) * 2 : rawX;
    const z = snap ? Math.round(rawZ / 2) * 2 : rawZ;
    const cave = isPointInCave(x, z, this.seed);
    let y = getWalkableHeight(x, z, this.seed, cave);

    // Roofs elevate above walls if snapped over a foundation/wall
    if (type === 'roof') {
      y += 2.9;
    } else if (
      type === 'wall' ||
      type === 'doorway' ||
      type === 'window_wall' ||
      type === 'stairs'
    ) {
      // Check if sitting on an existing foundation
      for (const s of this.structureRigs.values()) {
        if (s.state.type === 'foundation' && !s.state.isBlueprint) {
          if (Math.abs(s.state.pos.x - x) < 2.1 && Math.abs(s.state.pos.z - z) < 2.1) {
            y = Math.max(y, s.state.pos.y + 0.46);
            break;
          }
        }
      }
    }

    return { pos: { x, y, z } };
  }

  private findNearestInteractableStructure(): { state: StructureState } | null {
    let best: { state: StructureState } | null = null;
    let bestDist = 4.4;
    for (const entry of this.structureRigs.values()) {
      const d = Math.hypot(
        entry.state.pos.x - this.playerPos.x,
        entry.state.pos.z - this.playerPos.z
      );
      if (d < bestDist) {
        if (
          entry.state.isBlueprint ||
          entry.state.type === 'doorway' ||
          entry.state.type === 'bed' ||
          entry.state.type === 'workbench' ||
          entry.state.type === 'campfire' ||
          entry.state.hp < entry.state.maxHp
        ) {
          bestDist = d;
          best = entry;
        }
      }
    }
    return best;
  }

  private findLookTarget(radiusMult = 1.0):
    | { kind: 'gravestone'; gravestone: GravestoneSummary; dist: number }
    | { kind: 'structure'; structure: StructureState; dist: number }
    | { kind: 'boat'; boat: BoatState; dist: number }
    | { kind: 'villager'; villager: VillagerState; dist: number }
    | { kind: 'animal'; animal: AnimalState; dist: number }
    | { kind: 'node'; node: ResourceNodeState; dist: number }
    | null {
    const ox = this.playerPos.x;
    const oy = this.playerPos.y + 1.6;
    const oz = this.playerPos.z;
    const dir = _v1.set(0, 0, -1).applyEuler(new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ')).normalize();

    let bestHit:
      | { kind: 'gravestone'; gravestone: GravestoneSummary; dist: number }
      | { kind: 'structure'; structure: StructureState; dist: number }
      | { kind: 'boat'; boat: BoatState; dist: number }
      | { kind: 'villager'; villager: VillagerState; dist: number }
      | { kind: 'animal'; animal: AnimalState; dist: number }
      | { kind: 'node'; node: ResourceNodeState; dist: number }
      | null = null;
    let bestDist = Infinity;

    const testSphere = (cx: number, cy: number, cz: number, r: number, maxRange: number): number | null => {
      const dx = cx - ox;
      const dy = cy - oy;
      const dz = cz - oz;
      const t = dx * dir.x + dy * dir.y + dz * dir.z;
      if (t < 0.1 || t > maxRange || t >= bestDist) return null;
      const px = dx - dir.x * t;
      const py = dy - dir.y * t;
      const pz = dz - dir.z * t;
      const perpSq = px * px + py * py + pz * pz;
      const rad = r * radiusMult;
      return perpSq <= rad * rad ? t : null;
    };

    for (const entry of this.gravestoneRigs.values()) {
      const t = testSphere(entry.state.pos.x, entry.state.pos.y + 0.65, entry.state.pos.z, 0.88, 4.4);
      if (t !== null) {
        bestDist = t;
        bestHit = { kind: 'gravestone', gravestone: entry.state, dist: t };
      }
    }

    for (const entry of this.structureRigs.values()) {
      const st = entry.state;
      const isInteractable =
        Boolean(st.isBlueprint) ||
        st.type === 'bed' ||
        st.type === 'doorway' ||
        st.type === 'workbench' ||
        st.type === 'campfire' ||
        st.hp < st.maxHp;
      if (!isInteractable) continue;
      const hitH = st.type === 'doorway' || st.type === 'wall' ? 1.35 : st.type === 'bed' ? 0.45 : 0.85;
      const hitR = st.type === 'bed' ? 1.15 : st.type === 'doorway' ? 1.35 : 1.25;
      const t = testSphere(st.pos.x, st.pos.y + hitH, st.pos.z, hitR, 4.6);
      if (t !== null) {
        bestDist = t;
        bestHit = { kind: 'structure', structure: st, dist: t };
      }
    }

    if (!this.seatedBoatId) {
      for (const entry of this.boatRigs.values()) {
        const t = testSphere(entry.state.pos.x, entry.state.pos.y + 0.3, entry.state.pos.z, 1.35, 4.8);
        if (t !== null) {
          bestDist = t;
          bestHit = { kind: 'boat', boat: entry.state, dist: t };
        }
      }
      for (const entry of this.villagerRigs.values()) {
        const t = testSphere(entry.state.pos.x, entry.state.pos.y + 1.0, entry.state.pos.z, 0.85, 4.6);
        if (t !== null) {
          bestDist = t;
          bestHit = { kind: 'villager', villager: entry.state, dist: t };
        }
      }
      for (const entry of this.animalRigs.values()) {
        const t = testSphere(entry.state.pos.x, entry.state.pos.y + 0.65, entry.state.pos.z, 0.92, 4.7);
        if (t !== null) {
          bestDist = t;
          bestHit = { kind: 'animal', animal: entry.state, dist: t };
        }
      }
    }

    for (const node of this.nodeMeshes.values()) {
      if (node.state.depleted) continue;
      const hitY =
        node.state.kind.includes('tree') ? node.state.pos.y + 1.55 : node.state.pos.y + 0.72;
      const hitR = Math.max(0.9, 1.1 * node.state.scale);
      const t = testSphere(node.state.pos.x, hitY, node.state.pos.z, hitR, 3.8);
      if (t !== null) {
        bestDist = t;
        bestHit = { kind: 'node', node: node.state, dist: t };
      }
    }

    return bestHit;
  }

  private findNearestAnimal(maxDist = 4.6): { state: AnimalState } | null {
    let best: { state: AnimalState } | null = null;
    let bestDist = maxDist;
    for (const entry of this.animalRigs.values()) {
      const d = Math.hypot(
        entry.state.pos.x - this.playerPos.x,
        entry.state.pos.z - this.playerPos.z
      );
      if (d < bestDist) {
        bestDist = d;
        best = entry;
      }
    }
    return best;
  }

  private findNearestVillager(maxDist = 4.5): { state: VillagerState } | null {
    let best: { state: VillagerState } | null = null;
    let bestDist = maxDist;
    for (const entry of this.villagerRigs.values()) {
      const d = Math.hypot(
        entry.state.pos.x - this.playerPos.x,
        entry.state.pos.z - this.playerPos.z
      );
      if (d < bestDist) {
        bestDist = d;
        best = entry;
      }
    }
    return best;
  }

  private findNearestBoat(maxDist = 4.4): { state: BoatState } | null {
    let best: { state: BoatState } | null = null;
    let bestDist = maxDist;
    for (const entry of this.boatRigs.values()) {
      const d = Math.hypot(
        entry.state.pos.x - this.playerPos.x,
        entry.state.pos.z - this.playerPos.z
      );
      if (d < bestDist) {
        bestDist = d;
        best = entry;
      }
    }
    return best;
  }

  private ensureBoatGhost(): void {
    if (this.boatGhostMesh) {
      this.boatGhostMesh.visible = true;
      return;
    }
    const rig = createBoatMesh(this.mats);
    rig.root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        (obj as THREE.Mesh).material = this.buildGhostMat;
        obj.castShadow = false;
        obj.receiveShadow = false;
      }
    });
    this.boatGhostMesh = rig.root;
    this.scene.add(this.boatGhostMesh);
  }

  private disembarkCurrentBoat(): void {
    const boatId = this.seatedBoatId;
    const boat = boatId ? this.boatRigs.get(boatId)?.state : undefined;
    const bx = boat ? boat.pos.x : this.playerPos.x;
    const bz = boat ? boat.pos.z : this.playerPos.z;
    let exitX = bx + 2.2;
    let exitZ = bz;
    let exitY = getWalkableHeight(exitX, exitZ, this.seed, false);

    // Prefer nearby dry shoreline within 2.2..4.2m
    let foundDry = false;
    for (let r = 2.2; r <= 4.2 && !foundDry; r += 1.0) {
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2;
        const cx = bx + Math.cos(ang) * r;
        const cz = bz + Math.sin(ang) * r;
        const gy = getWalkableHeight(cx, cz, this.seed, false);
        if (gy >= WATER_LEVEL - 0.12) {
          exitX = cx;
          exitZ = cz;
          exitY = gy + 0.05;
          foundDry = true;
          break;
        }
      }
    }
    if (!foundDry) {
      exitY = Math.max(getWalkableHeight(exitX, exitZ, this.seed, false), WATER_LEVEL - 0.55);
    }

    this.seatedBoatId = null;
    this.boatSpeed = 0;
    this.disembarkIgnoreUntil = performance.now() + 480;
    this.keys.delete('Space');
    this.playerPos.set(exitX, exitY, exitZ);
    this.playerVelY = 0;
    this.onGround = foundDry;
    const myRig = this.localPlayerId ? this.playerRigs.get(this.localPlayerId) : undefined;
    if (myRig) {
      myRig.state.boatId = null;
      myRig.rig.bodyGroup.position.y = 0;
      myRig.rig.bodyGroup.rotation.x = 0;
      myRig.rig.leftLeg.rotation.x = 0;
      myRig.rig.rightLeg.rotation.x = 0;
      myRig.rig.leftArm.rotation.x = 0;
      myRig.rig.rightArm.rotation.x = 0;
    }
    this.callbacks.onDisembarkBoat({ x: exitX, y: exitY, z: exitZ });
    soundEngine.playSplash(false);
  }

  private updateAtmosphere(delta: number): void {
    // Sun arc from worldTime [0, 1)
    // Day: 0.0 -> DAY_FRACTION (20m), Night: DAY_FRACTION -> 1.0 (10m)
    const dayProgress =
      this.worldTime < DAY_FRACTION
        ? this.worldTime / DAY_FRACTION
        : 1 + (this.worldTime - DAY_FRACTION) / (1 - DAY_FRACTION);
    const sunTheta = dayProgress * Math.PI;
    const sunY = Math.sin(sunTheta);
    const sunX = Math.cos(sunTheta);

    const isNight = this.worldTime >= DAY_FRACTION;
    const duskStart = DAY_FRACTION - 0.08;
    const duskSpan = 0.14;
    const duskFactor =
      this.worldTime > duskStart && this.worldTime < duskStart + duskSpan
        ? Math.sin(((this.worldTime - duskStart) / duskSpan) * Math.PI)
        : 0;
    this.lastDuskFactor = duskFactor;

    // Follow player with sun shadow frustum so shadows stay crisp anywhere
    const focusX = this.lobbyMode ? this.lobbyFocus.x : this.playerPos.x;
    const focusZ = this.lobbyMode ? this.lobbyFocus.z : this.playerPos.z;
    this.sunLight.target.position.set(focusX, 0, focusZ);

    const caveSample = this.inCave ? getCaveInfoAt(this.playerPos.x, this.playerPos.z, this.seed) : null;
    const caveDarkness = this.inCave
      ? Math.min(1, Math.max(0.25, ((caveSample?.along ?? 5) - 1.0) / 8.5))
      : 0;

    if (!isNight) {
      this.sunLight.position.set(focusX + sunX * 55, Math.max(8, sunY * 72), focusZ + 26);
      this.sunLight.color.copy(_sunColorDay).lerp(_sunColorDusk, duskFactor);
      const daySun = THREE.MathUtils.lerp(1.65, 0.7, duskFactor);
      this.sunLight.intensity = this.inCave ? THREE.MathUtils.lerp(daySun * 0.2, 0.008, caveDarkness) : daySun;
      _tmpColor.copy(_skyDay).lerp(_skyDusk, duskFactor);
      this.fog.color.copy(_fogDay).lerp(_fogDusk, duskFactor);
      const dayHemi = THREE.MathUtils.lerp(0.78, 0.42, duskFactor);
      this.hemiLight.intensity = this.inCave ? THREE.MathUtils.lerp(dayHemi * 0.25, 0.018, caveDarkness) : dayHemi;
    } else {
      // Moonlight from opposite arc
      this.sunLight.position.set(focusX - 28, 52, focusZ - 24);
      this.sunLight.color.copy(_moonColor);
      this.sunLight.intensity = this.inCave ? THREE.MathUtils.lerp(0.1, 0.004, caveDarkness) : 0.42;
      _tmpColor.copy(_skyNight).lerp(_skyDusk, duskFactor * 0.5);
      this.fog.color.copy(_fogNight).lerp(_fogDusk, duskFactor * 0.4);
      this.hemiLight.intensity = this.inCave ? THREE.MathUtils.lerp(0.08, 0.015, caveDarkness) : 0.24;
    }

    const camUnderwater = !this.inCave && !this.lobbyMode && this.camera.position.y < WATER_LEVEL - 0.03;

    if (this.lightningFlash > 0) {
      this.lightningFlash = Math.max(0, this.lightningFlash - delta * 4.5);
      if (!this.inCave) {
        this.sunLight.intensity += this.lightningFlash * 3.8;
        this.hemiLight.intensity += this.lightningFlash * 0.9;
      }
    }

    if (camUnderwater) {
      _tmpColor.lerp(_skyUnderwater, 0.88);
      this.fog.color.lerp(_fogUnderwater, 0.9);
      this.sunLight.intensity *= 0.65;
      this.fog.near = THREE.MathUtils.damp(this.fog.near, 1.4, 8, delta);
      this.fog.far = THREE.MathUtils.damp(this.fog.far, 24, 8, delta);
    } else if (this.inCave) {
      _tmpColor.lerp(_skyCave, Math.max(0.75, caveDarkness * 0.98));
      this.fog.color.lerp(_skyCave, Math.max(0.75, caveDarkness * 0.98));
      this.fog.near = THREE.MathUtils.damp(this.fog.near, THREE.MathUtils.lerp(4.5, 1.8, caveDarkness), 5, delta);
      this.fog.far = THREE.MathUtils.damp(this.fog.far, THREE.MathUtils.lerp(36, 19, caveDarkness), 5, delta);
    } else {
      let weatherDark = 0;
      let fogScale = 1;
      if (this.weather === 'rain') {
        weatherDark = 0.25;
        fogScale = 0.78;
      } else if (this.weather === 'storm') {
        weatherDark = 0.45;
        fogScale = 0.62;
      } else if (this.weather === 'snow') {
        weatherDark = 0.14;
        fogScale = 0.74;
      }
      if (weatherDark > 0) {
        const cloudColor = this.weather === 'snow' ? _fogDay : _fogNight;
        _tmpColor.lerp(cloudColor, weatherDark * 0.65);
        this.fog.color.lerp(cloudColor, weatherDark * 0.7);
        this.sunLight.intensity *= 1 - weatherDark * 0.55;
      }
      const targetNear = this.renderDistance * (isNight ? 0.25 : 0.44) * fogScale;
      const targetFar = this.renderDistance * (isNight ? 0.88 : 1.04) * fogScale;
      this.fog.near = THREE.MathUtils.damp(this.fog.near, targetNear, 4, delta);
      this.fog.far = THREE.MathUtils.damp(this.fog.far, targetFar, 4, delta);
    }

    this.scene.background = _tmpColor;
    if (this.envMeshes) {
      this.envMeshes.skyDome.position.set(focusX, 0, focusZ);
      this.envMeshes.stars.position.set(focusX, 0, focusZ);
      (this.envMeshes.skyDome.material as THREE.MeshBasicMaterial).color.copy(_tmpColor);
      (this.envMeshes.stars.material as THREE.PointsMaterial).opacity =
        isNight && !this.inCave && !camUnderwater && this.weather !== 'storm' && this.weather !== 'rain'
          ? 0.85
          : 0;
    }

    if (this.lobbyMode) {
      soundEngine.setMusicSituation({
        inLobby: true,
        paused: false,
        isBoss: false,
        isNight: false,
        inCave: false,
        weather: 'clear',
        onWater: false,
      });
    } else if (this.paused) {
      soundEngine.setMusicSituation({
        inLobby: false,
        paused: true,
        isBoss: false,
        isNight,
        inCave: this.inCave,
        weather: this.weather,
        onWater: Boolean(this.seatedBoatId) || this.isSwimming,
      });
    } else {
      let hasBoss = false;
      for (const z of this.zombieRigs.values()) {
        if (z.state.bossTier) {
          hasBoss = true;
          break;
        }
      }
      soundEngine.setMusicSituation({
        inLobby: false,
        paused: false,
        isBoss: hasBoss,
        isNight,
        inCave: this.inCave,
        weather: this.weather,
        onWater: Boolean(this.seatedBoatId) || this.isSwimming,
      });
    }
  }

  private isCurrentlyBlocking(): boolean {
    return Boolean(
      this.equippedShield &&
        this.alive &&
        !this.modalOpen &&
        !this.paused &&
        !this.isAiming &&
        (this.mouseBlock || this.keys.has('KeyG') || this.touchBlock)
    );
  }

  private stepLocalPlayer(delta: number): void {
    if (this.lobbyMode) {
      // Scenic cinematic orbit over dry terrain backdrop
      this.demoAngle += delta * 0.12;
      const cx = this.lobbyFocus.x + Math.sin(this.demoAngle) * 26;
      const cz = this.lobbyFocus.z + Math.cos(this.demoAngle) * 24;
      this.camera.position.set(cx, this.lobbyFocus.y + 11.5, cz);
      this.camera.lookAt(this.lobbyFocus.x, this.lobbyFocus.y + 2.2, this.lobbyFocus.z);
      return;
    }

    if (!this.alive) return;

    // Keyboard turn fallback (ArrowLeft / ArrowRight)
    if (this.keys.has('ArrowLeft')) this.yaw += 2.1 * delta;
    if (this.keys.has('ArrowRight')) this.yaw -= 2.1 * delta;

    const keyFwd =
      (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) -
      (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0);
    const keyStrafe =
      (this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('KeyA') ? 1 : 0);

    const fwd = Math.abs(this.touchMoveY) > 0.05 ? this.touchMoveY : keyFwd;
    const strafe = Math.abs(this.touchMoveX) > 0.05 ? this.touchMoveX : keyStrafe;

    const wantsMove = Math.abs(fwd) > 0.05 || Math.abs(strafe) > 0.05;
    const localState = this.localPlayerId ? this.playerRigs.get(this.localPlayerId)?.state : undefined;
    if (localState?.sleeping && (wantsMove || this.keys.has('Space'))) {
      this.callbacks.onBedSleepStop?.();
    }
    const wantsSprint =
      (this.keys.has('ShiftLeft') ||
        this.keys.has('ShiftRight') ||
        this.touchSprint ||
        this.sprintToggle) &&
      wantsMove &&
      this.hunger > 2;

    if (this.hunger <= 2) {
      this.sprintToggle = false;
    }

    const drainRate = this.seatedBoatId
      ? 0.06
      : wantsMove
        ? wantsSprint
          ? 0.8333
          : 0.1667
        : 0.04;
    this.hunger = Math.max(0, this.hunger - drainRate * delta);

    const isBlocking = this.isCurrentlyBlocking();
    const now = performance.now() / 1000;
    const nowMs = performance.now();

    const boatEntry = this.seatedBoatId ? this.boatRigs.get(this.seatedBoatId) : undefined;
    if (this.seatedBoatId && boatEntry) {
      this.inCave = false;
      this.isSwimming = false;
      this.onGround = false;
      this.playerVelY = 0;
      this.oxygen = 10;

      if (this.keys.has('Space')) {
        this.disembarkCurrentBoat();
        return;
      }

      if (boatEntry.state.driverId === this.localPlayerId) {
        const throttle = fwd;
        const targetSpd = throttle > 0.05 ? throttle * 8.2 : throttle < -0.05 ? throttle * 3.4 : 0;
        this.boatSpeed = THREE.MathUtils.damp(this.boatSpeed, targetSpd, Math.abs(throttle) > 0.05 ? 4.5 : 2.2, delta);
        if (Math.abs(strafe) > 0.05) {
          this.boatHeadingYaw -= strafe * 1.85 * delta;
          this.yaw -= strafe * 1.15 * delta;
        }

        const dx = Math.sin(this.boatHeadingYaw) * this.boatSpeed * delta;
        const dz = Math.cos(this.boatHeadingYaw) * this.boatSpeed * delta;
        const tryX = clampToWorldBounds(this.playerPos.x + dx, this.playerPos.z, false);
        const tryZ = clampToWorldBounds(this.playerPos.x, this.playerPos.z + dz, false);
        const tryBoth = clampToWorldBounds(this.playerPos.x + dx, this.playerPos.z + dz, false);

        if (!tryBoth.inCave && getWalkableHeight(tryBoth.x, tryBoth.z, this.seed, false) <= WATER_LEVEL - 0.06) {
          this.playerPos.x = tryBoth.x;
          this.playerPos.z = tryBoth.z;
        } else if (!tryX.inCave && getWalkableHeight(tryX.x, tryX.z, this.seed, false) <= WATER_LEVEL - 0.06) {
          this.playerPos.x = tryX.x;
          this.boatSpeed *= 0.65;
        } else if (!tryZ.inCave && getWalkableHeight(tryZ.x, tryZ.z, this.seed, false) <= WATER_LEVEL - 0.06) {
          this.playerPos.z = tryZ.z;
          this.boatSpeed *= 0.65;
        } else {
          this.boatSpeed = 0;
        }

        this.playerPos.y = WATER_LEVEL + 0.16;
        boatEntry.rig.root.position.set(this.playerPos.x, WATER_LEVEL, this.playerPos.z);
        boatEntry.rig.root.rotation.y = this.boatHeadingYaw;
        boatEntry.targetPos.set(this.playerPos.x, WATER_LEVEL, this.playerPos.z);
        boatEntry.targetYaw = this.boatHeadingYaw;

        if (Math.abs(this.boatSpeed) > 1.1) {
          if (now - this.lastOarSound > 0.68) {
            this.lastOarSound = now;
            soundEngine.playOarRow();
          }
          if (now - this.lastBoatWakeAt > 0.22) {
            this.lastBoatWakeAt = now;
            const wakeX = this.playerPos.x - Math.sin(this.boatHeadingYaw) * 1.4;
            const wakeZ = this.playerPos.z - Math.cos(this.boatHeadingYaw) * 1.4;
            this.spawnWaterParticles(_v2.set(wakeX, WATER_LEVEL, wakeZ), 3, true);
          }
        }

        if (nowMs - this.lastBoatSend >= 50) {
          this.lastBoatSend = nowMs;
          this.callbacks.onControlBoat(
            boatEntry.state.id,
            { x: this.playerPos.x, y: WATER_LEVEL, z: this.playerPos.z },
            this.boatHeadingYaw,
            this.boatSpeed
          );
        }
      } else {
        // Riding as passenger in villager or friend's boat
        this.playerPos.set(boatEntry.rig.root.position.x, WATER_LEVEL + 0.16, boatEntry.rig.root.position.z);
      }
    } else {
      const preFloorY = getWalkableHeight(this.playerPos.x, this.playerPos.z, this.seed, this.inCave);
      const overWater =
        !this.inCave && preFloorY < WATER_LEVEL - 0.18 && this.playerPos.y < WATER_LEVEL + 0.65;

      const baseSpeed = overWater
        ? (wantsSprint ? 7.6 : 4.8) * 0.6
        : wantsSprint
          ? 7.6
          : 4.8;
      const moveSpeed = this.isAiming || isBlocking ? baseSpeed * 0.65 : baseSpeed;

      _camForward.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)).normalize();
      _camRight.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw)).normalize();

      _v1.set(0, 0, 0);
      if (fwd !== 0) _v1.addScaledVector(_camForward, fwd);
      if (strafe !== 0) _v1.addScaledVector(_camRight, strafe);
      if (_v1.lengthSq() > 1) _v1.normalize();

      let nextX = this.playerPos.x + _v1.x * moveSpeed * delta;
      let nextZ = this.playerPos.z + _v1.z * moveSpeed * delta;

      // Structure collision push-out (walls, closed doorways, workbenches)
      for (const entry of this.structureRigs.values()) {
        if (entry.state.isBlueprint) continue;
        const def = STRUCTURE_DEFINITIONS[entry.state.type];
        if (!def.blocksMovement) continue;
        if (entry.state.type === 'doorway' && entry.state.doorOpen) continue;

        const dx = nextX - entry.state.pos.x;
        const dz = nextZ - entry.state.pos.z;
        const d = Math.hypot(dx, dz);
        const minR = def.radius + 0.32;
        if (d < minR && Math.abs(this.playerPos.y - entry.state.pos.y) < 2.6) {
          // Box-ish axis push for walls oriented along rotY
          if (entry.state.type === 'wall' || entry.state.type === 'doorway' || entry.state.type === 'window_wall') {
            const cos = Math.cos(-entry.state.rotY);
            const sin = Math.sin(-entry.state.rotY);
            const lx = dx * cos - dz * sin;
            const lz = dx * sin + dz * cos;
            if (Math.abs(lx) < 2.15 && Math.abs(lz) < 0.58) {
              if (entry.state.type === 'doorway' && Math.abs(lx) < 0.6 && entry.state.doorOpen) continue;
              const pushZ = lz >= 0 ? 0.58 : -0.58;
              const rCos = Math.cos(entry.state.rotY);
              const rSin = Math.sin(entry.state.rotY);
              nextX = entry.state.pos.x + (lx * rCos - pushZ * rSin);
              nextZ = entry.state.pos.z + (lx * rSin + pushZ * rCos);
            }
          } else if (d > 0.001) {
            nextX = entry.state.pos.x + (dx / d) * minR;
            nextZ = entry.state.pos.z + (dz / d) * minR;
          }
        }
      }

      const clamped = clampToWorldBounds(nextX, nextZ, this.inCave, this.seed);
      this.inCave = clamped.inCave;
      this.playerPos.x = clamped.x;
      this.playerPos.z = clamped.z;

      // Ground, Foundation, Roof & Walkable Stairs elevation + jump/swim physics
      let floorY = getWalkableHeight(this.playerPos.x, this.playerPos.z, this.seed, this.inCave);
      for (const entry of this.structureRigs.values()) {
        if (entry.state.isBlueprint) continue;
        const dx = this.playerPos.x - entry.state.pos.x;
        const dz = this.playerPos.z - entry.state.pos.z;
        if (entry.state.type === 'foundation') {
          if (Math.abs(dx) < 2.05 && Math.abs(dz) < 2.05) {
            floorY = Math.max(floorY, entry.state.pos.y + 0.47);
          }
        } else if (entry.state.type === 'roof') {
          if (
            this.playerPos.y >= entry.state.pos.y - 0.45 &&
            Math.abs(dx) < 2.05 &&
            Math.abs(dz) < 2.05
          ) {
            floorY = Math.max(floorY, entry.state.pos.y + 0.2);
          }
        } else if (entry.state.type === 'stairs') {
          const cos = Math.cos(-entry.state.rotY);
          const sin = Math.sin(-entry.state.rotY);
          const lx = dx * cos - dz * sin;
          const lz = dx * sin + dz * cos;
          if (Math.abs(lx) < 2.05 && Math.abs(lz) < 2.15) {
            const t = THREE.MathUtils.clamp((1.95 - lz) / 3.9, 0, 1);
            const rampY = entry.state.pos.y + t * 2.88;
            if (this.playerPos.y >= rampY - 0.85) {
              floorY = Math.max(floorY, rampY);
            }
          }
        }
      }

      const inWater = !this.inCave && floorY < WATER_LEVEL - 0.18 && this.playerPos.y < WATER_LEVEL - 0.35;
      if (inWater && !this.isSwimming) {
        soundEngine.playSplash(true);
        this.spawnWaterParticles(_v2.set(this.playerPos.x, WATER_LEVEL, this.playerPos.z), 10);
      }
      this.isSwimming = inWater;

      if (inWater) {
        this.onGround = false;
        const surfaceY = WATER_LEVEL - 1.22 + Math.sin(now * 2.8) * 0.085;
        const wantsDive =
          this.keys.has('KeyX') ||
          this.keys.has('ControlLeft') ||
          this.keys.has('ControlRight') ||
          this.touchDive ||
          (fwd > 0.25 && this.pitch < -0.52);

        if (this.keys.has('Space')) {
          if (floorY >= WATER_LEVEL - 0.55) {
            this.playerVelY = 5.2;
          } else {
            const targetClimb = Math.max(0, (WATER_LEVEL - 0.95 - this.playerPos.y) * 3.0);
            this.playerVelY = THREE.MathUtils.damp(
              this.playerVelY,
              Math.min(2.2, targetClimb),
              8,
              delta
            );
          }
        } else if (wantsDive) {
          this.playerVelY = THREE.MathUtils.damp(this.playerVelY, -3.2, 8, delta);
        } else {
          const buoy = THREE.MathUtils.clamp((surfaceY - this.playerPos.y) * 4.2, -2.5, 3.2);
          this.playerVelY = THREE.MathUtils.damp(this.playerVelY, buoy, 7, delta);
        }

        this.playerPos.y += this.playerVelY * delta;
        if (this.playerPos.y <= floorY) {
          this.playerPos.y = floorY;
          this.playerVelY = Math.max(0, this.playerVelY);
        }

        if (wantsMove) {
          this.walkCycle += delta * (wantsSprint ? 9 : 6.5);
          if (now - this.lastSwimSound > 0.62) {
            this.lastSwimSound = now;
            soundEngine.playSwimStroke();
          }
        }
      } else {
        if (this.keys.has('Space') && this.onGround) {
          this.playerVelY = 6.8;
          this.onGround = false;
          soundEngine.playJump();
        }

        const wasOnGround = this.onGround;
        this.playerVelY -= 19.5 * delta;
        this.playerPos.y += this.playerVelY * delta;

        if (this.playerPos.y <= floorY) {
          this.playerPos.y = floorY;
          this.playerVelY = 0;
          this.onGround = true;
          if (!wasOnGround) {
            soundEngine.playLand();
          }
        }

        // Footstep cycle
        if (wantsMove && this.onGround) {
          this.walkCycle += delta * (wantsSprint ? 12 : 8);
          const stepInterval = wantsSprint ? 0.34 : 0.48;
          if (now - this.lastStepSound > stepInterval) {
            this.lastStepSound = now;
            soundEngine.playFootstep(this.inCave, wantsSprint);
          }
        }
      }

      // 10s underwater oxygen tracking & bubble FX
      const headSubmerged = !this.inCave && this.playerPos.y + 1.54 < WATER_LEVEL;
      if (headSubmerged) {
        this.oxygen = Math.max(0, this.oxygen - delta);
        if (now - this.lastBubbleAt > 1.25) {
          this.lastBubbleAt = now;
          soundEngine.playBubble();
          this.spawnWaterParticles(
            _v2.set(this.playerPos.x, this.playerPos.y + 1.58, this.playerPos.z),
            4,
            true
          );
        }
      } else {
        this.oxygen = Math.min(10, this.oxygen + delta * 3.0);
      }
    }

    // Camera POV & smooth damping
    const targetFov = this.isAiming ? 56 : wantsSprint ? 78 : 72;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 10, delta);
      this.camera.updateProjectionMatrix();
    }

    const targetBlend = this.povMode === 'third' ? 1 : 0;
    this.povBlend = THREE.MathUtils.damp(this.povBlend, targetBlend, 12, delta);

    const eyeY = this.playerPos.y + 1.62;
    const fpPos = _v2.set(this.playerPos.x, eyeY, this.playerPos.z);

    // 3rd person over-the-shoulder position
    const lookDir = _v3.set(0, 0, -1).applyEuler(new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ')).normalize();
    const rightDir = _camRight.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw)).normalize();
    const tpPos = _v1
      .copy(fpPos)
      .addScaledVector(rightDir, 0.72)
      .addScaledVector(lookDir, -3.6);
    tpPos.y += 0.35;

    // Prevent camera from clipping below terrain or above cave ceiling
    const tpCave = isPointInCave(tpPos.x, tpPos.z, this.seed);
    const tpFloor = getWalkableHeight(tpPos.x, tpPos.z, this.seed, tpCave) + 0.4;
    if (tpPos.y < tpFloor) tpPos.y = tpFloor;
    if (tpCave) {
      const ceil = getCaveCeilingHeight(tpPos.x, tpPos.z, this.seed) - 0.45;
      if (tpPos.y > ceil) tpPos.y = ceil;
    }

    this.camera.position.lerpVectors(fpPos, tpPos, this.povBlend);
    this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
    this.isUnderwater = !this.inCave && this.camera.position.y < WATER_LEVEL - 0.03;

    // Toggle 1st-person viewmodel vs 3rd-person character mesh cleanly
    const isFpActive = this.povBlend < 0.35;
    this.fpRig.group.visible = isFpActive;

    const myRig = this.localPlayerId ? this.playerRigs.get(this.localPlayerId) : undefined;
    if (myRig) {
      myRig.rig.bodyGroup.visible = !isFpActive;
      myRig.rig.root.position.copy(this.playerPos);
      myRig.rig.root.rotation.y = this.yaw + Math.PI;
      if (myRig.rig.flashlight) {
        myRig.rig.flashlight.visible = false;
        myRig.rig.flashlight.intensity = 0;
      }
      if (myRig.rig.torchLight) {
        const holdingTorch = this.activeSlot.kind === 'item' && this.activeSlot.id === 'torch';
        myRig.rig.torchLight.visible = holdingTorch;
        myRig.rig.torchLight.intensity = holdingTorch ? 8.2 + Math.sin(performance.now() * 0.015) * 0.9 : 0;
      }
    }

    // Update 1st-person viewmodel weapon, shield & swing/recoil/block animation
    const equippedId: ItemId = this.activeSlot.kind === 'item' ? this.activeSlot.id : 'hands';
    if (this.fpRig.currentId !== equippedId) {
      this.fpRig.weaponMount.clear();
      this.fpRig.weaponMount.add(createWeaponMesh(equippedId, this.mats));
      this.fpRig.currentId = equippedId;
    }
    if (this.fpRig.currentShieldId !== this.equippedShield) {
      this.fpRig.shieldMount.clear();
      if (this.equippedShield) {
        this.fpRig.shieldMount.add(createWeaponMesh(this.equippedShield, this.mats));
      }
      this.fpRig.currentShieldId = this.equippedShield;
    }
    this.fpRig.shieldGroup.visible = Boolean(this.equippedShield);

    this.swingAnim = Math.max(0, this.swingAnim - delta * 4.2);
    this.recoilAnim = Math.max(0, this.recoilAnim - delta * 5.8);
    this.blockAnim = THREE.MathUtils.damp(this.blockAnim, isBlocking ? 1 : 0, 14, delta);

    const bobX = wantsMove ? Math.cos(this.walkCycle) * 0.018 : 0;
    const bobY = wantsMove ? Math.abs(Math.sin(this.walkCycle)) * 0.022 : 0;
    const swingAngle = Math.sin(this.swingAnim * Math.PI) * 1.15;

    this.fpRig.armGroup.position.set(
      (this.isAiming ? 0.14 : 0.34) + bobX,
      -0.31 - bobY,
      -0.52 + this.recoilAnim * 0.08
    );
    this.fpRig.armGroup.rotation.set(-swingAngle + this.recoilAnim * 0.2, swingAngle * 0.35, 0);

    this.fpRig.shieldGroup.position.set(
      THREE.MathUtils.lerp(-0.4, -0.14, this.blockAnim) + bobX * 0.5,
      THREE.MathUtils.lerp(-0.34, -0.14, this.blockAnim) - bobY * 0.5,
      THREE.MathUtils.lerp(-0.54, -0.4, this.blockAnim)
    );
    this.fpRig.shieldGroup.rotation.set(0, THREE.MathUtils.lerp(0.28, -0.08, this.blockAnim), 0);

    // Update active fishing bobber & monofilament line
    if (this.fishingPhase !== 'idle') {
      const distToBob = this.playerPos.distanceTo(this.fishingBobberPos);
      if (equippedId !== 'fishing_rod' || distToBob > 14.5) {
        this.cancelFishing();
      } else {
        if (this.fishingPhase === 'waiting' && now >= this.fishingBiteAt) {
          this.fishingPhase = 'bite';
          soundEngine.playFishingBite();
          this.spawnWaterParticles(this.fishingBobberPos, 6);
        } else if (this.fishingPhase === 'bite' && now >= this.fishingExpireAt) {
          this.fishingPhase = 'waiting';
          this.fishingBiteAt = now + 2.2 + Math.random() * 2.0;
          this.fishingExpireAt = this.fishingBiteAt + 3.8;
        }
        const bobOffset =
          this.fishingPhase === 'bite'
            ? -0.1 + Math.sin(now * 28) * 0.08
            : Math.sin(now * 3.4) * 0.03;
        this.fishingBobberMesh.visible = true;
        this.fishingBobberMesh.position.set(
          this.fishingBobberPos.x,
          WATER_LEVEL + bobOffset,
          this.fishingBobberPos.z
        );

        const tipWorld = _v3;
        if (isFpActive) {
          this.fpRig.weaponMount.localToWorld(tipWorld.set(0, 1.55, -0.08));
        } else if (myRig) {
          myRig.rig.weaponMount.localToWorld(tipWorld.set(0, 1.55, -0.08));
        } else {
          tipWorld.set(this.playerPos.x, this.playerPos.y + 1.5, this.playerPos.z);
        }
        this.fishingLinePosAttr.setXYZ(0, tipWorld.x, tipWorld.y, tipWorld.z);
        this.fishingLinePosAttr.setXYZ(
          1,
          this.fishingBobberMesh.position.x,
          this.fishingBobberMesh.position.y + 0.04,
          this.fishingBobberMesh.position.z
        );
        this.fishingLinePosAttr.needsUpdate = true;
        this.fishingLineMesh.visible = true;
      }
    }

    // Update Build / Blueprint / Summon / Boat Deploy Ghost preview
    const ghostType = this.getActivePlacementStructureType();
    if (ghostType && this.buildGhost) {
      const p = this.computeBuildPlacement(ghostType);
      this.buildGhost.position.set(p.pos.x, p.pos.y, p.pos.z);
      this.buildGhost.rotation.y = this.buildRotY;
    }
    if (this.boatGhostMesh) {
      if (equippedId === 'boat') {
        const waterPt = this.findWaterCastTarget();
        if (waterPt) {
          this.boatGhostMesh.visible = true;
          this.boatGhostMesh.position.set(waterPt.x, WATER_LEVEL, waterPt.z);
          this.boatGhostMesh.rotation.y = this.yaw + Math.PI;
        } else {
          this.boatGhostMesh.visible = false;
        }
      } else {
        this.boatGhostMesh.visible = false;
      }
    }

    // Network input sync (~20Hz)
    const nowMsSync = performance.now();
    if (nowMsSync - this.lastNetworkSend >= 50) {
      this.lastNetworkSend = nowMsSync;
      this.callbacks.onSendInput({
        pos: { x: this.playerPos.x, y: this.playerPos.y, z: this.playerPos.z },
        yaw: this.yaw,
        pitch: this.pitch,
        equippedItem: equippedId,
        isBlocking,
        flashlightOn: false,
        isMoving: wantsMove,
        isSprinting: wantsSprint,
      });
    }

    // HUD telemetry (~12Hz)
    if (nowMsSync - this.lastHudSend >= 85) {
      this.lastHudSend = nowMsSync;
      this.callbacks.onHudUpdate(this.buildHudTelemetry(wantsSprint, isBlocking));
    }
  }

  private buildHudTelemetry(isSprinting = false, isBlocking = false): HudTelemetry {
    let nearCampfire = false;
    let nearWorkbench = false;
    let workbenchLevel = 0;
    let nearestWorkbenchId: string | null = null;
    let nearestWbDist = Infinity;
    let nearBedId: string | null = null;
    let interactPrompt: string | null = null;

    const nearBoat = !this.seatedBoatId ? this.findNearestBoat(4.4) : null;
    const nearVillager = !this.seatedBoatId ? this.findNearestVillager(4.4) : null;
    const nearAnimal = !this.seatedBoatId ? this.findNearestAnimal(4.6) : null;

    for (const entry of this.structureRigs.values()) {
      if (entry.state.isBlueprint) continue;
      const d = Math.hypot(entry.state.pos.x - this.playerPos.x, entry.state.pos.z - this.playerPos.z);
      if (entry.state.type === 'campfire' && d <= 5.2) nearCampfire = true;
      if (entry.state.type === 'bed' && d <= 4.4 && !nearBedId) nearBedId = entry.state.id;
      if (entry.state.type === 'workbench' && d <= 5.5) {
        nearWorkbench = true;
        const lv = entry.state.level ?? 1;
        if (lv > workbenchLevel || (lv === workbenchLevel && d < nearestWbDist)) {
          workbenchLevel = lv;
          nearestWorkbenchId = entry.state.id;
          nearestWbDist = d;
        }
      }
    }

    // Strict crosshair look-ray prompt: ONLY shows when looking directly at something (or casting onto water)
    const lookHit = this.findLookTarget(1.0);
    if (lookHit) {
      if (lookHit.kind === 'gravestone') {
        interactPrompt = `[Left Click] Break ${lookHit.gravestone.ownerName}'s Gravestone to Reclaim Items`;
      } else if (lookHit.kind === 'structure') {
        const st = lookHit.structure;
        if (st.isBlueprint) {
          const def = STRUCTURE_DEFINITIONS[st.type];
          const contributed = st.contributed ?? {};
          const missing: string[] = [];
          for (const [res, needed] of Object.entries(def.cost) as Array<[ResourceType, number]>) {
            const rem = Math.max(0, needed - (contributed[res] ?? 0));
            if (rem > 0) missing.push(`${rem} ${RESOURCE_LABELS[res].name}`);
          }
          interactPrompt =
            missing.length > 0
              ? `[E] Fill ${def.name} Blueprint (${missing.join(', ')})`
              : `[E] Complete ${def.name} Blueprint`;
        } else if (st.type === 'bed') {
          interactPrompt = '[E] Sleep in Bed (10s · Night Hostiles Must Be Clear)';
        } else if (st.type === 'doorway') {
          interactPrompt = `[E] ${st.doorOpen ? 'Close' : 'Open'} Door`;
        } else if (st.type === 'workbench') {
          interactPrompt = '[E] Open Forge Workbench';
        } else if (st.type === 'campfire') {
          if (st.cooking?.ready) {
            interactPrompt = `[E] Collect ${ITEM_DEFINITIONS[st.cooking.recipeId].name}`;
          } else if (st.cooking) {
            const secs = Math.max(
              0,
              Math.ceil((st.cooking.durationMs - (Date.now() - st.cooking.startedAt)) / 1000)
            );
            interactPrompt = `[E] Hearth · Cooking ${ITEM_DEFINITIONS[st.cooking.recipeId].name} (${secs}s)`;
          } else {
            interactPrompt = '[E] Open Stone Hearth';
          }
        } else if (st.hp < st.maxHp) {
          interactPrompt = `[R] Repair ${STRUCTURE_DEFINITIONS[st.type].name}`;
        }
      } else if (lookHit.kind === 'boat') {
        interactPrompt = '[E] Board Wooden Rowboat';
      } else if (lookHit.kind === 'villager') {
        const v = lookHit.villager;
        const prof = VILLAGER_PROFESSIONS[v.profession];
        const stage = v.lifeStage === 'youth' ? 'Youth' : v.lifeStage === 'elder' ? 'Elder' : 'Adult';
        const tradeHint =
          v.profession === 'fisher'
            ? '2 Timber → Fish'
            : v.profession === 'farmer'
              ? '2 Fiber → Berries/Stew'
              : '2 Granite → Copper';
        interactPrompt = `[E] Talk / Trade · ${v.name} (${stage} ${prof.title} · ${tradeHint})`;
      } else if (lookHit.kind === 'animal') {
        if (!lookHit.animal.isBaby && !lookHit.animal.inLove) {
          interactPrompt = `[E] Feed ${ANIMAL_DEFINITIONS[lookHit.animal.kind].name} (Berry / Fiber)`;
        }
      } else if (lookHit.kind === 'node') {
        const activeTool =
          this.activeSlot.kind === 'item' ? ITEM_DEFINITIONS[this.activeSlot.id] : undefined;
        const toolPower = activeTool?.miningPower ?? 0;
        const label = lookHit.node.kind.replace('_', ' ').replace(/\b\w/g, (c) => c.toUpperCase());
        const req = NODE_REQUIRED_MINING_POWER[lookHit.node.kind];
        interactPrompt =
          toolPower < req.power
            ? `${label} — Needs ${req.toolHint}`
            : `[Left Click] Harvest ${label}`;
      }
    }

    const summonShrine = this.getActiveSummonShrineType();
    if (!interactPrompt && summonShrine) {
      interactPrompt = '[Left Click] Place Shrine & Summon Boss · [R] Rotate';
    }
    if (!interactPrompt && this.activeSlot.kind === 'item' && this.activeSlot.id === 'boat') {
      if (this.findWaterCastTarget(true)) {
        interactPrompt = '[Left Click] Launch Wooden Rowboat on Water';
      }
    }
    if (!interactPrompt && this.activeSlot.kind === 'item' && this.activeSlot.id === 'fishing_rod') {
      if (this.fishingPhase === 'bite') {
        interactPrompt = 'BITE! [Left Click] Reel in Fish!';
      } else if (this.fishingPhase === 'waiting') {
        interactPrompt = 'Line Cast — Wait for a Bite ([Left Click] Reel Back)';
      } else if (this.findWaterCastTarget(true)) {
        interactPrompt = '[Left Click] Cast Fishing Rod';
      }
    }

    // Horizontal Compass Markers (other players + dead players' / local player's gravestones)
    const compassMarkers: CompassMarker[] = [];
    const fwdX = -Math.sin(this.yaw);
    const fwdZ = -Math.cos(this.yaw);
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);

    const deadPlayersWithGrave = new Set<string>();
    for (const gEntry of this.gravestoneRigs.values()) {
      const g = gEntry.state;
      const isMine = g.ownerId === this.localPlayerId;
      const ownerState = this.playerRigs.get(g.ownerId)?.state;
      const ownerDead = ownerState ? !ownerState.alive : false;
      if (!isMine && !ownerDead) continue;
      if (ownerDead) deadPlayersWithGrave.add(g.ownerId);

      const dx = g.pos.x - this.playerPos.x;
      const dz = g.pos.z - this.playerPos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.25) {
        const fwdDot = (dx * fwdX + dz * fwdZ) / dist;
        const rightDot = (dx * rightX + dz * rightZ) / dist;
        compassMarkers.push({
          id: `grave_${g.id}`,
          label: isMine ? 'Your Gravestone' : `${g.ownerName}'s Gravestone`,
          color: g.ownerColor,
          kind: 'skull',
          relAngle: Math.atan2(rightDot, fwdDot),
          distance: Math.round(dist),
        });
      }
    }

    for (const pEntry of this.playerRigs.values()) {
      const p = pEntry.state;
      if (p.id === this.localPlayerId) continue;
      if (!p.alive && deadPlayersWithGrave.has(p.id)) continue;
      const dx = p.pos.x - this.playerPos.x;
      const dz = p.pos.z - this.playerPos.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.25) continue;
      const fwdDot = (dx * fwdX + dz * fwdZ) / dist;
      const rightDot = (dx * rightX + dz * rightZ) / dist;
      compassMarkers.push({
        id: `p_${p.id}`,
        label: p.name,
        color: p.color,
        kind: p.alive ? 'player' : 'skull',
        relAngle: Math.atan2(rightDot, fwdDot),
        distance: Math.round(dist),
      });
    }

    const myState = this.localPlayerId ? this.playerRigs.get(this.localPlayerId)?.state : undefined;

    return {
      hp: this.hp,
      maxHp: this.maxHp,
      hunger: this.hunger,
      oxygen: this.oxygen,
      isSwimming: this.isSwimming,
      isUnderwater: this.isUnderwater,
      fishingState:
        this.fishingPhase === 'idle' ? 'idle' : this.fishingPhase === 'waiting' ? 'casting' : 'bite',
      equippedShield: this.equippedShield,
      equippedArmor: this.equippedArmor,
      isBlocking,
      isSprinting,
      inCave: this.inCave,
      biome: this.inCave
        ? 'alpine_cavern'
        : getBiomeAt(this.playerPos.x, this.playerPos.z, this.seed),
      nearCampfire,
      nearWorkbench,
      workbenchLevel,
      nearestWorkbenchId,
      nearAnimalId: nearAnimal ? nearAnimal.state.id : null,
      nearAnimalKind: nearAnimal ? nearAnimal.state.kind : null,
      nearVillagerId: nearVillager ? nearVillager.state.id : null,
      nearVillagerLabel: nearVillager
        ? `${nearVillager.state.name} (${VILLAGER_PROFESSIONS[nearVillager.state.profession].title})`
        : null,
      nearBoatId: nearBoat ? nearBoat.state.id : null,
      inBoat: Boolean(this.seatedBoatId),
      weather: this.weather,
      sleeping: Boolean(myState?.sleeping),
      sleepProgress: myState?.sleepProgress ?? 0,
      nearBedId,
      compassMarkers,
      interactPrompt,
      pointerLocked: this.pointerLocked,
      pointerLockSupported: this.pointerLockSupported,
      pos: { x: this.playerPos.x, y: this.playerPos.y, z: this.playerPos.z },
    };
  }

  private animateEntities(delta: number, elapsed: number): void {
    // Players smooth interpolation & walk/swim/boat cycle
    for (const [id, entry] of this.playerRigs.entries()) {
      if (id !== this.localPlayerId) {
        entry.rig.root.position.lerp(entry.targetPos, Math.min(1, delta * 14));
        entry.rig.root.rotation.y = entry.targetYaw + Math.PI;
      }
      const seatedInBoat =
        id === this.localPlayerId ? Boolean(this.seatedBoatId) : Boolean(entry.state.boatId);
      if (seatedInBoat) {
        entry.rig.bodyGroup.position.y = -0.34;
        entry.rig.bodyGroup.rotation.x = THREE.MathUtils.damp(entry.rig.bodyGroup.rotation.x, 0, 10, delta);
        entry.rig.leftLeg.rotation.x = -Math.PI / 2.2;
        entry.rig.rightLeg.rotation.x = -Math.PI / 2.2;
        entry.rig.leftArm.rotation.x = -0.68;
        entry.rig.rightArm.rotation.x = -0.68;
        continue;
      }
      entry.rig.bodyGroup.position.y = 0;

      const inWater = entry.rig.root.position.y < WATER_LEVEL - 0.38;
      const moving = entry.state.isMoving;
      const freq = inWater ? 6.5 : entry.state.isSprinting ? 11 : 7;
      const amp = moving ? (inWater ? 0.42 : 0.55) : inWater ? 0.16 : 0.04;
      const swing = Math.sin(elapsed * freq) * amp;
      entry.rig.bodyGroup.rotation.x = THREE.MathUtils.damp(
        entry.rig.bodyGroup.rotation.x,
        inWater ? 0.36 : 0,
        8,
        delta
      );
      entry.rig.leftLeg.rotation.x = swing;
      entry.rig.rightLeg.rotation.x = -swing;
      entry.rig.leftArm.rotation.x = entry.state.isBlocking ? -1.15 : inWater ? -1.35 + swing : -swing * 0.7;
      entry.rig.rightArm.rotation.x = inWater ? -1.35 - swing : swing * 0.5 - 0.2;
    }

    // Living Villagers smooth interpolation, seated boat attachment, & profession animations
    for (const entry of this.villagerRigs.values()) {
      entry.rig.hpBarGroup.quaternion.copy(this.camera.quaternion);
      const boatEntry = entry.state.boatId ? this.boatRigs.get(entry.state.boatId) : undefined;

      if (entry.state.boatId && boatEntry) {
        const bYaw = boatEntry.rig.root.rotation.y;
        const isDriver = boatEntry.state.driverId === entry.state.id;
        const seatOff = isDriver ? 0.22 : -0.72;
        const targetSeatX = boatEntry.rig.root.position.x + Math.sin(bYaw) * seatOff;
        const targetSeatY = boatEntry.rig.root.position.y + boatEntry.rig.hullGroup.position.y + 0.06;
        const targetSeatZ = boatEntry.rig.root.position.z + Math.cos(bYaw) * seatOff;

        entry.rig.root.position.x = THREE.MathUtils.damp(entry.rig.root.position.x, targetSeatX, 16, delta);
        entry.rig.root.position.y = THREE.MathUtils.damp(entry.rig.root.position.y, targetSeatY, 16, delta);
        entry.rig.root.position.z = THREE.MathUtils.damp(entry.rig.root.position.z, targetSeatZ, 16, delta);
        entry.rig.root.rotation.y = isDriver ? bYaw : entry.targetYaw;
        entry.rig.bodyGroup.position.y = -0.34;
        entry.rig.bodyGroup.rotation.x = Math.sin(elapsed * 1.4 + entry.targetPos.x) * 0.03;
        entry.rig.bodyGroup.rotation.z = boatEntry.rig.hullGroup.rotation.z * 0.65;
        entry.rig.leftLeg.rotation.x = -Math.PI / 2.2;
        entry.rig.rightLeg.rotation.x = -Math.PI / 2.2;

        const bSpd =
          this.seatedBoatId === boatEntry.state.id && boatEntry.state.driverId === this.localPlayerId
            ? this.boatSpeed
            : boatEntry.state.speed;
        if (isDriver && Math.abs(bSpd) > 0.25) {
          const row = elapsed * 5.8;
          const rowSwing = -0.68 + Math.sin(row) * 0.34;
          entry.rig.leftArm.rotation.x = rowSwing;
          entry.rig.rightArm.rotation.x = rowSwing;
          entry.rig.headGroup.rotation.y = Math.sin(elapsed * 0.8) * 0.08;
        } else {
          entry.rig.leftArm.rotation.x = -0.62;
          entry.rig.rightArm.rotation.x = -0.62;
          entry.rig.headGroup.rotation.y = Math.sin(elapsed * 1.1 + entry.targetPos.x) * 0.28;
        }
      } else {
        entry.rig.root.position.lerp(entry.targetPos, Math.min(1, delta * 12));
        entry.rig.root.rotation.y = entry.targetYaw;
        entry.rig.bodyGroup.position.y = 0;
        entry.rig.bodyGroup.rotation.z = 0;
        entry.rig.bodyGroup.rotation.x = entry.state.lifeStage === 'elder' ? 0.08 : 0;
        if (entry.state.state === 'work') {
          const workSwing = Math.abs(Math.sin(elapsed * 5.2 + entry.targetPos.x));
          entry.rig.leftLeg.rotation.x = 0;
          entry.rig.rightLeg.rotation.x = 0;
          entry.rig.leftArm.rotation.x = -0.25;
          entry.rig.rightArm.rotation.x =
            entry.state.profession === 'fisher' ? -1.05 - workSwing * 0.25 : -0.85 - workSwing * 0.72;
          entry.rig.headGroup.rotation.y = Math.sin(elapsed * 1.4) * 0.12;
        } else if (entry.state.state === 'wander' || entry.state.state === 'defend') {
          const swing = Math.sin(elapsed * 7.8 + entry.targetPos.x) * 0.52;
          entry.rig.leftLeg.rotation.x = swing;
          entry.rig.rightLeg.rotation.x = -swing;
          entry.rig.leftArm.rotation.x = -swing * 0.6;
          entry.rig.rightArm.rotation.x =
            entry.state.state === 'defend' ? -1.15 + swing * 0.45 : swing * 0.5 - 0.15;
          entry.rig.headGroup.rotation.y = 0;
        } else {
          entry.rig.leftLeg.rotation.x = 0;
          entry.rig.rightLeg.rotation.x = 0;
          entry.rig.leftArm.rotation.x = 0;
          entry.rig.rightArm.rotation.x = -0.1;
          entry.rig.headGroup.rotation.y = Math.sin(elapsed * 0.75 + entry.targetPos.z) * 0.2;
        }
      }
    }

    // Wooden Rowboats wave rock & animated oars
    for (const entry of this.boatRigs.values()) {
      const isLocalSteering = this.seatedBoatId === entry.state.id && entry.state.driverId === this.localPlayerId;
      if (!isLocalSteering) {
        entry.rig.root.position.lerp(entry.targetPos, Math.min(1, delta * 11));
        entry.rig.root.rotation.y = entry.targetYaw;
      }
      const bx = entry.rig.root.position.x;
      const bz = entry.rig.root.position.z;
      entry.rig.hullGroup.position.y = Math.sin(elapsed * 2.1 + bx * 0.35) * 0.036;
      entry.rig.hullGroup.rotation.z = Math.sin(elapsed * 1.6 + bz * 0.35) * 0.032;

      const activeSpeed = isLocalSteering ? this.boatSpeed : entry.state.speed;
      if (Math.abs(activeSpeed) > 0.25) {
        const stroke = elapsed * 5.8;
        entry.rig.leftOar.rotation.y = Math.sin(stroke) * 0.42;
        entry.rig.leftOar.rotation.z = Math.cos(stroke) * 0.22;
        entry.rig.rightOar.rotation.y = -Math.sin(stroke) * 0.42;
        entry.rig.rightOar.rotation.z = -Math.cos(stroke) * 0.22;
      } else {
        entry.rig.leftOar.rotation.y = THREE.MathUtils.damp(entry.rig.leftOar.rotation.y, 0.22, 6, delta);
        entry.rig.leftOar.rotation.z = THREE.MathUtils.damp(entry.rig.leftOar.rotation.z, 0, 6, delta);
        entry.rig.rightOar.rotation.y = THREE.MathUtils.damp(entry.rig.rightOar.rotation.y, -0.22, 6, delta);
        entry.rig.rightOar.rotation.z = THREE.MathUtils.damp(entry.rig.rightOar.rotation.z, 0, 6, delta);
      }
    }

    // Zombies & new hostile mobs smooth interpolation & gait
    for (const entry of this.zombieRigs.values()) {
      entry.rig.root.position.lerp(entry.targetPos, Math.min(1, delta * 12));
      entry.rig.root.rotation.y = entry.targetYaw;
      const speed =
        entry.state.variant === 'runner' || entry.state.variant === 'stalker'
          ? 11
          : entry.state.bossTier || entry.state.variant === 'golem'
            ? 4.8
            : 5.8;
      const phase = elapsed * speed + entry.targetPos.x;
      const legSwing = entry.state.state === 'stalk' ? 0.1 : Math.sin(phase) * 0.55;
      entry.rig.leftLeg.rotation.x = legSwing;
      entry.rig.rightLeg.rotation.x = -legSwing;
      entry.rig.torso.rotation.z = Math.sin(phase * 0.5) * 0.08;
      entry.rig.hpBarGroup.quaternion.copy(this.camera.quaternion);
    }

    // Animals smooth interpolation & leg gait
    for (const entry of this.animalRigs.values()) {
      entry.rig.root.position.lerp(entry.targetPos, Math.min(1, delta * 11));
      entry.rig.root.rotation.y = entry.targetYaw;
      const moving = entry.state.state !== 'idle';
      const freq = entry.state.state === 'flee' || entry.state.state === 'chase' ? 14 : 7;
      const amp = moving ? 0.45 : 0.02;
      const legSwing = Math.sin(elapsed * freq + entry.targetPos.x) * amp;
      entry.rig.legs.forEach((leg, idx) => {
        leg.rotation.x = idx % 2 === 0 ? legSwing : -legSwing;
      });
      if (entry.rig.loveBadge.visible) {
        entry.rig.loveBadge.rotation.y += delta * 2.5;
      }
      entry.rig.hpBarGroup.quaternion.copy(this.camera.quaternion);
    }

    // Structures: door pivot, campfire flicker, & shrine crystal spin
    for (const entry of this.structureRigs.values()) {
      if (entry.rig.doorPivot) {
        const targetRot = entry.state.doorOpen ? -Math.PI * 0.48 : 0;
        entry.rig.doorPivot.rotation.y = THREE.MathUtils.damp(
          entry.rig.doorPivot.rotation.y,
          targetRot,
          10,
          delta
        );
      }
      if (entry.rig.flameGroup && entry.rig.pointLight && entry.rig.pointLight.visible) {
        const flicker = 0.88 + Math.sin(elapsed * 14 + entry.state.pos.x) * 0.14;
        entry.rig.flameGroup.scale.set(1, flicker, 1);
        entry.rig.pointLight.intensity = 5.2 * flicker;
      }
      if (entry.rig.spinGroup && entry.rig.root.visible) {
        entry.rig.spinGroup.rotation.y += delta * 1.35;
        entry.rig.spinGroup.position.y =
          (entry.state.type === 'workbench' ? 1.38 : 1.65) +
          Math.sin(elapsed * 2.4 + entry.state.pos.x) * 0.08;
      }
    }

    // Particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= delta;
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        this.particles.splice(i, 1);
      } else {
        p.vel.y -= 11 * delta;
        p.mesh.position.addScaledVector(p.vel, delta);
        p.mesh.scale.setScalar(p.life / p.maxLife);
      }
    }

    // Tracers & Lightning bolts
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.life -= delta;
      if (t.life <= 0) {
        this.scene.remove(t.line);
        t.line.geometry.dispose();
        (t.line.material as THREE.Material).dispose();
        this.tracers.splice(i, 1);
      } else {
        (t.line.material as THREE.LineBasicMaterial).opacity = t.life / t.maxLife;
      }
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (!sync) {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        gl.deleteSync(sync);
        return;
      }
      const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private updateDistanceCulling(): void {
    const px = this.lobbyMode ? this.lobbyFocus.x : this.playerPos.x;
    const pz = this.lobbyMode ? this.lobbyFocus.z : this.playerPos.z;
    const maxDist = this.renderDistance;
    const maxDistSq = maxDist * maxDist;
    const fwdX = -Math.sin(this.yaw);
    const fwdZ = -Math.cos(this.yaw);

    const isInLookView = (wx: number, wz: number, minAlwaysDistSq = 196, distLimitSq = maxDistSq): boolean => {
      const dx = wx - px;
      const dz = wz - pz;
      const dSq = dx * dx + dz * dz;
      if (dSq > distLimitSq) return false;
      if (this.lobbyMode || dSq <= minAlwaysDistSq) return true;
      const dot = (dx * fwdX + dz * fwdZ) / Math.sqrt(dSq);
      return dot >= 0.05;
    };

    for (const entry of this.nodeMeshes.values()) {
      if (entry.state.depleted) {
        entry.mesh.visible = false;
        continue;
      }
      entry.mesh.visible = isInLookView(entry.state.pos.x, entry.state.pos.z, 225);
    }

    const maxPointLights =
      this.qualityPreset === 'very_low'
        ? 1
        : this.qualityPreset === 'low'
          ? 2
          : this.qualityPreset === 'medium'
            ? 3
            : 4;
    const lightRangeSq = 28 * 28;
    const lightCandidates: Array<{ light: THREE.PointLight; dSq: number }> = [];

    for (const entry of this.structureRigs.values()) {
      const vis = isInLookView(entry.state.pos.x, entry.state.pos.z, 256);
      entry.rig.root.visible = vis;
      if (entry.rig.pointLight) {
        entry.rig.pointLight.visible = false;
        if (vis && !entry.state.isBlueprint) {
          const dx = entry.state.pos.x - px;
          const dz = entry.state.pos.z - pz;
          const dSq = dx * dx + dz * dz;
          if (dSq <= lightRangeSq) {
            lightCandidates.push({ light: entry.rig.pointLight, dSq });
          }
        }
      }
    }

    if (lightCandidates.length > 0) {
      lightCandidates.sort((a, b) => a.dSq - b.dSq);
      const count = Math.min(maxPointLights, lightCandidates.length);
      for (let i = 0; i < count; i++) {
        lightCandidates[i].light.visible = true;
      }
    }

    // Dynamically enable nearest cave lights only when inside/approaching the cave
    if (this.envMeshes) {
      const nearCave = this.inCave || (!this.lobbyMode && this.playerPos.z < -6 && Math.abs(this.playerPos.x) < 48);
      if (!nearCave) {
        for (const cl of this.envMeshes.caveLights) {
          cl.visible = false;
        }
      } else {
        const caveCands: Array<{ light: THREE.PointLight; dSq: number }> = [];
        for (const cl of this.envMeshes.caveLights) {
          cl.visible = false;
          const dx = cl.position.x - px;
          const dz = cl.position.z - pz;
          const dSq = dx * dx + dz * dz;
          if (dSq <= 55 * 55) {
            caveCands.push({ light: cl, dSq });
          }
        }
        caveCands.sort((a, b) => a.dSq - b.dSq);
        const maxCaveLights = this.qualityPreset === 'very_low' ? 1 : 2;
        for (let i = 0; i < Math.min(maxCaveLights, caveCands.length); i++) {
          caveCands[i].light.visible = true;
        }
      }
    }

    for (const entry of this.gravestoneRigs.values()) {
      entry.mesh.visible = isInLookView(entry.state.pos.x, entry.state.pos.z, 225);
    }

    for (const entry of this.zombieRigs.values()) {
      const distLimit = entry.state.bossTier ? maxDistSq * 1.8 : maxDistSq;
      entry.rig.root.visible = isInLookView(entry.state.pos.x, entry.state.pos.z, 256, distLimit);
    }

    for (const entry of this.animalRigs.values()) {
      entry.rig.root.visible = isInLookView(entry.state.pos.x, entry.state.pos.z, 196);
    }

    for (const entry of this.villagerRigs.values()) {
      entry.rig.root.visible = isInLookView(entry.state.pos.x, entry.state.pos.z, 196);
    }

    for (const entry of this.boatRigs.values()) {
      if (this.seatedBoatId === entry.state.id) {
        entry.rig.root.visible = true;
        continue;
      }
      entry.rig.root.visible = isInLookView(entry.state.pos.x, entry.state.pos.z, 225);
    }
  }

  private startLoop(): void {
    const tick = () => {
      if (this.disposed) return;

      if (this.isPageHidden) {
        this.frameId = window.setTimeout(tick, 250);
        return;
      }

      const nowMs = performance.now();
      if (!this.isSoftwareGl) {
        const targetInterval =
          this.lobbyMode || this.paused
            ? 48
            : this.qualityPreset === 'very_low'
              ? 32
              : this.qualityPreset === 'low'
                ? 22
                : this.qualityPreset === 'medium'
                  ? 19
                  : 16;
        if (nowMs - this.lastRenderAt < targetInterval - 1.5) {
          this.frameId = requestAnimationFrame(tick);
          return;
        }
      }
      this.lastRenderAt = nowMs;

      const delta = Math.min(0.08, this.clock.getDelta());
      const elapsed = this.clock.getElapsedTime();

      if (this.lobbyMode || !this.paused) {
        this.stepLocalPlayer(delta);
        this.animateEntities(delta, elapsed);
        this.updateAtmosphere(delta);

        const focusX = this.lobbyMode ? this.lobbyFocus.x : this.playerPos.x;
        const focusZ = this.lobbyMode ? this.lobbyFocus.z : this.playerPos.z;
        const envChunkKey = `${Math.floor(focusX / 32)},${Math.floor(focusZ / 32)}`;
        if (
          envChunkKey !== this.lastEnvChunkKey ||
          nowMs - this.lastEnvAt > 200 ||
          (!this.lobbyMode && Math.abs(this.yaw - this.lastEnvYaw) > 0.12)
        ) {
          this.lastEnvChunkKey = envChunkKey;
          this.lastEnvAt = nowMs;
          this.lastEnvYaw = this.yaw;
          this.envMeshes?.updateAroundPlayer(
            focusX,
            focusZ,
            this.renderDistance,
            this.lobbyMode ? undefined : this.yaw
          );
        }

        this.envMeshes?.animateEnvironment(elapsed, delta, this.isNight, this.lastDuskFactor, this.inCave, this.weather, {
          x: this.playerPos.x,
          y: this.playerPos.y,
          z: this.playerPos.z,
        });

        if (nowMs - this.lastCullAt > 110 || Math.abs(this.yaw - this.lastCullYaw) > 0.14) {
          this.lastCullAt = nowMs;
          this.lastCullYaw = this.yaw;
          this.updateDistanceCulling();
        }
      }

      this.renderer.render(this.scene, this.camera);

      if (this.isSoftwareGl) {
        this.afterDraw(tick);
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };
    tick();
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.releaseLock();

    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    document.removeEventListener('pointerlockchange', this.handlePointerLockChange);
    document.removeEventListener('pointerlockerror', this.handlePointerLockError);
    const canvas = this.renderer.domElement;
    canvas.removeEventListener('mousedown', this.handleMouseDown);
    window.removeEventListener('mouseup', this.handleMouseUp);
    window.removeEventListener('mousemove', this.handleMouseMove);
    window.removeEventListener('deviceorientation', this.handleDeviceOrientation);
    canvas.removeEventListener('contextmenu', this.handleContextMenu);
    canvas.removeEventListener('webglcontextlost', this.handleContextLost);

    this.particleGeo.dispose();
    for (const mat of this.particleMatCache.values()) {
      mat.dispose();
    }
    this.particleMatCache.clear();
    this.envMeshes?.dispose();
    this.envMapTex?.dispose();
    this.mats.dispose();
    disposeModelCaches();
    this.buildGhostMat.dispose();
    this.fishingLineMesh.geometry.dispose();
    (this.fishingLineMesh.material as THREE.Material).dispose();
    this.fishingBobberMesh.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        (o as THREE.Mesh).geometry.dispose();
        ((o as THREE.Mesh).material as THREE.Material).dispose();
      }
    });
    this.renderer.dispose();
    if (canvas.parentElement === this.container) {
      this.container.removeChild(canvas);
    }
  }
}
