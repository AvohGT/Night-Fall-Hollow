export type ResourceType =
  | 'wood'
  | 'stone'
  | 'fiber'
  | 'coal'
  | 'copper'
  | 'iron'
  | 'crystal'
  | 'hide';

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
  | 'wood_shield'
  | 'iron_shield'
  | 'armor_leather'
  | 'armor_copper'
  | 'armor_iron'
  | 'armor_cobalt'
  | 'berries'
  | 'raw_meat'
  | 'cooked_meat'
  | 'jerky'
  | 'hearty_stew'
  | 'fishing_rod'
  | 'raw_fish'
  | 'cooked_fish'
  | 'boat'
  | 'totem_t1'
  | 'totem_t2'
  | 'totem_t3'
  | 'boss_heart_t1'
  | 'boss_heart_t2'
  | 'boss_heart_t3'
  | 'upgrade_stone'
  | 'blueprint_foundation'
  | 'blueprint_wall'
  | 'blueprint_doorway'
  | 'blueprint_window_wall'
  | 'blueprint_roof'
  | 'blueprint_stairs'
  | 'blueprint_campfire'
  | 'blueprint_torch_post'
  | 'blueprint_workbench'
  | 'blueprint_bed'
  | 'blueprint_spike_trap';

export type StructureType =
  | 'foundation'
  | 'wall'
  | 'doorway'
  | 'window_wall'
  | 'roof'
  | 'stairs'
  | 'campfire'
  | 'torch_post'
  | 'workbench'
  | 'spike_trap'
  | 'bed'
  | 'shrine_t1'
  | 'shrine_t2'
  | 'shrine_t3';

export type WeatherType = 'clear' | 'breeze' | 'rain' | 'storm' | 'snow';

export type ClimateZone = 'temperate' | 'boreal' | 'arid' | 'highland';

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
  | 'spitter'
  | 'stalker'
  | 'howler'
  | 'golem'
  | 'boss_t1'
  | 'boss_t2'
  | 'boss_t3';

export type AnimalKind = 'chicken' | 'deer' | 'boar';

export interface AnimalState {
  id: string;
  kind: AnimalKind;
  pos: Vec3;
  yaw: number;
  hp: number;
  maxHp: number;
  isBaby: boolean;
  inLove: boolean;
  state: 'idle' | 'wander' | 'flee' | 'chase';
}

export type VillagerProfession = 'fisher' | 'farmer' | 'forger';
export type VillagerLifeStage = 'youth' | 'adult' | 'elder';
export type VillagerActivityState = 'work' | 'wander' | 'rest' | 'boating' | 'defend';

export interface VillagerState {
  id: string;
  name: string;
  villageId: string;
  profession: VillagerProfession;
  lifeStage: VillagerLifeStage;
  age: number;
  maxAge: number;
  styleVariant: number;
  pos: Vec3;
  yaw: number;
  hp: number;
  maxHp: number;
  state: VillagerActivityState;
  boatId: string | null;
  workSeq: number;
}

export interface BoatState {
  id: string;
  kind: 'rowboat';
  pos: Vec3;
  yaw: number;
  speed: number;
  driverId: string | null;
  passengerIds: string[];
  hp: number;
  maxHp: number;
}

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
  hunger: number;
  oxygen: number;
  boatId?: string | null;
  alive: boolean;
  respawnTimer: number;
  respawnBedId?: string | null;
  sleeping?: boolean;
  sleepProgress?: number;
  equippedItem: ItemId;
  equippedShield: ItemId | null;
  equippedArmor: ItemId | null;
  isBlocking: boolean;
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
  isBlueprint?: boolean;
  contributed?: Partial<Record<ResourceType, number>>;
  cooking?: {
    recipeId: ItemId;
    startedAt: number;
    durationMs: number;
    ready: boolean;
    ownerId?: string;
  } | null;
  claimedBy?: string | null;
  claimedByName?: string | null;
}

export interface GravestoneSummary {
  id: string;
  ownerId: string;
  ownerName: string;
  ownerColor: string;
  pos: Vec3;
  rotY: number;
  hp: number;
  maxHp: number;
}

export interface GravestoneState extends GravestoneSummary {
  resources: InventoryResources;
  items: Partial<Record<ItemId, number>>;
  equippedArmor: ItemId | null;
  equippedShield: ItemId | null;
  hotbarSnapshot: HotbarEntry[];
  createdAt: number;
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
  hotbar?: HotbarEntry[];
}

export interface CombatEvent {
  id: string;
  kind:
    | 'melee'
    | 'projectile'
    | 'zombie_hit'
    | 'harvest'
    | 'explosion'
    | 'shield_block'
    | 'player_hurt'
    | 'animal_hit'
    | 'animal_breed'
    | 'cook'
    | 'fish_catch'
    | 'villager_trade'
    | 'villager_birth'
    | 'boat_splash'
    | 'gravestone_spawn'
    | 'gravestone_break'
    | 'bed_sleep'
    | 'lightning';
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
  unlockedStage?: number;
  player: {
    pos: Vec3;
    yaw: number;
    pitch: number;
    hp: number;
    hunger?: number;
    stamina?: number;
    kills: number;
    inCave: boolean;
    equippedItem: ItemId;
    equippedShield?: ItemId | null;
    equippedArmor?: ItemId | null;
    flashlightOn: boolean;
    inventory: PlayerInventory;
  };
  structures: StructureState[];
  nodes: ResourceNodeState[];
  zombies: Array<ZombieState & { inCave?: boolean; caveGuardian?: boolean; villageGuard?: boolean }>;
  animals?: Array<AnimalState & { growthTimer?: number }>;
  villagers?: Array<VillagerState & { homePos: Vec3; villageName?: string }>;
  boats?: BoatState[];
  gravestones?: GravestoneState[];
  weather?: WeatherType;
  respawnPos?: Vec3 | null;
  respawnBedId?: string | null;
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
  weather: WeatherType;
  unlockedStage: number;
  players: PlayerState[];
  zombies: ZombieState[];
  animals: AnimalState[];
  villagers: VillagerState[];
  boats: BoatState[];
  gravestones: GravestoneSummary[];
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
  | { type: 'room:reconnect'; roomCode: string; name: string; clientId: string; password?: string }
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
      isBlocking: boolean;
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
      action:
        | 'toggle_door'
        | 'repair'
        | 'demolish'
        | 'upgrade_workbench'
        | 'fill_blueprint'
        | 'collect_cooked';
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
      type: 'cook:item';
      itemId: ItemId;
      structureId?: string;
    }
  | {
      type: 'player:equip_gear';
      itemId: ItemId;
    }
  | {
      type: 'player:eat_food';
      itemId: ItemId;
    }
  | {
      type: 'animal:feed';
      animalId: string;
    }
  | {
      type: 'villager:interact';
      villagerId: string;
    }
  | {
      type: 'boat:deploy';
      pos: Vec3;
      yaw: number;
    }
  | {
      type: 'boat:board';
      boatId: string;
    }
  | {
      type: 'boat:disembark';
      pos: Vec3;
    }
  | {
      type: 'boat:control';
      boatId: string;
      pos: Vec3;
      yaw: number;
      speed: number;
    }
  | {
      type: 'fish:catch';
      pos: Vec3;
    }
  | {
      type: 'player:use_medkit';
    }
  | {
      type: 'player:sync_hotbar';
      hotbar: HotbarEntry[];
    }
  | {
      type: 'bed:sleep_start';
      bedId: string;
    }
  | {
      type: 'bed:sleep_stop';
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
      reconnected?: boolean;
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
      weather: WeatherType;
      unlockedStage?: number;
      players: PlayerState[];
      zombies: ZombieState[];
      animals: AnimalState[];
      villagers: VillagerState[];
      boats: BoatState[];
      gravestones: GravestoneSummary[];
      events: CombatEvent[];
    }
  | {
      type: 'inventory:sync';
      inventory: PlayerInventory;
    }
  | {
      type: 'gravestone:restored';
      hotbar: HotbarEntry[];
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
