import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  ITEM_DEFINITIONS,
  NODE_REQUIRED_MINING_POWER,
  STRUCTURE_DEFINITIONS,
} from '../../shared/recipes.ts';
import type {
  BiomeId,
  CombatEvent,
  HotbarEntry,
  ItemId,
  PlayerState,
  ResourceNodeState,
  StructureState,
  StructureType,
  Vec3,
  WorldSnapshot,
  ZombieState,
} from '../../shared/types.ts';
import {
  clampToWorldBounds,
  DAY_FRACTION,
  getBiomeAt,
  getCaveCeilingHeight,
  getWalkableHeight,
  isPointInCave,
} from '../../shared/worldMath.ts';
import { soundEngine } from './audio.ts';
import {
  createFirstPersonRig,
  createPlayerRig,
  createResourceNodeMesh,
  createStructureMesh,
  createWeaponMesh,
  createZombieRig,
  disposeModelCaches,
  type CharacterRig,
  type StructureRig,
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

export interface HudTelemetry {
  hp: number;
  maxHp: number;
  stamina: number;
  inCave: boolean;
  biome: BiomeId;
  nearCampfire: boolean;
  nearWorkbench: boolean;
  workbenchLevel: number;
  nearestWorkbenchId: string | null;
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
}

export interface EngineCallbacks {
  onSendInput: (payload: {
    pos: Vec3;
    yaw: number;
    pitch: number;
    equippedItem: ItemId;
    flashlightOn: boolean;
    isMoving: boolean;
    isSprinting: boolean;
  }) => void;
  onAttack: (origin: Vec3, dir: Vec3, itemId: ItemId) => void;
  onPlaceStructure: (structureType: StructureType, pos: Vec3, rotY: number) => void;
  onSummonBoss: (totemId: 'totem_t1' | 'totem_t2' | 'totem_t3', pos: Vec3, rotY: number) => void;
  onInteractStructure: (
    structureId: string,
    action: 'toggle_door' | 'repair' | 'demolish' | 'upgrade_workbench'
  ) => void;
  onUseMedkit: () => void;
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
const _skyCave = new THREE.Color(0x0a0f18);
const _fogDay = new THREE.Color(0x9fc2d9);
const _fogDusk = new THREE.Color(0x8a5b4a);
const _fogNight = new THREE.Color(0x0c1322);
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
  if (isSoftwareGl) return 'low';
  const isTouch =
    typeof window !== 'undefined' &&
    (window.matchMedia?.('(pointer: coarse)').matches || navigator.maxTouchPoints > 0);
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
  if (isTouch || cores <= 4) return 'low';
  if (cores <= 8) return 'medium';
  return 'high';
}

export class GameEngine {
  private container: HTMLElement;
  private callbacks: EngineCallbacks;
  private isSoftwareGl: boolean;
  private qualityPreset: QualityPreset;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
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

  // Local player physics & camera state
  private playerPos = new THREE.Vector3(0, 0.5, 4);
  private playerVelY = 0;
  private onGround = true;
  private inCave = false;
  private yaw = Math.PI;
  private pitch = -0.06;
  private hp = 100;
  private maxHp = 100;
  private stamina = 100;
  private alive = true;
  private povMode: PovMode = 'first';
  private povBlend = 0; // 0 = first-person, 1 = third-person
  private flashlightOn = false;
  private activeSlot: HotbarEntry = { kind: 'item', id: 'hands' };
  private buildRotY = 0;
  private swingAnim = 0;
  private recoilAnim = 0;
  private walkCycle = 0;
  private lastStepSound = 0;
  private lastAttackTime = 0;

  // Input state
  private keys = new Set<string>();
  private touchMoveX = 0;
  private touchMoveY = 0;
  private touchSprint = false;
  private isDraggingLook = false;
  private pointerLocked = false;
  private pointerLockSupported = true;
  private lastMouseX: number | null = null;
  private lastMouseY: number | null = null;
  private isAiming = false;
  private modalOpen = false;
  private paused = false;
  private lookSensitivity = 1.0;
  private upgradeStoneCount = 0;

  // Entity registries
  private playerRigs = new Map<string, { rig: CharacterRig; targetPos: THREE.Vector3; targetYaw: number; state: PlayerState }>();
  private zombieRigs = new Map<string, { rig: ZombieRig; targetPos: THREE.Vector3; targetYaw: number; state: ZombieState }>();
  private structureRigs = new Map<string, { rig: StructureRig; state: StructureState }>();
  private nodeMeshes = new Map<string, { mesh: THREE.Group; state: ResourceNodeState }>();
  private fpRig: { group: THREE.Group; armGroup: THREE.Group; weaponMount: THREE.Group; currentId: ItemId | null };
  private buildGhost: THREE.Group | null = null;
  private buildGhostMat: THREE.MeshBasicMaterial;
  private currentGhostType: StructureType | null = null;

  // FX
  private particles: FxParticle[] = [];
  private tracers: TracerLine[] = [];

  // Loop & timing
  private clock = new THREE.Clock();
  private frameId = 0;
  private disposed = false;
  private lastNetworkSend = 0;
  private lastHudSend = 0;
  private lastCullAt = 0;
  private lastDuskFactor = 0;
  private demoAngle = 0;
  private lobbyMode = true;

  constructor(container: HTMLElement, callbacks: EngineCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareWebGL();
    this.qualityPreset = detectDefaultQuality(this.isSoftwareGl);
    this.renderDistance =
      this.qualityPreset === 'low' ? 88 : this.qualityPreset === 'medium' ? 128 : 168;

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl && this.qualityPreset !== 'low',
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    this.renderer.domElement.style.touchAction = 'none';

    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.fog = new THREE.Fog(0x9fc2d9, this.renderDistance * 0.45, this.renderDistance * 1.04);
    this.scene.fog = this.fog;

    const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    pmremGenerator.dispose();

    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    this.camera = new THREE.PerspectiveCamera(72, w / h, 0.08, Math.max(240, this.renderDistance + 160));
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

    this.mats = createMaterialLibrary(this.renderer, this.isSoftwareGl || this.qualityPreset === 'low');

    // First-person viewmodel rig
    const fp = createFirstPersonRig(this.mats);
    this.fpRig = { ...fp, currentId: null };
    this.camera.add(this.fpRig.group);
    this.fpRig.group.visible = false;

    this.buildGhostMat = new THREE.MeshBasicMaterial({
      color: 0x22c55e,
      transparent: true,
      opacity: 0.45,
      wireframe: false,
      depthWrite: false,
    });

    this.applyQualitySettings(false);

    // Build initial scenic backdrop for the lobby
    this.envMeshes = buildWorldEnvironment(124816, this.mats, this.qualityPreset, 0, 0, this.renderDistance);
    this.scene.add(this.envMeshes.group);

    if (!this.isSoftwareGl && this.qualityPreset !== 'low') {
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
    this.camera.far = Math.max(260, clamped + 180);
    this.camera.updateProjectionMatrix();
    this.updateDistanceCulling();
    return this.renderDistance;
  }

  private applyQualitySettings(rebuildWorld: boolean): void {
    const dpr = window.devicePixelRatio || 1;
    const targetRatio =
      this.isSoftwareGl || this.qualityPreset === 'low'
        ? 1
        : this.qualityPreset === 'medium'
          ? Math.min(dpr, 1.35)
          : Math.min(dpr, 2);
    this.renderer.setPixelRatio(targetRatio);

    const shadowsOn = !this.isSoftwareGl && this.qualityPreset !== 'low';
    this.renderer.shadowMap.enabled = shadowsOn;
    this.sunLight.castShadow = shadowsOn;
    const shadowSize = this.qualityPreset === 'high' ? 2048 : 1024;
    if (this.sunLight.shadow.mapSize.width !== shadowSize) {
      this.sunLight.shadow.mapSize.width = shadowSize;
      this.sunLight.shadow.mapSize.height = shadowSize;
      this.sunLight.shadow.map?.dispose();
      this.sunLight.shadow.map = null;
    }

    this.camera.far = Math.max(260, this.renderDistance + 180);
    this.camera.updateProjectionMatrix();

    // Show soft contact shadows on ground when real shadow maps are off
    for (const p of this.playerRigs.values()) {
      p.rig.contactShadow.visible = !shadowsOn;
    }
    for (const z of this.zombieRigs.values()) {
      z.rig.contactShadow.visible = !shadowsOn;
    }

    if (rebuildWorld) {
      if (this.envMeshes) {
        this.scene.remove(this.envMeshes.group);
        this.envMeshes.dispose();
      }
      const envSeed = this.lobbyMode ? 124816 : this.seed;
      const cx = this.lobbyMode ? 0 : this.playerPos.x;
      const cz = this.lobbyMode ? -10 : this.playerPos.z;
      this.envMeshes = buildWorldEnvironment(envSeed, this.mats, this.qualityPreset, cx, cz, this.renderDistance);
      this.scene.add(this.envMeshes.group);
    }
  }

  private bindEvents(): void {
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    document.addEventListener('pointerlockchange', this.handlePointerLockChange);
    document.addEventListener('pointerlockerror', this.handlePointerLockError);

    const canvas = this.renderer.domElement;
    canvas.addEventListener('mousedown', this.handleMouseDown);
    window.addEventListener('mouseup', this.handleMouseUp);
    window.addEventListener('mousemove', this.handleMouseMove);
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
      this.releaseLock();
    }
  }

  public setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) {
      this.touchMoveX = 0;
      this.touchMoveY = 0;
      this.touchSprint = false;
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
    this.isDraggingLook = false;
    this.isAiming = false;
    this.flashlightOn = false;
    this.activeSlot = { kind: 'item', id: 'hands' };
    this.releaseLock();
    this.clearBuildGhost();

    for (const p of this.playerRigs.values()) this.scene.remove(p.rig.root);
    this.playerRigs.clear();
    for (const z of this.zombieRigs.values()) this.scene.remove(z.rig.root);
    this.zombieRigs.clear();
    for (const s of this.structureRigs.values()) this.scene.remove(s.rig.root);
    this.structureRigs.clear();
    for (const n of this.nodeMeshes.values()) this.scene.remove(n.mesh);
    this.nodeMeshes.clear();

    for (const p of this.particles) {
      this.scene.remove(p.mesh);
      p.mesh.geometry.dispose();
      (p.mesh.material as THREE.Material).dispose();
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
    this.envMeshes = buildWorldEnvironment(this.seed, this.mats, this.qualityPreset, 0, 0, this.renderDistance);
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

  public toggleFlashlight(): boolean {
    this.flashlightOn = !this.flashlightOn;
    return this.flashlightOn;
  }

  private getActiveSummonShrineType(): StructureType | null {
    if (this.activeSlot.kind !== 'item') return null;
    if (this.activeSlot.id === 'totem_t1') return 'shrine_t1';
    if (this.activeSlot.id === 'totem_t2') return 'shrine_t2';
    if (this.activeSlot.id === 'totem_t3') return 'shrine_t3';
    return null;
  }

  public setUpgradeStoneCount(count: number): void {
    this.upgradeStoneCount = count;
  }

  public setActiveHotbarEntry(entry: HotbarEntry): void {
    this.activeSlot = entry;
    const summonShrine = this.getActiveSummonShrineType();
    if (entry.kind === 'build') {
      this.updateBuildGhost(entry.type);
    } else if (summonShrine) {
      this.updateBuildGhost(summonShrine);
    } else {
      this.clearBuildGhost();
    }
  }

  public setTouchMove(x: number, y: number, sprint: boolean): void {
    this.touchMoveX = x;
    this.touchMoveY = y;
    this.touchSprint = sprint;
  }

  public setLookSensitivity(val: number): void {
    this.lookSensitivity = Math.max(0.4, Math.min(2.2, val));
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
    if (this.onGround) {
      this.playerVelY = 6.8;
      this.onGround = false;
    }
  }

  public triggerInteractOrRepair(): void {
    if (!this.alive || this.lobbyMode || this.modalOpen || this.paused) return;
    soundEngine.unlock();
    if (this.activeSlot.kind === 'build' || this.getActiveSummonShrineType()) {
      this.buildRotY += Math.PI / 4;
      return;
    }
    const target = this.findNearestInteractableStructure();
    if (target) {
      if (target.state.type === 'doorway') {
        this.callbacks.onInteractStructure(target.state.id, 'toggle_door');
      } else if (target.state.type === 'workbench' && (target.state.level ?? 1) < 4 && this.upgradeStoneCount > 0) {
        this.callbacks.onInteractStructure(target.state.id, 'upgrade_workbench');
      } else if (target.state.hp < target.state.maxHp) {
        this.callbacks.onInteractStructure(target.state.id, 'repair');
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
    for (const s of this.structureRigs.values()) this.scene.remove(s.rig.root);
    this.structureRigs.clear();
    for (const n of this.nodeMeshes.values()) this.scene.remove(n.mesh);
    this.nodeMeshes.clear();

    for (const node of snapshot.nodes) {
      this.upsertNode(node);
    }
    for (const s of snapshot.structures) {
      this.upsertStructure(s);
    }
    this.syncPlayers(snapshot.players);
    this.syncZombies(snapshot.zombies);

    if (me) {
      this.playerPos.set(me.pos.x, me.pos.y, me.pos.z);
      this.yaw = me.yaw;
      this.pitch = me.pitch;
      this.hp = me.hp;
      this.maxHp = me.maxHp;
      this.alive = me.alive;
    }
    this.updateDistanceCulling();
  }

  public applyTick(payload: {
    dayCount: number;
    worldTime: number;
    isNight: boolean;
    players: PlayerState[];
    zombies: ZombieState[];
    events: CombatEvent[];
  }): void {
    this.dayCount = payload.dayCount;
    this.worldTime = payload.worldTime;
    this.isNight = payload.isNight;
    this.syncPlayers(payload.players);
    this.syncZombies(payload.zombies);
    for (const ev of payload.events) {
      this.spawnCombatFx(ev);
    }
  }

  private syncPlayers(players: PlayerState[]): void {
    const activeIds = new Set<string>();
    for (const p of players) {
      activeIds.add(p.id);
      if (p.id === this.localPlayerId) {
        this.hp = p.hp;
        this.maxHp = p.maxHp;
        const wasAlive = this.alive;
        this.alive = p.alive;
        if (!wasAlive && p.alive) {
          this.playerPos.set(p.pos.x, p.pos.y, p.pos.z);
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

  public upsertStructure(s: StructureState): void {
    const existing = this.structureRigs.get(s.id);
    if (existing) {
      if ((existing.state.level ?? 1) !== (s.level ?? 1)) {
        this.scene.remove(existing.rig.root);
        const upgradedRig = createStructureMesh(s, this.mats);
        this.scene.add(upgradedRig.root);
        this.structureRigs.set(s.id, { rig: upgradedRig, state: s });
      } else {
        existing.state = s;
      }
      return;
    }
    const rig = createStructureMesh(s, this.mats);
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
      this.qualityPreset !== 'low'
    );
    mesh.position.set(node.pos.x, node.pos.y, node.pos.z);
    mesh.rotation.y = node.rotY;
    mesh.visible = !node.depleted;
    this.scene.add(mesh);
    this.nodeMeshes.set(node.id, { mesh, state: node });
  }

  public upsertNodesBatch(nodes: ResourceNodeState[]): void {
    for (const node of nodes) {
      this.upsertNode(node);
    }
    this.updateDistanceCulling();
  }

  private spawnCombatFx(ev: CombatEvent): void {
    if (ev.kind === 'projectile') {
      const geo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(ev.origin.x, ev.origin.y, ev.origin.z),
        new THREE.Vector3(ev.target.x, ev.target.y, ev.target.z),
      ]);
      const mat = new THREE.LineBasicMaterial({ color: ev.color, transparent: true, opacity: 0.95 });
      const line = new THREE.Line(geo, mat);
      this.scene.add(line);
      this.tracers.push({ line, life: 0.14 });
      if (ev.playerId !== this.localPlayerId) {
        soundEngine.playRangedShot(ev.color === '#38bdf8');
      }
      return;
    }

    if (ev.kind === 'zombie_hit' || ev.kind === 'harvest' || ev.kind === 'explosion') {
      const count = ev.kind === 'explosion' ? 18 : ev.kind === 'harvest' ? 7 : 6;
      const col = new THREE.Color(ev.color);
      for (let i = 0; i < count; i++) {
        const geo = new THREE.DodecahedronGeometry(ev.kind === 'explosion' ? 0.11 : 0.06, 0);
        const mat = new THREE.MeshBasicMaterial({ color: col });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(ev.target.x, ev.target.y, ev.target.z);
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
    } else if (e.code === 'KeyF') {
      this.toggleFlashlight();
    } else if (e.code === 'KeyR') {
      if (this.activeSlot.kind === 'build' || this.getActiveSummonShrineType()) {
        this.buildRotY += Math.PI / 4;
      } else {
        const target = this.findNearestInteractableStructure();
        if (target && target.state.hp < target.state.maxHp) {
          this.callbacks.onInteractStructure(target.state.id, 'repair');
        }
      }
    } else if (e.code === 'KeyE') {
      const target = this.findNearestInteractableStructure();
      if (target && target.state.type === 'doorway') {
        this.callbacks.onInteractStructure(target.state.id, 'toggle_door');
      } else if (target && target.state.type === 'workbench' && (target.state.level ?? 1) < 4) {
        this.callbacks.onInteractStructure(target.state.id, 'upgrade_workbench');
      }
    } else if (e.code === 'KeyQ') {
      // Quick heal if medkit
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
      this.isAiming = true;
      this.isDraggingLook = true;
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

  public triggerPrimaryAction(): void {
    if (!this.alive || this.lobbyMode || this.modalOpen || this.paused) return;

    if (this.activeSlot.kind === 'build') {
      const placement = this.computeBuildPlacement(this.activeSlot.type);
      this.callbacks.onPlaceStructure(this.activeSlot.type, placement.pos, this.buildRotY);
      soundEngine.playBuildPlace();
      return;
    }

    const itemId = this.activeSlot.id;
    const summonShrine = this.getActiveSummonShrineType();
    if (summonShrine && (itemId === 'totem_t1' || itemId === 'totem_t2' || itemId === 'totem_t3')) {
      const placement = this.computeBuildPlacement(summonShrine);
      this.callbacks.onSummonBoss(itemId, placement.pos, this.buildRotY);
      soundEngine.playBuildPlace();
      return;
    }

    if (itemId === 'medkit') {
      this.callbacks.onUseMedkit();
      return;
    }

    const def = ITEM_DEFINITIONS[itemId];
    if (!def || def.category === 'relic') return;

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

    const snap = type === 'foundation' || type === 'wall' || type === 'doorway' || type === 'window_wall' || type === 'roof';
    const x = snap ? Math.round(rawX / 2) * 2 : rawX;
    const z = snap ? Math.round(rawZ / 2) * 2 : rawZ;
    const cave = isPointInCave(x, z);
    let y = getWalkableHeight(x, z, this.seed, cave);

    // Roofs elevate above walls if snapped over a foundation/wall
    if (type === 'roof') {
      y += 2.9;
    } else if (type === 'wall' || type === 'doorway' || type === 'window_wall') {
      // Check if sitting on an existing foundation
      for (const s of this.structureRigs.values()) {
        if (s.state.type === 'foundation') {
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
          entry.state.type === 'doorway' ||
          entry.state.type === 'workbench' ||
          entry.state.hp < entry.state.maxHp
        ) {
          bestDist = d;
          best = entry;
        }
      }
    }
    return best;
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
    const focusX = this.lobbyMode ? 0 : this.playerPos.x;
    const focusZ = this.lobbyMode ? -10 : this.playerPos.z;
    this.sunLight.target.position.set(focusX, 0, focusZ);

    if (!isNight) {
      this.sunLight.position.set(focusX + sunX * 55, Math.max(8, sunY * 72), focusZ + 26);
      this.sunLight.color.copy(_sunColorDay).lerp(_sunColorDusk, duskFactor);
      this.sunLight.intensity = this.inCave ? 0.12 : THREE.MathUtils.lerp(1.65, 0.7, duskFactor);
      _tmpColor.copy(_skyDay).lerp(_skyDusk, duskFactor);
      this.fog.color.copy(_fogDay).lerp(_fogDusk, duskFactor);
      this.hemiLight.intensity = this.inCave ? 0.14 : THREE.MathUtils.lerp(0.78, 0.42, duskFactor);
    } else {
      // Moonlight from opposite arc
      this.sunLight.position.set(focusX - 28, 52, focusZ - 24);
      this.sunLight.color.copy(_moonColor);
      this.sunLight.intensity = this.inCave ? 0.06 : 0.42;
      _tmpColor.copy(_skyNight).lerp(_skyDusk, duskFactor * 0.5);
      this.fog.color.copy(_fogNight).lerp(_fogDusk, duskFactor * 0.4);
      this.hemiLight.intensity = this.inCave ? 0.12 : 0.24;
    }

    if (this.inCave) {
      _tmpColor.lerp(_skyCave, 0.85);
      this.fog.color.lerp(_skyCave, 0.85);
      this.fog.near = THREE.MathUtils.damp(this.fog.near, 6, 4, delta);
      this.fog.far = THREE.MathUtils.damp(this.fog.far, Math.min(54, this.renderDistance * 0.65), 4, delta);
    } else {
      const targetNear = this.renderDistance * (isNight ? 0.25 : 0.44);
      const targetFar = this.renderDistance * (isNight ? 0.88 : 1.04);
      this.fog.near = THREE.MathUtils.damp(this.fog.near, targetNear, 4, delta);
      this.fog.far = THREE.MathUtils.damp(this.fog.far, targetFar, 4, delta);
    }

    if (this.envMeshes) {
      (this.envMeshes.skyDome.material as THREE.MeshBasicMaterial).color.copy(_tmpColor);
      (this.envMeshes.stars.material as THREE.PointsMaterial).opacity = isNight && !this.inCave ? 0.85 : 0;
    }
  }

  private stepLocalPlayer(delta: number): void {
    if (this.lobbyMode) {
      // Scenic cinematic orbit over the clearing & northern cave mouth
      this.demoAngle += delta * 0.12;
      const cx = Math.sin(this.demoAngle) * 26;
      const cz = Math.cos(this.demoAngle) * 24 - 4;
      this.camera.position.set(cx, 11.5, cz);
      this.camera.lookAt(0, 2.5, -14);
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
    const wantsSprint =
      (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touchSprint) &&
      wantsMove &&
      this.stamina > 2;

    if (wantsSprint) {
      this.stamina = Math.max(0, this.stamina - 22 * delta);
    } else {
      this.stamina = Math.min(100, this.stamina + 16 * delta);
    }

    const baseSpeed = wantsSprint ? 7.6 : 4.8;
    const moveSpeed = this.isAiming ? baseSpeed * 0.65 : baseSpeed;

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

    const clamped = clampToWorldBounds(nextX, nextZ, this.inCave);
    this.inCave = clamped.inCave;
    this.playerPos.x = clamped.x;
    this.playerPos.z = clamped.z;

    // Ground & Foundation elevation + jump physics
    let floorY = getWalkableHeight(this.playerPos.x, this.playerPos.z, this.seed, this.inCave);
    for (const entry of this.structureRigs.values()) {
      if (entry.state.type === 'foundation') {
        if (
          Math.abs(this.playerPos.x - entry.state.pos.x) < 2.05 &&
          Math.abs(this.playerPos.z - entry.state.pos.z) < 2.05
        ) {
          floorY = Math.max(floorY, entry.state.pos.y + 0.47);
        }
      }
    }

    if (this.keys.has('Space') && this.onGround) {
      this.playerVelY = 6.8;
      this.onGround = false;
    }

    this.playerVelY -= 19.5 * delta;
    this.playerPos.y += this.playerVelY * delta;

    if (this.playerPos.y <= floorY) {
      this.playerPos.y = floorY;
      this.playerVelY = 0;
      this.onGround = true;
    }

    // Footstep cycle
    if (wantsMove && this.onGround) {
      this.walkCycle += delta * (wantsSprint ? 12 : 8);
      const now = performance.now() / 1000;
      const stepInterval = wantsSprint ? 0.34 : 0.48;
      if (now - this.lastStepSound > stepInterval) {
        this.lastStepSound = now;
        soundEngine.playFootstep(this.inCave);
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
    const tpCave = isPointInCave(tpPos.x, tpPos.z);
    const tpFloor = getWalkableHeight(tpPos.x, tpPos.z, this.seed, tpCave) + 0.4;
    if (tpPos.y < tpFloor) tpPos.y = tpFloor;
    if (tpCave) {
      const ceil = getCaveCeilingHeight(tpPos.x, tpPos.z) - 0.45;
      if (tpPos.y > ceil) tpPos.y = ceil;
    }

    this.camera.position.lerpVectors(fpPos, tpPos, this.povBlend);
    this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');

    // Toggle 1st-person viewmodel vs 3rd-person character mesh cleanly
    const isFpActive = this.povBlend < 0.35;
    this.fpRig.group.visible = isFpActive;

    const myRig = this.localPlayerId ? this.playerRigs.get(this.localPlayerId) : undefined;
    if (myRig) {
      myRig.rig.bodyGroup.visible = !isFpActive;
      myRig.rig.root.position.copy(this.playerPos);
      myRig.rig.root.rotation.y = this.yaw + Math.PI;
      if (myRig.rig.flashlight) {
        myRig.rig.flashlight.intensity = this.flashlightOn ? 9.5 : 0;
        myRig.rig.flashlight.target.position.set(0, 1.5 + Math.sin(this.pitch) * 10, 10);
      }
      if (myRig.rig.torchLight) {
        const holdingTorch = this.activeSlot.kind === 'item' && this.activeSlot.id === 'torch';
        myRig.rig.torchLight.intensity = holdingTorch ? 6.5 + Math.sin(performance.now() * 0.015) * 0.9 : 0;
      }
    }

    // Update 1st-person viewmodel weapon & swing/recoil animation
    const equippedId: ItemId = this.activeSlot.kind === 'item' ? this.activeSlot.id : 'hands';
    if (this.fpRig.currentId !== equippedId) {
      this.fpRig.weaponMount.clear();
      this.fpRig.weaponMount.add(createWeaponMesh(equippedId, this.mats));
      this.fpRig.currentId = equippedId;
    }

    this.swingAnim = Math.max(0, this.swingAnim - delta * 4.2);
    this.recoilAnim = Math.max(0, this.recoilAnim - delta * 5.8);
    const bobX = wantsMove ? Math.cos(this.walkCycle) * 0.018 : 0;
    const bobY = wantsMove ? Math.abs(Math.sin(this.walkCycle)) * 0.022 : 0;
    const swingAngle = Math.sin(this.swingAnim * Math.PI) * 1.15;

    this.fpRig.armGroup.position.set(
      (this.isAiming ? 0.14 : 0.34) + bobX,
      -0.31 - bobY,
      -0.52 + this.recoilAnim * 0.08
    );
    this.fpRig.armGroup.rotation.set(-swingAngle + this.recoilAnim * 0.2, swingAngle * 0.35, 0);

    // Update Build / Summon Ghost preview
    const ghostType =
      this.activeSlot.kind === 'build' ? this.activeSlot.type : this.getActiveSummonShrineType();
    if (ghostType && this.buildGhost) {
      const p = this.computeBuildPlacement(ghostType);
      this.buildGhost.position.set(p.pos.x, p.pos.y, p.pos.z);
      this.buildGhost.rotation.y = this.buildRotY;
    }

    // Network input sync (~20Hz)
    const nowMs = performance.now();
    if (nowMs - this.lastNetworkSend >= 50) {
      this.lastNetworkSend = nowMs;
      this.callbacks.onSendInput({
        pos: { x: this.playerPos.x, y: this.playerPos.y, z: this.playerPos.z },
        yaw: this.yaw,
        pitch: this.pitch,
        equippedItem: equippedId,
        flashlightOn: this.flashlightOn,
        isMoving: wantsMove,
        isSprinting: wantsSprint,
      });
    }

    // HUD telemetry (~12Hz)
    if (nowMs - this.lastHudSend >= 85) {
      this.lastHudSend = nowMs;
      this.callbacks.onHudUpdate(this.buildHudTelemetry());
    }
  }

  private buildHudTelemetry(): HudTelemetry {
    let nearCampfire = false;
    let nearWorkbench = false;
    let workbenchLevel = 0;
    let nearestWorkbenchId: string | null = null;
    let nearestWbDist = Infinity;
    let interactPrompt: string | null = null;

    for (const entry of this.structureRigs.values()) {
      const d = Math.hypot(entry.state.pos.x - this.playerPos.x, entry.state.pos.z - this.playerPos.z);
      if (entry.state.type === 'campfire' && d <= 5.2) nearCampfire = true;
      if (entry.state.type === 'workbench' && d <= 5.5) {
        nearWorkbench = true;
        const lv = entry.state.level ?? 1;
        if (lv > workbenchLevel || (lv === workbenchLevel && d < nearestWbDist)) {
          workbenchLevel = lv;
          nearestWorkbenchId = entry.state.id;
          nearestWbDist = d;
        }
      }
      if (d < 4.2) {
        if (entry.state.type === 'doorway') {
          interactPrompt = `[E] ${entry.state.doorOpen ? 'Close' : 'Open'} Door`;
        } else if (entry.state.type === 'workbench') {
          const lv = entry.state.level ?? 1;
          if (lv < 4 && this.upgradeStoneCount > 0) {
            interactPrompt = `[E] Upgrade Workbench to Lv. ${lv + 1} (1 Upgrade Stone)`;
          } else if (lv < 4) {
            interactPrompt = `Forge Workbench Lv. ${lv} — [C] Craft · Upgrade Stone needed for Lv. ${lv + 1}`;
          } else {
            interactPrompt = 'Forge Workbench Lv. 4 (Apex Masterwork) — [C] Craft';
          }
        } else if (entry.state.hp < entry.state.maxHp) {
          interactPrompt = `[R] Repair ${STRUCTURE_DEFINITIONS[entry.state.type].name}`;
        }
      }
    }

    const summonShrine = this.getActiveSummonShrineType();
    if (!interactPrompt && summonShrine) {
      interactPrompt = '[Left Click] Place Shrine & Summon Boss · [R] Rotate';
    }

    if (!interactPrompt && this.activeSlot.kind === 'item') {
      const activeTool = ITEM_DEFINITIONS[this.activeSlot.id];
      const toolPower = activeTool?.miningPower ?? 0;
      // Check nearby node in front of player
      for (const node of this.nodeMeshes.values()) {
        if (node.state.depleted) continue;
        const d = Math.hypot(node.state.pos.x - this.playerPos.x, node.state.pos.z - this.playerPos.z);
        if (d < 3.4) {
          const label = node.state.kind.replace('_', ' ').replace(/\b\w/g, (c) => c.toUpperCase());
          const req = NODE_REQUIRED_MINING_POWER[node.state.kind];
          interactPrompt =
            toolPower < req.power
              ? `${label} — Needs ${req.toolHint}`
              : `[Left Click] Harvest ${label}`;
          break;
        }
      }
    }

    return {
      hp: this.hp,
      maxHp: this.maxHp,
      stamina: this.stamina,
      inCave: this.inCave,
      biome: this.inCave
        ? 'alpine_cavern'
        : getBiomeAt(this.playerPos.x, this.playerPos.z, this.seed),
      nearCampfire,
      nearWorkbench,
      workbenchLevel,
      nearestWorkbenchId,
      interactPrompt,
      pointerLocked: this.pointerLocked,
      pointerLockSupported: this.pointerLockSupported,
      pos: { x: this.playerPos.x, y: this.playerPos.y, z: this.playerPos.z },
    };
  }

  private animateEntities(delta: number, elapsed: number): void {
    // Remote players smooth interpolation & walk cycle
    for (const [id, entry] of this.playerRigs.entries()) {
      if (id !== this.localPlayerId) {
        entry.rig.root.position.lerp(entry.targetPos, Math.min(1, delta * 14));
        entry.rig.root.rotation.y = entry.targetYaw + Math.PI;
      }
      const moving = entry.state.isMoving;
      const freq = entry.state.isSprinting ? 11 : 7;
      const amp = moving ? 0.55 : 0.04;
      const swing = Math.sin(elapsed * freq) * amp;
      entry.rig.leftLeg.rotation.x = swing;
      entry.rig.rightLeg.rotation.x = -swing;
      entry.rig.leftArm.rotation.x = -swing * 0.7;
      entry.rig.rightArm.rotation.x = swing * 0.5 - 0.2;
    }

    // Zombies smooth interpolation & lurch gait
    for (const entry of this.zombieRigs.values()) {
      entry.rig.root.position.lerp(entry.targetPos, Math.min(1, delta * 12));
      entry.rig.root.rotation.y = entry.targetYaw;
      const speed = entry.state.variant === 'runner' ? 11 : entry.state.bossTier ? 4.8 : 5.8;
      const phase = elapsed * speed + entry.targetPos.x;
      const legSwing = entry.state.state === 'stalk' ? 0.1 : Math.sin(phase) * 0.55;
      entry.rig.leftLeg.rotation.x = legSwing;
      entry.rig.rightLeg.rotation.x = -legSwing;
      entry.rig.torso.rotation.z = Math.sin(phase * 0.5) * 0.08;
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
      if (entry.rig.flameGroup && entry.rig.pointLight) {
        const flicker = 0.88 + Math.sin(elapsed * 14 + entry.state.pos.x) * 0.14;
        entry.rig.flameGroup.scale.set(1, flicker, 1);
        entry.rig.pointLight.intensity = 5.2 * flicker;
      }
      if (entry.rig.spinGroup) {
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
        p.mesh.geometry.dispose();
        (p.mesh.material as THREE.Material).dispose();
        this.particles.splice(i, 1);
      } else {
        p.vel.y -= 11 * delta;
        p.mesh.position.addScaledVector(p.vel, delta);
        p.mesh.scale.setScalar(p.life / p.maxLife);
      }
    }

    // Tracers
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.life -= delta;
      if (t.life <= 0) {
        this.scene.remove(t.line);
        t.line.geometry.dispose();
        (t.line.material as THREE.Material).dispose();
        this.tracers.splice(i, 1);
      } else {
        (t.line.material as THREE.LineBasicMaterial).opacity = t.life / 0.14;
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
    const px = this.lobbyMode ? 0 : this.playerPos.x;
    const pz = this.lobbyMode ? -10 : this.playerPos.z;
    const maxDist = this.renderDistance;
    const maxDistSq = maxDist * maxDist;

    for (const entry of this.nodeMeshes.values()) {
      if (entry.state.depleted) {
        entry.mesh.visible = false;
        continue;
      }
      const dx = entry.state.pos.x - px;
      const dz = entry.state.pos.z - pz;
      entry.mesh.visible = dx * dx + dz * dz <= maxDistSq;
    }

    for (const entry of this.structureRigs.values()) {
      const dx = entry.state.pos.x - px;
      const dz = entry.state.pos.z - pz;
      entry.rig.root.visible = dx * dx + dz * dz <= maxDistSq;
    }
  }

  private startLoop(): void {
    const tick = () => {
      if (this.disposed) return;
      const delta = Math.min(0.08, this.clock.getDelta());
      const elapsed = this.clock.getElapsedTime();

      if (this.lobbyMode || !this.paused) {
        this.stepLocalPlayer(delta);
        this.animateEntities(delta, elapsed);
        this.updateAtmosphere(delta);

        const focusX = this.lobbyMode ? 0 : this.playerPos.x;
        const focusZ = this.lobbyMode ? -10 : this.playerPos.z;
        this.envMeshes?.updateAroundPlayer(focusX, focusZ, this.renderDistance);
        this.envMeshes?.animateEnvironment(elapsed, this.isNight, this.lastDuskFactor, this.inCave);

        const nowMs = performance.now();
        if (nowMs - this.lastCullAt > 220) {
          this.lastCullAt = nowMs;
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
    document.removeEventListener('pointerlockchange', this.handlePointerLockChange);
    document.removeEventListener('pointerlockerror', this.handlePointerLockError);
    const canvas = this.renderer.domElement;
    canvas.removeEventListener('mousedown', this.handleMouseDown);
    window.removeEventListener('mouseup', this.handleMouseUp);
    window.removeEventListener('mousemove', this.handleMouseMove);
    canvas.removeEventListener('contextmenu', this.handleContextMenu);
    canvas.removeEventListener('webglcontextlost', this.handleContextLost);

    this.envMeshes?.dispose();
    this.mats.dispose();
    disposeModelCaches();
    this.buildGhostMat.dispose();
    this.renderer.dispose();
    if (canvas.parentElement === this.container) {
      this.container.removeChild(canvas);
    }
  }
}
