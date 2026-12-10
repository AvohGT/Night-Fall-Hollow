export type ResourceType =
  | 'wood'
  | 'stone'
  | 'fiber'
  | 'coal'
  | 'copper'
  | 'iron'
  | 'crystal';

export type ItemId =
  | 'hands'
  | 'wood_hatchet'
  | 'wood_pickaxe'
  | 'wood_spear'
  | 'hatchet'
  | 'stone_pickaxe'
  | 'bow'
  | 'arrow'
  | 'copper_pickaxe'
  | 'spear'
  | 'torch'
  | 'pickaxe'
  | 'battleaxe'
  | 'crossbow'
  | 'bolt'
  | 'crystal_blade'
  | 'rifle'
  | 'ammo'
  | 'medkit'
  | 'totem_t1'
  | 'totem_t2'
  | 'totem_t3'
  | 'upgrade_stone';

export type StructureType =
  | 'foundation'
  | 'wall'
  | 'doorway'
  | 'window_wall'
  | 'roof'
  | 'campfire'
  | 'torch_post'
  | 'workbench'
  | 'spike_trap'
  | 'shrine_t1'
  | 'shrine_t2'
  | 'shrine_t3';

export type HotbarEntry =
  | { kind: 'item'; id: ItemId }
  | { kind: 'build'; type: StructureType };

export type BiomeId =
  | 'meadow'
  | 'pine_forest'
  | 'autumn_grove'
  | 'highland_scrub'
  | 'alpine_cavern';

export type RoomMode = 'solo' | 'public' | 'lan' | 'private';

export interface PublicRoomSummary {
  code: string;
  roomName: string;
  hostName: string;
  mode: 'public' | 'lan';
  players: number;
  maxPlayers: number;
  dayCount: number;
  isNight: boolean;
  hasPassword: boolean;
}

export type ZombieVariant =
  | 'shambler'
  | 'runner'
  | 'brute'
  | 'boss_t1'
  | 'boss_t2'
  | 'boss_t3';

export type ResourceNodeKind =
  | 'pine_tree'
  | 'oak_tree'
  | 'birch_tree'
  | 'scrub_tree'
  | 'boulder'
  | 'supply_crate'
  | 'coal_vein'
  | 'copper_vein'
  | 'iron_vein'
  | 'crystal_vein'
  | 'fiber_bush';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface PlayerState {
  id: string;
  name: string;
  color: string;
  pos: Vec3;
  yaw: number;
  pitch: number;
  hp: number;
  maxHp: number;
  stamina: number;
  alive: boolean;
  respawnTimer: number;
  equippedItem: ItemId;
  flashlightOn: boolean;
  swingSeq: number;
  isMoving: boolean;
  isSprinting: boolean;
  kills: number;
  voiceSpeaking?: boolean;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderColor: string;
  text: string;
  timestamp: number;
  system?: boolean;
}

export interface VoiceSignalPayload {
  kind: 'offer' | 'answer' | 'ice';
  sdp?: { type: 'offer' | 'answer'; sdp?: string };
  candidate?: {
    candidate?: string;
    sdpMid?: string | null;
    sdpMLineIndex?: number | null;
    usernameFragment?: string | null;
  };
}

export interface ZombieState {
  id: string;
  variant: ZombieVariant;
  pos: Vec3;
  yaw: number;
  hp: number;
  maxHp: number;
  state: 'stalk' | 'chase' | 'attack';
  attackSeq: number;
  bossTier?: 1 | 2 | 3;
  bossName?: string;
}

export interface StructureState {
  id: string;
  type: StructureType;
  pos: Vec3;
  rotY: number;
  hp: number;
  maxHp: number;
  ownerId: string;
  doorOpen: boolean;
  level?: number;
}

export interface ResourceNodeState {
  id: string;
  kind: ResourceNodeKind;
  pos: Vec3;
  scale: number;
  rotY: number;
  hp: number;
  maxHp: number;
  depleted: boolean;
  inCave: boolean;
}

export type InventoryResources = Record<ResourceType, number>;

export interface PlayerInventory {
  resources: InventoryResources;
  items: Partial<Record<ItemId, number>>;
}

export interface CombatEvent {
  id: string;
  kind: 'melee' | 'projectile' | 'zombie_hit' | 'harvest' | 'explosion';
  origin: Vec3;
  target: Vec3;
  color: string;
  playerId?: string;
}

export interface SavedWorldData {
  id: string;
  name: string;
  seed: number;
  dayCount: number;
  worldTime: number;
  savedAt: number;
  player: {
    pos: Vec3;
    yaw: number;
    pitch: number;
    hp: number;
    stamina: number;
    kills: number;
    inCave: boolean;
    equippedItem: ItemId;
    flashlightOn: boolean;
    inventory: PlayerInventory;
  };
  structures: StructureState[];
  nodes: ResourceNodeState[];
  zombies: Array<ZombieState & { inCave?: boolean; caveGuardian?: boolean; villageGuard?: boolean }>;
  generatedChunks?: string[];
}

export interface WorldSnapshot {
  roomCode: string;
  worldId: string;
  roomName: string;
  mode: RoomMode;
  hostId: string;
  hasPassword: boolean;
  bannedNames?: string[];
  seed: number;
  dayCount: number;
  worldTime: number;
  isNight: boolean;
  players: PlayerState[];
  zombies: ZombieState[];
  structures: StructureState[];
  nodes: ResourceNodeState[];
  chatHistory?: ChatMessage[];
}

export type ClientMessage =
  | {
      type: 'room:create';
      name: string;
      mode?: RoomMode;
      roomName?: string;
      password?: string;
      clientId?: string;
      worldId?: string;
      savedWorld?: SavedWorldData;
    }
  | { type: 'room:join'; roomCode: string; name: string; password?: string; clientId?: string }
  | { type: 'room:quick_join'; name: string; clientId?: string }
  | { type: 'room:save_and_quit' }
  | { type: 'host:kick_player'; targetId: string }
  | { type: 'host:ban_player'; targetId: string }
  | { type: 'host:unban_player'; nameKey: string }
  | { type: 'host:set_password'; password: string }
  | { type: 'world:set_paused'; paused: boolean }
  | { type: 'world:request_save' }
  | {
      type: 'player:input';
      pos: Vec3;
      yaw: number;
      pitch: number;
      equippedItem: ItemId;
      flashlightOn: boolean;
      isMoving: boolean;
      isSprinting: boolean;
    }
  | {
      type: 'player:attack';
      origin: Vec3;
      dir: Vec3;
      itemId: ItemId;
    }
  | {
      type: 'build:place';
      structureType: StructureType;
      pos: Vec3;
      rotY: number;
    }
  | {
      type: 'build:interact';
      structureId: string;
      action: 'toggle_door' | 'repair' | 'demolish' | 'upgrade_workbench';
    }
  | {
      type: 'boss:summon';
      totemId: 'totem_t1' | 'totem_t2' | 'totem_t3';
      pos: Vec3;
      rotY: number;
    }
  | {
      type: 'craft:item';
      itemId: ItemId;
    }
  | {
      type: 'player:use_medkit';
    }
  | {
      type: 'player:respawn';
    }
  | {
      type: 'world:skip_to_dusk';
    }
  | {
      type: 'chat:send';
      text: string;
    }
  | {
      type: 'voice:status';
      speaking: boolean;
    }
  | {
      type: 'voice:signal';
      targetId: string;
      signal: VoiceSignalPayload;
    };

export type ServerMessage =
  | {
      type: 'room:joined';
      playerId: string;
      snapshot: WorldSnapshot;
      inventory: PlayerInventory;
    }
  | {
      type: 'room:error';
      message: string;
      code?: 'PASSWORD_REQUIRED' | 'INVALID_PASSWORD' | 'BANNED' | 'FULL' | 'NOT_FOUND';
      roomCode?: string;
    }
  | {
      type: 'room:kicked';
      reason: string;
      banned: boolean;
    }
  | {
      type: 'room:host_updated';
      hostId: string;
      hasPassword: boolean;
      bannedNames: string[];
    }
  | {
      type: 'room:saved_and_left';
      savedWorld?: SavedWorldData;
    }
  | {
      type: 'world:save_data';
      savedWorld: SavedWorldData;
    }
  | {
      type: 'world:pause_state';
      paused: boolean;
    }
  | {
      type: 'world:tick';
      dayCount: number;
      worldTime: number;
      isNight: boolean;
      players: PlayerState[];
      zombies: ZombieState[];
      events: CombatEvent[];
    }
  | {
      type: 'inventory:sync';
      inventory: PlayerInventory;
    }
  | {
      type: 'structure:placed';
      structure: StructureState;
    }
  | {
      type: 'structure:updated';
      structure: StructureState;
    }
  | {
      type: 'structure:removed';
      structureId: string;
    }
  | {
      type: 'node:updated';
      node: ResourceNodeState;
    }
  | {
      type: 'nodes:batch';
      nodes: ResourceNodeState[];
    }
  | {
      type: 'toast:notice';
      text: string;
      tone: 'info' | 'warn' | 'success';
    }
  | {
      type: 'chat:message';
      message: ChatMessage;
    }
  | {
      type: 'voice:peer_status';
      playerId: string;
      speaking: boolean;
    }
  | {
      type: 'voice:signal';
      fromId: string;
      fromName: string;
      signal: VoiceSignalPayload;
    };
