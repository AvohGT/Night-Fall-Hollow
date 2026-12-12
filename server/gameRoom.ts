import type { WebSocket } from 'ws';
import {
  ANIMAL_DEFINITIONS,
  BLUEPRINT_TO_STRUCTURE,
  BOSS_DEFINITIONS,
  ITEM_DEFINITIONS,
  NODE_REQUIRED_MINING_POWER,
  RESOURCE_LABELS,
  STRUCTURE_DEFINITIONS,
  VILLAGER_PROFESSIONS,
  WORKBENCH_LEVEL_NAMES,
} from '../shared/recipes.ts';
import type {
  AnimalKind,
  AnimalState,
  BoatState,
  ChatMessage,
  ClientMessage,
  CombatEvent,
  GravestoneState,
  GravestoneSummary,
  HotbarEntry,
  InventoryResources,
  ItemId,
  PlayerInventory,
  PlayerState,
  ResourceNodeKind,
  ResourceNodeState,
  ResourceType,
  RoomMode,
  SavedWorldData,
  ServerMessage,
  StructureState,
  StructureType,
  Vec3,
  VillagerActivityState,
  VillagerLifeStage,
  VillagerProfession,
  VillagerState,
  WeatherType,
  ZombieState,
  ZombieVariant,
} from '../shared/types.ts';
import {
  type CaveSpec,
  CHUNK_SIZE,
  clampToWorldBounds,
  DAY_FRACTION,
  findRandomWorldSpawn,
  getBiomeAt,
  getCaveCenterOffset,
  getCaveFloorHeight,
  getCaveHalfWidthAt,
  getChunkKey,
  getClimateAt,
  getContinentMask,
  getLakeDepression,
  getNearbyCaves,
  getRiverDepression,
  getSurfaceHeight,
  getWalkableHeight,
  isNightTime,
  isPointInCave,
  isWaterAt,
  WATER_LEVEL,
  worldToChunk,
} from '../shared/worldMath.ts';

export const MAX_PLAYERS_PER_ROOM = 4;
const CORE_CHUNK_HALF_SPAN = 3; // Pre-populated starter region cx,cz in [-3..3]
const NODE_STREAM_RADIUS = 220;

const PLAYER_COLORS = ['#f59e0b', '#38bdf8', '#10b981', '#f472b6'];

const DAY_CYCLE_SECONDS = 1800; // 20 min day (1200s), 10 min night (600s)

interface ConnectedPlayer {
  id: string;
  ws: WebSocket;
  state: PlayerState;
  inventory: PlayerInventory;
  lastAttackAt: number;
  lastFishCatchAt: number;
  lastDrownFxAt: number;
  inCave: boolean;
  respawnPos: Vec3 | null;
  clientId?: string;
  remoteIp?: string;
  sentNodeIds: Set<string>;
  lastChunkKey: string;
}

interface BanRecord {
  displayName: string;
  clientId?: string;
  ip?: string;
}

interface InternalNode extends ResourceNodeState {
  respawnAt: number;
}

interface InternalZombie extends ZombieState {
  lastAttackAt: number;
  lastSpikeAt: number;
  lastBurnFxAt: number;
  lastDrownAt: number;
  submergedTimer: number;
  inCave: boolean;
  caveGuardian: boolean;
  villageGuard?: boolean;
  nightSpawned?: boolean;
  aggroPlayerId: string | null;
  engagedPlayers: Map<string, { lostUntil: number }>;
}

interface InternalAnimal extends AnimalState {
  growthTimer: number;
  loveTimer: number;
  submergedTimer: number;
  lastDrownAt: number;
  homeX: number;
  homeZ: number;
  targetX: number;
  targetZ: number;
  moveTimer: number;
  lastAttackAt: number;
  aggroPlayerId: string | null;
  aggroTimer: number;
}

interface InternalVillager extends VillagerState {
  homePos: Vec3;
  villageName: string;
  targetX: number;
  targetZ: number;
  moveTimer: number;
  workTimer: number;
  lastActionAt: number;
  lastTradeAt: number;
  boatTargetX: number;
  boatTargetZ: number;
}

const VILLAGER_NAMES = [
  'Alden',
  'Bram',
  'Clara',
  'Dorian',
  'Elena',
  'Fletcher',
  'Greta',
  'Rowan',
  'Soren',
  'Talia',
  'Maren',
  'Orin',
  'Wren',
  'Cedric',
  'Lyra',
  'Corin',
];

function computeLifeStage(age: number, maxAge: number): VillagerLifeStage {
  const ratio = maxAge > 0 ? age / maxAge : 0.5;
  if (ratio < 0.22) return 'youth';
  if (ratio < 0.74) return 'adult';
  return 'elder';
}

function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makeId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}

function normalizeResources(raw?: Partial<InventoryResources>): InventoryResources {
  return {
    wood: raw?.wood ?? 0,
    stone: raw?.stone ?? 0,
    fiber: raw?.fiber ?? 0,
    coal: raw?.coal ?? 0,
    copper: raw?.copper ?? 0,
    iron: raw?.iron ?? 0,
    crystal: raw?.crystal ?? 0,
    hide: raw?.hide ?? 0,
  };
}

function toPublicAnimal(a: InternalAnimal): AnimalState {
  return {
    id: a.id,
    kind: a.kind,
    pos: { ...a.pos },
    yaw: a.yaw,
    hp: a.hp,
    maxHp: a.maxHp,
    isBaby: a.isBaby,
    inLove: a.inLove,
    state: a.state,
  };
}

function toPublicVillager(v: InternalVillager): VillagerState {
  return {
    id: v.id,
    name: v.name,
    villageId: v.villageId,
    profession: v.profession,
    lifeStage: v.lifeStage,
    age: v.age,
    maxAge: v.maxAge,
    styleVariant: v.styleVariant,
    pos: { ...v.pos },
    yaw: v.yaw,
    hp: v.hp,
    maxHp: v.maxHp,
    state: v.state,
    boatId: v.boatId,
    workSeq: v.workSeq,
  };
}

function toPublicBoat(b: BoatState): BoatState {
  return {
    id: b.id,
    kind: b.kind,
    pos: { ...b.pos },
    yaw: b.yaw,
    speed: b.speed,
    driverId: b.driverId,
    passengerIds: [...b.passengerIds],
    hp: b.hp,
    maxHp: b.maxHp,
  };
}

function toPublicGravestone(g: GravestoneState): GravestoneSummary {
  return {
    id: g.id,
    ownerId: g.ownerId,
    ownerName: g.ownerName,
    ownerColor: g.ownerColor,
    pos: { ...g.pos },
    rotY: g.rotY,
    hp: g.hp,
    maxHp: g.maxHp,
  };
}

export class GameRoom {
  public readonly code: string;
  public readonly worldId: string;
  public readonly seed: number;
  public readonly mode: RoomMode;
  public readonly roomName: string;
  public readonly hostName: string;
  public readonly maxPlayers: number;
  public hostId: string | null = null;
  public dayCount = 1;
  public worldTime = 0.08; // Start in crisp morning light
  public weather: WeatherType = 'clear';
  public unlockedStage = 1;
  public paused = false;
  public createdAt = Date.now();

  private password = '';
  private banRecords = new Map<string, BanRecord>();
  private generatedChunks = new Set<string>();
  private populatedCaves = new Set<string>();
  private villages: Array<{ id: string; name: string; x: number; z: number }> = [];
  private players = new Map<string, ConnectedPlayer>();
  private disconnectedPlayers = new Map<string, { player: ConnectedPlayer; expiresAt: number }>();
  private savedPlayers = new Map<
    string,
    {
      inventory: PlayerInventory;
      pos: Vec3;
      inCave: boolean;
      kills: number;
      hunger: number;
      equippedShield: ItemId | null;
      equippedArmor: ItemId | null;
      respawnBedId?: string | null;
      respawnPos?: Vec3 | null;
    }
  >();
  private savedSoloPlayer: SavedWorldData['player'] | null = null;
  private savedSoloRespawnBedId: string | null = null;
  private savedSoloRespawnPos: Vec3 | null = null;
  private zombies = new Map<string, InternalZombie>();
  private nightSpawnedZombieIds = new Set<string>();
  private animals = new Map<string, InternalAnimal>();
  private villagers = new Map<string, InternalVillager>();
  private boats = new Map<string, BoatState>();
  private gravestones = new Map<string, GravestoneState>();
  private structures = new Map<string, StructureState>();
  private nodes = new Map<string, InternalNode>();
  private pendingEvents: CombatEvent[] = [];
  private chatHistory: ChatMessage[] = [];
  private lastSpawnAt = 0;
  private lastCaveSpawnAt = 0;
  private lastAnimalSpawnAt = 0;
  private weatherTimer = 140;
  private lightningTimer = 8;
  private wasNight = false;
  private tickCount = 0;
  private worldSpawnPos: Vec3 = { x: 0, y: 0, z: 4 };

  constructor(
    code: string,
    options?: {
      mode?: RoomMode;
      roomName?: string;
      hostName?: string;
      password?: string;
      worldId?: string;
      savedWorld?: SavedWorldData;
    }
  ) {
    this.code = code;
    this.mode = options?.mode ?? 'public';
    const cleanHost = (options?.hostName || 'Survivor').trim().slice(0, 18) || 'Survivor';
    this.hostName = cleanHost;
    this.password = (options?.password ?? '').trim().slice(0, 24);
    const saved = options?.savedWorld;

    this.worldId = saved?.id || options?.worldId || makeId('world');
    this.seed = saved?.seed ?? Math.floor(Math.random() * 900000) + 100000;
    this.worldSpawnPos = findRandomWorldSpawn(this.seed);

    const cleanTitle = (saved?.name || options?.roomName || '').trim().slice(0, 28);
    this.roomName =
      cleanTitle ||
      (this.mode === 'solo'
        ? `${cleanHost}'s Solo World`
        : this.mode === 'lan'
          ? `${cleanHost}'s LAN World`
          : `${cleanHost}'s Outpost`);
    this.maxPlayers = this.mode === 'solo' ? 1 : MAX_PLAYERS_PER_ROOM;

    if (saved) {
      this.restoreSavedWorld(saved);
    } else {
      this.populateWorld();
    }
  }

  private markCoreChunksGenerated(): void {
    const center = worldToChunk(this.worldSpawnPos.x, this.worldSpawnPos.z);
    for (let dcx = -CORE_CHUNK_HALF_SPAN; dcx <= CORE_CHUNK_HALF_SPAN; dcx++) {
      for (let dcz = -CORE_CHUNK_HALF_SPAN; dcz <= CORE_CHUNK_HALF_SPAN; dcz++) {
        this.generatedChunks.add(getChunkKey(center.cx + dcx, center.cz + dcz));
      }
    }
  }

  private restoreSavedWorld(saved: SavedWorldData): void {
    this.dayCount = saved.dayCount || 1;
    this.worldTime = typeof saved.worldTime === 'number' ? saved.worldTime : 0.08;
    this.weather = saved.weather ?? 'clear';
    this.unlockedStage = Math.max(1, saved.unlockedStage ?? 1);
    this.wasNight = isNightTime(this.worldTime);
    this.savedSoloPlayer = saved.player;
    this.savedSoloRespawnBedId = saved.respawnBedId ?? null;
    this.savedSoloRespawnPos = saved.respawnPos ? { ...saved.respawnPos } : null;

    if (saved.generatedChunks && saved.generatedChunks.length > 0) {
      for (const key of saved.generatedChunks) {
        this.generatedChunks.add(key);
      }
    } else {
      this.markCoreChunksGenerated();
    }

    for (const s of saved.structures || []) {
      this.structures.set(s.id, {
        ...s,
        pos: { ...s.pos },
        ...(s.contributed ? { contributed: { ...s.contributed } } : {}),
        ...(s.cooking ? { cooking: { ...s.cooking } } : {}),
      });
    }
    if (saved.player?.pos && !isPointInCave(saved.player.pos.x, saved.player.pos.z, this.seed)) {
      const sh = getSurfaceHeight(saved.player.pos.x, saved.player.pos.z, this.seed);
      if (sh >= WATER_LEVEL + 0.3) {
        this.worldSpawnPos = { x: saved.player.pos.x, y: sh, z: saved.player.pos.z };
      }
    }
    for (const n of saved.nodes || []) {
      if (n.inCave) {
        for (const c of getNearbyCaves(n.pos.x, n.pos.z, this.seed, 16)) {
          this.populatedCaves.add(c.id);
        }
      }
    }
    for (const g of saved.gravestones || []) {
      this.gravestones.set(g.id, {
        ...g,
        pos: { ...g.pos },
        resources: normalizeResources(g.resources),
        items: { ...g.items },
        hotbarSnapshot: [...(g.hotbarSnapshot || [])],
      });
    }
    const now = Date.now();
    for (const n of saved.nodes || []) {
      this.nodes.set(n.id, {
        ...n,
        pos: { ...n.pos },
        respawnAt: n.depleted ? now + 25000 : 0,
      });
    }
    for (const z of saved.zombies || []) {
      this.zombies.set(z.id, {
        ...z,
        pos: { ...z.pos },
        lastAttackAt: 0,
        lastSpikeAt: 0,
        lastBurnFxAt: 0,
        lastDrownAt: 0,
        submergedTimer: 0,
        inCave: Boolean(z.inCave),
        caveGuardian: Boolean(z.caveGuardian),
        villageGuard: Boolean(z.villageGuard),
        nightSpawned: Boolean(isNightTime(this.worldTime) && !z.caveGuardian && !z.bossTier),
        aggroPlayerId: null,
        engagedPlayers: new Map(),
      });
      if (isNightTime(this.worldTime) && !z.caveGuardian && !z.bossTier) {
        this.nightSpawnedZombieIds.add(z.id);
      }
    }
    for (const a of saved.animals || []) {
      this.animals.set(a.id, {
        ...a,
        pos: { ...a.pos },
        growthTimer: a.growthTimer ?? (a.isBaby ? 60 : 0),
        loveTimer: 0,
        submergedTimer: 0,
        lastDrownAt: 0,
        homeX: a.pos.x,
        homeZ: a.pos.z,
        targetX: a.pos.x,
        targetZ: a.pos.z,
        moveTimer: 2,
        lastAttackAt: 0,
        aggroPlayerId: null,
        aggroTimer: 0,
      });
    }
    if (!saved.animals) {
      this.spawnInitialAnimals(createRng(this.seed + 777));
    }
    for (const b of saved.boats || []) {
      this.boats.set(b.id, {
        ...b,
        pos: { ...b.pos },
        driverId: b.driverId && b.driverId.startsWith('p_') ? null : b.driverId,
        passengerIds: (b.passengerIds || []).filter((id) => !id.startsWith('p_')),
      });
    }
    for (const v of saved.villagers || []) {
      this.villagers.set(v.id, {
        ...v,
        pos: { ...v.pos },
        homePos: v.homePos ? { ...v.homePos } : { ...v.pos },
        villageName: v.villageName ?? 'Settlement',
        targetX: v.pos.x,
        targetZ: v.pos.z,
        moveTimer: 1.5,
        workTimer: 2,
        lastActionAt: 0,
        lastTradeAt: 0,
        boatTargetX: v.pos.x,
        boatTargetZ: v.pos.z,
      });
    }
    if (!saved.boats) {
      this.spawnCoastalBoat(createRng(this.seed + 811));
    }
    if (!saved.villagers) {
      const vRng = createRng(this.seed + 911);
      for (let dist = 56; dist <= 180; dist += 16) {
        let placed = false;
        for (let ai = 0; ai < 10; ai++) {
          const ang = (ai / 10) * Math.PI * 2;
          const vx = Math.round(this.worldSpawnPos.x + Math.cos(ang) * dist);
          const vz = Math.round(this.worldSpawnPos.z + Math.sin(ang) * dist);
          if (!this.isFlatDryVillageSpot(vx, vz)) continue;
          this.spawnVillageCluster('legacy_0', 'Alderwood Outpost', vx, vz, vRng, false);
          placed = true;
          break;
        }
        if (placed) break;
      }
    }
  }

  public get hasPassword(): boolean {
    return this.password.length > 0;
  }

  public verifyPassword(input?: string): boolean {
    if (!this.password) return true;
    return (input ?? '').trim() === this.password;
  }

  public getBannedNames(): string[] {
    return Array.from(this.banRecords.values()).map((r) => r.displayName);
  }

  public isBanned(rawName: string, clientId?: string, remoteIp?: string): boolean {
    const nameKey = (rawName || '').trim().toLowerCase();
    const isLoopback =
      !remoteIp ||
      remoteIp === '127.0.0.1' ||
      remoteIp === '::1' ||
      remoteIp === '::ffff:127.0.0.1';
    for (const [key, rec] of this.banRecords.entries()) {
      if (nameKey && key === nameKey) return true;
      if (clientId && rec.clientId && rec.clientId === clientId) return true;
      if (!isLoopback && remoteIp && rec.ip && rec.ip === remoteIp) return true;
    }
    return false;
  }

  public get playerCount(): number {
    return this.players.size;
  }

  public isFull(): boolean {
    return this.players.size + this.disconnectedPlayers.size >= this.maxPlayers;
  }

  public isEmpty(): boolean {
    return this.players.size === 0 && this.disconnectedPlayers.size === 0;
  }

  public hasPendingReconnects(): boolean {
    return this.disconnectedPlayers.size > 0;
  }

  private isFlatDryVillageSpot(ox: number, oz: number): boolean {
    if (isPointInCave(ox, oz, this.seed)) return false;
    const nearbyCaves = getNearbyCaves(ox, oz, this.seed, 28);
    for (const c of nearbyCaves) {
      const dx = ox - c.mouthX;
      const dz = oz - c.mouthZ;
      const along = dx * c.dirX + dz * c.dirZ;
      const lat = Math.abs(dx * c.dirZ - dz * c.dirX - getCaveCenterOffset(along, c));
      if (along >= -12 && along <= c.length + 14 && lat <= getCaveHalfWidthAt(along, c) + 14) {
        return false;
      }
    }
    const baseY = getSurfaceHeight(ox, oz, this.seed);
    if (baseY < WATER_LEVEL + 0.8 || baseY > 12) return false;
    for (const [dx, dz] of [
      [9, 0],
      [-9, 0],
      [0, 9],
      [0, -9],
      [7, 7],
      [-7, 7],
      [7, -7],
      [-7, -7],
    ]) {
      const sx = ox + dx;
      const sz = oz + dz;
      if (isPointInCave(sx, sz, this.seed)) return false;
      const sy = getSurfaceHeight(sx, sz, this.seed);
      if (sy < WATER_LEVEL + 0.4 || Math.abs(sy - baseY) > 2.4) return false;
    }
    return true;
  }

  private spawnVillageCluster(
    siteId: string,
    siteName: string,
    vx: number,
    vz: number,
    rng: () => number,
    includeBoat = true
  ): void {
    this.villages.push({ id: siteId, name: siteName, x: vx, z: vz });
    const baseY = getSurfaceHeight(vx, vz, this.seed);

    const addVillagePart = (
      suffix: string,
      type: StructureType,
      dx: number,
      dz: number,
      rotY: number,
      dy = 0,
      hpFrac = 0.96,
      doorOpen = false
    ) => {
      const def = STRUCTURE_DEFINITIONS[type];
      const px = vx + dx;
      const pz = vz + dz;
      const py = dy !== 0 ? baseY + dy : getSurfaceHeight(px, pz, this.seed);
      this.structures.set(`vil_${siteId}_${suffix}`, {
        id: `vil_${siteId}_${suffix}`,
        type,
        pos: { x: px, y: py, z: pz },
        rotY,
        hp: Math.round(def.maxHp * hpFrac),
        maxHp: def.maxHp,
        ownerId: 'world',
        doorOpen,
      });
    };

    // Primary village cottage (4m x 4m)
    addVillagePart('f1', 'foundation', 0, 0, 0, 0, 1.0);
    addVillagePart('w1', 'wall', 0, -2, 0, 0.46, 0.95);
    addVillagePart('w2', 'window_wall', -2, 0, Math.PI / 2, 0.46, 0.96);
    addVillagePart('w3', 'window_wall', 2, 0, Math.PI / 2, 0.46, 0.96);
    addVillagePart('d1', 'doorway', 0, 2, 0, 0.46, 0.96, true);
    addVillagePart('r1', 'roof', 0, 0, 0, 3.36, 0.96);

    // Smithy & Forge Porch + Hearth Campfire + Lanterns
    addVillagePart('f2', 'foundation', 5.2, -1.5, 0, 0, 1.0);
    addVillagePart('w4', 'wall', 5.2, -3.5, 0, 0.46, 0.95);
    addVillagePart('w5', 'wall', 7.2, -1.5, Math.PI / 2, 0.46, 0.95);
    addVillagePart('r2', 'roof', 5.2, -1.5, Math.PI / 2, 3.36, 0.95);
    addVillagePart('bench', 'workbench', 5.2, -1.5, 0.3, 0.47, 1.0);
    addVillagePart('hearth', 'campfire', -3.6, 3.5, 0, 0, 1.0);
    addVillagePart('lantern', 'torch_post', -3.2, -3.4, -0.4, 0, 1.0);
    addVillagePart('lantern2', 'torch_post', 7.4, 3.2, 0.4, 0, 1.0);

    const crateOffsets: Array<[number, number]> = [
      [0.4, -0.5],
      [5.6, -2.1],
      [-3.4, -2.6],
    ];
    crateOffsets.forEach(([cxOff, czOff], ci) => {
      const cx = vx + cxOff;
      const cz = vz + czOff;
      const cy = Math.abs(cxOff) < 2 && Math.abs(czOff) < 2 ? baseY + 0.47 : getSurfaceHeight(cx, cz, this.seed);
      const id = `node_crate_${siteId}_${ci}`;
      this.nodes.set(id, {
        id,
        kind: 'supply_crate',
        pos: { x: cx, y: cy, z: cz },
        scale: 0.95 + rng() * 0.15,
        rotY: rng() * Math.PI * 2,
        hp: 55,
        maxHp: 55,
        depleted: false,
        inCave: false,
        respawnAt: 0,
      });
    });

    const professions: VillagerProfession[] = ['fisher', 'farmer', 'forger', 'farmer'];
    const stageFracs = [0.46, 0.34, 0.78, 0.1];
    const homePos: Vec3 = { x: vx, y: baseY, z: vz };
    let nameCursor = Math.floor(rng() * VILLAGER_NAMES.length);
    for (let i = 0; i < professions.length; i++) {
      const ang = (i / professions.length) * Math.PI * 2 + 0.4;
      const px = vx + Math.cos(ang) * 4.2;
      const pz = vz + Math.sin(ang) * 4.2;
      const vName = VILLAGER_NAMES[nameCursor % VILLAGER_NAMES.length];
      nameCursor++;
      this.spawnVillagerEntity(siteId, siteName, homePos, professions[i], {
        name: vName,
        ageFraction: stageFracs[i],
        styleVariant: i % 4,
        pos: { x: px, y: getSurfaceHeight(px, pz, this.seed), z: pz },
        yaw: rng() * Math.PI * 2,
      });
    }

    if (includeBoat) {
      let placedDock = false;
      for (let d = 16; d <= 52 && !placedDock; d += 4) {
        for (let ai = 0; ai < 12; ai++) {
          const ang = (ai / 12) * Math.PI * 2;
          const bx = vx + Math.cos(ang) * d;
          const bz = vz + Math.sin(ang) * d;
          if (isWaterAt(bx, bz, this.seed) && !isPointInCave(bx, bz, this.seed)) {
            const bid = `boat_${siteId}`;
            this.boats.set(bid, {
              id: bid,
              kind: 'rowboat',
              pos: { x: bx, y: WATER_LEVEL, z: bz },
              yaw: ang,
              speed: 0,
              driverId: null,
              passengerIds: [],
              hp: 180,
              maxHp: 180,
            });
            placedDock = true;
            break;
          }
        }
      }
    }
  }

  private populateCave(cave: CaveSpec): ResourceNodeState[] {
    if (this.populatedCaves.has(cave.id)) return [];
    this.populatedCaves.add(cave.id);

    const caveSeed =
      (this.seed ^ Math.imul(cave.cellX, 374761393) ^ Math.imul(cave.cellZ, 668265263)) >>> 0;
    const rng = createRng(caveSeed);
    const created: ResourceNodeState[] = [];

    const placeNodeInCave = (
      kind: ResourceNodeKind,
      alongMinFrac: number,
      alongMaxFrac: number,
      hp: number,
      idx: number
    ) => {
      const frac = alongMinFrac + rng() * (alongMaxFrac - alongMinFrac);
      const along = Math.max(3.5, Math.min(cave.length - 2.2, frac * cave.length));
      const hw = Math.max(1.4, getCaveHalfWidthAt(along, cave) - 1.15);
      const centerOff = getCaveCenterOffset(along, cave);
      const side = rng() > 0.5 ? 1 : -1;
      const lat =
        kind === 'boulder'
          ? (rng() - 0.5) * 1.45 * hw
          : (0.35 + rng() * 0.58) * hw * side;
      const perp = centerOff + lat;
      const x = cave.mouthX + cave.dirX * along + cave.dirZ * perp;
      const z = cave.mouthZ + cave.dirZ * along - cave.dirX * perp;
      const y = getCaveFloorHeight(x, z, this.seed, cave);
      const node: InternalNode = {
        id: `${cave.id}_${kind}_${idx}`,
        kind,
        pos: { x, y, z },
        scale: kind === 'boulder' ? 0.78 + rng() * 0.65 : 0.88 + rng() * 0.42,
        rotY: rng() * Math.PI * 2,
        hp,
        maxHp: hp,
        depleted: false,
        inCave: true,
        respawnAt: 0,
      };
      this.nodes.set(node.id, node);
      created.push(node);
    };

    const boulderCount =
      cave.tier === 'small' ? 4 + Math.floor(rng() * 3) : cave.tier === 'medium' ? 6 + Math.floor(rng() * 4) : 9 + Math.floor(rng() * 5);
    const coalCount =
      cave.tier === 'small' ? 3 + Math.floor(rng() * 3) : cave.tier === 'medium' ? 4 + Math.floor(rng() * 3) : 5 + Math.floor(rng() * 3);
    const copperCount =
      cave.tier === 'small' ? 1 + Math.floor(rng() * 2) : cave.tier === 'medium' ? 4 + Math.floor(rng() * 3) : 5 + Math.floor(rng() * 3);
    const ironCount =
      cave.tier === 'small' ? 0 : cave.tier === 'medium' ? 3 + Math.floor(rng() * 3) : 5 + Math.floor(rng() * 4);
    const crystalCount = cave.tier === 'deep' ? 4 + Math.floor(rng() * 3) : 0;

    for (let i = 0; i < boulderCount; i++) placeNodeInCave('boulder', 0.08, 0.94, 100, i);
    for (let i = 0; i < coalCount; i++) placeNodeInCave('coal_vein', 0.12, 0.68, 95, i);
    for (let i = 0; i < copperCount; i++) placeNodeInCave('copper_vein', 0.32, 0.85, 115, i);
    for (let i = 0; i < ironCount; i++) placeNodeInCave('iron_vein', 0.48, 0.94, 135, i);
    for (let i = 0; i < crystalCount; i++) placeNodeInCave('crystal_vein', 0.7, 0.96, 165, i);

    // Spawn subterranean guardians proportional to cave depth/size
    const guardCount = cave.tier === 'small' ? (rng() < 0.65 ? 1 : 0) : cave.tier === 'medium' ? 2 : 3 + (rng() < 0.5 ? 1 : 0);
    const shallowPool: ZombieVariant[] = ['runner', 'stalker', 'spitter'];
    const deepPool: ZombieVariant[] = ['stalker', 'spitter', 'howler', 'golem', 'brute'];
    for (let i = 0; i < guardCount; i++) {
      const frac = 0.35 + (i / Math.max(1, guardCount)) * 0.52;
      const along = frac * cave.length;
      const hw = Math.max(1.2, getCaveHalfWidthAt(along, cave) - 1.5);
      const perp = getCaveCenterOffset(along, cave) + (rng() - 0.5) * 1.4 * hw;
      const gx = cave.mouthX + cave.dirX * along + cave.dirZ * perp;
      const gz = cave.mouthZ + cave.dirZ * along - cave.dirX * perp;
      const gy = getCaveFloorHeight(gx, gz, this.seed, cave);
      const pool = cave.tier === 'deep' && frac > 0.5 ? deepPool : shallowPool;
      const variant = pool[Math.floor(rng() * pool.length)];
      const maxHp =
        variant === 'golem'
          ? 240
          : variant === 'brute'
            ? 180
            : variant === 'howler'
              ? 125
              : variant === 'stalker'
                ? 85
                : 75;
      const zid = makeId('czom');
      this.zombies.set(zid, {
        id: zid,
        variant,
        pos: { x: gx, y: gy, z: gz },
        yaw: rng() * Math.PI * 2,
        hp: maxHp,
        maxHp,
        state: 'stalk',
        attackSeq: 0,
        lastAttackAt: 0,
        lastSpikeAt: 0,
        lastBurnFxAt: 0,
        lastDrownAt: 0,
        submergedTimer: 0,
        inCave: true,
        caveGuardian: true,
        nightSpawned: false,
        aggroPlayerId: null,
        engagedPlayers: new Map(),
      });
    }

    return created;
  }

  private populateWorld(): void {
    const rng = createRng(this.seed);

    // 1. Place 1-2 dynamic living villages on dry flat terrain within ~60-180m of random spawn
    // (No pre-placed starter_camp hearth — players craft Stone Hearth Blueprint themselves!)
    const villageNames = ['Alderwood Outpost', 'Redrock Crossing'];
    for (let vi = 0; vi < villageNames.length; vi++) {
      const baseAngle = rng() * Math.PI * 2 + vi * 2.4;
      let placed = false;
      for (let dist = 56; dist <= 180 && !placed; dist += 16) {
        for (let ai = 0; ai < 10; ai++) {
          const ang = baseAngle + (ai / 10) * Math.PI * 2;
          const vx = Math.round(this.worldSpawnPos.x + Math.cos(ang) * dist);
          const vz = Math.round(this.worldSpawnPos.z + Math.sin(ang) * dist);
          if (!this.isFlatDryVillageSpot(vx, vz)) continue;
          if (this.villages.some((v) => Math.hypot(v.x - vx, v.z - vz) < 65)) continue;
          this.spawnVillageCluster(`start_${vi}`, villageNames[vi], vx, vz, rng, true);
          placed = true;
          break;
        }
      }
    }

    // 2. Populate surrounding chunks & caves around the random dry world spawn
    this.ensureChunksAround(this.worldSpawnPos.x, this.worldSpawnPos.z);

    // Ensure the immediate landing spot under spawn is clear of trees/rocks
    for (const [nid, node] of this.nodes.entries()) {
      if (!node.inCave && Math.hypot(node.pos.x - this.worldSpawnPos.x, node.pos.z - this.worldSpawnPos.z) < 7.5) {
        this.nodes.delete(nid);
      }
    }

    // Spawn starter wildlife near spawn clearing
    this.spawnInitialAnimals(rng);

    // Ensure at least one moored boat sits on the nearest shoreline if water is within range
    if (this.boats.size === 0) {
      this.spawnCoastalBoat(rng);
    }
  }

  private spawnCoastalBoat(rng: () => number): void {
    const startAng = rng() * Math.PI * 2;
    for (let d = 32; d <= 360; d += 12) {
      for (let ai = 0; ai < 12; ai++) {
        const ang = startAng + (ai / 12) * Math.PI * 2;
        const bx = this.worldSpawnPos.x + Math.cos(ang) * d;
        const bz = this.worldSpawnPos.z + Math.sin(ang) * d;
        if (isWaterAt(bx, bz, this.seed) && !isPointInCave(bx, bz, this.seed)) {
          this.boats.set('starter_coast_boat', {
            id: 'starter_coast_boat',
            kind: 'rowboat',
            pos: { x: bx, y: WATER_LEVEL, z: bz },
            yaw: ang,
            speed: 0,
            driverId: null,
            passengerIds: [],
            hp: 180,
            maxHp: 180,
          });
          return;
        }
      }
    }
  }

  private spawnVillagerEntity(
    villageId: string,
    villageName: string,
    homePos: Vec3,
    profession: VillagerProfession,
    options?: {
      name?: string;
      ageFraction?: number;
      styleVariant?: number;
      pos?: Vec3;
      yaw?: number;
    }
  ): InternalVillager {
    const maxAge = 440 + Math.floor(Math.random() * 140);
    const age = Math.round((options?.ageFraction ?? 0) * maxAge);
    const lifeStage = computeLifeStage(age, maxAge);
    const px = options?.pos?.x ?? homePos.x + (Math.random() - 0.5) * 4;
    const pz = options?.pos?.z ?? homePos.z + (Math.random() - 0.5) * 4;
    const py = options?.pos?.y ?? getSurfaceHeight(px, pz, this.seed);
    const name =
      options?.name ?? VILLAGER_NAMES[Math.floor(Math.random() * VILLAGER_NAMES.length)];
    const id = makeId('vil');
    const maxHp = lifeStage === 'youth' ? 85 : lifeStage === 'elder' ? 110 : 125;
    const villager: InternalVillager = {
      id,
      name,
      villageId,
      profession,
      lifeStage,
      age,
      maxAge,
      styleVariant: options?.styleVariant ?? Math.floor(Math.random() * 4),
      pos: { x: px, y: py, z: pz },
      yaw: options?.yaw ?? Math.random() * Math.PI * 2,
      hp: maxHp,
      maxHp,
      state: 'wander',
      boatId: null,
      workSeq: 0,
      homePos: { ...homePos },
      villageName,
      targetX: px,
      targetZ: pz,
      moveTimer: 1 + Math.random() * 2,
      workTimer: 2 + Math.random() * 3,
      lastActionAt: 0,
      lastTradeAt: 0,
      boatTargetX: px,
      boatTargetZ: pz,
    };
    this.villagers.set(id, villager);
    return villager;
  }

  private spawnAnimalEntity(
    kind: AnimalKind,
    x: number,
    z: number,
    options?: { isBaby?: boolean; yaw?: number }
  ): InternalAnimal {
    const def = ANIMAL_DEFINITIONS[kind];
    const y = getSurfaceHeight(x, z, this.seed);
    const id = makeId('ani');
    const animal: InternalAnimal = {
      id,
      kind,
      pos: { x, y, z },
      yaw: options?.yaw ?? Math.random() * Math.PI * 2,
      hp: options?.isBaby ? Math.round(def.maxHp * 0.65) : def.maxHp,
      maxHp: def.maxHp,
      isBaby: Boolean(options?.isBaby),
      inLove: false,
      state: 'wander',
      growthTimer: options?.isBaby ? 60 : 0,
      loveTimer: 0,
      submergedTimer: 0,
      lastDrownAt: 0,
      homeX: x,
      homeZ: z,
      targetX: x,
      targetZ: z,
      moveTimer: 1.5 + Math.random() * 3.5,
      lastAttackAt: 0,
      aggroPlayerId: null,
      aggroTimer: 0,
    };
    this.animals.set(id, animal);
    return animal;
  }

  private spawnInitialAnimals(rng: () => number): void {
    let spawned = 0;
    let attempts = 0;
    while (spawned < 10 && attempts < 140) {
      attempts++;
      const angle = rng() * Math.PI * 2;
      const dist = 14 + rng() * 58;
      const x = this.worldSpawnPos.x + Math.cos(angle) * dist;
      const z = this.worldSpawnPos.z + Math.sin(angle) * dist;
      if (isPointInCave(x, z, this.seed)) continue;
      if (
        getRiverDepression(x, z, this.seed) > 0.15 ||
        getSurfaceHeight(x, z, this.seed) < WATER_LEVEL + 0.3
      ) {
        continue;
      }

      const biome = getBiomeAt(x, z, this.seed);
      const roll = rng();
      let kind: AnimalKind = 'chicken';
      if (biome === 'pine_forest' || biome === 'autumn_grove') {
        kind = roll < 0.5 ? 'deer' : roll < 0.8 ? 'boar' : 'chicken';
      } else if (biome === 'highland_scrub') {
        kind = roll < 0.55 ? 'boar' : 'chicken';
      } else {
        kind = roll < 0.45 ? 'chicken' : roll < 0.82 ? 'deer' : 'boar';
      }

      this.spawnAnimalEntity(kind, x, z, { yaw: rng() * Math.PI * 2 });
      spawned++;
    }
  }

  private generateChunkContent(cx: number, cz: number): ResourceNodeState[] {
    const chunkSeed = (this.seed ^ Math.imul(cx, 73856093) ^ Math.imul(cz, 19349663) ^ 0x9e3779b9) >>> 0;
    const rng = createRng(chunkSeed);
    const x0 = cx * CHUNK_SIZE;
    const z0 = cz * CHUNK_SIZE;
    const newNodes: ResourceNodeState[] = [];

    const isBlockedSurface = (x: number, z: number): boolean => {
      if (isPointInCave(x, z, this.seed)) return true;
      if (Math.hypot(x - this.worldSpawnPos.x, z - this.worldSpawnPos.z) < 7.5) return true;
      for (const v of this.villages) {
        if (Math.hypot(x - v.x, z - v.z) < 13.5) return true;
      }
      return false;
    };

    const isDryLandPoint = (x: number, z: number, minElevation = WATER_LEVEL + 0.35): boolean => {
      const mask = getContinentMask(x, z, this.seed);
      if (mask < 0.48) return false;
      if (getRiverDepression(x, z, this.seed, mask) > 0.12) return false;
      if (getLakeDepression(x, z, this.seed, mask) > 0.12) return false;
      return getSurfaceHeight(x, z, this.seed) >= minElevation;
    };

    const isDryVillageSite = (ox: number, oz: number): boolean => {
      if (Math.hypot(ox - this.worldSpawnPos.x, oz - this.worldSpawnPos.z) < 60) return false;
      for (const v of this.villages) {
        if (Math.hypot(ox - v.x, oz - v.z) < 85) return false;
      }
      return this.isFlatDryVillageSpot(ox, oz);
    };

    // Rare procedural living wilderness hamlets (~4.5% chance per dry chunk)
    if (rng() < 0.045) {
      const ox = x0 + 8 + rng() * 16;
      const oz = z0 + 8 + rng() * 16;
      if (isDryVillageSite(ox, oz)) {
        const oy = getSurfaceHeight(ox, oz, this.seed);
        const prefix = `out_${cx}_${cz}`;
        this.villages.push({ id: prefix, name: 'Wilds Hamlet', x: ox, z: oz });
        const fStruct: StructureState = {
          id: `${prefix}_f`,
          type: 'foundation',
          pos: { x: ox, y: oy, z: oz },
          rotY: 0,
          hp: 280,
          maxHp: 280,
          ownerId: 'world',
          doorOpen: false,
        };
        const wStruct: StructureState = {
          id: `${prefix}_w`,
          type: 'wall',
          pos: { x: ox, y: oy + 0.46, z: oz - 2 },
          rotY: 0,
          hp: 240,
          maxHp: 240,
          ownerId: 'world',
          doorOpen: false,
        };
        const benchStruct: StructureState = {
          id: `${prefix}_wb`,
          type: 'workbench',
          pos: { x: ox + 0.5, y: oy + 0.47, z: oz - 0.5 },
          rotY: 0,
          hp: 220,
          maxHp: 220,
          ownerId: 'world',
          doorOpen: false,
          level: 1,
        };
        const hearthStruct: StructureState = {
          id: `${prefix}_camp`,
          type: 'campfire',
          pos: { x: ox - 2.8, y: getSurfaceHeight(ox - 2.8, oz + 2.2, this.seed), z: oz + 2.2 },
          rotY: 0,
          hp: 140,
          maxHp: 140,
          ownerId: 'world',
          doorOpen: false,
        };
        const lanternStruct: StructureState = {
          id: `${prefix}_t`,
          type: 'torch_post',
          pos: { x: ox + 3.1, y: getSurfaceHeight(ox + 3.1, oz + 2.4, this.seed), z: oz + 2.4 },
          rotY: 0.4,
          hp: 150,
          maxHp: 150,
          ownerId: 'world',
          doorOpen: false,
        };
        for (const st of [fStruct, wStruct, benchStruct, hearthStruct, lanternStruct]) {
          this.structures.set(st.id, st);
          this.broadcast({ type: 'structure:placed', structure: st });
        }

        const crateNode: InternalNode = {
          id: `${prefix}_crate`,
          kind: 'supply_crate',
          pos: { x: ox - 0.9, y: oy + 0.47, z: oz + 0.6 },
          scale: 1.0,
          rotY: rng() * Math.PI * 2,
          hp: 55,
          maxHp: 55,
          depleted: false,
          inCave: false,
          respawnAt: 0,
        };
        this.nodes.set(crateNode.id, crateNode);
        newNodes.push(crateNode);

        // Spawn 3 living villagers at procedural hamlet
        const hamletHome: Vec3 = { x: ox, y: oy, z: oz };
        const hamletProfs: VillagerProfession[] = ['fisher', 'farmer', 'forger'];
        for (let hi = 0; hi < hamletProfs.length; hi++) {
          this.spawnVillagerEntity(prefix, `Wilds Hamlet`, hamletHome, hamletProfs[hi], {
            ageFraction: hi === 0 ? 0.4 : hi === 1 ? 0.14 : 0.72,
            styleVariant: (Math.abs(cx) + Math.abs(cz) + hi) % 4,
          });
        }

        // If a lake/water body lies near this hamlet, moor a boat there
        for (let angIdx = 0; angIdx < 8; angIdx++) {
          const ang = (angIdx / 8) * Math.PI * 2;
          const bx = ox + Math.cos(ang) * 20;
          const bz = oz + Math.sin(ang) * 20;
          if (isWaterAt(bx, bz, this.seed)) {
            const bid = `${prefix}_boat`;
            this.boats.set(bid, {
              id: bid,
              kind: 'rowboat',
              pos: { x: bx, y: WATER_LEVEL, z: bz },
              yaw: ang,
              speed: 0,
              driverId: null,
              passengerIds: [],
              hp: 180,
              maxHp: 180,
            });
            break;
          }
        }
      }
    }

    // Biome-aware trees (4 to 6 attempts per dry land chunk)
    const treeAttempts = 4 + Math.floor(rng() * 3);
    for (let i = 0; i < treeAttempts; i++) {
      const x = x0 + 2 + rng() * (CHUNK_SIZE - 4);
      const z = z0 + 2 + rng() * (CHUNK_SIZE - 4);
      if (isBlockedSurface(x, z) || !isDryLandPoint(x, z, WATER_LEVEL + 0.32)) {
        continue;
      }

      const biome = getBiomeAt(x, z, this.seed);
      let kind: ResourceNodeKind = 'pine_tree';
      if (biome === 'pine_forest') {
        kind = rng() > 0.2 ? 'pine_tree' : 'oak_tree';
      } else if (biome === 'autumn_grove') {
        kind = rng() > 0.32 ? 'birch_tree' : 'oak_tree';
      } else if (biome === 'highland_scrub') {
        if (rng() < 0.35) continue;
        kind = rng() > 0.22 ? 'scrub_tree' : 'oak_tree';
      } else {
        kind = rng() > 0.45 ? 'oak_tree' : rng() > 0.5 ? 'birch_tree' : 'pine_tree';
      }

      const y = getSurfaceHeight(x, z, this.seed);
      const node: InternalNode = {
        id: `c_${cx}_${cz}_t${i}`,
        kind,
        pos: { x, y, z },
        scale: 0.85 + rng() * 0.45,
        rotY: rng() * Math.PI * 2,
        hp: kind === 'scrub_tree' ? 75 : 100,
        maxHp: kind === 'scrub_tree' ? 75 : 100,
        depleted: false,
        inCave: false,
        respawnAt: 0,
      };
      this.nodes.set(node.id, node);
      newNodes.push(node);
    }

    // Surface granite boulders & rarer surface ore outcrops (3% copper, 4% coal)
    const rockCount = 1 + Math.floor(rng() * 2);
    for (let i = 0; i < rockCount; i++) {
      const x = x0 + 3 + rng() * (CHUNK_SIZE - 6);
      const z = z0 + 3 + rng() * (CHUNK_SIZE - 6);
      if (isBlockedSurface(x, z) || !isDryLandPoint(x, z, WATER_LEVEL + 0.32)) {
        continue;
      }
      const roll = rng();
      const kind: ResourceNodeKind =
        roll < 0.03 ? 'copper_vein' : roll < 0.07 ? 'coal_vein' : 'boulder';
      const maxHp = kind === 'copper_vein' ? 110 : kind === 'coal_vein' ? 90 : 110;
      const node: InternalNode = {
        id: `c_${cx}_${cz}_r${i}`,
        kind,
        pos: { x, y: getSurfaceHeight(x, z, this.seed), z },
        scale: 0.8 + rng() * 0.5,
        rotY: rng() * Math.PI * 2,
        hp: maxHp,
        maxHp,
        depleted: false,
        inCave: false,
        respawnAt: 0,
      };
      this.nodes.set(node.id, node);
      newNodes.push(node);
    }

    // Fiber bushes
    if (rng() < 0.82) {
      const x = x0 + 3 + rng() * (CHUNK_SIZE - 6);
      const z = z0 + 3 + rng() * (CHUNK_SIZE - 6);
      if (!isBlockedSurface(x, z) && isDryLandPoint(x, z, WATER_LEVEL + 0.3)) {
        const node: InternalNode = {
          id: `c_${cx}_${cz}_f0`,
          kind: 'fiber_bush',
          pos: { x, y: getSurfaceHeight(x, z, this.seed), z },
          scale: 0.85 + rng() * 0.35,
          rotY: rng() * Math.PI * 2,
          hp: 45,
          maxHp: 45,
          depleted: false,
          inCave: false,
          respawnAt: 0,
        };
        this.nodes.set(node.id, node);
        newNodes.push(node);
      }
    }

    // Wild animals (~45% chance per dry wilderness chunk)
    if (rng() < 0.45) {
      const count = rng() < 0.35 ? 2 : 1;
      for (let i = 0; i < count; i++) {
        const ax = x0 + 5 + rng() * (CHUNK_SIZE - 10);
        const az = z0 + 5 + rng() * (CHUNK_SIZE - 10);
        if (isBlockedSurface(ax, az) || !isDryLandPoint(ax, az, WATER_LEVEL + 0.25)) {
          continue;
        }
        const biome = getBiomeAt(ax, az, this.seed);
        const roll = rng();
        const kind: AnimalKind =
          biome === 'pine_forest' || biome === 'autumn_grove'
            ? roll < 0.5
              ? 'deer'
              : roll < 0.82
                ? 'boar'
                : 'chicken'
            : biome === 'highland_scrub'
              ? roll < 0.55
                ? 'boar'
                : 'chicken'
              : roll < 0.45
                ? 'chicken'
                : roll < 0.82
                  ? 'deer'
                  : 'boar';
        this.spawnAnimalEntity(kind, ax, az, { yaw: rng() * Math.PI * 2 });
      }
    }

    return newNodes;
  }

  private ensureChunksAround(x: number, z: number): void {
    const { cx: pcx, cz: pcz } = worldToChunk(x, z);
    const createdNodes: ResourceNodeState[] = [];

    for (let dcx = -4; dcx <= 4; dcx++) {
      for (let dcz = -4; dcz <= 4; dcz++) {
        const cx = pcx + dcx;
        const cz = pcz + dcz;
        const key = getChunkKey(cx, cz);
        if (this.generatedChunks.has(key)) continue;
        this.generatedChunks.add(key);
        const generated = this.generateChunkContent(cx, cz);
        if (generated.length > 0) {
          createdNodes.push(...generated);
        }
      }
    }

    // Populate any newly approached procedural caves
    const nearbyCaves = getNearbyCaves(x, z, this.seed, 190);
    for (const cave of nearbyCaves) {
      if (!this.populatedCaves.has(cave.id)) {
        const caveNodes = this.populateCave(cave);
        if (caveNodes.length > 0) {
          createdNodes.push(...caveNodes);
        }
      }
    }

    if (createdNodes.length > 0) {
      for (const p of this.players.values()) {
        const forPlayer: ResourceNodeState[] = [];
        for (const n of createdNodes) {
          if (p.sentNodeIds.has(n.id)) continue;
          if (Math.hypot(n.pos.x - p.state.pos.x, n.pos.z - p.state.pos.z) <= NODE_STREAM_RADIUS) {
            p.sentNodeIds.add(n.id);
            forPlayer.push(n);
          }
        }
        if (forPlayer.length > 0) {
          this.sendTo(p.ws, { type: 'nodes:batch', nodes: forPlayer });
        }
      }
    }
  }

  private streamNearbyNodesToPlayer(player: ConnectedPlayer): void {
    const batch: ResourceNodeState[] = [];
    for (const n of this.nodes.values()) {
      if (player.sentNodeIds.has(n.id)) continue;
      if (Math.hypot(n.pos.x - player.state.pos.x, n.pos.z - player.state.pos.z) <= NODE_STREAM_RADIUS) {
        player.sentNodeIds.add(n.id);
        batch.push(n);
      }
    }
    if (batch.length > 0) {
      // Chunk large batches safely
      for (let i = 0; i < batch.length; i += 140) {
        this.sendTo(player.ws, { type: 'nodes:batch', nodes: batch.slice(i, i + 140) });
      }
    }
  }

  public addPlayer(
    ws: WebSocket,
    rawName: string,
    options?: { clientId?: string; remoteIp?: string }
  ): string | null {
    if (this.isFull()) return null;

    const id = makeId('p');
    const cleanName = (rawName || 'Survivor').trim().slice(0, 18) || 'Survivor';
    const slotIdx = this.players.size % PLAYER_COLORS.length;
    const spawnAngle = (this.players.size * Math.PI) / 2 + 0.4;
    const nameKey = cleanName.toLowerCase();
    const soloSave = this.mode === 'solo' ? this.savedSoloPlayer : null;
    const saved = !soloSave ? this.savedPlayers.get(nameKey) : undefined;

    const sx = soloSave
      ? soloSave.pos.x
      : saved
        ? saved.pos.x
        : this.worldSpawnPos.x + Math.cos(spawnAngle) * 3.5;
    const sz = soloSave
      ? soloSave.pos.z
      : saved
        ? saved.pos.z
        : this.worldSpawnPos.z + Math.sin(spawnAngle) * 2.5;
    const sy = soloSave
      ? soloSave.pos.y
      : saved
        ? saved.pos.y
        : getSurfaceHeight(sx, sz, this.seed);

    const inventory: PlayerInventory = soloSave
      ? {
          resources: normalizeResources(soloSave.inventory.resources),
          items: { ...soloSave.inventory.items },
          hotbar: soloSave.inventory.hotbar ? [...soloSave.inventory.hotbar] : undefined,
        }
      : saved
        ? {
            resources: normalizeResources(saved.inventory.resources),
            items: { ...saved.inventory.items },
            hotbar: saved.inventory.hotbar ? [...saved.inventory.hotbar] : undefined,
          }
        : {
            resources: normalizeResources(),
            items: {},
          };

    const rawHunger = soloSave
      ? (soloSave.hunger ?? soloSave.stamina ?? 100)
      : saved
        ? saved.hunger
        : 100;

    const savedBedId = soloSave
      ? this.savedSoloRespawnBedId
      : saved
        ? (saved.respawnBedId ?? null)
        : null;
    const validBedId = savedBedId && this.structures.has(savedBedId) ? savedBedId : null;
    const rawRespawnPos = soloSave ? this.savedSoloRespawnPos : saved?.respawnPos ?? null;
    const savedRespawnPos = validBedId && rawRespawnPos ? { ...rawRespawnPos } : null;

    const state: PlayerState = {
      id,
      name: cleanName,
      color: PLAYER_COLORS[slotIdx],
      pos: { x: sx, y: sy, z: sz },
      yaw: soloSave ? soloSave.yaw : Math.PI,
      pitch: soloSave ? soloSave.pitch : 0,
      hp: soloSave ? Math.max(1, soloSave.hp) : 100,
      maxHp: 100,
      hunger: Math.max(0, Math.min(100, rawHunger)),
      oxygen: 10,
      alive: true,
      respawnTimer: 0,
      respawnBedId: validBedId,
      sleeping: false,
      sleepProgress: 0,
      equippedItem: soloSave ? soloSave.equippedItem : 'hands',
      equippedShield: soloSave ? (soloSave.equippedShield ?? null) : saved ? saved.equippedShield : null,
      equippedArmor: soloSave ? (soloSave.equippedArmor ?? null) : saved ? saved.equippedArmor : null,
      isBlocking: false,
      flashlightOn: soloSave ? soloSave.flashlightOn : false,
      swingSeq: 0,
      isMoving: false,
      isSprinting: false,
      kills: soloSave ? soloSave.kills : saved ? saved.kills : 0,
    };

    const spawnChunk = worldToChunk(sx, sz);
    const sentNodeIds = new Set<string>();
    this.ensureChunksAround(sx, sz);

    const initialNodes: ResourceNodeState[] = [];
    for (const n of this.nodes.values()) {
      if (n.inCave || Math.hypot(n.pos.x - sx, n.pos.z - sz) <= NODE_STREAM_RADIUS) {
        sentNodeIds.add(n.id);
        initialNodes.push(n);
      }
    }

    const player: ConnectedPlayer = {
      id,
      ws,
      state,
      inventory,
      lastAttackAt: 0,
      lastFishCatchAt: 0,
      lastDrownFxAt: 0,
      inCave: soloSave ? soloSave.inCave : saved ? saved.inCave : false,
      respawnPos: savedRespawnPos,
      clientId: options?.clientId,
      remoteIp: options?.remoteIp,
      sentNodeIds,
      lastChunkKey: getChunkKey(spawnChunk.cx, spawnChunk.cz),
    };

    this.players.set(id, player);
    if (!this.hostId || !this.players.has(this.hostId)) {
      this.hostId = id;
    }

    this.sendTo(ws, {
      type: 'room:joined',
      playerId: id,
      snapshot: {
        roomCode: this.code,
        worldId: this.worldId,
        roomName: this.roomName,
        mode: this.mode,
        hostId: this.hostId,
        hasPassword: this.hasPassword,
        bannedNames: this.getBannedNames(),
        seed: this.seed,
        dayCount: this.dayCount,
        worldTime: this.worldTime,
        isNight: isNightTime(this.worldTime),
        weather: this.weather,
        unlockedStage: this.unlockedStage,
        players: Array.from(this.players.values()).map((p) => p.state),
        zombies: Array.from(this.zombies.values()),
        animals: Array.from(this.animals.values()).map(toPublicAnimal),
        villagers: Array.from(this.villagers.values()).map(toPublicVillager),
        boats: Array.from(this.boats.values()).map(toPublicBoat),
        gravestones: Array.from(this.gravestones.values()).map(toPublicGravestone),
        structures: Array.from(this.structures.values()),
        nodes: initialNodes,
        chatHistory: this.chatHistory,
      },
      inventory,
    });

    if (this.mode !== 'solo') {
      const joinMsg: ChatMessage = {
        id: makeId('chat'),
        senderId: 'system',
        senderName: 'System',
        senderColor: '#94a3b8',
        text: `${cleanName} joined the squad (${this.players.size}/${this.maxPlayers})`,
        timestamp: Date.now(),
        system: true,
      };
      this.pushChat(joinMsg);
      this.broadcast({
        type: 'toast:notice',
        text: joinMsg.text,
        tone: 'info',
      });
    }

    return id;
  }

  public removePlayer(playerId: string, options?: { silent?: boolean }): void {
    const p = this.players.get(playerId);
    if (!p) return;
    if (p.state.boatId) {
      this.detachEntityFromBoats(playerId);
      p.state.boatId = null;
    }
    this.savedPlayers.set(p.state.name.toLowerCase(), {
      inventory: {
        resources: normalizeResources(p.inventory.resources),
        items: { ...p.inventory.items },
        hotbar: p.inventory.hotbar ? [...p.inventory.hotbar] : undefined,
      },
      pos: { ...p.state.pos },
      inCave: p.inCave,
      kills: p.state.kills,
      hunger: p.state.hunger,
      equippedShield: p.state.equippedShield,
      equippedArmor: p.state.equippedArmor,
      respawnBedId: p.state.respawnBedId,
      respawnPos: p.respawnPos ? { ...p.respawnPos } : null,
    });
    this.players.delete(playerId);

    if (this.hostId === playerId) {
      const nextHost = this.players.values().next().value as ConnectedPlayer | undefined;
      this.hostId = nextHost?.id ?? null;
      if (this.hostId && nextHost) {
        this.broadcast({
          type: 'room:host_updated',
          hostId: this.hostId,
          hasPassword: this.hasPassword,
          bannedNames: this.getBannedNames(),
        });
        this.broadcast({
          type: 'toast:notice',
          text: `${nextHost.state.name} is now the room host.`,
          tone: 'info',
        });
      }
    }

    if (this.mode !== 'solo' && !options?.silent) {
      const leaveMsg: ChatMessage = {
        id: makeId('chat'),
        senderId: 'system',
        senderName: 'System',
        senderColor: '#94a3b8',
        text: `${p.state.name} left the session`,
        timestamp: Date.now(),
        system: true,
      };
      this.pushChat(leaveMsg);
      this.broadcast({
        type: 'toast:notice',
        text: leaveMsg.text,
        tone: 'info',
      });
    }
  }

  public disconnectPlayer(playerId: string): void {
    const p = this.players.get(playerId);
    if (!p) return;
    if (this.disconnectedPlayers.size > 0) {
      for (const [k, rec] of this.disconnectedPlayers.entries()) {
        if (rec.player.clientId && rec.player.clientId === p.clientId) {
          this.disconnectedPlayers.delete(k);
        }
      }
    }
    p.state.isMoving = false;
    p.state.isSprinting = false;
    p.state.isBlocking = false;
    this.players.delete(playerId);
    this.disconnectedPlayers.set(p.clientId || p.id, {
      player: p,
      expiresAt: Date.now() + 120_000,
    });
  }

  public reconnectPlayer(
    ws: WebSocket,
    clientId: string,
    rawName: string,
    options?: { remoteIp?: string }
  ): string | null {
    const cleanKey = (clientId || '').trim();
    const cleanName = (rawName || '').trim().toLowerCase();
    let matchedKey: string | null = null;
    let rec: { player: ConnectedPlayer; expiresAt: number } | undefined;

    if (cleanKey && this.disconnectedPlayers.has(cleanKey)) {
      matchedKey = cleanKey;
      rec = this.disconnectedPlayers.get(cleanKey);
    } else {
      for (const [k, entry] of this.disconnectedPlayers.entries()) {
        if (
          (cleanKey && entry.player.clientId === cleanKey) ||
          (cleanName && entry.player.state.name.toLowerCase() === cleanName)
        ) {
          matchedKey = k;
          rec = entry;
          break;
        }
      }
    }
    if (!rec || !matchedKey) return null;

    this.disconnectedPlayers.delete(matchedKey);
    const p = rec.player;
    p.ws = ws;
    if (options?.remoteIp) p.remoteIp = options.remoteIp;
    p.sentNodeIds.clear();
    const initialNodes: ResourceNodeState[] = [];
    for (const n of this.nodes.values()) {
      if (n.inCave || Math.hypot(n.pos.x - p.state.pos.x, n.pos.z - p.state.pos.z) <= NODE_STREAM_RADIUS) {
        p.sentNodeIds.add(n.id);
        initialNodes.push(n);
      }
    }
    this.players.set(p.id, p);
    if (!this.hostId || !this.players.has(this.hostId)) {
      this.hostId = p.id;
    }

    this.sendTo(ws, {
      type: 'room:joined',
      playerId: p.id,
      reconnected: true,
      snapshot: {
        roomCode: this.code,
        worldId: this.worldId,
        roomName: this.roomName,
        mode: this.mode,
        hostId: this.hostId,
        hasPassword: this.hasPassword,
        bannedNames: this.getBannedNames(),
        seed: this.seed,
        dayCount: this.dayCount,
        worldTime: this.worldTime,
        isNight: isNightTime(this.worldTime),
        weather: this.weather,
        unlockedStage: this.unlockedStage,
        players: Array.from(this.players.values()).map((pl) => pl.state),
        zombies: Array.from(this.zombies.values()),
        animals: Array.from(this.animals.values()).map(toPublicAnimal),
        villagers: Array.from(this.villagers.values()).map(toPublicVillager),
        boats: Array.from(this.boats.values()).map(toPublicBoat),
        gravestones: Array.from(this.gravestones.values()).map(toPublicGravestone),
        structures: Array.from(this.structures.values()),
        nodes: initialNodes,
        chatHistory: this.chatHistory,
      },
      inventory: p.inventory,
    });
    return p.id;
  }

  public pruneExpiredDisconnects(now = Date.now()): void {
    for (const [k, rec] of Array.from(this.disconnectedPlayers.entries())) {
      if (now >= rec.expiresAt) {
        const p = rec.player;
        if (p.state.boatId) {
          this.detachEntityFromBoats(p.id);
          p.state.boatId = null;
        }
        this.savedPlayers.set(p.state.name.toLowerCase(), {
          inventory: {
            resources: normalizeResources(p.inventory.resources),
            items: { ...p.inventory.items },
            hotbar: p.inventory.hotbar ? [...p.inventory.hotbar] : undefined,
          },
          pos: { ...p.state.pos },
          inCave: p.inCave,
          kills: p.state.kills,
          hunger: p.state.hunger,
          equippedShield: p.state.equippedShield,
          equippedArmor: p.state.equippedArmor,
          respawnBedId: p.state.respawnBedId,
          respawnPos: p.respawnPos ? { ...p.respawnPos } : null,
        });
        this.disconnectedPlayers.delete(k);
        if (this.hostId === p.id) {
          const nextHost = this.players.values().next().value as ConnectedPlayer | undefined;
          this.hostId = nextHost?.id ?? null;
          if (this.hostId && nextHost) {
            this.broadcast({
              type: 'room:host_updated',
              hostId: this.hostId,
              hasPassword: this.hasPassword,
              bannedNames: this.getBannedNames(),
            });
          }
        }
      }
    }
  }

  private pushChat(message: ChatMessage): void {
    this.chatHistory.push(message);
    if (this.chatHistory.length > 40) {
      this.chatHistory.splice(0, this.chatHistory.length - 40);
    }
    this.broadcast({ type: 'chat:message', message });
  }

  public exportSavedWorld(playerId: string): SavedWorldData | undefined {
    const p = this.players.get(playerId);
    if (!p) return undefined;
    return {
      id: this.worldId,
      name: this.roomName,
      seed: this.seed,
      dayCount: this.dayCount,
      worldTime: this.worldTime,
      weather: this.weather,
      unlockedStage: this.unlockedStage,
      respawnBedId: p.state.respawnBedId ?? null,
      respawnPos: p.respawnPos ? { ...p.respawnPos } : null,
      savedAt: Date.now(),
      player: {
        pos: { ...p.state.pos },
        yaw: p.state.yaw,
        pitch: p.state.pitch,
        hp: p.state.hp,
        hunger: p.state.hunger,
        kills: p.state.kills,
        inCave: p.inCave,
        equippedItem: p.state.equippedItem,
        equippedShield: p.state.equippedShield,
        equippedArmor: p.state.equippedArmor,
        flashlightOn: p.state.flashlightOn,
        inventory: {
          resources: normalizeResources(p.inventory.resources),
          items: { ...p.inventory.items },
          hotbar: p.inventory.hotbar ? [...p.inventory.hotbar] : undefined,
        },
      },
      structures: Array.from(this.structures.values()).map((s) => ({ ...s, pos: { ...s.pos } })),
      gravestones: Array.from(this.gravestones.values()).map((g) => ({
        ...g,
        pos: { ...g.pos },
        resources: normalizeResources(g.resources),
        items: { ...g.items },
        hotbarSnapshot: [...g.hotbarSnapshot],
      })),
      nodes: Array.from(this.nodes.values()).map((n) => ({
        id: n.id,
        kind: n.kind,
        pos: { ...n.pos },
        scale: n.scale,
        rotY: n.rotY,
        hp: n.hp,
        maxHp: n.maxHp,
        depleted: n.depleted,
        inCave: n.inCave,
      })),
      zombies: Array.from(this.zombies.values()).map((z) => ({
        id: z.id,
        variant: z.variant,
        pos: { ...z.pos },
        yaw: z.yaw,
        hp: z.hp,
        maxHp: z.maxHp,
        state: z.state,
        attackSeq: z.attackSeq,
        inCave: z.inCave,
        caveGuardian: z.caveGuardian,
        villageGuard: z.villageGuard,
      })),
      animals: Array.from(this.animals.values()).map((a) => ({
        ...toPublicAnimal(a),
        growthTimer: a.growthTimer,
      })),
      villagers: Array.from(this.villagers.values()).map((v) => ({
        ...toPublicVillager(v),
        boatId: null,
        homePos: { ...v.homePos },
        villageName: v.villageName,
      })),
      boats: Array.from(this.boats.values()).map((b) => ({
        ...toPublicBoat(b),
        driverId: null,
        passengerIds: [],
      })),
      generatedChunks: Array.from(this.generatedChunks),
    };
  }

  public handleMessage(playerId: string, msg: ClientMessage): void {
    const player = this.players.get(playerId);
    if (!player) return;

    if (msg.type === 'world:set_paused') {
      if (this.mode === 'solo') {
        this.paused = Boolean(msg.paused);
      } else {
        this.paused = false;
      }
      this.sendTo(player.ws, { type: 'world:pause_state', paused: this.paused });
      return;
    }

    if (msg.type === 'world:request_save') {
      if (this.mode === 'solo') {
        const savedWorld = this.exportSavedWorld(playerId);
        if (savedWorld) {
          this.sendTo(player.ws, { type: 'world:save_data', savedWorld });
        }
      }
      return;
    }

    if (msg.type === 'chat:send') {
      const clean = (msg.text || '').replace(/\s+/g, ' ').trim().slice(0, 160);
      if (!clean) return;
      this.pushChat({
        id: makeId('chat'),
        senderId: player.id,
        senderName: player.state.name,
        senderColor: player.state.color,
        text: clean,
        timestamp: Date.now(),
      });
      return;
    }

    if (msg.type === 'voice:status') {
      player.state.voiceSpeaking = Boolean(msg.speaking);
      this.broadcast({
        type: 'voice:peer_status',
        playerId: player.id,
        speaking: Boolean(msg.speaking),
      });
      return;
    }

    if (msg.type === 'voice:signal') {
      const target = this.players.get(msg.targetId);
      if (target) {
        this.sendTo(target.ws, {
          type: 'voice:signal',
          fromId: player.id,
          fromName: player.state.name,
          signal: msg.signal,
        });
      }
      return;
    }

    if (msg.type === 'host:kick_player') {
      if (this.mode === 'solo' || player.id !== this.hostId || msg.targetId === player.id) return;
      const target = this.players.get(msg.targetId);
      if (!target) return;
      this.sendTo(target.ws, {
        type: 'room:kicked',
        reason: 'You were kicked from the server by the host.',
        banned: false,
      });
      this.removePlayer(target.id, { silent: true });
      setTimeout(() => {
        try {
          if (target.ws.readyState === 1) target.ws.close(4001, 'Kicked');
        } catch {
          // ignore close errors
        }
      }, 40);
      const kickText = `${target.state.name} was kicked from the server by the host.`;
      this.pushChat({
        id: makeId('chat'),
        senderId: 'system',
        senderName: 'System',
        senderColor: '#f59e0b',
        text: kickText,
        timestamp: Date.now(),
        system: true,
      });
      this.broadcast({ type: 'toast:notice', text: kickText, tone: 'warn' });
      return;
    }

    if (msg.type === 'host:ban_player') {
      if (this.mode === 'solo' || player.id !== this.hostId || msg.targetId === player.id) return;
      const target = this.players.get(msg.targetId);
      if (!target) return;
      const nameKey = target.state.name.toLowerCase();
      this.banRecords.set(nameKey, {
        displayName: target.state.name,
        clientId: target.clientId,
        ip: target.remoteIp,
      });
      this.sendTo(target.ws, {
        type: 'room:kicked',
        reason: 'You were banned from this server by the host.',
        banned: true,
      });
      this.removePlayer(target.id, { silent: true });
      setTimeout(() => {
        try {
          if (target.ws.readyState === 1) target.ws.close(4003, 'Banned');
        } catch {
          // ignore close errors
        }
      }, 40);
      this.broadcast({
        type: 'room:host_updated',
        hostId: this.hostId!,
        hasPassword: this.hasPassword,
        bannedNames: this.getBannedNames(),
      });
      const banText = `${target.state.name} was banned from the server by the host.`;
      this.pushChat({
        id: makeId('chat'),
        senderId: 'system',
        senderName: 'System',
        senderColor: '#ef4444',
        text: banText,
        timestamp: Date.now(),
        system: true,
      });
      this.broadcast({ type: 'toast:notice', text: banText, tone: 'warn' });
      return;
    }

    if (msg.type === 'host:unban_player') {
      if (this.mode === 'solo' || player.id !== this.hostId) return;
      const key = (msg.nameKey || '').trim().toLowerCase();
      if (!key || !this.banRecords.has(key)) return;
      const rec = this.banRecords.get(key);
      this.banRecords.delete(key);
      this.broadcast({
        type: 'room:host_updated',
        hostId: this.hostId!,
        hasPassword: this.hasPassword,
        bannedNames: this.getBannedNames(),
      });
      this.sendTo(player.ws, {
        type: 'toast:notice',
        text: `Unbanned ${rec?.displayName ?? msg.nameKey}.`,
        tone: 'success',
      });
      return;
    }

    if (msg.type === 'host:set_password') {
      if (this.mode === 'solo' || player.id !== this.hostId) return;
      this.password = (msg.password || '').trim().slice(0, 24);
      this.broadcast({
        type: 'room:host_updated',
        hostId: this.hostId!,
        hasPassword: this.hasPassword,
        bannedNames: this.getBannedNames(),
      });
      this.sendTo(player.ws, {
        type: 'toast:notice',
        text: this.password
          ? 'Room password updated — new joiners must enter it.'
          : 'Room password cleared — room is now open to all players.',
        tone: 'info',
      });
      return;
    }

    if (this.mode === 'solo' && this.paused) {
      return;
    }

    switch (msg.type) {
      case 'player:input': {
        if (!player.state.alive) return;
        const clamped = clampToWorldBounds(msg.pos.x, msg.pos.z, player.inCave, this.seed);
        player.inCave = clamped.inCave;
        const groundY = getWalkableHeight(clamped.x, clamped.z, this.seed, clamped.inCave);
        // Allow jumping / standing on foundations up to +5m above ground
        const clampedY = Math.max(groundY, Math.min(groundY + 7.5, msg.pos.y));
        player.state.pos = { x: clamped.x, y: clampedY, z: clamped.z };
        player.state.yaw = msg.yaw;
        player.state.pitch = msg.pitch;
        if (
          msg.equippedItem === 'hands' ||
          (player.inventory.items[msg.equippedItem] && player.inventory.items[msg.equippedItem]! > 0)
        ) {
          player.state.equippedItem = msg.equippedItem;
        }
        player.state.isBlocking = Boolean(msg.isBlocking && player.state.equippedShield);
        player.state.flashlightOn = false;
        player.state.isMoving = msg.isMoving;
        player.state.isSprinting = Boolean(msg.isSprinting && player.state.hunger > 2);

        if (player.state.sleeping && msg.isMoving) {
          player.state.sleeping = false;
          player.state.sleepProgress = 0;
        }

        if (!player.inCave) {
          const { cx, cz } = worldToChunk(clamped.x, clamped.z);
          const nextChunkKey = getChunkKey(cx, cz);
          if (nextChunkKey !== player.lastChunkKey) {
            player.lastChunkKey = nextChunkKey;
            this.ensureChunksAround(clamped.x, clamped.z);
            this.streamNearbyNodesToPlayer(player);
          }
        }
        break;
      }

      case 'player:sync_hotbar': {
        if (Array.isArray(msg.hotbar)) {
          player.inventory.hotbar = msg.hotbar.slice(0, 9);
        }
        break;
      }

      case 'bed:sleep_start': {
        this.handleBedSleepStart(player, msg.bedId);
        break;
      }

      case 'bed:sleep_stop': {
        player.state.sleeping = false;
        player.state.sleepProgress = 0;
        break;
      }

      case 'player:attack': {
        this.handleAttack(player, msg.origin, msg.dir, msg.itemId);
        break;
      }

      case 'build:place': {
        this.handleBuildPlace(player, msg.structureType, msg.pos, msg.rotY);
        break;
      }

      case 'build:interact': {
        this.handleBuildInteract(player, msg.structureId, msg.action);
        break;
      }

      case 'boss:summon': {
        this.handleBossSummon(player, msg.totemId, msg.pos, msg.rotY);
        break;
      }

      case 'craft:item': {
        this.handleCraftItem(player, msg.itemId);
        break;
      }

      case 'cook:item': {
        this.handleCookItem(player, msg.itemId, msg.structureId);
        break;
      }

      case 'player:equip_gear': {
        this.handleEquipGear(player, msg.itemId);
        break;
      }

      case 'player:eat_food': {
        this.handleEatFood(player, msg.itemId);
        break;
      }

      case 'animal:feed': {
        this.handleFeedAnimal(player, msg.animalId);
        break;
      }

      case 'villager:interact': {
        this.handleVillagerInteract(player, msg.villagerId);
        break;
      }

      case 'boat:deploy': {
        this.handleBoatDeploy(player, msg.pos, msg.yaw);
        break;
      }

      case 'boat:board': {
        this.handleBoatBoard(player, msg.boatId);
        break;
      }

      case 'boat:disembark': {
        this.handleBoatDisembark(player, msg.pos);
        break;
      }

      case 'boat:control': {
        this.handleBoatControl(player, msg.boatId, msg.pos, msg.yaw, msg.speed);
        break;
      }

      case 'fish:catch': {
        this.handleCatchFish(player, msg.pos);
        break;
      }

      case 'player:use_medkit': {
        if (!player.state.alive) return;
        const count = player.inventory.items.medkit ?? 0;
        if (count > 0 && player.state.hp < player.state.maxHp) {
          player.inventory.items.medkit = count - 1;
          player.state.hp = Math.min(player.state.maxHp, player.state.hp + 55);
          this.sendTo(player.ws, { type: 'inventory:sync', inventory: player.inventory });
          this.sendTo(player.ws, {
            type: 'toast:notice',
            text: 'Applied Field Medkit (+55 HP)',
            tone: 'success',
          });
        }
        break;
      }

      case 'player:respawn': {
        if (!player.state.alive && player.state.respawnTimer <= 0) {
          this.respawnPlayer(player);
        }
        break;
      }

      case 'world:skip_to_dusk': {
        if (!isNightTime(this.worldTime)) {
          this.worldTime = DAY_FRACTION - 0.015;
          this.broadcast({
            type: 'toast:notice',
            text: `${player.state.name} advanced time to dusk — prepare defenses!`,
            tone: 'warn',
          });
        }
        break;
      }
    }
  }

  private handleAttack(
    player: ConnectedPlayer,
    origin: Vec3,
    dir: Vec3,
    itemId: ItemId
  ): void {
    if (!player.state.alive) return;
    const def = ITEM_DEFINITIONS[itemId];
    if (!def) return;
    if (itemId !== 'hands' && (player.inventory.items[itemId] ?? 0) <= 0) return;

    const now = Date.now();
    if (now - player.lastAttackAt < def.cooldown * 900) return;
    player.lastAttackAt = now;
    player.state.swingSeq += 1;

    // Normalize ray direction
    const len = Math.hypot(dir.x, dir.y, dir.z) || 1;
    const dx = dir.x / len;
    const dy = dir.y / len;
    const dz = dir.z / len;

    // Check ammo if ranged
    if (def.ammoId) {
      const ammoCount = player.inventory.items[def.ammoId] ?? 0;
      if (ammoCount <= 0) {
        this.sendTo(player.ws, {
          type: 'toast:notice',
          text: `Out of ${ITEM_DEFINITIONS[def.ammoId].name}! Craft more in [C].`,
          tone: 'warn',
        });
        return;
      }
      player.inventory.items[def.ammoId] = ammoCount - 1;
      this.sendTo(player.ws, { type: 'inventory:sync', inventory: player.inventory });
    }

    // 1. Check Zombie & Animal Ray Intersection (closest hit wins)
    let bestZombie: InternalZombie | null = null;
    let bestAnimal: InternalAnimal | null = null;
    let bestDist = def.range;

    for (const z of this.zombies.values()) {
      const zCenterY = z.pos.y + (z.bossTier ? 1.65 : z.variant === 'golem' ? 1.4 : 1.05);
      const vx = z.pos.x - origin.x;
      const vy = zCenterY - origin.y;
      const vz = z.pos.z - origin.z;
      const proj = vx * dx + vy * dy + vz * dz;
      if (proj < 0 || proj > bestDist) continue;

      const closestX = origin.x + dx * proj;
      const closestY = origin.y + dy * proj;
      const closestZ = origin.z + dz * proj;
      const perpDist = Math.hypot(
        z.pos.x - closestX,
        (zCenterY - closestY) * (z.bossTier ? 0.55 : 0.72),
        z.pos.z - closestZ
      );
      const hitRadius = z.bossTier
        ? 1.65
        : z.variant === 'brute' || z.variant === 'golem'
          ? 1.2
          : 0.85;
      if (perpDist <= hitRadius) {
        bestDist = proj;
        bestZombie = z;
      }
    }

    for (const a of this.animals.values()) {
      const aScale = a.isBaby ? 0.6 : 1.0;
      const aCenterY = a.pos.y + (a.kind === 'chicken' ? 0.42 : 0.82) * aScale;
      const vx = a.pos.x - origin.x;
      const vy = aCenterY - origin.y;
      const vz = a.pos.z - origin.z;
      const proj = vx * dx + vy * dy + vz * dz;
      if (proj < 0 || proj > bestDist) continue;

      const closestX = origin.x + dx * proj;
      const closestY = origin.y + dy * proj;
      const closestZ = origin.z + dz * proj;
      const perpDist = Math.hypot(
        a.pos.x - closestX,
        (aCenterY - closestY) * 0.85,
        a.pos.z - closestZ
      );
      const hitRadius = (a.kind === 'chicken' ? 0.65 : 0.95) * aScale;
      if (perpDist <= hitRadius) {
        bestDist = proj;
        bestAnimal = a;
        bestZombie = null;
      }
    }

    if (def.category === 'ranged') {
      const endPos: Vec3 = {
        x: origin.x + dx * (bestZombie || bestAnimal ? bestDist : def.range),
        y: origin.y + dy * (bestZombie || bestAnimal ? bestDist : def.range),
        z: origin.z + dz * (bestZombie || bestAnimal ? bestDist : def.range),
      };
      this.pendingEvents.push({
        id: makeId('ev'),
        kind: 'projectile',
        origin: { x: origin.x, y: origin.y - 0.15, z: origin.z },
        target: endPos,
        color: itemId === 'rifle' ? '#38bdf8' : '#f59e0b',
        playerId: player.id,
      });
    } else {
      this.pendingEvents.push({
        id: makeId('ev'),
        kind: 'melee',
        origin,
        target: {
          x: origin.x + dx * 2.1,
          y: origin.y + dy * 2.1,
          z: origin.z + dz * 2.1,
        },
        color: '#e2e8f0',
        playerId: player.id,
      });
    }

    if (bestAnimal) {
      bestAnimal.hp -= def.damage;
      const kb = 0.7;
      const nextAPos = clampToWorldBounds(
        bestAnimal.pos.x + dx * kb,
        bestAnimal.pos.z + dz * kb,
        false,
        this.seed
      );
      bestAnimal.pos.x = nextAPos.x;
      bestAnimal.pos.z = nextAPos.z;
      const kbGroundY = getSurfaceHeight(nextAPos.x, nextAPos.z, this.seed);
      const kbFloatOff = bestAnimal.kind === 'chicken' ? 0.18 : 0.42;
      bestAnimal.pos.y = Math.max(kbGroundY, WATER_LEVEL - kbFloatOff);
      bestAnimal.inLove = false;
      bestAnimal.loveTimer = 0;

      if (bestAnimal.kind === 'boar' && !bestAnimal.isBaby) {
        bestAnimal.state = 'chase';
        bestAnimal.aggroPlayerId = player.id;
        bestAnimal.aggroTimer = 14;
      } else {
        bestAnimal.state = 'flee';
        bestAnimal.aggroPlayerId = player.id;
        bestAnimal.aggroTimer = 8;
      }

      this.pendingEvents.push({
        id: makeId('ev'),
        kind: 'animal_hit',
        origin: bestAnimal.pos,
        target: { x: bestAnimal.pos.x, y: bestAnimal.pos.y + 0.75, z: bestAnimal.pos.z },
        color: '#ef4444',
        playerId: player.id,
      });

      if (bestAnimal.hp <= 0) {
        this.animals.delete(bestAnimal.id);
        const mult = bestAnimal.isBaby ? 1 : bestAnimal.kind === 'boar' ? 3 : bestAnimal.kind === 'deer' ? 2 : 1;
        player.inventory.items.raw_meat = (player.inventory.items.raw_meat ?? 0) + mult;
        const gains = [`${mult} Raw Meat`];
        if (!bestAnimal.isBaby && (bestAnimal.kind === 'deer' || bestAnimal.kind === 'boar')) {
          const hides = bestAnimal.kind === 'boar' ? 2 : 2;
          player.inventory.resources.hide = (player.inventory.resources.hide ?? 0) + hides;
          gains.push(`${hides} Animal Hide`);
        } else if (bestAnimal.kind === 'chicken') {
          player.inventory.resources.fiber = (player.inventory.resources.fiber ?? 0) + 1;
          gains.push('1 Fiber');
        }
        this.sendTo(player.ws, { type: 'inventory:sync', inventory: player.inventory });
        this.sendTo(player.ws, {
          type: 'toast:notice',
          text: `+ ${gains.join(', ')}`,
          tone: 'info',
        });
      }
      return;
    }

    if (bestZombie) {
      bestZombie.hp -= def.damage;
      bestZombie.engagedPlayers.set(player.id, { lostUntil: 0 });
      bestZombie.aggroPlayerId = player.id;
      // Knockback
      const kb = bestZombie.bossTier
        ? 0.2
        : bestZombie.variant === 'golem'
          ? 0.25
          : itemId === 'battleaxe'
            ? 1.5
            : def.category === 'ranged'
              ? 0.5
              : 0.8;
      const nextZPos = clampToWorldBounds(
        bestZombie.pos.x + dx * kb,
        bestZombie.pos.z + dz * kb,
        bestZombie.inCave,
        this.seed
      );
      bestZombie.pos.x = nextZPos.x;
      bestZombie.pos.z = nextZPos.z;
      bestZombie.pos.y = getWalkableHeight(nextZPos.x, nextZPos.z, this.seed, nextZPos.inCave);

      this.pendingEvents.push({
        id: makeId('ev'),
        kind: 'zombie_hit',
        origin: bestZombie.pos,
        target: { x: bestZombie.pos.x, y: bestZombie.pos.y + (bestZombie.bossTier ? 1.8 : 1.2), z: bestZombie.pos.z },
        color: bestZombie.bossTier ? '#38bdf8' : bestZombie.variant === 'spitter' ? '#22c55e' : '#ef4444',
        playerId: player.id,
      });

      if (bestZombie.hp <= 0) {
        this.zombies.delete(bestZombie.id);
        this.nightSpawnedZombieIds.delete(bestZombie.id);
        player.state.kills += 1;

        if (bestZombie.bossTier) {
          const bossDef = BOSS_DEFINITIONS[bestZombie.bossTier];
          player.inventory.items.upgrade_stone = (player.inventory.items.upgrade_stone ?? 0) + 1;
          if (bossDef?.heartId) {
            player.inventory.items[bossDef.heartId] = (player.inventory.items[bossDef.heartId] ?? 0) + 1;
          }
          this.unlockedStage = Math.max(this.unlockedStage, bestZombie.bossTier + 1);
          if (bestZombie.bossTier === 1) {
            player.inventory.resources.copper += 4;
            player.inventory.resources.coal += 2;
          } else if (bestZombie.bossTier === 2) {
            player.inventory.resources.iron += 5;
            player.inventory.resources.copper += 4;
          } else {
            player.inventory.resources.crystal += 5;
            player.inventory.resources.iron += 6;
          }
          this.pendingEvents.push({
            id: makeId('ev'),
            kind: 'explosion',
            origin: bestZombie.pos,
            target: { x: bestZombie.pos.x, y: bestZombie.pos.y + 1.4, z: bestZombie.pos.z },
            color: '#f59e0b',
            playerId: player.id,
          });
          const heartName = bossDef?.heartId ? ITEM_DEFINITIONS[bossDef.heartId]?.name : 'Boss Heart';
          const winText = `${player.state.name} defeated ${bestZombie.bossName ?? 'Ancient Guardian'} and claimed ${heartName} & 1 Upgrade Stone!`;
          this.broadcast({ type: 'toast:notice', text: winText, tone: 'success' });
          this.pushChat({
            id: makeId('chat'),
            senderId: 'system',
            senderName: 'System',
            senderColor: '#f59e0b',
            text: winText,
            timestamp: Date.now(),
            system: true,
          });
        } else {
          // Regular zombies & hostile mobs drop themed loot (coal rarer)
          if (Math.random() < 0.28) {
            player.inventory.resources.coal += 1;
          }
          if (bestZombie.variant === 'spitter') {
            player.inventory.resources.fiber += 2;
          } else if (bestZombie.variant === 'stalker') {
            player.inventory.resources.hide = (player.inventory.resources.hide ?? 0) + 1;
          } else if (bestZombie.variant === 'howler') {
            player.inventory.resources.iron += 1;
          } else if (bestZombie.variant === 'golem') {
            player.inventory.resources.iron += 2;
            player.inventory.resources.crystal += 1;
            player.inventory.resources.stone += 2;
          } else if (bestZombie.variant === 'brute') {
            player.inventory.resources.iron += 2;
            player.inventory.resources.crystal += 1;
          }
        }
        this.sendTo(player.ws, { type: 'inventory:sync', inventory: player.inventory });
      }
      return;
    }

    // 1B. Check Player Gravestones (breakable even with bare hands/fists to return items to original slots)
    if (def.category !== 'ranged') {
      let bestGrave: GravestoneState | null = null;
      let graveDist = Math.min(3.8, def.range + 0.9);
      for (const g of this.gravestones.values()) {
        const gCenterY = g.pos.y + 0.65;
        const vx = g.pos.x - origin.x;
        const vy = gCenterY - origin.y;
        const vz = g.pos.z - origin.z;
        const proj = vx * dx + vy * dy + vz * dz;
        if (proj < 0 || proj > graveDist) continue;

        const cx = origin.x + dx * proj;
        const cy = origin.y + dy * proj;
        const cz = origin.z + dz * proj;
        const perp = Math.hypot(g.pos.x - cx, (gCenterY - cy) * 0.7, g.pos.z - cz);
        if (perp <= 1.25) {
          graveDist = proj;
          bestGrave = g;
        }
      }

      if (bestGrave) {
        const gDmg = Math.max(12, def.damage);
        bestGrave.hp = Math.max(0, bestGrave.hp - gDmg);
        this.pendingEvents.push({
          id: makeId('ev'),
          kind: 'harvest',
          origin: bestGrave.pos,
          target: { x: bestGrave.pos.x, y: bestGrave.pos.y + 0.9, z: bestGrave.pos.z },
          color: bestGrave.ownerColor,
          playerId: player.id,
        });
        if (bestGrave.hp <= 0) {
          this.gravestones.delete(bestGrave.id);
          for (const [res, amt] of Object.entries(bestGrave.resources) as Array<[ResourceType, number]>) {
            if (amt > 0) {
              player.inventory.resources[res] = (player.inventory.resources[res] ?? 0) + amt;
            }
          }
          for (const [iid, qty] of Object.entries(bestGrave.items) as Array<[ItemId, number]>) {
            if (qty > 0) {
              player.inventory.items[iid] = (player.inventory.items[iid] ?? 0) + qty;
            }
          }
          if (!player.state.equippedArmor && bestGrave.equippedArmor) {
            player.state.equippedArmor = bestGrave.equippedArmor;
          }
          if (!player.state.equippedShield && bestGrave.equippedShield) {
            player.state.equippedShield = bestGrave.equippedShield;
          }
          if (bestGrave.hotbarSnapshot && bestGrave.hotbarSnapshot.length > 0) {
            const restoredHotbar: HotbarEntry[] = [...bestGrave.hotbarSnapshot];
            player.inventory.hotbar = restoredHotbar;
            this.sendTo(player.ws, {
              type: 'gravestone:restored',
              hotbar: restoredHotbar,
            });
          }
          this.pendingEvents.push({
            id: makeId('ev'),
            kind: 'gravestone_break',
            origin: bestGrave.pos,
            target: { x: bestGrave.pos.x, y: bestGrave.pos.y + 1.2, z: bestGrave.pos.z },
            color: bestGrave.ownerColor,
            playerId: player.id,
          });
          this.sendTo(player.ws, { type: 'inventory:sync', inventory: player.inventory });
          this.sendTo(player.ws, {
            type: 'toast:notice',
            text: `Recovered all items from ${bestGrave.ownerName}'s gravestone!`,
            tone: 'success',
          });
        }
        return;
      }

      // 2. Check Resource Nodes within harvest range
      let bestNode: InternalNode | null = null;
      let nodeDist = Math.min(3.5, def.range + 0.6);

      for (const node of this.nodes.values()) {
        if (node.depleted) continue;
        const nCenterY = node.pos.y + (node.kind.includes('tree') ? 1.4 : 0.7);
        const vx = node.pos.x - origin.x;
        const vy = nCenterY - origin.y;
        const vz = node.pos.z - origin.z;
        const proj = vx * dx + vy * dy + vz * dz;
        if (proj < 0 || proj > nodeDist) continue;

        const cx = origin.x + dx * proj;
        const cy = origin.y + dy * proj;
        const cz = origin.z + dz * proj;
        const perp = Math.hypot(
          node.pos.x - cx,
          (nCenterY - cy) * 0.55,
          node.pos.z - cz
        );
        const radius = node.kind.includes('tree') ? 1.15 : 1.35;
        if (perp <= radius) {
          nodeDist = proj;
          bestNode = node;
        }
      }

      if (bestNode) {
        const req = NODE_REQUIRED_MINING_POWER[bestNode.kind];
        if (def.miningPower < req.power) {
          this.pendingEvents.push({
            id: makeId('ev'),
            kind: 'harvest',
            origin: bestNode.pos,
            target: { x: bestNode.pos.x, y: bestNode.pos.y + 0.9, z: bestNode.pos.z },
            color: '#94a3b8',
            playerId: player.id,
          });
          const label = bestNode.kind.replace('_', ' ').replace(/\b\w/g, (c) => c.toUpperCase());
          this.sendTo(player.ws, {
            type: 'toast:notice',
            text: `Need ${req.toolHint} to mine ${label}!`,
            tone: 'warn',
          });
          return;
        }

        let dmg = def.harvestStone;
        if (
          bestNode.kind.includes('tree') ||
          bestNode.kind === 'fiber_bush' ||
          bestNode.kind === 'supply_crate'
        ) {
          dmg = Math.max(12, def.harvestWood);
        } else if (bestNode.kind.includes('vein')) {
          dmg = Math.max(8, def.harvestOre);
        }

        bestNode.hp = Math.max(0, bestNode.hp - dmg);
        const rewards = this.awardHarvestResources(player, bestNode.kind, bestNode.hp <= 0);

        this.pendingEvents.push({
          id: makeId('ev'),
          kind: 'harvest',
          origin: bestNode.pos,
          target: { x: bestNode.pos.x, y: bestNode.pos.y + 0.9, z: bestNode.pos.z },
          color: bestNode.kind === 'crystal_vein' ? '#38bdf8' : '#f59e0b',
          playerId: player.id,
        });

        if (bestNode.hp <= 0) {
          bestNode.depleted = true;
          bestNode.respawnAt = Date.now() + (bestNode.kind === 'supply_crate' ? 95000 : 45000);
        }

        this.broadcast({ type: 'node:updated', node: bestNode });
        this.sendTo(player.ws, { type: 'inventory:sync', inventory: player.inventory });

        if (rewards.length > 0) {
          this.sendTo(player.ws, {
            type: 'toast:notice',
            text: `+ ${rewards.join(', ')}`,
            tone: 'info',
          });
        }
      }
    }
  }

  private awardHarvestResources(
    player: ConnectedPlayer,
    kind: ResourceNodeKind,
    isFinalBlow: boolean
  ): string[] {
    const gained: Partial<Record<ResourceType, number>> = {};
    const mult = isFinalBlow ? 2 : 1;

    switch (kind) {
      case 'pine_tree':
      case 'oak_tree':
      case 'birch_tree':
        gained.wood = 2 * mult;
        if (isFinalBlow) gained.fiber = 1;
        break;
      case 'scrub_tree':
        gained.wood = 1 * mult;
        gained.fiber = isFinalBlow ? 2 : 1;
        break;
      case 'supply_crate':
        gained.wood = 2;
        gained.fiber = 1;
        if (isFinalBlow) {
          gained.iron = 1;
          gained.copper = 2;
          if (Math.random() < 0.4) gained.coal = 1;
        }
        break;
      case 'fiber_bush':
        gained.fiber = 2 * mult;
        gained.wood = 1;
        break;
      case 'boulder':
        gained.stone = 2 * mult;
        if (isFinalBlow && Math.random() < 0.25) gained.coal = 1;
        break;
      case 'coal_vein':
        gained.coal = isFinalBlow ? 2 : 1;
        gained.stone = 1;
        break;
      case 'copper_vein':
        gained.copper = 1 * mult;
        gained.stone = 1;
        break;
      case 'iron_vein':
        gained.iron = 1 * mult;
        gained.stone = 1;
        break;
      case 'crystal_vein':
        gained.crystal = isFinalBlow ? 2 : 1;
        gained.stone = 1;
        break;
    }

    const summary: string[] = [];
    for (const [res, amt] of Object.entries(gained) as Array<[ResourceType, number]>) {
      player.inventory.resources[res] = (player.inventory.resources[res] ?? 0) + amt;
      summary.push(`${amt} ${RESOURCE_LABELS[res].name}`);
    }
    if (kind === 'fiber_bush' && (isFinalBlow || Math.random() < 0.65)) {
      const berries = isFinalBlow ? 2 : 1;
      player.inventory.items.berries = (player.inventory.items.berries ?? 0) + berries;
      summary.push(`${berries} Wild Berries`);
    }
    return summary;
  }

  private handleBuildPlace(
    player: ConnectedPlayer,
    structureType: StructureType,
    pos: Vec3,
    rotY: number
  ): void {
    if (!player.state.alive) return;
    const def = STRUCTURE_DEFINITIONS[structureType];
    if (!def) return;

    // Verify distance to player
    const dist = Math.hypot(pos.x - player.state.pos.x, pos.z - player.state.pos.z);
    if (dist > 11) return;

    // Locate matching blueprint item in player's inventory
    const bpItemEntry = (Object.entries(BLUEPRINT_TO_STRUCTURE) as Array<[ItemId, StructureType]>).find(
      ([, sType]) => sType === structureType
    );
    const bpItemId = bpItemEntry?.[0];
    if (!bpItemId || (player.inventory.items[bpItemId] ?? 0) <= 0) {
      this.sendTo(player.ws, {
        type: 'toast:notice',
        text: `Craft a ${def.name} Blueprint inside your Inventory first!`,
        tone: 'warn',
      });
      return;
    }

    const rem = (player.inventory.items[bpItemId] ?? 1) - 1;
    player.inventory.items[bpItemId] = rem;
    if (rem <= 0 && player.state.equippedItem === bpItemId) {
      player.state.equippedItem = 'hands';
    }

    const inCave = isPointInCave(pos.x, pos.z, this.seed);
    const groundY = getWalkableHeight(pos.x, pos.z, this.seed, inCave);
    // Allow snapping roofs or walls slightly higher than ground
    const clampedY = Math.max(groundY - 0.25, Math.min(groundY + 7.2, pos.y));

    const structure: StructureState = {
      id: makeId('str'),
      type: structureType,
      pos: { x: pos.x, y: clampedY, z: pos.z },
      rotY,
      hp: 1,
      maxHp: def.maxHp,
      ownerId: player.id,
      doorOpen: false,
      isBlueprint: true,
      contributed: {},
      ...(structureType === 'workbench' ? { level: 1 } : {}),
    };

    this.structures.set(structure.id, structure);
    this.sendTo(player.ws, { type: 'inventory:sync', inventory: player.inventory });
    this.broadcast({ type: 'structure:placed', structure });
    this.sendTo(player.ws, {
      type: 'toast:notice',
      text: `Placed ${def.name} Blueprint — interact [E] with materials to build!`,
      tone: 'info',
    });
  }

  private handleBuildInteract(
    player: ConnectedPlayer,
    structureId: string,
    action:
      | 'toggle_door'
      | 'repair'
      | 'demolish'
      | 'upgrade_workbench'
      | 'fill_blueprint'
      | 'collect_cooked'
  ): void {
    const s = this.structures.get(structureId);
    if (!s) return;
    const dist = Math.hypot(s.pos.x - player.state.pos.x, s.pos.z - player.state.pos.z);
    if (dist > 6.5) return;

    const def = STRUCTURE_DEFINITIONS[s.type];

    if (action === 'fill_blueprint' && s.isBlueprint) {
      const contributed: Partial<Record<ResourceType, number>> = { ...(s.contributed ?? {}) };
      let addedAny = false;
      let complete = true;
      const missingParts: string[] = [];

      for (const [res, needed] of Object.entries(def.cost) as Array<[ResourceType, number]>) {
        const haveInBp = contributed[res] ?? 0;
        const stillNeeded = Math.max(0, needed - haveInBp);
        if (stillNeeded > 0) {
          const playerHas = player.inventory.resources[res] ?? 0;
          const transfer = Math.min(stillNeeded, playerHas);
          if (transfer > 0) {
            player.inventory.resources[res] -= transfer;
            contributed[res] = haveInBp + transfer;
            addedAny = true;
          }
          const remaining = needed - (contributed[res] ?? 0);
          if (remaining > 0) {
            complete = false;
            missingParts.push(`${remaining} ${RESOURCE_LABELS[res].name}`);
          }
        }
      }

      if (complete) {
        s.isBlueprint = false;
        delete s.contributed;
        s.hp = def.maxHp;
        if (addedAny) {
          this.sendTo(player.ws, { type: 'inventory:sync', inventory: player.inventory });
        }
        this.broadcast({ type: 'structure:updated', structure: s });
        this.pendingEvents.push({
          id: makeId('ev'),
          kind: 'harvest',
          origin: s.pos,
          target: { x: s.pos.x, y: s.pos.y + 1.0, z: s.pos.z },
          color: '#38bdf8',
          playerId: player.id,
        });
        this.sendTo(player.ws, {
          type: 'toast:notice',
          text: `Completed ${def.name}!`,
          tone: 'success',
        });
      } else if (addedAny) {
        s.contributed = contributed;
        this.sendTo(player.ws, { type: 'inventory:sync', inventory: player.inventory });
        this.broadcast({ type: 'structure:updated', structure: s });
        this.sendTo(player.ws, {
          type: 'toast:notice',
          text: `Added materials — still need ${missingParts.join(', ')}`,
          tone: 'info',
        });
      } else {
        this.sendTo(player.ws, {
          type: 'toast:notice',
          text: `Need ${missingParts.join(', ')} to finish ${def.name}`,
          tone: 'warn',
        });
      }
      return;
    }

    if (s.isBlueprint) {
      if (action === 'demolish' && s.ownerId === player.id) {
        this.structures.delete(structureId);
        const bpEntry = (Object.entries(BLUEPRINT_TO_STRUCTURE) as Array<[ItemId, StructureType]>).find(
          ([, sType]) => sType === s.type
        );
        if (bpEntry) {
          player.inventory.items[bpEntry[0]] = (player.inventory.items[bpEntry[0]] ?? 0) + 1;
        }
        if (s.contributed) {
          for (const [res, amt] of Object.entries(s.contributed) as Array<[ResourceType, number]>) {
            if (amt > 0) {
              player.inventory.resources[res] = (player.inventory.resources[res] ?? 0) + amt;
            }
          }
        }
        this.sendTo(player.ws, { type: 'inventory:sync', inventory: player.inventory });
        this.broadcast({ type: 'structure:removed', structureId });
      }
      return;
    }

    if (action === 'collect_cooked' && s.type === 'campfire' && s.cooking?.ready) {
      const recipeId = s.cooking.recipeId;
      const cookedDef = ITEM_DEFINITIONS[recipeId];
      if (cookedDef && cookedDef.craftAmount > 0) {
        player.inventory.items[recipeId] =
          (player.inventory.items[recipeId] ?? 0) + cookedDef.craftAmount;
        s.cooking = null;
        this.sendTo(player.ws, { type: 'inventory:sync', inventory: player.inventory });
        this.broadcast({ type: 'structure:updated', structure: s });
        this.sendTo(player.ws, {
          type: 'toast:notice',
          text: `Took ${cookedDef.name} from the Stone Hearth!`,
          tone: 'success',
        });
      }
      return;
    }

    if (action === 'toggle_door' && s.type === 'doorway') {
      s.doorOpen = !s.doorOpen;
      this.broadcast({ type: 'structure:updated', structure: s });
    } else if (action === 'upgrade_workbench' && s.type === 'workbench') {
      const curLv = s.level ?? 1;
      if (curLv >= 4) {
        this.sendTo(player.ws, {
          type: 'toast:notice',
          text: `Forge Workbench is already ${WORKBENCH_LEVEL_NAMES[4]}!`,
          tone: 'info',
        });
        return;
      }
      const stones = player.inventory.items.upgrade_stone ?? 0;
      if (stones <= 0) {
        this.sendTo(player.ws, {
          type: 'toast:notice',
          text: 'Need 1 Upgrade Stone (defeat a Boss) to upgrade this Workbench!',
          tone: 'warn',
        });
        return;
      }
      player.inventory.items.upgrade_stone = stones - 1;
      const nextLv = curLv + 1;
      s.level = nextLv;
      s.maxHp += 80;
      s.hp = s.maxHp;
      this.sendTo(player.ws, { type: 'inventory:sync', inventory: player.inventory });
      this.broadcast({ type: 'structure:updated', structure: s });
      this.broadcast({
        type: 'toast:notice',
        text: `${player.state.name} upgraded Forge Workbench to ${WORKBENCH_LEVEL_NAMES[nextLv]}!`,
        tone: 'success',
      });
    } else if (action === 'repair' && s.hp < s.maxHp) {
      if (player.inventory.resources.wood >= 1) {
        player.inventory.resources.wood -= 1;
        s.hp = Math.min(s.maxHp, s.hp + 70);
        this.sendTo(player.ws, { type: 'inventory:sync', inventory: player.inventory });
        this.broadcast({ type: 'structure:updated', structure: s });
      }
    } else if (action === 'demolish' && s.ownerId === player.id) {
      this.structures.delete(structureId);
      if (s.type === 'bed') {
        this.onBedDestroyed(structureId);
      }
      player.inventory.resources.wood += 2;
      this.sendTo(player.ws, { type: 'inventory:sync', inventory: player.inventory });
      this.broadcast({ type: 'structure:removed', structureId });
    }
  }

  private onBedDestroyed(bedId: string): void {
    for (const p of this.players.values()) {
      if (p.state.respawnBedId === bedId) {
        p.state.respawnBedId = null;
        p.respawnPos = null;
        p.state.sleeping = false;
        p.state.sleepProgress = 0;
        this.sendTo(p.ws, {
          type: 'toast:notice',
          text: 'Your bed was broken — respawn point reset to world origin!',
          tone: 'warn',
        });
      }
    }
    for (const saved of this.savedPlayers.values()) {
      if (saved.respawnBedId === bedId) {
        saved.respawnBedId = null;
        saved.respawnPos = null;
      }
    }
  }

  private handleBedSleepStart(player: ConnectedPlayer, bedId: string): void {
    if (!player.state.alive) return;
    const bed = this.structures.get(bedId);
    if (!bed || bed.type !== 'bed' || bed.isBlueprint) return;
    const dist = Math.hypot(bed.pos.x - player.state.pos.x, bed.pos.z - player.state.pos.z);
    if (dist > 5.8) return;

    if (bed.claimedBy && bed.claimedBy !== player.id && this.players.has(bed.claimedBy)) {
      this.sendTo(player.ws, {
        type: 'toast:notice',
        text: `This bed belongs to ${bed.claimedByName ?? 'another player'} — build your own bed!`,
        tone: 'warn',
      });
      return;
    }

    // Release previous bed claim if changing beds
    if (player.state.respawnBedId && player.state.respawnBedId !== bed.id) {
      const oldBed = this.structures.get(player.state.respawnBedId);
      if (oldBed && oldBed.claimedBy === player.id) {
        oldBed.claimedBy = null;
        oldBed.claimedByName = null;
        this.broadcast({ type: 'structure:updated', structure: oldBed });
      }
    }

    const firstBind = player.state.respawnBedId !== bed.id;
    bed.claimedBy = player.id;
    bed.claimedByName = player.state.name;
    player.state.respawnBedId = bed.id;
    player.respawnPos = {
      x: bed.pos.x,
      y: Math.max(getWalkableHeight(bed.pos.x, bed.pos.z, this.seed, isPointInCave(bed.pos.x, bed.pos.z, this.seed)), bed.pos.y + 0.15),
      z: bed.pos.z,
    };
    this.broadcast({ type: 'structure:updated', structure: bed });

    const night = isNightTime(this.worldTime);
    if (!night) {
      this.sendTo(player.ws, {
        type: 'toast:notice',
        text: 'Respawn point set to this bed! Sleep here at night to skip to dawn.',
        tone: 'success',
      });
      return;
    }

    const aliveNightMobs = Array.from(this.nightSpawnedZombieIds).filter((id) =>
      this.zombies.has(id)
    ).length;
    if (aliveNightMobs > 0) {
      this.sendTo(player.ws, {
        type: 'toast:notice',
        text: `${firstBind ? 'Respawn set! ' : ''}Defeat all ${aliveNightMobs} night monster(s) before sleeping.`,
        tone: 'warn',
      });
      return;
    }

    player.state.sleeping = true;
    player.state.sleepProgress = 0;
    this.pendingEvents.push({
      id: makeId('ev'),
      kind: 'bed_sleep',
      origin: bed.pos,
      target: { x: bed.pos.x, y: bed.pos.y + 1.0, z: bed.pos.z },
      color: '#a78bfa',
      playerId: player.id,
    });
    if (firstBind) {
      this.sendTo(player.ws, {
        type: 'toast:notice',
        text: 'Respawn point set! Sleeping (10s to dawn)...',
        tone: 'success',
      });
    }
  }

  private respawnPlayer(player: ConnectedPlayer): void {
    const hasBed = Boolean(player.state.respawnBedId && this.structures.has(player.state.respawnBedId) && player.respawnPos);
    if (hasBed && player.respawnPos) {
      const rp = player.respawnPos;
      const inCave = isPointInCave(rp.x, rp.z, this.seed);
      const safeY = Math.max(getWalkableHeight(rp.x, rp.z, this.seed, inCave), rp.y);
      player.state.pos = { x: rp.x, y: safeY, z: rp.z };
      player.inCave = inCave;
    } else {
      player.state.respawnBedId = null;
      player.respawnPos = null;
      const sy = getSurfaceHeight(this.worldSpawnPos.x, this.worldSpawnPos.z, this.seed);
      player.state.pos = { x: this.worldSpawnPos.x, y: sy, z: this.worldSpawnPos.z };
      player.inCave = false;
    }
    player.state.hp = player.state.maxHp;
    player.state.hunger = 100;
    player.state.oxygen = 10;
    player.state.boatId = null;
    player.state.isBlocking = false;
    player.state.sleeping = false;
    player.state.sleepProgress = 0;
    player.state.alive = true;
  }

  private handlePlayerDeath(player: ConnectedPlayer, noticeText: string): void {
    if (!player.state.alive) return;
    player.state.alive = false;
    player.state.isBlocking = false;
    player.state.sleeping = false;
    player.state.sleepProgress = 0;
    player.state.respawnTimer = 6.0;

    if (player.state.boatId) {
      this.detachEntityFromBoats(player.id);
      player.state.boatId = null;
    }

    // Drop a Gravestone holding ALL player resources, items, equipped gear, and exact hotbar slots
    const groundY = getWalkableHeight(player.state.pos.x, player.state.pos.z, this.seed, player.inCave);
    const graveY =
      !player.inCave && groundY < WATER_LEVEL - 0.65
        ? WATER_LEVEL - 0.65
        : groundY;

    const grave: GravestoneState = {
      id: makeId('grave'),
      ownerId: player.id,
      ownerName: player.state.name,
      ownerColor: player.state.color,
      pos: { x: player.state.pos.x, y: graveY, z: player.state.pos.z },
      rotY: player.state.yaw,
      hp: 30,
      maxHp: 30,
      resources: normalizeResources(player.inventory.resources),
      items: { ...player.inventory.items },
      equippedArmor: player.state.equippedArmor,
      equippedShield: player.state.equippedShield,
      hotbarSnapshot: player.inventory.hotbar ? [...player.inventory.hotbar] : [],
      createdAt: Date.now(),
    };
    this.gravestones.set(grave.id, grave);

    // Empty active inventory so breaking the gravestone restores it cleanly to original slots
    player.inventory.resources = normalizeResources();
    player.inventory.items = {};
    player.inventory.hotbar = undefined;
    player.state.equippedArmor = null;
    player.state.equippedShield = null;
    player.state.equippedItem = 'hands';

    this.sendTo(player.ws, { type: 'inventory:sync', inventory: player.inventory });
    this.sendTo(player.ws, {
      type: 'gravestone:restored',
      hotbar: [{ kind: 'item', id: 'hands' }],
    });
    this.pendingEvents.push({
      id: makeId('ev'),
      kind: 'gravestone_spawn',
      origin: grave.pos,
      target: { x: grave.pos.x, y: grave.pos.y + 1.2, z: grave.pos.z },
      color: grave.ownerColor,
      playerId: player.id,
    });
    this.broadcast({
      type: 'toast:notice',
      text: `${noticeText} A gravestone guards their gear!`,
      tone: 'warn',
    });
  }

  private handleBossSummon(
    player: ConnectedPlayer,
    totemId: 'totem_t1' | 'totem_t2' | 'totem_t3',
    pos: Vec3,
    rotY: number
  ): void {
    if (!player.state.alive) return;
    if ((player.inventory.items[totemId] ?? 0) <= 0) {
      this.sendTo(player.ws, {
        type: 'toast:notice',
        text: `You do not have a ${ITEM_DEFINITIONS[totemId]?.name ?? 'Summon Totem'}!`,
        tone: 'warn',
      });
      return;
    }

    const dist = Math.hypot(pos.x - player.state.pos.x, pos.z - player.state.pos.z);
    if (dist > 12) return;

    const bossDef = Object.values(BOSS_DEFINITIONS).find((b) => b.totemId === totemId);
    if (!bossDef) return;

    for (const existing of this.zombies.values()) {
      if (existing.bossTier === bossDef.tier) {
        this.sendTo(player.ws, {
          type: 'toast:notice',
          text: `${bossDef.name} is already active! Defeat it first.`,
          tone: 'warn',
        });
        return;
      }
    }

    // Consume totem
    const remaining = (player.inventory.items[totemId] ?? 1) - 1;
    player.inventory.items[totemId] = remaining;
    if (remaining <= 0 && player.state.equippedItem === totemId) {
      player.state.equippedItem = 'hands';
    }
    this.sendTo(player.ws, { type: 'inventory:sync', inventory: player.inventory });

    // Place summoning shrine
    const shrineDef = STRUCTURE_DEFINITIONS[bossDef.shrineType];
    const clampedShrine = clampToWorldBounds(pos.x, pos.z, isPointInCave(pos.x, pos.z, this.seed), this.seed);
    const shrineY = getWalkableHeight(clampedShrine.x, clampedShrine.z, this.seed, clampedShrine.inCave);
    const shrine: StructureState = {
      id: makeId('shrine'),
      type: bossDef.shrineType,
      pos: { x: clampedShrine.x, y: shrineY, z: clampedShrine.z },
      rotY,
      hp: shrineDef.maxHp,
      maxHp: shrineDef.maxHp,
      ownerId: player.id,
      doorOpen: false,
    };
    this.structures.set(shrine.id, shrine);
    this.broadcast({ type: 'structure:placed', structure: shrine });

    // Spawn Tiered Boss slightly offset from shrine
    const angle = rotY + Math.PI * 0.15;
    const spawnRaw = clampToWorldBounds(
      clampedShrine.x + Math.sin(angle) * 3.8,
      clampedShrine.z + Math.cos(angle) * 3.8,
      clampedShrine.inCave,
      this.seed
    );
    const bossY = getWalkableHeight(spawnRaw.x, spawnRaw.z, this.seed, spawnRaw.inCave);
    const bossId = makeId('boss');
    this.zombies.set(bossId, {
      id: bossId,
      variant: bossDef.variant,
      pos: { x: spawnRaw.x, y: bossY, z: spawnRaw.z },
      yaw: Math.atan2(player.state.pos.x - spawnRaw.x, player.state.pos.z - spawnRaw.z),
      hp: bossDef.maxHp,
      maxHp: bossDef.maxHp,
      state: 'chase',
      attackSeq: 0,
      bossTier: bossDef.tier,
      bossName: bossDef.name,
      lastAttackAt: 0,
      lastSpikeAt: 0,
      lastBurnFxAt: 0,
      lastDrownAt: 0,
      submergedTimer: 0,
      inCave: spawnRaw.inCave,
      caveGuardian: false,
      aggroPlayerId: null,
      engagedPlayers: new Map(),
    });

    this.pendingEvents.push({
      id: makeId('ev'),
      kind: 'explosion',
      origin: shrine.pos,
      target: { x: shrine.pos.x, y: shrine.pos.y + 2.2, z: shrine.pos.z },
      color: bossDef.tier === 3 ? '#38bdf8' : bossDef.tier === 2 ? '#ef4444' : '#f59e0b',
      playerId: player.id,
    });

    const summonText = `${player.state.name} summoned ${bossDef.title}: ${bossDef.name}!`;
    this.broadcast({ type: 'toast:notice', text: summonText, tone: 'warn' });
    this.pushChat({
      id: makeId('chat'),
      senderId: 'system',
      senderName: 'System',
      senderColor: '#ef4444',
      text: summonText,
      timestamp: Date.now(),
      system: true,
    });
  }

  private handleCraftItem(player: ConnectedPlayer, itemId: ItemId): void {
    const def = ITEM_DEFINITIONS[itemId];
    if (!def || def.craftAmount <= 0 || def.requiresCampfire) return;

    let maxBenchLevel = 0;
    for (const s of this.structures.values()) {
      if (s.type === 'workbench' && !s.isBlueprint) {
        if (Math.hypot(s.pos.x - player.state.pos.x, s.pos.z - player.state.pos.z) <= 5.8) {
          maxBenchLevel = Math.max(maxBenchLevel, s.level ?? 1);
        }
      }
    }

    const reqLevel = def.requiredWorkbenchLevel ?? (def.requiresWorkbench ? 1 : 0);
    if (reqLevel > 0) {
      if (this.unlockedStage < reqLevel) {
        const blockerBoss = BOSS_DEFINITIONS[(reqLevel - 1) as 1 | 2 | 3];
        this.sendTo(player.ws, {
          type: 'toast:notice',
          text: blockerBoss
            ? `Defeat ${blockerBoss.name} to unlock ${def.name}!`
            : `Defeat the current Boss to unlock ${def.name}!`,
          tone: 'warn',
        });
        return;
      }
      if (maxBenchLevel < reqLevel) {
        const neededName = WORKBENCH_LEVEL_NAMES[reqLevel] ?? 'Forge Workbench';
        this.sendTo(player.ws, {
          type: 'toast:notice',
          text:
            maxBenchLevel === 0
              ? `${def.name} can only be crafted at a Forge Workbench!`
              : `Upgrade Forge Workbench to ${neededName} with an Upgrade Stone to craft ${def.name}!`,
          tone: 'warn',
        });
        return;
      }
    }

    for (const [res, needed] of Object.entries(def.cost) as Array<[ResourceType, number]>) {
      if ((player.inventory.resources[res] ?? 0) < needed) {
        this.sendTo(player.ws, {
          type: 'toast:notice',
          text: `Insufficient ${RESOURCE_LABELS[res].name} for ${def.name}`,
          tone: 'warn',
        });
        return;
      }
    }
    for (const [reqItem, needed] of Object.entries(def.itemCost ?? {}) as Array<[ItemId, number]>) {
      if ((player.inventory.items[reqItem] ?? 0) < needed) {
        this.sendTo(player.ws, {
          type: 'toast:notice',
          text: `Need ${needed} ${ITEM_DEFINITIONS[reqItem]?.name ?? reqItem} to craft ${def.name}`,
          tone: 'warn',
        });
        return;
      }
    }

    for (const [res, needed] of Object.entries(def.cost) as Array<[ResourceType, number]>) {
      player.inventory.resources[res] -= needed;
    }
    for (const [reqItem, needed] of Object.entries(def.itemCost ?? {}) as Array<[ItemId, number]>) {
      player.inventory.items[reqItem] = (player.inventory.items[reqItem] ?? 0) - needed;
    }

    const yieldMultiplier =
      maxBenchLevel >= 4 && (def.category === 'ammo' || def.category === 'consumable') ? 2 : 1;
    const craftedQty = def.craftAmount * yieldMultiplier;
    player.inventory.items[itemId] = (player.inventory.items[itemId] ?? 0) + craftedQty;

    if (def.category === 'shield') {
      const curDef = player.state.equippedShield
        ? (ITEM_DEFINITIONS[player.state.equippedShield]?.defense ?? 0)
        : 0;
      if (!player.state.equippedShield || (def.defense ?? 0) > curDef) {
        player.state.equippedShield = itemId;
      }
    } else if (def.category === 'armor') {
      const curDef = player.state.equippedArmor
        ? (ITEM_DEFINITIONS[player.state.equippedArmor]?.defense ?? 0)
        : 0;
      if (!player.state.equippedArmor || (def.defense ?? 0) > curDef) {
        player.state.equippedArmor = itemId;
      }
    } else if (
      def.category !== 'ammo' &&
      def.category !== 'consumable' &&
      def.category !== 'relic' &&
      def.category !== 'food'
    ) {
      player.state.equippedItem = itemId;
    }

    this.sendTo(player.ws, { type: 'inventory:sync', inventory: player.inventory });
    this.sendTo(player.ws, {
      type: 'toast:notice',
      text:
        def.category === 'summon'
          ? `Crafted ${def.name} — equip & click ground to summon Boss!`
          : def.category === 'blueprint'
            ? `Crafted ${def.name} — place hologram on ground & fill with materials!`
            : def.category === 'shield' || def.category === 'armor'
              ? `Crafted & equipped ${def.name}`
              : yieldMultiplier > 1
                ? `Crafted ${def.name} (x2 Masterwork Bonus!)`
                : `Crafted ${def.name}`,
      tone: 'success',
    });
  }

  private handleCookItem(player: ConnectedPlayer, itemId: ItemId, structureId?: string): void {
    const def = ITEM_DEFINITIONS[itemId];
    if (!def || !def.requiresCampfire || def.craftAmount <= 0) return;

    let nearCampfire: StructureState | null = null;
    if (structureId) {
      const target = this.structures.get(structureId);
      if (
        target &&
        target.type === 'campfire' &&
        !target.isBlueprint &&
        Math.hypot(target.pos.x - player.state.pos.x, target.pos.z - player.state.pos.z) <= 6.2
      ) {
        nearCampfire = target;
      }
    }
    if (!nearCampfire) {
      for (const s of this.structures.values()) {
        if (s.type === 'campfire' && !s.isBlueprint) {
          if (Math.hypot(s.pos.x - player.state.pos.x, s.pos.z - player.state.pos.z) <= 5.8) {
            nearCampfire = s;
            break;
          }
        }
      }
    }
    if (!nearCampfire) {
      this.sendTo(player.ws, {
        type: 'toast:notice',
        text: 'Interact with a Stone Hearth to cook food!',
        tone: 'warn',
      });
      return;
    }

    if (nearCampfire.cooking) {
      this.sendTo(player.ws, {
        type: 'toast:notice',
        text: nearCampfire.cooking.ready
          ? 'Collect the cooked food on this Stone Hearth first!'
          : 'This Stone Hearth is already cooking food!',
        tone: 'warn',
      });
      return;
    }

    for (const [res, needed] of Object.entries(def.cost) as Array<[ResourceType, number]>) {
      if ((player.inventory.resources[res] ?? 0) < needed) {
        this.sendTo(player.ws, {
          type: 'toast:notice',
          text: `Need ${needed} ${RESOURCE_LABELS[res].name} fuel to cook ${def.name}`,
          tone: 'warn',
        });
        return;
      }
    }
    for (const [ingId, needed] of Object.entries(def.itemCost ?? {}) as Array<[ItemId, number]>) {
      if ((player.inventory.items[ingId] ?? 0) < needed) {
        this.sendTo(player.ws, {
          type: 'toast:notice',
          text: `Need ${needed} ${ITEM_DEFINITIONS[ingId]?.name ?? ingId} to cook ${def.name}`,
          tone: 'warn',
        });
        return;
      }
    }

    for (const [res, needed] of Object.entries(def.cost) as Array<[ResourceType, number]>) {
      player.inventory.resources[res] -= needed;
    }
    for (const [ingId, needed] of Object.entries(def.itemCost ?? {}) as Array<[ItemId, number]>) {
      player.inventory.items[ingId] = (player.inventory.items[ingId] ?? 0) - needed;
    }

    nearCampfire.cooking = {
      recipeId: itemId,
      startedAt: Date.now(),
      durationMs: 10000,
      ready: false,
      ownerId: player.id,
    };

    this.pendingEvents.push({
      id: makeId('ev'),
      kind: 'cook',
      origin: nearCampfire.pos,
      target: { x: nearCampfire.pos.x, y: nearCampfire.pos.y + 0.9, z: nearCampfire.pos.z },
      color: '#fb923c',
      playerId: player.id,
    });
    this.sendTo(player.ws, { type: 'inventory:sync', inventory: player.inventory });
    this.broadcast({ type: 'structure:updated', structure: nearCampfire });
    this.sendTo(player.ws, {
      type: 'toast:notice',
      text: `Cooking ${def.name} on the Stone Hearth (10s)...`,
      tone: 'info',
    });
  }

  private handleEquipGear(player: ConnectedPlayer, itemId: ItemId): void {
    const def = ITEM_DEFINITIONS[itemId];
    if (!def || (player.inventory.items[itemId] ?? 0) <= 0) return;

    if (def.category === 'shield') {
      player.state.equippedShield = player.state.equippedShield === itemId ? null : itemId;
      if (!player.state.equippedShield) player.state.isBlocking = false;
      this.sendTo(player.ws, {
        type: 'toast:notice',
        text: player.state.equippedShield
          ? `Equipped ${def.name} (${Math.round((def.defense ?? 0) * 100)}% Block)`
          : `Unequipped ${def.name}`,
        tone: 'info',
      });
    } else if (def.category === 'armor') {
      player.state.equippedArmor = player.state.equippedArmor === itemId ? null : itemId;
      this.sendTo(player.ws, {
        type: 'toast:notice',
        text: player.state.equippedArmor
          ? `Equipped ${def.name} (${Math.round((def.defense ?? 0) * 100)}% Armor)`
          : `Unequipped ${def.name}`,
        tone: 'info',
      });
    }
  }

  private handleEatFood(player: ConnectedPlayer, itemId: ItemId): void {
    if (!player.state.alive) return;
    const def = ITEM_DEFINITIONS[itemId];
    if (!def || def.category !== 'food') return;
    const count = player.inventory.items[itemId] ?? 0;
    if (count <= 0) return;

    if (player.state.hunger >= 99.5 && player.state.hp >= player.state.maxHp) {
      this.sendTo(player.ws, {
        type: 'toast:notice',
        text: 'Already full and at peak health!',
        tone: 'info',
      });
      return;
    }

    player.inventory.items[itemId] = count - 1;
    const hGain = def.hungerRestore ?? 15;
    const hpGain = def.healAmount ?? 0;
    player.state.hunger = Math.min(100, player.state.hunger + hGain);
    player.state.hp = Math.min(player.state.maxHp, player.state.hp + hpGain);
    this.sendTo(player.ws, { type: 'inventory:sync', inventory: player.inventory });
    this.sendTo(player.ws, {
      type: 'toast:notice',
      text: hpGain > 0 ? `Ate ${def.name} (+${hGain} Hunger, +${hpGain} HP)` : `Ate ${def.name} (+${hGain} Hunger)`,
      tone: 'success',
    });
  }

  private handleFeedAnimal(player: ConnectedPlayer, animalId: string): void {
    if (!player.state.alive) return;
    const animal = this.animals.get(animalId);
    if (!animal) return;
    if (Math.hypot(animal.pos.x - player.state.pos.x, animal.pos.z - player.state.pos.z) > 5.8) return;

    if (animal.isBaby) {
      this.sendTo(player.ws, {
        type: 'toast:notice',
        text: 'Young animals must grow up before breeding.',
        tone: 'info',
      });
      return;
    }
    if (animal.inLove) {
      this.sendTo(player.ws, {
        type: 'toast:notice',
        text: `Feed another ${ANIMAL_DEFINITIONS[animal.kind].name} nearby to breed!`,
        tone: 'info',
      });
      return;
    }

    if ((player.inventory.items.berries ?? 0) >= 1) {
      player.inventory.items.berries = (player.inventory.items.berries ?? 1) - 1;
    } else if ((player.inventory.resources.fiber ?? 0) >= 2) {
      player.inventory.resources.fiber -= 2;
    } else {
      this.sendTo(player.ws, {
        type: 'toast:notice',
        text: 'Need 1 Wild Berry or 2 Fiber to feed animals!',
        tone: 'warn',
      });
      return;
    }

    animal.inLove = true;
    animal.loveTimer = 28;
    animal.aggroPlayerId = null;
    animal.state = 'wander';

    this.pendingEvents.push({
      id: makeId('ev'),
      kind: 'animal_breed',
      origin: animal.pos,
      target: { x: animal.pos.x, y: animal.pos.y + 1.0, z: animal.pos.z },
      color: '#f472b6',
      playerId: player.id,
    });
    this.sendTo(player.ws, { type: 'inventory:sync', inventory: player.inventory });
    this.sendTo(player.ws, {
      type: 'toast:notice',
      text: `Fed ${ANIMAL_DEFINITIONS[animal.kind].name} — looking for a mate!`,
      tone: 'success',
    });
  }

  private detachEntityFromBoats(entityId: string): void {
    for (const boat of this.boats.values()) {
      if (boat.driverId === entityId) {
        boat.driverId = null;
        boat.speed = 0;
        if (boat.passengerIds.length > 0) {
          // Promote first remaining rider if any
          const nextDriver = boat.passengerIds.shift()!;
          boat.driverId = nextDriver;
        }
      } else {
        const idx = boat.passengerIds.indexOf(entityId);
        if (idx >= 0) {
          boat.passengerIds.splice(idx, 1);
        }
      }
    }
  }

  private handleVillagerInteract(player: ConnectedPlayer, villagerId: string): void {
    if (!player.state.alive) return;
    const v = this.villagers.get(villagerId);
    if (!v) return;
    const dist = Math.hypot(v.pos.x - player.state.pos.x, v.pos.z - player.state.pos.z);
    if (dist > 5.5) return;

    const now = Date.now();
    v.yaw = Math.atan2(player.state.pos.x - v.pos.x, player.state.pos.z - v.pos.z);
    v.workSeq += 1;

    const profTitle = VILLAGER_PROFESSIONS[v.profession].title;
    const stageLabel =
      v.lifeStage === 'youth' ? 'Youth' : v.lifeStage === 'elder' ? 'Elder' : 'Adult';

    if (v.profession === 'fisher') {
      if (player.inventory.resources.wood >= 2) {
        player.inventory.resources.wood -= 2;
        const fishAmt = v.lifeStage === 'elder' ? 3 : 2;
        player.inventory.items.raw_fish = (player.inventory.items.raw_fish ?? 0) + fishAmt;
        if (v.lifeStage === 'elder') {
          player.inventory.items.cooked_fish = (player.inventory.items.cooked_fish ?? 0) + 1;
        }
        this.sendTo(player.ws, { type: 'inventory:sync', inventory: player.inventory });
        this.sendTo(player.ws, {
          type: 'toast:notice',
          text: `${v.name} (${profTitle}): Traded 2 Timber for ${fishAmt} Raw Fish${v.lifeStage === 'elder' ? ' + 1 Grilled Fish!' : '!'}`,
          tone: 'success',
        });
        this.pendingEvents.push({
          id: makeId('ev'),
          kind: 'villager_trade',
          origin: v.pos,
          target: { x: v.pos.x, y: v.pos.y + 1.5, z: v.pos.z },
          color: '#38bdf8',
          playerId: player.id,
        });
        return;
      }
      if (now - v.lastTradeAt >= 28000) {
        v.lastTradeAt = now;
        player.inventory.items.raw_fish = (player.inventory.items.raw_fish ?? 0) + 1;
        this.sendTo(player.ws, { type: 'inventory:sync', inventory: player.inventory });
        this.sendTo(player.ws, {
          type: 'toast:notice',
          text: `${v.name} (${stageLabel} Fisher): "Take this fresh catch — bring 2 Timber to trade anytime!"`,
          tone: 'success',
        });
        this.pendingEvents.push({
          id: makeId('ev'),
          kind: 'villager_trade',
          origin: v.pos,
          target: { x: v.pos.x, y: v.pos.y + 1.5, z: v.pos.z },
          color: '#38bdf8',
          playerId: player.id,
        });
      } else {
        this.sendTo(player.ws, {
          type: 'toast:notice',
          text: `${v.name} (${stageLabel} Fisher): "Boats are moored by the water — bring 2 Timber for fresh fish!"`,
          tone: 'info',
        });
      }
      return;
    }

    if (v.profession === 'farmer') {
      if (player.inventory.resources.fiber >= 2) {
        player.inventory.resources.fiber -= 2;
        if (v.lifeStage === 'elder') {
          player.inventory.items.hearty_stew = (player.inventory.items.hearty_stew ?? 0) + 1;
        } else {
          player.inventory.items.berries = (player.inventory.items.berries ?? 0) + 3;
        }
        this.sendTo(player.ws, { type: 'inventory:sync', inventory: player.inventory });
        this.sendTo(player.ws, {
          type: 'toast:notice',
          text: `${v.name} (${profTitle}): Traded 2 Fiber for ${v.lifeStage === 'elder' ? "1 Hunter's Stew!" : '3 Wild Berries!'}`,
          tone: 'success',
        });
        this.pendingEvents.push({
          id: makeId('ev'),
          kind: 'villager_trade',
          origin: v.pos,
          target: { x: v.pos.x, y: v.pos.y + 1.5, z: v.pos.z },
          color: '#84cc16',
          playerId: player.id,
        });
        return;
      }
      if (now - v.lastTradeAt >= 28000) {
        v.lastTradeAt = now;
        player.inventory.items.berries = (player.inventory.items.berries ?? 0) + 2;
        this.sendTo(player.ws, { type: 'inventory:sync', inventory: player.inventory });
        this.sendTo(player.ws, {
          type: 'toast:notice',
          text: `${v.name} (${stageLabel} Farmer): "Fresh berries for the road! Bring 2 Fiber to trade."`,
          tone: 'success',
        });
        this.pendingEvents.push({
          id: makeId('ev'),
          kind: 'villager_trade',
          origin: v.pos,
          target: { x: v.pos.x, y: v.pos.y + 1.5, z: v.pos.z },
          color: '#84cc16',
          playerId: player.id,
        });
      } else {
        this.sendTo(player.ws, {
          type: 'toast:notice',
          text: `${v.name} (${stageLabel} Farmer): "Crops are thriving in ${v.villageName} — bring 2 Fiber for provisions."`,
          tone: 'info',
        });
      }
      return;
    }

    // Forger
    if (player.inventory.resources.stone >= 2) {
      player.inventory.resources.stone -= 2;
      player.inventory.resources.copper += 1;
      if (v.lifeStage === 'elder') {
        player.inventory.items.arrow = (player.inventory.items.arrow ?? 0) + 4;
      }
      this.sendTo(player.ws, { type: 'inventory:sync', inventory: player.inventory });
      this.sendTo(player.ws, {
        type: 'toast:notice',
        text: `${v.name} (${profTitle}): Smelted 2 Granite into 1 Copper Ore${v.lifeStage === 'elder' ? ' + 4 Arrows!' : '!'}`,
        tone: 'success',
      });
      this.pendingEvents.push({
        id: makeId('ev'),
        kind: 'villager_trade',
        origin: v.pos,
        target: { x: v.pos.x, y: v.pos.y + 1.5, z: v.pos.z },
        color: '#f59e0b',
        playerId: player.id,
      });
      return;
    }
    if (now - v.lastTradeAt >= 28000) {
      v.lastTradeAt = now;
      player.inventory.resources.coal += 1;
      this.sendTo(player.ws, { type: 'inventory:sync', inventory: player.inventory });
      this.sendTo(player.ws, {
        type: 'toast:notice',
        text: `${v.name} (${stageLabel} Forger): "Here is 1 Coal for your hearth. Bring 2 Granite and I'll trade Copper!"`,
        tone: 'success',
      });
      this.pendingEvents.push({
        id: makeId('ev'),
        kind: 'villager_trade',
        origin: v.pos,
        target: { x: v.pos.x, y: v.pos.y + 1.5, z: v.pos.z },
        color: '#f59e0b',
        playerId: player.id,
      });
    } else {
      this.sendTo(player.ws, {
        type: 'toast:notice',
        text: `${v.name} (${stageLabel} Forger): "Our forge stays lit — bring 2 Granite for Copper Ore!"`,
        tone: 'info',
      });
    }
  }

  private handleBoatDeploy(player: ConnectedPlayer, pos: Vec3, yaw: number): void {
    if (!player.state.alive) return;
    const count = player.inventory.items.boat ?? 0;
    if (count <= 0) {
      this.sendTo(player.ws, {
        type: 'toast:notice',
        text: 'Craft a Wooden Rowboat in [C] first!',
        tone: 'warn',
      });
      return;
    }
    if (isPointInCave(pos.x, pos.z, this.seed)) return;
    const dist = Math.hypot(pos.x - player.state.pos.x, pos.z - player.state.pos.z);
    if (dist > 14.5) return;

    if (!isWaterAt(pos.x, pos.z, this.seed)) {
      this.sendTo(player.ws, {
        type: 'toast:notice',
        text: 'Aim at river or lake water to launch the boat!',
        tone: 'warn',
      });
      return;
    }

    const remaining = count - 1;
    player.inventory.items.boat = remaining;
    if (remaining <= 0 && player.state.equippedItem === 'boat') {
      player.state.equippedItem = 'hands';
    }

    const boat: BoatState = {
      id: makeId('boat'),
      kind: 'rowboat',
      pos: { x: pos.x, y: WATER_LEVEL, z: pos.z },
      yaw,
      speed: 0,
      driverId: null,
      passengerIds: [],
      hp: 180,
      maxHp: 180,
    };
    this.boats.set(boat.id, boat);
    this.pendingEvents.push({
      id: makeId('ev'),
      kind: 'boat_splash',
      origin: boat.pos,
      target: { x: boat.pos.x, y: WATER_LEVEL + 0.35, z: boat.pos.z },
      color: '#bae6fd',
      playerId: player.id,
    });
    this.sendTo(player.ws, { type: 'inventory:sync', inventory: player.inventory });
    this.sendTo(player.ws, {
      type: 'toast:notice',
      text: 'Launched Wooden Rowboat — press [E] to board!',
      tone: 'success',
    });
  }

  private handleBoatBoard(player: ConnectedPlayer, boatId: string): void {
    if (!player.state.alive) return;
    const boat = this.boats.get(boatId);
    if (!boat) return;
    const dist = Math.hypot(boat.pos.x - player.state.pos.x, boat.pos.z - player.state.pos.z);
    if (dist > 5.8) return;

    this.detachEntityFromBoats(player.id);

    if (!boat.driverId) {
      boat.driverId = player.id;
    } else if (boat.driverId.startsWith('vil_')) {
      // Villager gracefully shifts to passenger seat so player can steer the boat together!
      const vil = this.villagers.get(boat.driverId);
      if (vil) {
        if (!boat.passengerIds.includes(vil.id)) {
          boat.passengerIds.push(vil.id);
        }
      }
      boat.driverId = player.id;
    } else if (boat.driverId !== player.id) {
      if (boat.passengerIds.length >= 2) {
        this.sendTo(player.ws, {
          type: 'toast:notice',
          text: 'Rowboat is full (3/3 aboard).',
          tone: 'warn',
        });
        return;
      }
      if (!boat.passengerIds.includes(player.id)) {
        boat.passengerIds.push(player.id);
      }
    }

    player.state.boatId = boat.id;
    player.state.oxygen = 10;
    player.state.pos = {
      x: boat.pos.x,
      y: WATER_LEVEL + 0.16,
      z: boat.pos.z,
    };
  }

  private handleBoatDisembark(player: ConnectedPlayer, pos: Vec3): void {
    this.detachEntityFromBoats(player.id);
    player.state.boatId = null;
    const clamped = clampToWorldBounds(pos.x, pos.z, false, this.seed);
    const groundY = getWalkableHeight(clamped.x, clamped.z, this.seed, clamped.inCave);
    player.state.pos = {
      x: clamped.x,
      y: Math.max(groundY, Math.min(groundY + 4, pos.y)),
      z: clamped.z,
    };
  }

  private handleBoatControl(
    player: ConnectedPlayer,
    boatId: string,
    pos: Vec3,
    yaw: number,
    speed: number
  ): void {
    if (!player.state.alive) return;
    const boat = this.boats.get(boatId);
    if (!boat || boat.driverId !== player.id) return;

    const clamped = clampToWorldBounds(pos.x, pos.z, false, this.seed);
    if (clamped.inCave) return;
    const groundY = getSurfaceHeight(clamped.x, clamped.z, this.seed);
    if (groundY > WATER_LEVEL - 0.04) return;

    const stepDist = Math.hypot(clamped.x - boat.pos.x, clamped.z - boat.pos.z);
    if (stepDist > 4.5) return;

    boat.pos.x = clamped.x;
    boat.pos.z = clamped.z;
    boat.pos.y = WATER_LEVEL;
    boat.yaw = yaw;
    boat.speed = Math.max(-5, Math.min(9.5, speed));

    this.ensureChunksAround(boat.pos.x, boat.pos.z);
    this.streamNearbyNodesToPlayer(player);

    // Sync riders seated inside the boat
    const sinY = Math.sin(boat.yaw);
    const cosY = Math.cos(boat.yaw);
    player.state.pos = { x: boat.pos.x, y: WATER_LEVEL + 0.16, z: boat.pos.z };
    player.state.oxygen = 10;

    boat.passengerIds.forEach((riderId, idx) => {
      const offsetZ = idx === 0 ? -0.78 : 0.72;
      const rx = boat.pos.x + sinY * offsetZ;
      const rz = boat.pos.z + cosY * offsetZ;
      const pRider = this.players.get(riderId);
      if (pRider) {
        pRider.state.pos = { x: rx, y: WATER_LEVEL + 0.16, z: rz };
        pRider.state.oxygen = 10;
      }
      const vRider = this.villagers.get(riderId);
      if (vRider) {
        vRider.pos = { x: rx, y: WATER_LEVEL + 0.14, z: rz };
        vRider.yaw = boat.yaw;
      }
    });
  }

  private handleCatchFish(player: ConnectedPlayer, castPos: Vec3): void {
    if (!player.state.alive) return;
    if ((player.inventory.items.fishing_rod ?? 0) <= 0) {
      this.sendTo(player.ws, {
        type: 'toast:notice',
        text: 'Craft a Fishing Rod first!',
        tone: 'warn',
      });
      return;
    }

    const now = Date.now();
    if (now - player.lastFishCatchAt < 2000) return;

    const dist = Math.hypot(castPos.x - player.state.pos.x, castPos.z - player.state.pos.z);
    if (dist > 15 || isPointInCave(castPos.x, castPos.z, this.seed)) return;

    // Verify water at or right beside the bobber location
    let validWater = isWaterAt(castPos.x, castPos.z, this.seed);
    if (!validWater) {
      for (const [ox, oz] of [
        [1.5, 0],
        [-1.5, 0],
        [0, 1.5],
        [0, -1.5],
      ]) {
        if (isWaterAt(castPos.x + ox, castPos.z + oz, this.seed)) {
          validWater = true;
          break;
        }
      }
    }
    if (!validWater) return;

    player.lastFishCatchAt = now;
    const fishCount = Math.random() < 0.16 ? 2 : 1;
    player.inventory.items.raw_fish = (player.inventory.items.raw_fish ?? 0) + fishCount;
    const gains = [`${fishCount} Raw Fish`];

    const roll = Math.random();
    if (roll < 0.08) {
      player.inventory.resources.crystal += 1;
      gains.push('1 Cobalt Crystal');
    } else if (roll < 0.24) {
      player.inventory.resources.fiber += 1;
      gains.push('1 Fiber');
    }

    this.pendingEvents.push({
      id: makeId('ev'),
      kind: 'fish_catch',
      origin: { x: castPos.x, y: WATER_LEVEL, z: castPos.z },
      target: { x: castPos.x, y: WATER_LEVEL + 0.4, z: castPos.z },
      color: '#bae6fd',
      playerId: player.id,
    });

    this.sendTo(player.ws, { type: 'inventory:sync', inventory: player.inventory });
    this.sendTo(player.ws, {
      type: 'toast:notice',
      text: `Caught ${gains.join(' + ')}!`,
      tone: 'success',
    });
  }

  private applyDamageToPlayer(player: ConnectedPlayer, rawDmg: number, attackerPos?: Vec3): void {
    if (!player.state.alive) return;

    // Wake player if damaged while sleeping
    if (player.state.sleeping) {
      player.state.sleeping = false;
      player.state.sleepProgress = 0;
    }

    const armorDef = player.state.equippedArmor
      ? (ITEM_DEFINITIONS[player.state.equippedArmor]?.defense ?? 0)
      : 0;
    let dmg = rawDmg * (1 - armorDef);

    const shieldDef = player.state.equippedShield
      ? (ITEM_DEFINITIONS[player.state.equippedShield]?.defense ?? 0)
      : 0;
    let blocked = false;
    if (player.state.isBlocking && shieldDef > 0) {
      let blockFactor = shieldDef;
      if (attackerPos) {
        const tx = attackerPos.x - player.state.pos.x;
        const tz = attackerPos.z - player.state.pos.z;
        const dLen = Math.hypot(tx, tz) || 1;
        const fwdX = -Math.sin(player.state.yaw);
        const fwdZ = -Math.cos(player.state.yaw);
        const dot = (tx / dLen) * fwdX + (tz / dLen) * fwdZ;
        if (dot < -0.5) {
          blockFactor *= 0.4;
        }
      }
      dmg *= 1 - blockFactor;
      blocked = true;
    }

    const finalDmg = Math.max(1, Math.round(dmg));
    player.state.hp = Math.max(0, player.state.hp - finalDmg);

    this.pendingEvents.push({
      id: makeId('ev'),
      kind: blocked ? 'shield_block' : 'player_hurt',
      origin: player.state.pos,
      target: { x: player.state.pos.x, y: player.state.pos.y + 1.25, z: player.state.pos.z },
      color: blocked ? '#38bdf8' : '#ef4444',
      playerId: player.id,
    });

    if (player.state.hp <= 0) {
      this.handlePlayerDeath(player, `${player.state.name} fell in battle!`);
    }
  }

  private getMobStats(z: InternalZombie): {
    maxHp: number;
    speed: number;
    damage: number;
    structureDamage: number;
    attackReach: number;
    attackCooldown: number;
    isRanged?: boolean;
  } {
    if (z.bossTier) {
      const bossDef = BOSS_DEFINITIONS[z.bossTier];
      return {
        maxHp: bossDef.maxHp,
        speed: bossDef.speed,
        damage: bossDef.damage,
        structureDamage: bossDef.structureDamage,
        attackReach: bossDef.attackRange,
        attackCooldown: 1100,
      };
    }
    switch (z.variant) {
      case 'runner':
        return { maxHp: 65, speed: 3.55, damage: 12, structureDamage: 12, attackReach: 1.55, attackCooldown: 1050 };
      case 'brute':
        return { maxHp: 190, speed: 1.85, damage: 24, structureDamage: 28, attackReach: 1.7, attackCooldown: 1250 };
      case 'spitter':
        return { maxHp: 70, speed: 2.15, damage: 14, structureDamage: 14, attackReach: 11.5, attackCooldown: 2150, isRanged: true };
      case 'stalker':
        return { maxHp: 85, speed: 3.75, damage: 18, structureDamage: 15, attackReach: 1.6, attackCooldown: 950 };
      case 'howler':
        return { maxHp: 125, speed: 2.65, damage: 22, structureDamage: 18, attackReach: 1.65, attackCooldown: 1100 };
      case 'golem':
        return { maxHp: 260, speed: 1.65, damage: 34, structureDamage: 46, attackReach: 1.9, attackCooldown: 1450 };
      default:
        return { maxHp: 95, speed: 2.25, damage: 15, structureDamage: 14, attackReach: 1.55, attackCooldown: 1100 };
    }
  }

  private spawnSurfaceZombie(variant?: ZombieVariant): void {
    const alivePlayers = Array.from(this.players.values()).filter((p) => p.state.alive && !p.inCave);
    const anchor =
      alivePlayers.length > 0
        ? alivePlayers[Math.floor(Math.random() * alivePlayers.length)].state.pos
        : this.worldSpawnPos;

    let spawnX = 0;
    let spawnY = 0;
    let spawnZ = 0;
    let foundDrySpot = false;

    const toCenterAng = Math.atan2(this.worldSpawnPos.z - anchor.z, this.worldSpawnPos.x - anchor.x);

    for (let attempt = 0; attempt < 10; attempt++) {
      // Later attempts bias back inland toward worldSpawnPos so coastal players still see valid dry-land spawns
      const angle =
        attempt >= 6
          ? toCenterAng + (Math.random() - 0.5) * 1.4
          : Math.random() * Math.PI * 2;
      const dist = 24 + Math.random() * 20;
      const cx = anchor.x + Math.cos(angle) * dist;
      const cz = anchor.z + Math.sin(angle) * dist;

      if (isPointInCave(cx, cz, this.seed)) continue;
      const cy = getSurfaceHeight(cx, cz, this.seed);
      if (cy < WATER_LEVEL + 0.2) continue;

      let blocked = false;
      for (const site of this.villages) {
        if (Math.hypot(cx - site.x, cz - site.z) < 24) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;

      for (const v of this.villagers.values()) {
        if (Math.hypot(cx - v.homePos.x, cz - v.homePos.z) < 20) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;

      // Avoid lit campfires and lantern posts right beside player bases
      for (const st of this.structures.values()) {
        if (
          !st.isBlueprint &&
          (st.type === 'campfire' || st.type === 'torch_post') &&
          Math.hypot(cx - st.pos.x, cz - st.pos.z) < 11
        ) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;

      // Keep minimum 20m buffer away from all alive surface players
      for (const p of alivePlayers) {
        if (Math.hypot(cx - p.state.pos.x, cz - p.state.pos.z) < 20) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;

      spawnX = cx;
      spawnY = cy;
      spawnZ = cz;
      foundDrySpot = true;
      break;
    }

    if (!foundDrySpot) return;

    const hpMap: Record<ZombieVariant, number> = {
      shambler: 95,
      runner: 65,
      brute: 190,
      spitter: 70,
      stalker: 85,
      howler: 125,
      golem: 260,
      boss_t1: 460,
      boss_t2: 820,
      boss_t3: 1380,
    };

    const pickVariant = (vx: number, vz: number): ZombieVariant => {
      if (variant) return variant;
      const biome = getBiomeAt(vx, vz, this.seed);
      const r = Math.random();
      if (this.dayCount >= 2 && r < 0.1) return 'golem';
      if (r < 0.24) return 'spitter';
      if (r < 0.38) return 'stalker';
      if ((biome === 'highland_scrub' || biome === 'pine_forest') && r < 0.52) return 'howler';
      if (this.dayCount >= 2 && r < 0.64) return 'brute';
      if (r < 0.82) return 'runner';
      return 'shambler';
    };

    const isNightSpawn = !variant && isNightTime(this.worldTime);
    const spawnOne = (px: number, py: number, pz: number, chosen: ZombieVariant) => {
      const maxHp = hpMap[chosen];
      const id = makeId('zom');
      this.zombies.set(id, {
        id,
        variant: chosen,
        pos: { x: px, y: py, z: pz },
        yaw: Math.atan2(anchor.x - px, anchor.z - pz),
        hp: maxHp,
        maxHp,
        state: 'stalk',
        attackSeq: 0,
        lastAttackAt: 0,
        lastSpikeAt: 0,
        lastBurnFxAt: 0,
        lastDrownAt: 0,
        submergedTimer: 0,
        inCave: false,
        caveGuardian: false,
        nightSpawned: isNightSpawn,
        aggroPlayerId: null,
        engagedPlayers: new Map(),
      });
      if (isNightSpawn) {
        this.nightSpawnedZombieIds.add(id);
      }
    };

    spawnOne(spawnX, spawnY, spawnZ, pickVariant(spawnX, spawnZ));

    // 25% chance on night patrols to spawn a spaced scout partner nearby on dry land
    if (isNightSpawn && Math.random() < 0.25 && this.zombies.size < 18) {
      const pAng = Math.random() * Math.PI * 2;
      const px = spawnX + Math.cos(pAng) * 3.2;
      const pz = spawnZ + Math.sin(pAng) * 3.2;
      if (!isPointInCave(px, pz, this.seed)) {
        const py = getSurfaceHeight(px, pz, this.seed);
        if (py >= WATER_LEVEL + 0.2) {
          spawnOne(px, py, pz, pickVariant(px, pz));
        }
      }
    }
  }

  private spawnCaveZombies(count: number): void {
    const anchor = Array.from(this.players.values())[0]?.state.pos ?? this.worldSpawnPos;
    const nearby = getNearbyCaves(anchor.x, anchor.z, this.seed, 160);
    if (nearby.length === 0) return;
    const shallowPool: ZombieVariant[] = ['runner', 'stalker', 'spitter'];
    const deepPool: ZombieVariant[] = ['stalker', 'spitter', 'howler', 'golem', 'brute'];
    for (let i = 0; i < count; i++) {
      const cave = nearby[i % nearby.length];
      const frac = 0.25 + Math.random() * 0.65;
      const along = frac * cave.length;
      const hw = Math.max(1.0, getCaveHalfWidthAt(along, cave) - 1.5);
      const perp = getCaveCenterOffset(along, cave) + (Math.random() - 0.5) * 1.4 * hw;
      const x = cave.mouthX + cave.dirX * along + cave.dirZ * perp;
      const z = cave.mouthZ + cave.dirZ * along - cave.dirX * perp;
      const y = getCaveFloorHeight(x, z, this.seed, cave);
      const id = makeId('czom');
      const pool = cave.tier === 'deep' || (cave.tier === 'medium' && frac > 0.55) ? deepPool : shallowPool;
      const variant = pool[Math.floor(Math.random() * pool.length)];
      const maxHp =
        variant === 'golem'
          ? 240
          : variant === 'brute'
            ? 180
            : variant === 'howler'
              ? 125
              : variant === 'stalker'
                ? 85
                : 75;
      this.zombies.set(id, {
        id,
        variant,
        pos: { x, y, z },
        yaw: 0,
        hp: maxHp,
        maxHp,
        state: 'stalk',
        attackSeq: 0,
        lastAttackAt: 0,
        lastSpikeAt: 0,
        lastBurnFxAt: 0,
        lastDrownAt: 0,
        submergedTimer: 0,
        inCave: true,
        caveGuardian: true,
        nightSpawned: false,
        aggroPlayerId: null,
        engagedPlayers: new Map(),
      });
    }
  }

  public step(dt: number): void {
    if (this.players.size === 0 || (this.mode === 'solo' && this.paused)) return;

    this.tickCount++;
    const now = Date.now();

    // 1. Advance Day/Night Cycle & Weather/Climate System
    this.worldTime += dt / DAY_CYCLE_SECONDS;
    if (this.worldTime >= 1.0) {
      this.worldTime -= 1.0;
      this.dayCount += 1;
      this.nightSpawnedZombieIds.clear();
      for (const p of this.players.values()) {
        p.state.sleeping = false;
        p.state.sleepProgress = 0;
      }
      this.broadcast({
        type: 'toast:notice',
        text: `Dawn of Day ${this.dayCount} — Sunlight slowly scorches roaming undead!`,
        tone: 'success',
      });
    }

    const night = isNightTime(this.worldTime);
    if (night && !this.wasNight) {
      this.broadcast({
        type: 'toast:notice',
        text: `Night ${this.dayCount} has fallen — Hostile creatures are emerging!`,
        tone: 'warn',
      });
    }
    this.wasNight = night;

    // Weather transitions driven by player's current Climate zone
    this.weatherTimer -= dt;
    if (this.weatherTimer <= 0) {
      const activeList = Array.from(this.players.values()).filter((p) => p.state.alive);
      const anchor = activeList[0]?.state.pos ?? { x: 0, y: 0, z: 0 };
      const climate = getClimateAt(anchor.x, anchor.z, this.seed);
      const r = Math.random();
      let nextWeather: WeatherType = 'clear';
      if (climate.temperature < 0.34 && climate.moisture > 0.36) {
        nextWeather = r < 0.62 ? 'snow' : r < 0.86 ? 'breeze' : 'clear';
      } else if (climate.moisture > 0.62) {
        nextWeather = r < 0.32 ? 'storm' : r < 0.72 ? 'rain' : r < 0.88 ? 'breeze' : 'clear';
      } else if (climate.moisture > 0.45) {
        nextWeather = r < 0.36 ? 'rain' : r < 0.62 ? 'breeze' : 'clear';
      } else {
        nextWeather = r < 0.3 ? 'breeze' : 'clear';
      }
      this.weatherTimer = nextWeather === 'storm' ? 75 + Math.random() * 55 : 115 + Math.random() * 130;
      if (nextWeather !== this.weather) {
        this.weather = nextWeather;
        const weatherLabels: Record<WeatherType, string> = {
          clear: 'Skies cleared across the land.',
          breeze: 'A brisk wind sweeps through the trees.',
          rain: 'Rain begins to fall from gathering clouds.',
          storm: 'A fierce thunderstorm rolls across the sky!',
          snow: 'Snowflakes begin drifting across the cold air.',
        };
        this.broadcast({
          type: 'toast:notice',
          text: weatherLabels[nextWeather],
          tone: nextWeather === 'storm' ? 'warn' : 'info',
        });
      }
    }

    if (this.weather === 'storm') {
      this.lightningTimer -= dt;
      if (this.lightningTimer <= 0) {
        this.lightningTimer = 7 + Math.random() * 11;
        const surfacePlayers = Array.from(this.players.values()).filter((p) => p.state.alive && !p.inCave);
        if (surfacePlayers.length > 0) {
          const target = surfacePlayers[Math.floor(Math.random() * surfacePlayers.length)];
          const ang = Math.random() * Math.PI * 2;
          const dist = 16 + Math.random() * 28;
          const lx = target.state.pos.x + Math.cos(ang) * dist;
          const lz = target.state.pos.z + Math.sin(ang) * dist;
          const ly = getSurfaceHeight(lx, lz, this.seed);
          this.pendingEvents.push({
            id: makeId('ev'),
            kind: 'lightning',
            origin: { x: lx, y: ly + 26, z: lz },
            target: { x: lx, y: ly, z: lz },
            color: '#bae6fd',
          });
        }
      }
    }

    // 2. Respawn depleted resource nodes
    for (const node of this.nodes.values()) {
      if (node.depleted && now >= node.respawnAt) {
        node.depleted = false;
        node.hp = node.maxHp;
        this.broadcast({ type: 'node:updated', node });
      }
    }

    // Prune defeated night-spawned zombies before evaluating sleep
    for (const zid of Array.from(this.nightSpawnedZombieIds)) {
      if (!this.zombies.has(zid)) {
        this.nightSpawnedZombieIds.delete(zid);
      }
    }
    const aliveNightMobs = this.nightSpawnedZombieIds.size;

    // 3. Player respawn timers, Drowning, Hunger Metabolism, Sleep & Campfire healing
    for (const p of this.players.values()) {
      if (!p.state.alive) {
        if (p.state.boatId) {
          this.detachEntityFromBoats(p.id);
          p.state.boatId = null;
        }
        p.state.respawnTimer = Math.max(0, p.state.respawnTimer - dt);
        if (p.state.respawnTimer <= 0) {
          this.respawnPlayer(p);
        }
        continue;
      }

      // Bed sleep progression (10s synchronized sleep once night mobs are cleared)
      if (p.state.sleeping) {
        const bed = p.state.respawnBedId ? this.structures.get(p.state.respawnBedId) : null;
        const bedDist = bed ? Math.hypot(bed.pos.x - p.state.pos.x, bed.pos.z - p.state.pos.z) : Infinity;
        if (!night || aliveNightMobs > 0 || !bed || bed.type !== 'bed' || bedDist > 3.8) {
          p.state.sleeping = false;
          p.state.sleepProgress = 0;
          if (night && aliveNightMobs > 0) {
            this.sendTo(p.ws, {
              type: 'toast:notice',
              text: `Woke up! ${aliveNightMobs} night monster(s) still prowling.`,
              tone: 'warn',
            });
          }
        } else {
          p.state.sleepProgress = Math.min(10, (p.state.sleepProgress ?? 0) + dt);
        }
      }

      // Underwater breath (10 bubble limit); riding in a boat keeps head dry above water
      const headSubmerged = !p.inCave && !p.state.boatId && p.state.pos.y + 1.54 < WATER_LEVEL;
      if (headSubmerged) {
        const prevOxy = p.state.oxygen ?? 10;
        p.state.oxygen = Math.max(0, prevOxy - dt);
        if (p.state.oxygen <= 0) {
          p.state.hp = Math.max(0, p.state.hp - 6.5 * dt);
          if (now - p.lastDrownFxAt >= 1200) {
            p.lastDrownFxAt = now;
            this.pendingEvents.push({
              id: makeId('ev'),
              kind: 'player_hurt',
              origin: p.state.pos,
              target: { x: p.state.pos.x, y: p.state.pos.y + 1.4, z: p.state.pos.z },
              color: '#38bdf8',
              playerId: p.id,
            });
            this.sendTo(p.ws, {
              type: 'toast:notice',
              text: 'Out of breath — swim up to avoid drowning!',
              tone: 'warn',
            });
          }
          if (p.state.hp <= 0) {
            this.handlePlayerDeath(p, `${p.state.name} drowned!`);
            continue;
          }
        }
      } else {
        p.state.oxygen = Math.min(10, (p.state.oxygen ?? 10) + dt * 3.0);
      }

      // Hunger drain (~10 min walking = 0.1667/s, ~2 min sprinting = 0.8333/s, idle = 0.04/s)
      const drainRate = p.state.isMoving
        ? p.state.isSprinting
          ? 0.8333
          : 0.1667
        : 0.04;
      const prevHunger = p.state.hunger;
      p.state.hunger = Math.max(0, p.state.hunger - drainRate * dt);
      if (p.state.hunger <= 2) {
        p.state.isSprinting = false;
      }
      if (prevHunger > 15 && p.state.hunger <= 15) {
        this.sendTo(p.ws, {
          type: 'toast:notice',
          text: 'You are getting hungry! Eat berries, fish, or cooked meat.',
          tone: 'warn',
        });
      }
      if (p.state.hunger <= 0) {
        p.state.hp = Math.max(0, p.state.hp - 1.5 * dt);
        if (p.state.hp <= 0) {
          this.handlePlayerDeath(p, `${p.state.name} starved!`);
          continue;
        }
      }

      // Campfire passive warmth heal (only if not starving)
      if (p.state.hunger > 15 && p.state.hp < p.state.maxHp) {
        for (const s of this.structures.values()) {
          if (s.type === 'campfire') {
            const d = Math.hypot(s.pos.x - p.state.pos.x, s.pos.z - p.state.pos.z);
            if (d <= 5.2) {
              p.state.hp = Math.min(p.state.maxHp, p.state.hp + 2.5 * dt);
              break;
            }
          }
        }
      }
    }

    // Multiplayer / Solo Bed Night Skip: requires all alive players in separate beds for 10s + zero night monsters
    const alivePlayers = Array.from(this.players.values()).filter((p) => p.state.alive);
    if (night && alivePlayers.length > 0 && aliveNightMobs === 0) {
      const usedBedIds = new Set<string>();
      let everyoneReady = true;
      for (const p of alivePlayers) {
        if (
          !p.state.sleeping ||
          (p.state.sleepProgress ?? 0) < 10 ||
          !p.state.respawnBedId ||
          !this.structures.has(p.state.respawnBedId) ||
          usedBedIds.has(p.state.respawnBedId)
        ) {
          everyoneReady = false;
          break;
        }
        usedBedIds.add(p.state.respawnBedId);
      }
      if (everyoneReady) {
        this.worldTime = 0.04;
        this.dayCount += 1;
        this.wasNight = false;
        this.nightSpawnedZombieIds.clear();
        for (const p of this.players.values()) {
          p.state.sleeping = false;
          p.state.sleepProgress = 0;
          if (p.state.alive) {
            p.state.hp = Math.min(p.state.maxHp, p.state.hp + 18);
          }
        }
        this.broadcast({
          type: 'toast:notice',
          text: `Slept soundly until Dawn of Day ${this.dayCount}!`,
          tone: 'success',
        });
      }
    }

    // Stone Hearth 10s cooking timers
    for (const s of this.structures.values()) {
      if (s.type === 'campfire' && !s.isBlueprint && s.cooking && !s.cooking.ready) {
        if (now - s.cooking.startedAt >= s.cooking.durationMs) {
          s.cooking.ready = true;
          this.broadcast({ type: 'structure:updated', structure: s });
          this.pendingEvents.push({
            id: makeId('ev'),
            kind: 'cook',
            origin: s.pos,
            target: { x: s.pos.x, y: s.pos.y + 0.9, z: s.pos.z },
            color: '#fb923c',
            playerId: s.cooking.ownerId,
          });
          if (s.cooking.ownerId) {
            const owner = this.players.get(s.cooking.ownerId);
            if (owner) {
              const dishName = ITEM_DEFINITIONS[s.cooking.recipeId]?.name ?? 'Cooked Food';
              this.sendTo(owner.ws, {
                type: 'toast:notice',
                text: `${dishName} is ready at the Stone Hearth!`,
                tone: 'success',
              });
            }
          }
        }
      }
    }

    // 4. Update Animals (Wander, Flee, Boar Retaliation, Breeding, Growth, Buoyancy & Dry-Land Steering)
    if (!night && this.animals.size < 18 && now - this.lastAnimalSpawnAt > 20000 && alivePlayers.length > 0) {
      this.lastAnimalSpawnAt = now;
      const anchor = alivePlayers[Math.floor(Math.random() * alivePlayers.length)].state.pos;
      const ang = Math.random() * Math.PI * 2;
      const dist = 28 + Math.random() * 34;
      const ax = anchor.x + Math.cos(ang) * dist;
      const az = anchor.z + Math.sin(ang) * dist;
      if (
        !isPointInCave(ax, az, this.seed) &&
        getRiverDepression(ax, az, this.seed, getContinentMask(ax, az, this.seed)) <= 0.2 &&
        getSurfaceHeight(ax, az, this.seed) >= WATER_LEVEL + 0.2
      ) {
        const kinds: AnimalKind[] = ['chicken', 'deer', 'boar'];
        this.spawnAnimalEntity(kinds[Math.floor(Math.random() * kinds.length)], ax, az);
      }
    }

    const isDryAnimalGround = (x: number, z: number): boolean => {
      if (isPointInCave(x, z, this.seed)) return false;
      const mask = getContinentMask(x, z, this.seed);
      if (getRiverDepression(x, z, this.seed, mask) > 0.22) return false;
      return getSurfaceHeight(x, z, this.seed) >= WATER_LEVEL + 0.16;
    };

    const stepAnimalAvoidWater = (a: InternalAnimal, desiredYaw: number, stepLen: number, floatOff: number, inDeepWater: boolean): void => {
      if (inDeepWater) {
        const cl = clampToWorldBounds(
          a.pos.x + Math.sin(desiredYaw) * stepLen,
          a.pos.z + Math.cos(desiredYaw) * stepLen,
          false,
          this.seed
        );
        a.yaw = desiredYaw;
        a.pos.x = cl.x;
        a.pos.z = cl.z;
        a.pos.y = Math.max(getSurfaceHeight(cl.x, cl.z, this.seed), WATER_LEVEL - floatOff);
        return;
      }
      const probeOffsets = [0, 0.45, -0.45, 0.9, -0.9, 1.35, -1.35, 1.9, -1.9, 2.5, -2.5];
      for (const off of probeOffsets) {
        const ang = desiredYaw + off;
        const cl = clampToWorldBounds(
          a.pos.x + Math.sin(ang) * stepLen,
          a.pos.z + Math.cos(ang) * stepLen,
          false,
          this.seed
        );
        if (isDryAnimalGround(cl.x, cl.z)) {
          a.yaw = ang;
          a.pos.x = cl.x;
          a.pos.z = cl.z;
          a.pos.y = getSurfaceHeight(cl.x, cl.z, this.seed);
          return;
        }
      }
    };

    for (const [aid, a] of this.animals.entries()) {
      const aDef = ANIMAL_DEFINITIONS[a.kind];
      const floatOff = a.kind === 'chicken' ? 0.18 : 0.42;

      // Water buoyancy & drowning check (animals float slowly near surface and take damage after 10s)
      const currentGroundY = getSurfaceHeight(a.pos.x, a.pos.z, this.seed);
      const inDeepWater = currentGroundY < WATER_LEVEL - floatOff;
      if (inDeepWater) {
        a.pos.y = WATER_LEVEL - floatOff + Math.sin(now * 0.004 + a.pos.x) * 0.05;
        a.submergedTimer += dt;
        if (a.submergedTimer > 10) {
          a.hp = Math.max(0, a.hp - 8 * dt);
          if (now - a.lastDrownAt > 1200) {
            a.lastDrownAt = now;
            this.pendingEvents.push({
              id: makeId('ev'),
              kind: 'animal_hit',
              origin: a.pos,
              target: { x: a.pos.x, y: WATER_LEVEL + 0.35, z: a.pos.z },
              color: '#38bdf8',
            });
          }
          if (a.hp <= 0) {
            this.animals.delete(aid);
            continue;
          }
        }
      } else {
        a.submergedTimer = 0;
        a.pos.y = currentGroundY;
      }

      const waterSpeedMult = inDeepWater ? 0.52 : 1.0;

      // Despawn far-away non-loved animals
      let nearestPlayer: ConnectedPlayer | null = null;
      let nearestDist = Infinity;
      for (const p of alivePlayers) {
        const d = Math.hypot(p.state.pos.x - a.pos.x, p.state.pos.z - a.pos.z);
        if (d < nearestDist) {
          nearestDist = d;
          nearestPlayer = p;
        }
      }
      if (!a.inLove && !a.isBaby && nearestDist > 140 && alivePlayers.length > 0) {
        this.animals.delete(aid);
        continue;
      }

      if (a.isBaby) {
        a.growthTimer -= dt;
        if (a.growthTimer <= 0) {
          a.isBaby = false;
          a.hp = aDef.maxHp;
        }
      }

      if (a.inLove) {
        a.loveTimer -= dt;
        if (a.loveTimer <= 0) {
          a.inLove = false;
        } else {
          // Seek nearby mate of same species
          let mate: InternalAnimal | null = null;
          let mateDist = 11;
          for (const other of this.animals.values()) {
            if (other.id === a.id || other.kind !== a.kind || !other.inLove || other.isBaby) continue;
            const d = Math.hypot(other.pos.x - a.pos.x, other.pos.z - a.pos.z);
            if (d < mateDist) {
              mateDist = d;
              mate = other;
            }
          }
          if (mate) {
            if (mateDist < 1.9) {
              a.inLove = false;
              a.loveTimer = 0;
              mate.inLove = false;
              mate.loveTimer = 0;
              const bx = (a.pos.x + mate.pos.x) * 0.5 + (Math.random() - 0.5) * 0.8;
              const bz = (a.pos.z + mate.pos.z) * 0.5 + (Math.random() - 0.5) * 0.8;
              this.spawnAnimalEntity(a.kind, bx, bz, { isBaby: true });
              this.pendingEvents.push({
                id: makeId('ev'),
                kind: 'animal_breed',
                origin: { x: bx, y: getSurfaceHeight(bx, bz, this.seed), z: bz },
                target: { x: bx, y: getSurfaceHeight(bx, bz, this.seed) + 1.1, z: bz },
                color: '#f472b6',
              });
              continue;
            } else {
              const mdx = mate.pos.x - a.pos.x;
              const mdz = mate.pos.z - a.pos.z;
              a.state = 'wander';
              stepAnimalAvoidWater(
                a,
                Math.atan2(mdx, mdz),
                aDef.speed * 1.25 * waterSpeedMult * dt,
                floatOff,
                inDeepWater
              );
              continue;
            }
          }
        }
      }

      if (a.aggroTimer > 0) {
        a.aggroTimer -= dt;
        const target = a.aggroPlayerId ? this.players.get(a.aggroPlayerId) : null;
        if (target && target.state.alive) {
          if (a.state === 'chase' && aDef.aggressive) {
            const dx = target.state.pos.x - a.pos.x;
            const dz = target.state.pos.z - a.pos.z;
            const d = Math.hypot(dx, dz) || 0.001;
            if (d > 1.55) {
              stepAnimalAvoidWater(
                a,
                Math.atan2(dx, dz),
                aDef.fleeSpeed * 0.78 * waterSpeedMult * dt,
                floatOff,
                inDeepWater
              );
            } else if (now - a.lastAttackAt > 1300) {
              a.yaw = Math.atan2(dx, dz);
              a.lastAttackAt = now;
              this.applyDamageToPlayer(target, aDef.damage, a.pos);
            }
            continue;
          } else if (a.state === 'flee') {
            const dx = a.pos.x - target.state.pos.x;
            const dz = a.pos.z - target.state.pos.z;
            stepAnimalAvoidWater(
              a,
              Math.atan2(dx, dz),
              aDef.fleeSpeed * waterSpeedMult * dt,
              floatOff,
              inDeepWater
            );
            continue;
          }
        }
        if (a.aggroTimer <= 0) {
          a.aggroPlayerId = null;
          a.state = 'wander';
        }
      }

      // Passive shy flee if player sprints close to non-loved deer
      if (!a.inLove && a.kind === 'deer' && nearestPlayer && nearestDist < 5.5 && nearestPlayer.state.isSprinting) {
        a.state = 'flee';
        a.aggroPlayerId = nearestPlayer.id;
        a.aggroTimer = 3.5;
        continue;
      }

      // If animal is swimming in water, steer back toward home dry land
      if (inDeepWater) {
        a.state = 'wander';
        a.targetX = a.homeX;
        a.targetZ = a.homeZ;
      } else {
        a.moveTimer -= dt;
        if (a.moveTimer <= 0) {
          a.moveTimer = 2.5 + Math.random() * 4.5;
          if (Math.random() < 0.35) {
            a.state = 'idle';
            a.targetX = a.pos.x;
            a.targetZ = a.pos.z;
          } else {
            a.state = 'wander';
            const ang = Math.random() * Math.PI * 2;
            const r = 3 + Math.random() * 8;
            a.targetX = a.homeX + Math.cos(ang) * r;
            a.targetZ = a.homeZ + Math.sin(ang) * r;
          }
        }
      }

      if (a.state === 'wander') {
        const dx = a.targetX - a.pos.x;
        const dz = a.targetZ - a.pos.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.35) {
          const desiredYaw = Math.atan2(dx, dz);
          const spd = aDef.speed * (a.isBaby ? 0.85 : 1) * waterSpeedMult;
          const prevX = a.pos.x;
          const prevZ = a.pos.z;
          stepAnimalAvoidWater(a, desiredYaw, spd * dt, floatOff, inDeepWater);
          if (Math.hypot(a.pos.x - prevX, a.pos.z - prevZ) < 0.001) {
            a.targetX = a.pos.x;
            a.targetZ = a.pos.z;
            a.state = 'idle';
          }
        } else {
          a.state = 'idle';
        }
      }
    }

    // 5. Spawn Zombies during Night (and keep balanced cave guardians)
    const maxNightZombies = Math.min(26, 7 + this.dayCount * 4 + this.players.size * 2);
    if (night) {
      if (this.zombies.size < maxNightZombies && now - this.lastSpawnAt > 2400) {
        this.lastSpawnAt = now;
        this.spawnSurfaceZombie();
      }
    } else {
      // Daylight slowly burns roaming surface undead ONLY when out of water
      for (const [zid, z] of this.zombies.entries()) {
        if (!z.caveGuardian && !z.villageGuard && !z.inCave && !z.bossTier) {
          const touchingWater = isWaterAt(z.pos.x, z.pos.z, this.seed);
          if (!touchingWater) {
            z.hp -= 5.5 * dt;
            if (now - z.lastBurnFxAt > 1100) {
              z.lastBurnFxAt = now;
              this.pendingEvents.push({
                id: makeId('ev'),
                kind: 'zombie_hit',
                origin: z.pos,
                target: { x: z.pos.x, y: z.pos.y + 1.45, z: z.pos.z },
                color: '#f97316',
              });
            }
            if (z.hp <= 0) {
              this.zombies.delete(zid);
              this.nightSpawnedZombieIds.delete(zid);
            }
          }
        }
      }
    }

    // Replenish cave guardians slowly (cap 3 so caves stay dangerous without overwhelming)
    const caveCount = Array.from(this.zombies.values()).filter((z) => z.caveGuardian).length;
    if (caveCount < 3 && now - this.lastCaveSpawnAt > 32000) {
      this.lastCaveSpawnAt = now;
      this.spawnCaveZombies(1);
    }

    // 6. Update Zombie AI (Prioritize Player -> Water-Seeking from Sunlight -> 20% Water Speed + Buoyancy)
    for (const [zid, z] of this.zombies.entries()) {
      // Drop aggro if the engaged player runs 20m+ away after attacking
      if (z.aggroPlayerId) {
        const aggroPlayer = alivePlayers.find((p) => p.id === z.aggroPlayerId);
        if (!aggroPlayer) {
          z.aggroPlayerId = null;
        } else {
          const ad = Math.hypot(aggroPlayer.state.pos.x - z.pos.x, aggroPlayer.state.pos.z - z.pos.z);
          if (z.engagedPlayers.has(aggroPlayer.id) && ad >= 20) {
            z.engagedPlayers.set(aggroPlayer.id, { lostUntil: now + 8000 });
            z.aggroPlayerId = null;
          }
        }
      }

      // Check water buoyancy (bobbing) & 10s drowning for zombies
      const zFloatOff = z.bossTier ? 0.9 : 0.58;
      const zGroundY = getWalkableHeight(z.pos.x, z.pos.z, this.seed, z.inCave);
      const zInWater = !z.inCave && zGroundY < WATER_LEVEL - zFloatOff;
      if (zInWater) {
        z.pos.y = WATER_LEVEL - zFloatOff + Math.sin(now * 0.0042 + z.pos.x) * 0.09;
        z.submergedTimer += dt;
        if (z.submergedTimer > 10) {
          z.hp -= 9 * dt;
          if (now - z.lastDrownAt > 1250) {
            z.lastDrownAt = now;
            this.pendingEvents.push({
              id: makeId('ev'),
              kind: 'zombie_hit',
              origin: z.pos,
              target: { x: z.pos.x, y: WATER_LEVEL + 0.45, z: z.pos.z },
              color: '#38bdf8',
            });
          }
          if (z.hp <= 0) {
            this.zombies.delete(zid);
            this.nightSpawnedZombieIds.delete(zid);
            continue;
          }
        }
      } else {
        z.submergedTimer = 0;
        z.pos.y = zGroundY;
      }

      // Find nearest eligible player (respecting 20m aggro-loss cooldown)
      let nearest: ConnectedPlayer | null = null;
      let nearestDist = Infinity;
      let anyPlayerDist = Infinity;
      for (const p of alivePlayers) {
        const d = Math.hypot(p.state.pos.x - z.pos.x, p.state.pos.z - z.pos.z);
        if (d < anyPlayerDist) anyPlayerDist = d;
        const eng = z.engagedPlayers.get(p.id);
        if (eng && (eng.lostUntil > now || (d >= 20 && z.aggroPlayerId !== p.id))) {
          continue;
        }
        if (d < nearestDist) {
          nearestDist = d;
          nearest = p;
        }
      }

      if (!z.bossTier && !z.caveGuardian && !z.villageGuard && anyPlayerDist > 125 && this.players.size > 0) {
        this.zombies.delete(zid);
        this.nightSpawnedZombieIds.delete(zid);
        continue;
      }

      const stats = this.getMobStats(z);

      // Helper for daylight burning hostiles seeking water to extinguish flames when no player is prioritized
      const trySeekWaterFromSunlight = (): boolean => {
        if (night || z.caveGuardian || z.villageGuard || z.inCave || z.bossTier || zInWater) return false;
        if (isWaterAt(z.pos.x, z.pos.z, this.seed)) return true;
        const water = this.findNearestWaterTile(z.pos.x, z.pos.z, 36);
        if (!water) return false;
        const dxW = water.x - z.pos.x;
        const dzW = water.z - z.pos.z;
        const dW = Math.hypot(dxW, dzW) || 1;
        z.yaw = Math.atan2(dxW, dzW);
        z.state = 'chase';
        const cl = clampToWorldBounds(
          z.pos.x + (dxW / dW) * stats.speed * 0.85 * dt,
          z.pos.z + (dzW / dW) * stats.speed * 0.85 * dt,
          z.inCave,
          this.seed
        );
        z.pos.x = cl.x;
        z.pos.z = cl.z;
        const gy = getWalkableHeight(cl.x, cl.z, this.seed, z.inCave);
        z.pos.y = !z.inCave ? Math.max(gy, WATER_LEVEL - zFloatOff) : gy;
        return true;
      };

      // Cave & village lurkers only aggro within close range (bosses always hunt)
      if (!z.bossTier && z.caveGuardian && (!nearest || nearestDist > 22)) {
        z.state = 'stalk';
        continue;
      }
      if (!z.bossTier && z.villageGuard && !night && (!nearest || nearestDist > 16)) {
        z.state = 'stalk';
        continue;
      }

      // Daylight burning surface mobs prioritize attacking nearby players (<=22m) BEFORE seeking water
      if (!z.bossTier && !night && !z.caveGuardian && !z.villageGuard && !z.inCave) {
        if (!nearest || nearestDist > 22) {
          if (!trySeekWaterFromSunlight()) {
            z.state = 'stalk';
          }
          continue;
        }
      }

      if (!nearest) {
        if (!trySeekWaterFromSunlight()) {
          z.state = 'stalk';
        }
        continue;
      }

      const effectiveSpeed = stats.speed * (zInWater ? 0.2 : 1.0);
      const dx = nearest.state.pos.x - z.pos.x;
      const dz = nearest.state.pos.z - z.pos.z;
      const dist = Math.hypot(dx, dz) || 0.001;
      z.yaw = Math.atan2(dx, dz);

      // Check blocking structure along movement vector (translucent Blueprints never block)
      let blockedBy: StructureState | null = null;
      for (const s of this.structures.values()) {
        if (s.isBlueprint) continue;
        const sDef = STRUCTURE_DEFINITIONS[s.type];
        if (!sDef.blocksMovement) continue;
        if (s.type === 'doorway' && s.doorOpen) continue;
        if (z.bossTier && s.type.startsWith('shrine_')) continue;

        const sd = Math.hypot(s.pos.x - z.pos.x, s.pos.z - z.pos.z);
        if (sd < sDef.radius + 0.65) {
          blockedBy = s;
          if (s.type === 'spike_trap' && now - z.lastSpikeAt > 850) {
            z.lastSpikeAt = now;
            z.hp -= z.bossTier ? 12 : 24;
            if (z.hp <= 0) {
              this.zombies.delete(zid);
              this.nightSpawnedZombieIds.delete(zid);
              break;
            }
          }
          break;
        }
      }

      if (!this.zombies.has(zid)) continue;

      if (blockedBy && !stats.isRanged) {
        z.state = 'attack';
        if (now - z.lastAttackAt > stats.attackCooldown) {
          z.lastAttackAt = now;
          z.attackSeq += 1;
          blockedBy.hp -= stats.structureDamage;
          if (blockedBy.hp <= 0) {
            this.structures.delete(blockedBy.id);
            if (blockedBy.type === 'bed') {
              this.onBedDestroyed(blockedBy.id);
            }
            this.broadcast({ type: 'structure:removed', structureId: blockedBy.id });
          } else {
            this.broadcast({ type: 'structure:updated', structure: blockedBy });
          }
        }
      } else if (stats.isRanged) {
        if (dist < 4.5) {
          // Back away slowly to keep firing distance
          z.state = 'chase';
          const stepX = z.pos.x - (dx / dist) * effectiveSpeed * 0.7 * dt;
          const stepZ = z.pos.z - (dz / dist) * effectiveSpeed * 0.7 * dt;
          const clamped = clampToWorldBounds(stepX, stepZ, z.inCave, this.seed);
          z.inCave = clamped.inCave;
          z.pos.x = clamped.x;
          z.pos.z = clamped.z;
          const gy = getWalkableHeight(clamped.x, clamped.z, this.seed, z.inCave);
          z.pos.y = !z.inCave ? Math.max(gy, WATER_LEVEL - zFloatOff) : gy;
        } else if (dist > stats.attackReach) {
          z.state = 'chase';
          const stepX = z.pos.x + (dx / dist) * effectiveSpeed * dt;
          const stepZ = z.pos.z + (dz / dist) * effectiveSpeed * dt;
          const clamped = clampToWorldBounds(stepX, stepZ, z.inCave, this.seed);
          z.inCave = clamped.inCave;
          z.pos.x = clamped.x;
          z.pos.z = clamped.z;
          const gy = getWalkableHeight(clamped.x, clamped.z, this.seed, z.inCave);
          z.pos.y = !z.inCave ? Math.max(gy, WATER_LEVEL - zFloatOff) : gy;
        } else {
          z.state = 'attack';
          if (now - z.lastAttackAt > stats.attackCooldown) {
            z.lastAttackAt = now;
            z.attackSeq += 1;
            this.pendingEvents.push({
              id: makeId('ev'),
              kind: 'projectile',
              origin: { x: z.pos.x, y: z.pos.y + 1.35, z: z.pos.z },
              target: { x: nearest.state.pos.x, y: nearest.state.pos.y + 1.15, z: nearest.state.pos.z },
              color: '#22c55e',
            });
            this.applyDamageToPlayer(nearest, stats.damage, z.pos);
          }
        }
      } else if (dist > stats.attackReach) {
        z.state = 'chase';
        const stepX = z.pos.x + (dx / dist) * effectiveSpeed * dt;
        const stepZ = z.pos.z + (dz / dist) * effectiveSpeed * dt;
        const clamped = clampToWorldBounds(stepX, stepZ, z.inCave, this.seed);
        z.inCave = clamped.inCave;
        z.pos.x = clamped.x;
        z.pos.z = clamped.z;
        const gy = getWalkableHeight(clamped.x, clamped.z, this.seed, z.inCave);
        z.pos.y = !z.inCave ? Math.max(gy, WATER_LEVEL - zFloatOff) : gy;
      } else {
        z.state = 'attack';
        if (now - z.lastAttackAt > stats.attackCooldown) {
          z.lastAttackAt = now;
          z.attackSeq += 1;
          this.applyDamageToPlayer(nearest, stats.damage, z.pos);
        }
      }
    }

    // 4B. Update Villagers (Aging Lifecycle, Professions, Village Repair & Boat Travel)
    this.stepVillagers(dt, night, now);

    // 7. Broadcast world tick
    const events = this.pendingEvents;
    this.pendingEvents = [];

    this.broadcast({
      type: 'world:tick',
      dayCount: this.dayCount,
      worldTime: this.worldTime,
      isNight: night,
      weather: this.weather,
      unlockedStage: this.unlockedStage,
      players: Array.from(this.players.values()).map((p) => p.state),
      zombies: Array.from(this.zombies.values()),
      animals: Array.from(this.animals.values()).map(toPublicAnimal),
      villagers: Array.from(this.villagers.values()).map(toPublicVillager),
      boats: Array.from(this.boats.values()).map(toPublicBoat),
      gravestones: Array.from(this.gravestones.values()).map(toPublicGravestone),
      events,
    });
  }

  private findNearestWaterTile(cx: number, cz: number, maxR = 26): { x: number; z: number } | null {
    for (let r = 4; r <= maxR; r += 3) {
      for (let i = 0; i < 12; i++) {
        const ang = (i / 12) * Math.PI * 2;
        const wx = cx + Math.cos(ang) * r;
        const wz = cz + Math.sin(ang) * r;
        if (isWaterAt(wx, wz, this.seed)) {
          return { x: wx, z: wz };
        }
      }
    }
    return null;
  }

  private stepVillagers(dt: number, night: boolean, now: number): void {
    const alivePlayers = Array.from(this.players.values()).filter((p) => p.state.alive);

    for (const [vid, v] of Array.from(this.villagers.entries())) {
      // 1. Lifetime progression & generational renewal
      v.age += dt;
      const nextStage = computeLifeStage(v.age, v.maxAge);
      if (nextStage !== v.lifeStage) {
        v.lifeStage = nextStage;
        v.maxHp = nextStage === 'youth' ? 85 : nextStage === 'elder' ? 110 : 125;
        v.hp = Math.min(v.maxHp, v.hp + 20);
      }

      if (v.age >= v.maxAge) {
        if (v.boatId) {
          this.detachEntityFromBoats(v.id);
          v.boatId = null;
        }
        this.villagers.delete(vid);
        const successor = this.spawnVillagerEntity(
          v.villageId,
          v.villageName,
          v.homePos,
          v.profession,
          {
            ageFraction: 0.02,
            styleVariant: (v.styleVariant + 1) % 4,
          }
        );
        this.pendingEvents.push({
          id: makeId('ev'),
          kind: 'villager_birth',
          origin: successor.pos,
          target: { x: successor.pos.x, y: successor.pos.y + 1.5, z: successor.pos.z },
          color: '#fbbf24',
        });
        if (
          alivePlayers.some(
            (p) => Math.hypot(p.state.pos.x - v.homePos.x, p.state.pos.z - v.homePos.z) < 60
          )
        ) {
          this.broadcast({
            type: 'toast:notice',
            text: `${v.name} lived a full life in ${v.villageName} — apprentice ${successor.name} takes up the ${VILLAGER_PROFESSIONS[v.profession].title} craft!`,
            tone: 'info',
          });
        }
        continue;
      }

      // Passive village hearth healing
      if (v.hp < v.maxHp && Math.hypot(v.pos.x - v.homePos.x, v.pos.z - v.homePos.z) < 12) {
        v.hp = Math.min(v.maxHp, v.hp + 1.6 * dt);
      }

      // Check for nearby hostile threats
      let nearestThreat: InternalZombie | null = null;
      let threatDist = 11.5;
      for (const z of this.zombies.values()) {
        if (z.inCave) continue;
        const d = Math.hypot(z.pos.x - v.pos.x, z.pos.z - v.pos.z);
        if (d < threatDist) {
          threatDist = d;
          nearestThreat = z;
        }
      }

      // If riding as a PASSENGER on a player-driven (or unoccupied) boat, stay synced or retake helm when empty
      if (v.boatId) {
        const boat = this.boats.get(v.boatId);
        if (!boat) {
          v.boatId = null;
        } else if (!boat.driverId) {
          boat.passengerIds = boat.passengerIds.filter((pid) => pid !== v.id);
          boat.driverId = v.id;
          v.state = 'boating';
        } else if (boat.driverId !== v.id) {
          const idx = Math.max(0, boat.passengerIds.indexOf(v.id));
          const offsetZ = idx === 0 ? -0.78 : 0.72;
          const sinY = Math.sin(boat.yaw);
          const cosY = Math.cos(boat.yaw);
          v.pos = {
            x: boat.pos.x + sinY * offsetZ,
            y: WATER_LEVEL + 0.14,
            z: boat.pos.z + cosY * offsetZ,
          };
          v.yaw = boat.yaw;
          v.state = 'boating';
          continue;
        }
        if (v.boatId && boat && boat.driverId === v.id) {
          // Villager piloting the boat autonomously across water
          v.state = 'boating';
          const duskSoon = night || this.worldTime >= DAY_FRACTION - 0.04;
          if (duskSoon || nearestThreat) {
            // Return toward shore near homePos and disembark
            const dx = v.homePos.x - boat.pos.x;
            const dz = v.homePos.z - boat.pos.z;
            const d = Math.hypot(dx, dz) || 1;
            const nextYaw = Math.atan2(dx, dz);
            boat.yaw = nextYaw;
            const nx = boat.pos.x + (dx / d) * 3.8 * dt;
            const nz = boat.pos.z + (dz / d) * 3.8 * dt;
            if (isWaterAt(nx, nz, this.seed)) {
              boat.pos.x = nx;
              boat.pos.z = nz;
              boat.speed = 3.8;
              v.pos = { x: nx, y: WATER_LEVEL + 0.14, z: nz };
              v.yaw = nextYaw;
            } else {
              // Reached shore! Disembark cleanly
              this.detachEntityFromBoats(v.id);
              boat.speed = 0;
              v.boatId = null;
              v.pos = { x: nx, y: getSurfaceHeight(nx, nz, this.seed), z: nz };
              v.state = 'rest';
            }
            continue;
          }

          // Sail along open water & pause occasionally to fish
          v.workTimer -= dt;
          if (v.workTimer <= 0) {
            v.workTimer = 3.5 + Math.random() * 4.5;
            v.workSeq += 1;
            boat.speed = 0;
            this.pendingEvents.push({
              id: makeId('ev'),
              kind: 'fish_catch',
              origin: { x: boat.pos.x + Math.sin(boat.yaw) * 1.8, y: WATER_LEVEL, z: boat.pos.z + Math.cos(boat.yaw) * 1.8 },
              target: { x: boat.pos.x + Math.sin(boat.yaw) * 1.8, y: WATER_LEVEL + 0.35, z: boat.pos.z + Math.cos(boat.yaw) * 1.8 },
              color: '#bae6fd',
            });
            // Pick a new nearby water waypoint
            const probe = this.findNearestWaterTile(
              v.homePos.x + (Math.random() - 0.5) * 18,
              v.homePos.z + (Math.random() - 0.5) * 18,
              24
            );
            if (probe) {
              v.boatTargetX = probe.x;
              v.boatTargetZ = probe.z;
            }
          } else {
            const dx = v.boatTargetX - boat.pos.x;
            const dz = v.boatTargetZ - boat.pos.z;
            const d = Math.hypot(dx, dz);
            if (d > 1.8) {
              const targetYaw = Math.atan2(dx, dz);
              boat.yaw = targetYaw;
              const nx = boat.pos.x + (dx / d) * 3.1 * dt;
              const nz = boat.pos.z + (dz / d) * 3.1 * dt;
              if (isWaterAt(nx, nz, this.seed)) {
                boat.pos.x = nx;
                boat.pos.z = nz;
                boat.speed = 3.1;
                v.pos = { x: nx, y: WATER_LEVEL + 0.14, z: nz };
                v.yaw = targetYaw;
              } else {
                boat.speed = 0;
                const probe = this.findNearestWaterTile(boat.pos.x, boat.pos.z, 16);
                if (probe) {
                  v.boatTargetX = probe.x;
                  v.boatTargetZ = probe.z;
                }
              }
            } else {
              boat.speed = 0;
            }
          }
          continue;
        }
      }

      // 2. Defend village if threat approaches (Adults/Forgers strike zombies; youths retreat)
      if (nearestThreat) {
        if (v.lifeStage === 'youth') {
          v.state = 'rest';
          const dx = v.homePos.x - v.pos.x;
          const dz = v.homePos.z - v.pos.z;
          const d = Math.hypot(dx, dz) || 1;
          if (d > 2.2) {
            v.yaw = Math.atan2(dx, dz);
            const nx = v.pos.x + (dx / d) * 3.8 * dt;
            const nz = v.pos.z + (dz / d) * 3.8 * dt;
            v.pos = { x: nx, y: getSurfaceHeight(nx, nz, this.seed), z: nz };
          }
          continue;
        }

        v.state = 'defend';
        const dx = nearestThreat.pos.x - v.pos.x;
        const dz = nearestThreat.pos.z - v.pos.z;
        const d = Math.hypot(dx, dz) || 0.001;
        v.yaw = Math.atan2(dx, dz);
        if (d > 2.0) {
          const nx = v.pos.x + (dx / d) * 3.4 * dt;
          const nz = v.pos.z + (dz / d) * 3.4 * dt;
          if (getSurfaceHeight(nx, nz, this.seed) >= WATER_LEVEL + 0.05) {
            v.pos = { x: nx, y: getSurfaceHeight(nx, nz, this.seed), z: nz };
          }
        } else if (now - v.lastActionAt > 1100) {
          v.lastActionAt = now;
          v.workSeq += 1;
          const dmg = v.profession === 'forger' ? 22 : 14;
          nearestThreat.hp -= dmg;
          this.pendingEvents.push({
            id: makeId('ev'),
            kind: 'zombie_hit',
            origin: v.pos,
            target: { x: nearestThreat.pos.x, y: nearestThreat.pos.y + 1.1, z: nearestThreat.pos.z },
            color: '#f59e0b',
          });
          if (nearestThreat.hp <= 0) {
            this.zombies.delete(nearestThreat.id);
          }
        }
        continue;
      }

      // 3. Nighttime rest near hearth/cottage
      if (night) {
        v.state = 'rest';
        const dx = v.homePos.x - v.pos.x;
        const dz = v.homePos.z - v.pos.z;
        const d = Math.hypot(dx, dz);
        if (d > 3.6) {
          v.yaw = Math.atan2(dx, dz);
          const nx = v.pos.x + (dx / d) * 2.5 * dt;
          const nz = v.pos.z + (dz / d) * 2.5 * dt;
          v.pos = { x: nx, y: getSurfaceHeight(nx, nz, this.seed), z: nz };
        }
        continue;
      }

      // 4. Daytime Profession Routines
      if (v.profession === 'fisher') {
        // Look for an unoccupied boat near village to go sailing & fishing!
        let availableBoat: BoatState | null = null;
        let bestBoatDist = 32;
        for (const b of this.boats.values()) {
          if (b.driverId || b.passengerIds.length > 0) continue;
          const bd = Math.hypot(b.pos.x - v.pos.x, b.pos.z - v.pos.z);
          if (bd < bestBoatDist) {
            bestBoatDist = bd;
            availableBoat = b;
          }
        }

        if (availableBoat && bestBoatDist < 4.5) {
          availableBoat.driverId = v.id;
          v.boatId = availableBoat.id;
          v.state = 'boating';
          v.pos = { x: availableBoat.pos.x, y: WATER_LEVEL + 0.14, z: availableBoat.pos.z };
          v.boatTargetX = availableBoat.pos.x;
          v.boatTargetZ = availableBoat.pos.z + (Math.random() > 0.5 ? 8 : -8);
          v.workTimer = 2.0;
          continue;
        }

        if (availableBoat) {
          v.state = 'work';
          const dx = availableBoat.pos.x - v.pos.x;
          const dz = availableBoat.pos.z - v.pos.z;
          const d = Math.hypot(dx, dz) || 1;
          v.yaw = Math.atan2(dx, dz);
          const nx = v.pos.x + (dx / d) * 2.55 * dt;
          const nz = v.pos.z + (dz / d) * 2.55 * dt;
          const ny = getSurfaceHeight(nx, nz, this.seed);
          if (ny >= WATER_LEVEL - 0.65 || d < 5.5) {
            v.pos = { x: nx, y: Math.max(WATER_LEVEL + 0.02, ny), z: nz };
          }
          continue;
        }
      }

      if (v.profession === 'forger') {
        // Find village workbench and work at anvil + repair village structures
        let bench: StructureState | null = null;
        let bestD = 16;
        for (const s of this.structures.values()) {
          if (s.type === 'workbench') {
            const d = Math.hypot(s.pos.x - v.homePos.x, s.pos.z - v.homePos.z);
            if (d < bestD) {
              bestD = d;
              bench = s;
            }
          }
        }
        if (bench) {
          const tx = bench.pos.x - 1.15;
          const tz = bench.pos.z + 1.1;
          const dx = tx - v.pos.x;
          const dz = tz - v.pos.z;
          const d = Math.hypot(dx, dz);
          if (d > 0.9) {
            v.state = 'wander';
            v.yaw = Math.atan2(dx, dz);
            const nx = v.pos.x + (dx / d) * 2.1 * dt;
            const nz = v.pos.z + (dz / d) * 2.1 * dt;
            v.pos = { x: nx, y: getSurfaceHeight(nx, nz, this.seed), z: nz };
          } else {
            v.state = 'work';
            v.yaw = Math.atan2(bench.pos.x - v.pos.x, bench.pos.z - v.pos.z);
            v.workTimer -= dt;
            if (v.workTimer <= 0) {
              v.workTimer = 3.2 + Math.random() * 2.5;
              v.workSeq += 1;
              // Repair any damaged village structures within 16m
              for (const s of this.structures.values()) {
                if (
                  s.hp < s.maxHp &&
                  Math.hypot(s.pos.x - v.homePos.x, s.pos.z - v.homePos.z) < 16
                ) {
                  s.hp = Math.min(s.maxHp, s.hp + 14);
                  this.broadcast({ type: 'structure:updated', structure: s });
                  break;
                }
              }
            }
          }
          continue;
        }
      }

      // Farmer & general village patrol/work routine
      v.moveTimer -= dt;
      if (v.moveTimer <= 0) {
        v.moveTimer = 3.0 + Math.random() * 4.5;
        if (Math.random() < 0.42) {
          v.state = 'work';
          v.workSeq += 1;
          v.targetX = v.pos.x;
          v.targetZ = v.pos.z;
        } else {
          v.state = 'wander';
          const ang = Math.random() * Math.PI * 2;
          const rad = 2.5 + Math.random() * 8.5;
          v.targetX = v.homePos.x + Math.cos(ang) * rad;
          v.targetZ = v.homePos.z + Math.sin(ang) * rad;
        }
      }

      if (v.state === 'wander') {
        const dx = v.targetX - v.pos.x;
        const dz = v.targetZ - v.pos.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.4) {
          v.yaw = Math.atan2(dx, dz);
          const nx = v.pos.x + (dx / d) * 1.95 * dt;
          const nz = v.pos.z + (dz / d) * 1.95 * dt;
          const ny = getSurfaceHeight(nx, nz, this.seed);
          if (ny >= WATER_LEVEL + 0.08 && !isPointInCave(nx, nz, this.seed)) {
            v.pos = { x: nx, y: ny, z: nz };
          } else {
            v.state = 'work';
          }
        } else {
          v.state = 'work';
        }
      }
    }
  }

  private sendTo(ws: WebSocket, msg: ServerMessage): void {
    if (ws.readyState === 1) {
      ws.send(JSON.stringify(msg));
    }
  }

  private broadcast(msg: ServerMessage): void {
    const payload = JSON.stringify(msg);
    for (const p of this.players.values()) {
      if (p.ws.readyState === 1) {
        p.ws.send(payload);
      }
    }
  }
}
