import type { WebSocket } from 'ws';
import {
  BOSS_DEFINITIONS,
  ITEM_DEFINITIONS,
  NODE_REQUIRED_MINING_POWER,
  RESOURCE_LABELS,
  STRUCTURE_DEFINITIONS,
  WORKBENCH_LEVEL_NAMES,
} from '../shared/recipes.ts';
import type {
  ChatMessage,
  ClientMessage,
  CombatEvent,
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
  ZombieState,
  ZombieVariant,
} from '../shared/types.ts';
import {
  CAVE_END_Z,
  CAVE_MOUTH_Z,
  CHUNK_SIZE,
  clampToWorldBounds,
  DAY_FRACTION,
  getBiomeAt,
  getCaveCenterX,
  getCaveFloorHeight,
  getCaveHalfWidth,
  getChunkKey,
  getRiverDepression,
  getSurfaceHeight,
  getWalkableHeight,
  isNightTime,
  isPointInCave,
  VILLAGE_SITES,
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
  inCave: boolean;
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
  inCave: boolean;
  caveGuardian: boolean;
  villageGuard?: boolean;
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
  public paused = false;
  public createdAt = Date.now();

  private password = '';
  private banRecords = new Map<string, BanRecord>();
  private generatedChunks = new Set<string>();
  private players = new Map<string, ConnectedPlayer>();
  private savedPlayers = new Map<string, { inventory: PlayerInventory; pos: Vec3; inCave: boolean; kills: number }>();
  private savedSoloPlayer: SavedWorldData['player'] | null = null;
  private zombies = new Map<string, InternalZombie>();
  private structures = new Map<string, StructureState>();
  private nodes = new Map<string, InternalNode>();
  private pendingEvents: CombatEvent[] = [];
  private chatHistory: ChatMessage[] = [];
  private lastSpawnAt = 0;
  private lastCaveSpawnAt = 0;
  private wasNight = false;
  private tickCount = 0;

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
    for (let cx = -CORE_CHUNK_HALF_SPAN; cx <= CORE_CHUNK_HALF_SPAN; cx++) {
      for (let cz = -CORE_CHUNK_HALF_SPAN; cz <= CORE_CHUNK_HALF_SPAN; cz++) {
        this.generatedChunks.add(getChunkKey(cx, cz));
      }
    }
  }

  private restoreSavedWorld(saved: SavedWorldData): void {
    this.dayCount = saved.dayCount || 1;
    this.worldTime = typeof saved.worldTime === 'number' ? saved.worldTime : 0.08;
    this.wasNight = isNightTime(this.worldTime);
    this.savedSoloPlayer = saved.player;

    if (saved.generatedChunks && saved.generatedChunks.length > 0) {
      for (const key of saved.generatedChunks) {
        this.generatedChunks.add(key);
      }
    } else {
      this.markCoreChunksGenerated();
    }

    for (const s of saved.structures || []) {
      this.structures.set(s.id, { ...s, pos: { ...s.pos } });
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
        inCave: Boolean(z.inCave),
        caveGuardian: Boolean(z.caveGuardian),
        villageGuard: Boolean(z.villageGuard),
      });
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
    return this.players.size >= this.maxPlayers;
  }

  public isEmpty(): boolean {
    return this.players.size === 0;
  }

  private populateWorld(): void {
    const rng = createRng(this.seed);

    // 1. Starter hearth campfire near spawn clearing
    const campY = getSurfaceHeight(0, 2, this.seed);
    this.structures.set('starter_camp', {
      id: 'starter_camp',
      type: 'campfire',
      pos: { x: 0, y: campY, z: 2 },
      rotY: 0,
      hp: 140,
      maxHp: 140,
      ownerId: 'world',
      doorOpen: false,
    });

    // Starter lantern post marking the northern cave path
    const guideY = getSurfaceHeight(0, -14, this.seed);
    this.structures.set('cave_beacon', {
      id: 'cave_beacon',
      type: 'torch_post',
      pos: { x: 3.5, y: guideY, z: -14 },
      rotY: 0,
      hp: 150,
      maxHp: 150,
      ownerId: 'world',
      doorOpen: false,
    });

    // 2. Rare Abandoned Villages (sparse, rewarding landmarks in distant biomes)
    let crateIdx = 0;
    let vZomIdx = 0;
    for (let vi = 0; vi < VILLAGE_SITES.length; vi++) {
      const site = VILLAGE_SITES[vi];
      const baseY = getSurfaceHeight(site.x, site.z, this.seed);

      const addVillagePart = (
        suffix: string,
        type: StructureType,
        dx: number,
        dz: number,
        rotY: number,
        dy = 0,
        hpFrac = 0.78,
        doorOpen = false
      ) => {
        const def = STRUCTURE_DEFINITIONS[type];
        const px = site.x + dx;
        const pz = site.z + dz;
        const py = dy !== 0 ? baseY + dy : getSurfaceHeight(px, pz, this.seed);
        this.structures.set(`vil_${site.id}_${suffix}`, {
          id: `vil_${site.id}_${suffix}`,
          type,
          pos: { x: px, y: py, z: pz },
          rotY,
          hp: Math.round(def.maxHp * hpFrac),
          maxHp: def.maxHp,
          ownerId: 'world',
          doorOpen,
        });
      };

      // Primary ruined cabin (4m x 4m)
      addVillagePart('f1', 'foundation', 0, 0, 0, 0, 0.8);
      addVillagePart('w1', 'wall', 0, -2, 0, 0.46, 0.72);
      addVillagePart('w2', 'window_wall', -2, 0, Math.PI / 2, 0.46, 0.75);
      addVillagePart('w3', 'window_wall', 2, 0, Math.PI / 2, 0.46, 0.7);
      addVillagePart('d1', 'doorway', 0, 2, 0, 0.46, 0.75, true);
      addVillagePart('r1', 'roof', 0, 0, 0, 3.36, 0.72);

      // Secondary side shed / porch + workbench or lantern post
      addVillagePart('f2', 'foundation', 5.2, -1.5, 0, 0, 0.74);
      addVillagePart('w4', 'wall', 5.2, -3.5, 0, 0.46, 0.68);
      addVillagePart('w5', 'wall', 7.2, -1.5, Math.PI / 2, 0.46, 0.65);
      addVillagePart('r2', 'roof', 5.2, -1.5, Math.PI / 2, 3.36, 0.7);
      addVillagePart('bench', vi === 0 ? 'workbench' : 'campfire', 5.2, -1.5, 0.3, 0.47, 0.85);
      addVillagePart('lantern', 'torch_post', -3.2, 3.4, -0.4, 0, 0.85);

      // 3 Lootable Supply Crates around the outpost
      const crateOffsets: Array<[number, number]> = [
        [0.4, -0.5],
        [5.6, -2.1],
        [-3.4, -2.6],
      ];
      for (const [cxOff, czOff] of crateOffsets) {
        const cx = site.x + cxOff;
        const cz = site.z + czOff;
        const cy = Math.abs(cxOff) < 2 && Math.abs(czOff) < 2 ? baseY + 0.47 : getSurfaceHeight(cx, cz, this.seed);
        const id = `node_crate_${crateIdx++}`;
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
      }

      // 2 Village Lurkers guarding the abandoned settlement
      for (let zi = 0; zi < 2; zi++) {
        const zAngle = rng() * Math.PI * 2;
        const zx = site.x + Math.cos(zAngle) * (4.5 + rng() * 4);
        const zz = site.z + Math.sin(zAngle) * (4.5 + rng() * 4);
        const zy = getSurfaceHeight(zx, zz, this.seed);
        const zid = `vzom_${vZomIdx++}`;
        const variant: ZombieVariant = zi === 1 && vi === 1 ? 'runner' : 'shambler';
        const maxHp = variant === 'runner' ? 65 : 95;
        this.zombies.set(zid, {
          id: zid,
          variant,
          pos: { x: zx, y: zy, z: zz },
          yaw: rng() * Math.PI * 2,
          hp: maxHp,
          maxHp,
          state: 'stalk',
          attackSeq: 0,
          lastAttackAt: 0,
          lastSpikeAt: 0,
          inCave: false,
          caveGuardian: false,
          villageGuard: true,
        });
      }
    }

    const isClearLocation = (x: number, z: number): boolean => {
      if (getRiverDepression(x, z) > 0.2) return false;
      for (const v of VILLAGE_SITES) {
        if (Math.hypot(x - v.x, z - v.z) < 13.5) return false;
      }
      return true;
    };

    // 3. Biome-specific Forest Trees (Pine, Oak, Birch, Scrub)
    let placedTrees = 0;
    let attempts = 0;
    while (placedTrees < 105 && attempts < 750) {
      attempts++;
      const angle = rng() * Math.PI * 2;
      const dist = 14 + rng() * 84;
      const x = Math.cos(angle) * dist;
      const z = Math.sin(angle) * dist;

      // Keep cave approach, mountain ridge, river bed, and villages clear of trees
      if (z < -12 && Math.abs(x) < 12) continue;
      if (z < -26) continue;
      if (!isClearLocation(x, z)) continue;

      const biome = getBiomeAt(x, z, this.seed);
      let kind: ResourceNodeKind = 'pine_tree';
      if (biome === 'pine_forest') {
        kind = rng() > 0.2 ? 'pine_tree' : 'oak_tree';
      } else if (biome === 'autumn_grove') {
        kind = rng() > 0.32 ? 'birch_tree' : 'oak_tree';
      } else if (biome === 'highland_scrub') {
        if (rng() < 0.28) continue; // More open dry scrubland
        kind = rng() > 0.2 ? 'scrub_tree' : 'oak_tree';
      } else {
        kind = rng() > 0.45 ? 'oak_tree' : rng() > 0.5 ? 'birch_tree' : 'pine_tree';
      }

      const y = getSurfaceHeight(x, z, this.seed);
      const id = `node_tree_${placedTrees}`;
      this.nodes.set(id, {
        id,
        kind,
        pos: { x, y, z },
        scale: 0.85 + rng() * 0.45,
        rotY: rng() * Math.PI * 2,
        hp: kind === 'scrub_tree' ? 75 : 100,
        maxHp: kind === 'scrub_tree' ? 75 : 100,
        depleted: false,
        inCave: false,
        respawnAt: 0,
      });
      placedTrees++;
    }

    // 4. Surface granite boulders & fiber bushes
    let rockCount = 0;
    for (let i = 0; i < 60 && rockCount < 38; i++) {
      const angle = rng() * Math.PI * 2;
      const dist = 10 + rng() * 82;
      const x = Math.cos(angle) * dist;
      const z = Math.sin(angle) * dist;
      if (z < -24 && Math.abs(x) < 10) continue;
      if (!isClearLocation(x, z)) continue;
      const y = getSurfaceHeight(x, z, this.seed);
      const id = `node_rock_${rockCount++}`;
      this.nodes.set(id, {
        id,
        kind: 'boulder',
        pos: { x, y, z },
        scale: 0.8 + rng() * 0.55,
        rotY: rng() * Math.PI * 2,
        hp: 110,
        maxHp: 110,
        depleted: false,
        inCave: false,
        respawnAt: 0,
      });
    }

    let bushCount = 0;
    for (let i = 0; i < 60 && bushCount < 34; i++) {
      const angle = rng() * Math.PI * 2;
      const dist = 8 + rng() * 76;
      const x = Math.cos(angle) * dist;
      const z = Math.sin(angle) * dist;
      if (z < -24) continue;
      if (!isClearLocation(x, z)) continue;
      const y = getSurfaceHeight(x, z, this.seed);
      const id = `node_fiber_${bushCount++}`;
      this.nodes.set(id, {
        id,
        kind: 'fiber_bush',
        pos: { x, y, z },
        scale: 0.85 + rng() * 0.35,
        rotY: rng() * Math.PI * 2,
        hp: 45,
        maxHp: 45,
        depleted: false,
        inCave: false,
        respawnAt: 0,
      });
    }

    // 5. Subterranean Cave Mineral Veins (Coal, Copper, Iron, Cobalt Crystal)
    const caveZones: Array<{ zMin: number; zMax: number; kind: ResourceNodeKind; count: number; hp: number }> = [
      { zMin: -42, zMax: -26, kind: 'coal_vein', count: 7, hp: 90 },
      { zMin: -54, zMax: -32, kind: 'copper_vein', count: 9, hp: 110 },
      { zMin: -68, zMax: -38, kind: 'iron_vein', count: 11, hp: 130 },
      { zMin: -72, zMax: -50, kind: 'crystal_vein', count: 8, hp: 160 },
    ];

    let veinIdx = 0;
    for (const zone of caveZones) {
      for (let i = 0; i < zone.count; i++) {
        const z = zone.zMin + rng() * (zone.zMax - zone.zMin);
        const cx = getCaveCenterX(z);
        const hw = getCaveHalfWidth(z) - 1.4;
        // Place veins near walls or cavern pillars
        const side = rng() > 0.5 ? 1 : -1;
        const offset = (0.45 + rng() * 0.5) * hw * side;
        const x = cx + offset;
        const y = getCaveFloorHeight(x, z);
        const id = `node_vein_${veinIdx++}`;
        this.nodes.set(id, {
          id,
          kind: zone.kind,
          pos: { x, y, z },
          scale: 0.9 + rng() * 0.4,
          rotY: rng() * Math.PI * 2,
          hp: zone.hp,
          maxHp: zone.hp,
          depleted: false,
          inCave: true,
          respawnAt: 0,
        });
      }
    }

    // Spawn 2 initial cave guardians deep in the cavern
    this.spawnCaveZombies(2);
    this.markCoreChunksGenerated();
  }

  private generateChunkContent(cx: number, cz: number): ResourceNodeState[] {
    const chunkSeed = (this.seed ^ Math.imul(cx, 73856093) ^ Math.imul(cz, 19349663) ^ 0x9e3779b9) >>> 0;
    const rng = createRng(chunkSeed);
    const x0 = cx * CHUNK_SIZE;
    const z0 = cz * CHUNK_SIZE;
    const newNodes: ResourceNodeState[] = [];

    const isInsideMountainMassif = (x: number, z: number): boolean =>
      z < -18 && z > -98 && Math.abs(x) < 68;

    // Rare procedural wilderness outposts (~3.8% chance per chunk beyond starter zone)
    const centerX = x0 + CHUNK_SIZE * 0.5;
    const centerZ = z0 + CHUNK_SIZE * 0.5;
    if (
      Math.hypot(centerX, centerZ) > 155 &&
      !isInsideMountainMassif(centerX, centerZ) &&
      rng() < 0.038
    ) {
      const ox = x0 + 8 + rng() * 16;
      const oz = z0 + 8 + rng() * 16;
      const oy = getSurfaceHeight(ox, oz, this.seed);
      const prefix = `out_${cx}_${cz}`;
      const fStruct: StructureState = {
        id: `${prefix}_f`,
        type: 'foundation',
        pos: { x: ox, y: oy, z: oz },
        rotY: 0,
        hp: 260,
        maxHp: 320,
        ownerId: 'world',
        doorOpen: false,
      };
      const wStruct: StructureState = {
        id: `${prefix}_w`,
        type: 'wall',
        pos: { x: ox, y: oy + 0.46, z: oz - 2 },
        rotY: 0,
        hp: 210,
        maxHp: 260,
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
      this.structures.set(fStruct.id, fStruct);
      this.structures.set(wStruct.id, wStruct);
      this.structures.set(lanternStruct.id, lanternStruct);
      this.broadcast({ type: 'structure:placed', structure: fStruct });
      this.broadcast({ type: 'structure:placed', structure: wStruct });
      this.broadcast({ type: 'structure:placed', structure: lanternStruct });

      const crateNode: InternalNode = {
        id: `${prefix}_crate`,
        kind: 'supply_crate',
        pos: { x: ox + 0.4, y: oy + 0.47, z: oz + 0.3 },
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
    }

    // Biome-aware trees (3 to 5 attempts per chunk)
    const treeAttempts = 4 + Math.floor(rng() * 3);
    for (let i = 0; i < treeAttempts; i++) {
      const x = x0 + 2 + rng() * (CHUNK_SIZE - 4);
      const z = z0 + 2 + rng() * (CHUNK_SIZE - 4);
      if (Math.hypot(x, z) < 102) continue;
      if (isInsideMountainMassif(x, z) || getRiverDepression(x, z) > 0.2) continue;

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

    // Granite boulders & occasional surface ore outcrops
    const rockCount = 1 + Math.floor(rng() * 2);
    for (let i = 0; i < rockCount; i++) {
      const x = x0 + 3 + rng() * (CHUNK_SIZE - 6);
      const z = z0 + 3 + rng() * (CHUNK_SIZE - 6);
      if (Math.hypot(x, z) < 102) continue;
      if (isInsideMountainMassif(x, z) || getRiverDepression(x, z) > 0.2) continue;
      const roll = rng();
      const kind: ResourceNodeKind =
        roll < 0.1 ? 'copper_vein' : roll < 0.22 ? 'coal_vein' : 'boulder';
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
      if (Math.hypot(x, z) >= 102 && !isInsideMountainMassif(x, z) && getRiverDepression(x, z) <= 0.2) {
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

    const sx = soloSave ? soloSave.pos.x : saved ? saved.pos.x : Math.cos(spawnAngle) * 3.5;
    const sz = soloSave ? soloSave.pos.z : saved ? saved.pos.z : 4 + Math.sin(spawnAngle) * 2.5;
    const sy = soloSave
      ? soloSave.pos.y
      : saved
        ? saved.pos.y
        : getSurfaceHeight(sx, sz, this.seed);

    const inventory: PlayerInventory = soloSave
      ? {
          resources: { ...soloSave.inventory.resources },
          items: { ...soloSave.inventory.items },
        }
      : saved
        ? {
            resources: { ...saved.inventory.resources },
            items: { ...saved.inventory.items },
          }
        : {
            resources: {
              wood: 0,
              stone: 0,
              fiber: 0,
              coal: 0,
              copper: 0,
              iron: 0,
              crystal: 0,
            },
            items: {},
          };

    const state: PlayerState = {
      id,
      name: cleanName,
      color: PLAYER_COLORS[slotIdx],
      pos: { x: sx, y: sy, z: sz },
      yaw: soloSave ? soloSave.yaw : Math.PI,
      pitch: soloSave ? soloSave.pitch : 0,
      hp: soloSave ? Math.max(1, soloSave.hp) : 100,
      maxHp: 100,
      stamina: soloSave ? soloSave.stamina : 100,
      alive: true,
      respawnTimer: 0,
      equippedItem: soloSave ? soloSave.equippedItem : 'hands',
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
      inCave: soloSave ? soloSave.inCave : saved ? saved.inCave : false,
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
        players: Array.from(this.players.values()).map((p) => p.state),
        zombies: Array.from(this.zombies.values()),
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
    this.savedPlayers.set(p.state.name.toLowerCase(), {
      inventory: {
        resources: { ...p.inventory.resources },
        items: { ...p.inventory.items },
      },
      pos: { ...p.state.pos },
      inCave: p.inCave,
      kills: p.state.kills,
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
      savedAt: Date.now(),
      player: {
        pos: { ...p.state.pos },
        yaw: p.state.yaw,
        pitch: p.state.pitch,
        hp: p.state.hp,
        stamina: p.state.stamina,
        kills: p.state.kills,
        inCave: p.inCave,
        equippedItem: p.state.equippedItem,
        flashlightOn: p.state.flashlightOn,
        inventory: {
          resources: { ...p.inventory.resources },
          items: { ...p.inventory.items },
        },
      },
      structures: Array.from(this.structures.values()).map((s) => ({ ...s, pos: { ...s.pos } })),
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
        const clamped = clampToWorldBounds(msg.pos.x, msg.pos.z, player.inCave);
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
        player.state.flashlightOn = msg.flashlightOn;
        player.state.isMoving = msg.isMoving;
        player.state.isSprinting = msg.isSprinting;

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
          const sy = getSurfaceHeight(0, 4, this.seed);
          player.state.pos = { x: 0, y: sy, z: 4 };
          player.state.hp = player.state.maxHp;
          player.state.stamina = 100;
          player.state.alive = true;
          player.inCave = false;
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

    // 1. Check Zombie Ray Intersection
    let bestZombie: InternalZombie | null = null;
    let bestDist = def.range;

    for (const z of this.zombies.values()) {
      const zCenterY = z.pos.y + (z.bossTier ? 1.65 : 1.05);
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
      const hitRadius = z.bossTier ? 1.65 : z.variant === 'brute' ? 1.15 : 0.85;
      if (perpDist <= hitRadius) {
        bestDist = proj;
        bestZombie = z;
      }
    }

    if (def.category === 'ranged') {
      const endPos: Vec3 = {
        x: origin.x + dx * (bestZombie ? bestDist : def.range),
        y: origin.y + dy * (bestZombie ? bestDist : def.range),
        z: origin.z + dz * (bestZombie ? bestDist : def.range),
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

    if (bestZombie) {
      bestZombie.hp -= def.damage;
      // Knockback
      const kb = bestZombie.bossTier ? 0.2 : itemId === 'battleaxe' ? 1.5 : def.category === 'ranged' ? 0.5 : 0.8;
      const nextZPos = clampToWorldBounds(
        bestZombie.pos.x + dx * kb,
        bestZombie.pos.z + dz * kb,
        bestZombie.inCave
      );
      bestZombie.pos.x = nextZPos.x;
      bestZombie.pos.z = nextZPos.z;
      bestZombie.pos.y = getWalkableHeight(nextZPos.x, nextZPos.z, this.seed, nextZPos.inCave);

      this.pendingEvents.push({
        id: makeId('ev'),
        kind: 'zombie_hit',
        origin: bestZombie.pos,
        target: { x: bestZombie.pos.x, y: bestZombie.pos.y + (bestZombie.bossTier ? 1.8 : 1.2), z: bestZombie.pos.z },
        color: bestZombie.bossTier ? '#38bdf8' : '#ef4444',
        playerId: player.id,
      });

      if (bestZombie.hp <= 0) {
        this.zombies.delete(bestZombie.id);
        player.state.kills += 1;

        if (bestZombie.bossTier) {
          player.inventory.items.upgrade_stone = (player.inventory.items.upgrade_stone ?? 0) + 1;
          if (bestZombie.bossTier === 1) {
            player.inventory.resources.copper += 4;
            player.inventory.resources.coal += 3;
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
          const winText = `${player.state.name} defeated ${bestZombie.bossName ?? 'Tiered Boss'} and claimed 1 Upgrade Stone!`;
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
          // Regular zombies drop small loot
          if (Math.random() < 0.65) {
            player.inventory.resources.coal += 1;
          }
          if (bestZombie.variant === 'brute') {
            player.inventory.resources.iron += 2;
            player.inventory.resources.crystal += 1;
          }
        }
        this.sendTo(player.ws, { type: 'inventory:sync', inventory: player.inventory });
      }
      return;
    }

    // 2. If melee/tool didn't hit a zombie, check Resource Nodes within harvest range
    if (def.category !== 'ranged') {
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
          gained.iron = 2;
          gained.copper = 2;
          gained.coal = 1;
        }
        break;
      case 'fiber_bush':
        gained.fiber = 2 * mult;
        gained.wood = 1;
        break;
      case 'boulder':
        gained.stone = 2 * mult;
        if (isFinalBlow) gained.coal = 1;
        break;
      case 'coal_vein':
        gained.coal = 2 * mult;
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

    // Verify resources
    for (const [res, needed] of Object.entries(def.cost) as Array<[ResourceType, number]>) {
      if ((player.inventory.resources[res] ?? 0) < needed) {
        this.sendTo(player.ws, {
          type: 'toast:notice',
          text: `Need ${needed} ${RESOURCE_LABELS[res].name} to build ${def.name}`,
          tone: 'warn',
        });
        return;
      }
    }

    // Deduct resources
    for (const [res, needed] of Object.entries(def.cost) as Array<[ResourceType, number]>) {
      player.inventory.resources[res] -= needed;
    }

    const inCave = isPointInCave(pos.x, pos.z);
    const groundY = getWalkableHeight(pos.x, pos.z, this.seed, inCave);
    // Allow snapping roofs or walls slightly higher than ground
    const clampedY = Math.max(groundY - 0.25, Math.min(groundY + 7.2, pos.y));

    const structure: StructureState = {
      id: makeId('str'),
      type: structureType,
      pos: { x: pos.x, y: clampedY, z: pos.z },
      rotY,
      hp: def.maxHp,
      maxHp: def.maxHp,
      ownerId: player.id,
      doorOpen: false,
      ...(structureType === 'workbench' ? { level: 1 } : {}),
    };

    this.structures.set(structure.id, structure);
    this.sendTo(player.ws, { type: 'inventory:sync', inventory: player.inventory });
    this.broadcast({ type: 'structure:placed', structure });
  }

  private handleBuildInteract(
    player: ConnectedPlayer,
    structureId: string,
    action: 'toggle_door' | 'repair' | 'demolish' | 'upgrade_workbench'
  ): void {
    const s = this.structures.get(structureId);
    if (!s) return;
    const dist = Math.hypot(s.pos.x - player.state.pos.x, s.pos.z - player.state.pos.z);
    if (dist > 6.5) return;

    if (action === 'toggle_door' && s.type === 'doorway') {
      s.doorOpen = !s.doorOpen;
      this.broadcast({ type: 'structure:updated', structure: s });
    } else if (action === 'upgrade_workbench' && s.type === 'workbench') {
      const curLv = s.level ?? 1;
      if (curLv >= 4) {
        this.sendTo(player.ws, {
          type: 'toast:notice',
          text: 'Forge Workbench is already Apex Masterwork (Lv. 4)!',
          tone: 'info',
        });
        return;
      }
      const stones = player.inventory.items.upgrade_stone ?? 0;
      if (stones <= 0) {
        this.sendTo(player.ws, {
          type: 'toast:notice',
          text: 'Need 1 Upgrade Stone (defeat a Tiered Boss) to upgrade this Workbench!',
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
      player.inventory.resources.wood += 2;
      this.sendTo(player.ws, { type: 'inventory:sync', inventory: player.inventory });
      this.broadcast({ type: 'structure:removed', structureId });
    }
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
    const clampedShrine = clampToWorldBounds(pos.x, pos.z, isPointInCave(pos.x, pos.z));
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
      clampedShrine.inCave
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
      inCave: spawnRaw.inCave,
      caveGuardian: false,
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
    if (!def || def.craftAmount <= 0) return;

    let maxBenchLevel = 0;
    for (const s of this.structures.values()) {
      if (s.type === 'workbench') {
        if (Math.hypot(s.pos.x - player.state.pos.x, s.pos.z - player.state.pos.z) <= 5.5) {
          maxBenchLevel = Math.max(maxBenchLevel, s.level ?? 1);
        }
      }
    }

    const reqLevel = def.requiredWorkbenchLevel ?? (def.requiresWorkbench ? 1 : 0);
    if (reqLevel > 0 && maxBenchLevel < reqLevel) {
      const neededName = WORKBENCH_LEVEL_NAMES[reqLevel] ?? `Level ${reqLevel}`;
      this.sendTo(player.ws, {
        type: 'toast:notice',
        text:
          maxBenchLevel === 0
            ? `${def.name} requires a Forge Workbench (${neededName}) nearby!`
            : `Upgrade Forge Workbench to ${neededName} to craft ${def.name}!`,
        tone: 'warn',
      });
      return;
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

    for (const [res, needed] of Object.entries(def.cost) as Array<[ResourceType, number]>) {
      player.inventory.resources[res] -= needed;
    }

    const yieldMultiplier =
      maxBenchLevel >= 4 && (def.category === 'ammo' || def.category === 'consumable') ? 2 : 1;
    const craftedQty = def.craftAmount * yieldMultiplier;
    player.inventory.items[itemId] = (player.inventory.items[itemId] ?? 0) + craftedQty;
    if (def.category !== 'ammo' && def.category !== 'consumable' && def.category !== 'relic') {
      player.state.equippedItem = itemId;
    }

    this.sendTo(player.ws, { type: 'inventory:sync', inventory: player.inventory });
    this.sendTo(player.ws, {
      type: 'toast:notice',
      text:
        def.category === 'summon'
          ? `Crafted ${def.name} — equip & click ground to summon Boss!`
          : yieldMultiplier > 1
            ? `Crafted ${def.name} (x2 Apex Masterwork Bonus!)`
            : `Crafted ${def.name}`,
      tone: 'success',
    });
  }

  private spawnSurfaceZombie(variant?: ZombieVariant): void {
    const alivePlayers = Array.from(this.players.values()).filter((p) => p.state.alive && !p.inCave);
    const anchor =
      alivePlayers.length > 0
        ? alivePlayers[Math.floor(Math.random() * alivePlayers.length)].state.pos
        : { x: 0, y: 0, z: 0 };

    const angle = Math.random() * Math.PI * 2;
    const dist = 34 + Math.random() * 22;
    const x = anchor.x + Math.cos(angle) * dist;
    const z = anchor.z + Math.sin(angle) * dist;
    if (z < -20 && z > -98 && Math.abs(x) < 66) return; // Don't spawn inside cliff rock

    const chosen: ZombieVariant =
      variant ??
      (this.dayCount >= 2 && Math.random() < 0.16
        ? 'brute'
        : Math.random() < 0.32
          ? 'runner'
          : 'shambler');

    const maxHp = chosen === 'brute' ? 190 : chosen === 'runner' ? 65 : 95;
    const y = getSurfaceHeight(x, z, this.seed);
    const id = makeId('zom');
    this.zombies.set(id, {
      id,
      variant: chosen,
      pos: { x, y, z },
      yaw: Math.atan2(anchor.x - x, anchor.z - z),
      hp: maxHp,
      maxHp,
      state: 'stalk',
      attackSeq: 0,
      lastAttackAt: 0,
      lastSpikeAt: 0,
      inCave: false,
      caveGuardian: false,
    });
  }

  private spawnCaveZombies(count: number): void {
    for (let i = 0; i < count; i++) {
      const z = -50 - Math.random() * 18;
      const cx = getCaveCenterX(z);
      const hw = getCaveHalfWidth(z) - 2.2;
      const x = cx + (Math.random() - 0.5) * 2 * hw;
      const y = getCaveFloorHeight(x, z);
      const id = makeId('czom');
      const variant: ZombieVariant = i === 0 && this.dayCount >= 2 ? 'brute' : 'runner';
      const maxHp = variant === 'brute' ? 180 : 75;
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
        inCave: true,
        caveGuardian: true,
      });
    }
  }

  public step(dt: number): void {
    if (this.players.size === 0 || (this.mode === 'solo' && this.paused)) return;

    this.tickCount++;
    const now = Date.now();

    // 1. Advance Day/Night Cycle
    this.worldTime += dt / DAY_CYCLE_SECONDS;
    if (this.worldTime >= 1.0) {
      this.worldTime -= 1.0;
      this.dayCount += 1;
      this.broadcast({
        type: 'toast:notice',
        text: `Dawn of Day ${this.dayCount} — Sunlight scatters the surface horde!`,
        tone: 'success',
      });
    }

    const night = isNightTime(this.worldTime);
    if (night && !this.wasNight) {
      this.broadcast({
        type: 'toast:notice',
        text: `Night ${this.dayCount} has fallen — Zombies are emerging from the woods!`,
        tone: 'warn',
      });
    }
    this.wasNight = night;

    // 2. Respawn depleted resource nodes
    for (const node of this.nodes.values()) {
      if (node.depleted && now >= node.respawnAt) {
        node.depleted = false;
        node.hp = node.maxHp;
        this.broadcast({ type: 'node:updated', node });
      }
    }

    // 3. Player respawn timers & Campfire healing
    for (const p of this.players.values()) {
      if (!p.state.alive) {
        p.state.respawnTimer = Math.max(0, p.state.respawnTimer - dt);
        if (p.state.respawnTimer <= 0) {
          const sy = getSurfaceHeight(0, 4, this.seed);
          p.state.pos = { x: 0, y: sy, z: 4 };
          p.state.hp = p.state.maxHp;
          p.state.alive = true;
          p.inCave = false;
        }
        continue;
      }

      // Campfire passive warmth heal
      for (const s of this.structures.values()) {
        if (s.type === 'campfire') {
          const d = Math.hypot(s.pos.x - p.state.pos.x, s.pos.z - p.state.pos.z);
          if (d <= 5.2 && p.state.hp < p.state.maxHp) {
            p.state.hp = Math.min(p.state.maxHp, p.state.hp + 2.5 * dt);
          }
        }
      }
    }

    // 4. Spawn Zombies during Night (and keep cave guardians alive)
    const maxNightZombies = Math.min(26, 7 + this.dayCount * 4 + this.players.size * 2);
    if (night) {
      if (this.zombies.size < maxNightZombies && now - this.lastSpawnAt > 2400) {
        this.lastSpawnAt = now;
        this.spawnSurfaceZombie();
      }
    } else {
      // Daylight burns away roaming surface horde gradually (shaded lurkers & bosses survive)
      for (const [zid, z] of this.zombies.entries()) {
        if (!z.caveGuardian && !z.villageGuard && !z.inCave && !z.bossTier) {
          z.hp -= 18 * dt;
          if (z.hp <= 0) {
            this.zombies.delete(zid);
          }
        }
      }
    }

    // Replenish cave guardians slowly
    const caveCount = Array.from(this.zombies.values()).filter((z) => z.caveGuardian).length;
    if (caveCount < 2 && now - this.lastCaveSpawnAt > 25000) {
      this.lastCaveSpawnAt = now;
      this.spawnCaveZombies(1);
    }

    // 5. Update Zombie AI & despawn far-away roaming zombies in infinite world
    const alivePlayers = Array.from(this.players.values()).filter((p) => p.state.alive);

    for (const [zid, z] of this.zombies.entries()) {
      // Find nearest player
      let nearest: ConnectedPlayer | null = null;
      let nearestDist = Infinity;
      for (const p of alivePlayers) {
        const d = Math.hypot(p.state.pos.x - z.pos.x, p.state.pos.z - z.pos.z);
        if (d < nearestDist) {
          nearestDist = d;
          nearest = p;
        }
      }

      if (!z.bossTier && !z.caveGuardian && !z.villageGuard && nearestDist > 125 && this.players.size > 0) {
        this.zombies.delete(zid);
        continue;
      }

      // Cave & village lurkers only aggro within close range (bosses always hunt)
      if (!z.bossTier && z.caveGuardian && (!nearest || nearestDist > 24)) {
        z.state = 'stalk';
        continue;
      }
      if (!z.bossTier && z.villageGuard && !night && (!nearest || nearestDist > 16)) {
        z.state = 'stalk';
        continue;
      }

      if (!nearest) continue;

      const bossDef = z.bossTier ? BOSS_DEFINITIONS[z.bossTier] : null;
      const speed = bossDef
        ? bossDef.speed
        : z.variant === 'runner'
          ? 4.35
          : z.variant === 'brute'
            ? 2.15
            : 2.75;
      const attackReach = bossDef ? bossDef.attackRange : 1.55;
      const dx = nearest.state.pos.x - z.pos.x;
      const dz = nearest.state.pos.z - z.pos.z;
      const dist = Math.hypot(dx, dz) || 0.001;
      z.yaw = Math.atan2(dx, dz);

      // Check blocking structure along movement vector
      let blockedBy: StructureState | null = null;
      for (const s of this.structures.values()) {
        const sDef = STRUCTURE_DEFINITIONS[s.type];
        if (!sDef.blocksMovement) continue;
        if (s.type === 'doorway' && s.doorOpen) continue;
        // Don't let bosses get stuck immediately on their own summoning shrine right after spawn
        if (z.bossTier && s.type.startsWith('shrine_')) continue;

        const sd = Math.hypot(s.pos.x - z.pos.x, s.pos.z - z.pos.z);
        if (sd < sDef.radius + 0.65) {
          blockedBy = s;
          // Spike trap damages zombie (bosses take reduced spike damage)
          if (s.type === 'spike_trap' && now - z.lastSpikeAt > 850) {
            z.lastSpikeAt = now;
            z.hp -= z.bossTier ? 12 : 24;
            if (z.hp <= 0) {
              this.zombies.delete(zid);
              break;
            }
          }
          break;
        }
      }

      if (!this.zombies.has(zid)) continue;

      if (blockedBy) {
        z.state = 'attack';
        if (now - z.lastAttackAt > 1250) {
          z.lastAttackAt = now;
          z.attackSeq += 1;
          const dmg = bossDef ? bossDef.structureDamage : z.variant === 'brute' ? 28 : 14;
          blockedBy.hp -= dmg;
          if (blockedBy.hp <= 0) {
            this.structures.delete(blockedBy.id);
            this.broadcast({ type: 'structure:removed', structureId: blockedBy.id });
          } else {
            this.broadcast({ type: 'structure:updated', structure: blockedBy });
          }
        }
      } else if (dist > attackReach) {
        z.state = 'chase';
        const stepX = z.pos.x + (dx / dist) * speed * dt;
        const stepZ = z.pos.z + (dz / dist) * speed * dt;
        const clamped = clampToWorldBounds(stepX, stepZ, z.inCave);
        z.inCave = clamped.inCave;
        z.pos.x = clamped.x;
        z.pos.z = clamped.z;
        z.pos.y = getWalkableHeight(clamped.x, clamped.z, this.seed, z.inCave);
      } else {
        z.state = 'attack';
        if (now - z.lastAttackAt > 1100) {
          z.lastAttackAt = now;
          z.attackSeq += 1;
          const dmg = bossDef
            ? bossDef.damage
            : z.variant === 'brute'
              ? 24
              : z.variant === 'runner'
                ? 12
                : 15;
          nearest.state.hp = Math.max(0, nearest.state.hp - dmg);
          if (nearest.state.hp <= 0) {
            nearest.state.alive = false;
            nearest.state.respawnTimer = 6.0;
            this.broadcast({
              type: 'toast:notice',
              text: `${nearest.state.name} was overwhelmed by the horde! Respawning in 6s...`,
              tone: 'warn',
            });
          }
        }
      }
    }

    // 6. Broadcast world tick at ~15Hz (every 2 server steps if stepped at 30Hz, or every step at 20Hz)
    const events = this.pendingEvents;
    this.pendingEvents = [];

    this.broadcast({
      type: 'world:tick',
      dayCount: this.dayCount,
      worldTime: this.worldTime,
      isNight: night,
      players: Array.from(this.players.values()).map((p) => p.state),
      zombies: Array.from(this.zombies.values()),
      events,
    });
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
