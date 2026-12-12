import { useCallback, useEffect, useRef, useState } from 'react';
import { BLUEPRINT_TO_STRUCTURE, FOOD_PRIORITY_ORDER, ITEM_DEFINITIONS } from '../shared/recipes.ts';
import type {
  ChatMessage,
  ClientMessage,
  HotbarEntry,
  ItemId,
  PlayerInventory,
  PlayerState,
  RoomMode,
  SavedWorldData,
  ServerMessage,
  StructureState,
  StructureType,
  Vec3,
  ZombieState,
} from '../shared/types.ts';
import { ChatBox } from './components/ChatBox.tsx';
import { CraftingModal } from './components/CraftingModal.tsx';
import { GameHud } from './components/GameHud.tsx';
import { InventoryModal } from './components/InventoryModal.tsx';
import { LobbyOverlay, type GameSettings } from './components/LobbyOverlay.tsx';
import { PauseMenu } from './components/PauseMenu.tsx';
import { OfflineIndicator } from './components/PWAInstallButton.tsx';
import { TouchControls } from './components/TouchControls.tsx';
import { soundEngine } from './game/audio.ts';
import {
  GameEngine,
  type HudTelemetry,
  type PovMode,
  type QualityPreset,
} from './game/GameEngine.ts';
import { VoiceChatManager } from './game/voiceChat.ts';
import { deleteSavedWorld, loadSavedWorlds, upsertSavedWorld } from './game/worldStorage.ts';

const DEFAULT_HOTBAR: HotbarEntry[] = [
  { kind: 'item', id: 'hands' },
  { kind: 'item', id: 'wood_hatchet' },
  { kind: 'item', id: 'wood_pickaxe' },
  { kind: 'item', id: 'wood_spear' },
  { kind: 'item', id: 'bow' },
  { kind: 'item', id: 'berries' },
  { kind: 'item', id: 'medkit' },
  { kind: 'item', id: 'totem_t1' },
  { kind: 'item', id: 'blueprint_wall' },
];

function pickBestOwnedFood(inv: PlayerInventory): ItemId {
  for (const foodId of FOOD_PRIORITY_ORDER) {
    if ((inv.items[foodId] ?? 0) > 0) return foodId;
  }
  return 'berries';
}

function getRoleSlotIndex(itemId: ItemId): number {
  if (itemId === 'hands') return 0;
  if (itemId === 'wood_hatchet' || itemId === 'hatchet') return 1;
  if (
    itemId === 'wood_pickaxe' ||
    itemId === 'stone_pickaxe' ||
    itemId === 'copper_pickaxe' ||
    itemId === 'pickaxe'
  ) {
    return 2;
  }
  if (
    itemId === 'wood_spear' ||
    itemId === 'spear' ||
    itemId === 'battleaxe' ||
    itemId === 'crystal_blade'
  ) {
    return 3;
  }
  if (itemId === 'bow' || itemId === 'crossbow' || itemId === 'rifle') return 4;
  if (
    itemId === 'berries' ||
    itemId === 'raw_meat' ||
    itemId === 'cooked_meat' ||
    itemId === 'raw_fish' ||
    itemId === 'cooked_fish' ||
    itemId === 'jerky' ||
    itemId === 'hearty_stew' ||
    itemId === 'torch'
  ) {
    return 5;
  }
  if (itemId === 'medkit') return 6;
  if (
    itemId === 'boat' ||
    itemId === 'fishing_rod' ||
    itemId === 'totem_t1' ||
    itemId === 'totem_t2' ||
    itemId === 'totem_t3'
  ) {
    return 7;
  }
  if (itemId.startsWith('blueprint_') || Boolean(BLUEPRINT_TO_STRUCTURE[itemId])) {
    return 8;
  }
  return 3;
}

function buildHotbarForInventory(inv: PlayerInventory): HotbarEntry[] {
  const pickBest = (candidates: ItemId[], fallback: ItemId): ItemId => {
    for (let i = candidates.length - 1; i >= 0; i--) {
      if ((inv.items[candidates[i]] ?? 0) > 0) return candidates[i];
    }
    return fallback;
  };
  return [
    { kind: 'item', id: 'hands' },
    { kind: 'item', id: pickBest(['wood_hatchet', 'hatchet'], 'wood_hatchet') },
    {
      kind: 'item',
      id: pickBest(['wood_pickaxe', 'stone_pickaxe', 'copper_pickaxe', 'pickaxe'], 'wood_pickaxe'),
    },
    {
      kind: 'item',
      id: pickBest(['wood_spear', 'spear', 'battleaxe', 'crystal_blade'], 'wood_spear'),
    },
    { kind: 'item', id: pickBest(['bow', 'crossbow', 'rifle'], 'bow') },
    { kind: 'item', id: pickBestOwnedFood(inv) },
    { kind: 'item', id: 'medkit' },
    { kind: 'item', id: pickBest(['boat', 'fishing_rod', 'totem_t1', 'totem_t2', 'totem_t3'], 'totem_t1') },
    {
      kind: 'item',
      id: pickBest(
        [
          'blueprint_wall',
          'blueprint_foundation',
          'blueprint_doorway',
          'blueprint_window_wall',
          'blueprint_roof',
          'blueprint_stairs',
          'blueprint_workbench',
          'blueprint_campfire',
          'blueprint_bed',
          'blueprint_torch_post',
          'blueprint_spike_trap',
        ],
        'blueprint_wall'
      ),
    },
  ];
}

const EMPTY_INVENTORY: PlayerInventory = {
  resources: {
    wood: 0,
    stone: 0,
    fiber: 0,
    hide: 0,
    coal: 0,
    copper: 0,
    iron: 0,
    crystal: 0,
  },
  items: {},
};

function getOrCreateClientId(): string {
  try {
    const existing = localStorage.getItem('nh_client_id_v1');
    if (existing) return existing;
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `cid_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem('nh_client_id_v1', generated);
    return generated;
  } catch {
    return `cid_${Math.random().toString(36).slice(2, 12)}`;
  }
}

const SESSION_KEY = 'nh_active_session_v1';

interface StoredSession {
  roomCode: string;
  playerName: string;
  password?: string;
}

type ModalState =
  | null
  | { kind: 'inventory'; initialCraftOpen?: boolean }
  | { kind: 'forge'; structureId: string; level: number }
  | { kind: 'cook'; structureId: string };

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<GameEngine | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const voiceRef = useRef<VoiceChatManager | null>(null);
  const localPlayerIdRef = useRef('');
  const clientIdRef = useRef<string>(getOrCreateClientId());
  const activeSessionRef = useRef<StoredSession | null>((() => {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      return raw ? (JSON.parse(raw) as StoredSession) : null;
    } catch {
      return null;
    }
  })());
  const lastJoinMetaRef = useRef<{ playerName: string; password?: string }>({
    playerName:
      typeof localStorage !== 'undefined' ? localStorage.getItem('nh_callsign') || 'Ranger' : 'Ranger',
  });
  const intentionalLeaveRef = useRef(false);
  const isReconnectingRef = useRef(false);

  const [wsConnected, setWsConnected] = useState(false);
  const [inGame, setInGame] = useState(false);
  const [roomCode, setRoomCode] = useState('');
  const [roomMode, setRoomMode] = useState<RoomMode>('public');
  const [roomName, setRoomName] = useState('Nightfall Hollow');
  const [hostId, setHostId] = useState('');
  const [hasPassword, setHasPassword] = useState(false);
  const [bannedNames, setBannedNames] = useState<string[]>([]);
  const [passwordPromptRoom, setPasswordPromptRoom] = useState<{ code: string; name: string } | null>(
    null
  );
  const [localPlayerId, setLocalPlayerId] = useState('');
  const [lobbyError, setLobbyError] = useState<string | null>(null);
  const [savedWorlds, setSavedWorlds] = useState<SavedWorldData[]>(() => loadSavedWorlds());
  const [pauseOpen, setPauseOpen] = useState(false);
  const [savingAndQuitting, setSavingAndQuitting] = useState(false);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatOpen, setChatOpen] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(false);

  const [dayCount, setDayCount] = useState(1);
  const [worldTime, setWorldTime] = useState(0.08);
  const [isNight, setIsNight] = useState(false);
  const [unlockedStage, setUnlockedStage] = useState(1);
  const [players, setPlayers] = useState<PlayerState[]>([]);
  const [zombies, setZombies] = useState<ZombieState[]>([]);
  const [structures, setStructures] = useState<StructureState[]>([]);
  const [inventory, setInventory] = useState<PlayerInventory>(EMPTY_INVENTORY);
  const [hotbar, setHotbar] = useState<HotbarEntry[]>(DEFAULT_HOTBAR);
  const [activeIndex, setActiveIndex] = useState(0);

  const isCoarsePointer =
    typeof window !== 'undefined' &&
    (window.matchMedia?.('(pointer: coarse)').matches || navigator.maxTouchPoints > 0);

  const [settings, setSettings] = useState<GameSettings>(() => {
    const fallback: GameSettings = {
      quality: 'low',
      renderDistance: isCoarsePointer ? 80 : 104,
      defaultPov: 'first',
      touchPref: 'auto',
      gyroEnabled: false,
      muted: false,
      musicMuted: false,
      sensitivity: 1.0,
    };
    try {
      const raw = localStorage.getItem('nh_settings_v1');
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<GameSettings>;
        const rd =
          typeof parsed.renderDistance === 'number'
            ? Math.max(64, Math.min(208, Math.round(parsed.renderDistance / 8) * 8))
            : fallback.renderDistance;
        return { ...fallback, ...parsed, renderDistance: rd };
      }
    } catch {
      // Ignore storage errors
    }
    return fallback;
  });

  const [povMode, setPovMode] = useState<PovMode>(settings.defaultPov);
  const [muted, setMuted] = useState(settings.muted);
  const [musicMuted, setMusicMuted] = useState(settings.musicMuted);
  const [sprintToggled, setSprintToggled] = useState(false);
  const [touchMode, setTouchMode] = useState(() =>
    settings.touchPref === 'auto' ? isCoarsePointer : settings.touchPref === 'on'
  );
  const [qualityPreset, setQualityPreset] = useState<QualityPreset>(settings.quality);
  const [modalState, setModalState] = useState<ModalState>(null);
  const [notices, setNotices] = useState<Array<{ id: string; text: string; tone: 'info' | 'warn' | 'success' }>>([]);
  const [telemetry, setTelemetry] = useState<HudTelemetry>({
    hp: 100,
    maxHp: 100,
    hunger: 100,
    oxygen: 10,
    isSwimming: false,
    isUnderwater: false,
    fishingState: 'idle',
    equippedShield: null,
    equippedArmor: null,
    isBlocking: false,
    isSprinting: false,
    inCave: false,
    biome: 'meadow',
    nearCampfire: false,
    nearWorkbench: false,
    workbenchLevel: 0,
    nearestWorkbenchId: null,
    nearAnimalId: null,
    nearAnimalKind: null,
    nearVillagerId: null,
    nearVillagerLabel: null,
    nearBoatId: null,
    inBoat: false,
    weather: 'clear',
    sleeping: false,
    sleepProgress: 0,
    nearBedId: null,
    compassMarkers: [],
    interactPrompt: null,
    pointerLocked: false,
    pointerLockSupported: true,
    pos: { x: 0, y: 0, z: 4 },
  });

  const initialInviteCode =
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('room')?.toUpperCase() || ''
      : '';

  const pushNotice = useCallback((text: string, tone: 'info' | 'warn' | 'success' = 'info') => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setNotices((prev) => [...prev.slice(-3), { id, text, tone }]);
    setTimeout(() => {
      setNotices((prev) => prev.filter((n) => n.id !== id));
    }, 3600);
  }, []);

  const sendWs = useCallback((msg: ClientMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }, []);

  useEffect(() => {
    const voice = new VoiceChatManager(
      (targetId, signal) => sendWs({ type: 'voice:signal', targetId, signal }),
      (speaking) => sendWs({ type: 'voice:status', speaking })
    );
    voiceRef.current = voice;
    return () => {
      voice.destroy();
      voiceRef.current = null;
    };
  }, [sendWs]);

  const inventoryRef = useRef<PlayerInventory>(EMPTY_INVENTORY);
  const telemetryRef = useRef<HudTelemetry>(telemetry);
  inventoryRef.current = inventory;
  telemetryRef.current = telemetry;

  // Initialize Three.js Engine once inside isolated container ref
  useEffect(() => {
    const container = canvasMountRef.current;
    if (!container) return;

    const engine = new GameEngine(container, {
      onSendInput: (payload) => {
        sendWs({ type: 'player:input', ...payload });
      },
      onAttack: (origin: Vec3, dir: Vec3, itemId: ItemId) => {
        sendWs({ type: 'player:attack', origin, dir, itemId });
      },
      onPlaceStructure: (structureType: StructureType, pos: Vec3, rotY: number) => {
        sendWs({ type: 'build:place', structureType, pos, rotY });
      },
      onSummonBoss: (totemId, pos, rotY) => {
        sendWs({ type: 'boss:summon', totemId, pos, rotY });
      },
      onInteractStructure: (structureId: string, action) => {
        sendWs({ type: 'build:interact', structureId, action });
      },
      onBedSleepStart: (bedId: string) => {
        sendWs({ type: 'bed:sleep_start', bedId });
      },
      onBedSleepStop: () => {
        sendWs({ type: 'bed:sleep_stop' });
      },
      onUseMedkit: () => {
        const inv = inventoryRef.current;
        const tel = telemetryRef.current;
        if ((inv.items.medkit ?? 0) > 0 && tel.hp < tel.maxHp - 4) {
          sendWs({ type: 'player:use_medkit' });
          return;
        }
        const bestFood = FOOD_PRIORITY_ORDER.find((fid) => (inv.items[fid] ?? 0) > 0);
        if (bestFood) {
          soundEngine.playEat();
          sendWs({ type: 'player:eat_food', itemId: bestFood });
          return;
        }
        sendWs({ type: 'player:use_medkit' });
      },
      onEatFood: (itemId: ItemId) => {
        sendWs({ type: 'player:eat_food', itemId });
      },
      onFeedAnimal: (animalId: string) => {
        sendWs({ type: 'animal:feed', animalId });
      },
      onInteractVillager: (villagerId: string) => {
        sendWs({ type: 'villager:interact', villagerId });
      },
      onDeployBoat: (pos: Vec3, yaw: number) => {
        sendWs({ type: 'boat:deploy', pos, yaw });
      },
      onBoardBoat: (boatId: string) => {
        sendWs({ type: 'boat:board', boatId });
      },
      onDisembarkBoat: (pos: Vec3) => {
        sendWs({ type: 'boat:disembark', pos });
      },
      onControlBoat: (boatId: string, pos: Vec3, yaw: number, speed: number) => {
        sendWs({ type: 'boat:control', boatId, pos, yaw, speed });
      },
      onFishCatch: (pos: Vec3) => {
        sendWs({ type: 'fish:catch', pos });
      },
      onOpenCook: (structureId: string) => {
        setModalState({ kind: 'cook', structureId });
      },
      onOpenForge: (structureId: string, level: number) => {
        setModalState({ kind: 'forge', structureId, level });
      },
      onHudUpdate: (hud) => {
        setTelemetry(hud);
        if (hud.hunger <= 2) setSprintToggled(false);
      },
      onTogglePov: (nextPov) => {
        setPovMode(nextPov);
      },
    });

    engineRef.current = engine;
    if (engine.getQualityPreset() !== settings.quality) {
      engine.setQualityPreset(settings.quality);
    }
    engine.setRenderDistance(settings.renderDistance);
    engine.setPovMode(settings.defaultPov);
    engine.setLookSensitivity(settings.sensitivity);
    engine.setGyroEnabled(Boolean(settings.gyroEnabled));
    soundEngine.muted = settings.muted;
    soundEngine.setMusicMuted(settings.muted || settings.musicMuted);
    setQualityPreset(engine.getQualityPreset());
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, [sendWs]);

  const handleUpdateSettings = useCallback(
    (patch: Partial<GameSettings>) => {
      if (patch.gyroEnabled) {
        const DevOrient = window.DeviceOrientationEvent as unknown as {
          requestPermission?: () => Promise<'granted' | 'denied'>;
        };
        if (DevOrient && typeof DevOrient.requestPermission === 'function') {
          DevOrient.requestPermission().catch(() => {});
        }
      }
      setSettings((prev) => {
        const next = { ...prev, ...patch };
        try {
          localStorage.setItem('nh_settings_v1', JSON.stringify(next));
        } catch {
          // Ignore storage errors
        }
        if (patch.quality) {
          engineRef.current?.setQualityPreset(patch.quality);
          setQualityPreset(patch.quality);
        }
        if (patch.renderDistance !== undefined) {
          engineRef.current?.setRenderDistance(patch.renderDistance);
        }
        if (patch.defaultPov) {
          engineRef.current?.setPovMode(patch.defaultPov);
          setPovMode(patch.defaultPov);
        }
        if (patch.sensitivity !== undefined) {
          engineRef.current?.setLookSensitivity(patch.sensitivity);
        }
        if (patch.gyroEnabled !== undefined) {
          engineRef.current?.setGyroEnabled(patch.gyroEnabled);
        }
        if (patch.muted !== undefined) {
          soundEngine.muted = patch.muted;
          setMuted(patch.muted);
          soundEngine.setMusicMuted(patch.muted || next.musicMuted);
        }
        if (patch.musicMuted !== undefined) {
          setMusicMuted(patch.musicMuted);
          soundEngine.setMusicMuted(next.muted || patch.musicMuted);
        }
        if (patch.touchPref !== undefined) {
          setTouchMode(patch.touchPref === 'auto' ? isCoarsePointer : patch.touchPref === 'on');
        }
        return next;
      });
    },
    [isCoarsePointer]
  );

  // WebSocket connection with automatic reconnect
  useEffect(() => {
    let closedByUnmount = false;
    let reconnectTimer: number | undefined;

    const connect = () => {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${proto}//${window.location.host}/ws`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        setWsConnected(true);
        setLobbyError(null);
        const savedSess = activeSessionRef.current;
        if (savedSess && !intentionalLeaveRef.current) {
          isReconnectingRef.current = true;
          ws.send(
            JSON.stringify({
              type: 'room:reconnect',
              roomCode: savedSess.roomCode,
              name: savedSess.playerName,
              clientId: clientIdRef.current,
              password: savedSess.password,
            })
          );
        }
      };

      ws.onmessage = (event) => {
        let msg: ServerMessage;
        try {
          msg = JSON.parse(event.data as string) as ServerMessage;
        } catch {
          return;
        }

        switch (msg.type) {
          case 'room:joined': {
            intentionalLeaveRef.current = false;
            const callsign =
              lastJoinMetaRef.current.playerName ||
              (typeof localStorage !== 'undefined' ? localStorage.getItem('nh_callsign') : null) ||
              'Ranger';
            const sess: StoredSession = {
              roomCode: msg.snapshot.roomCode,
              playerName: callsign,
              password: lastJoinMetaRef.current.password,
            };
            activeSessionRef.current = sess;
            try {
              localStorage.setItem(SESSION_KEY, JSON.stringify(sess));
            } catch {
              // Ignore storage errors
            }

            setLobbyError(null);
            setPasswordPromptRoom(null);
            setRoomCode(msg.snapshot.roomCode);
            setRoomMode(msg.snapshot.mode);
            setRoomName(msg.snapshot.roomName);
            setHostId(msg.snapshot.hostId);
            setHasPassword(msg.snapshot.hasPassword);
            setBannedNames(msg.snapshot.bannedNames ?? []);
            localPlayerIdRef.current = msg.playerId;
            setLocalPlayerId(msg.playerId);
            setDayCount(msg.snapshot.dayCount);
            setWorldTime(msg.snapshot.worldTime);
            setIsNight(msg.snapshot.isNight);
            setUnlockedStage(msg.snapshot.unlockedStage ?? 1);
            setPlayers(msg.snapshot.players);
            setZombies(msg.snapshot.zombies);
            setStructures(msg.snapshot.structures);
            setInventory(msg.inventory);
            setHotbar(
              msg.inventory.hotbar && msg.inventory.hotbar.length === 9
                ? msg.inventory.hotbar
                : buildHotbarForInventory(msg.inventory)
            );
            setActiveIndex(0);
            setChatMessages(msg.snapshot.chatHistory ?? []);
            setChatOpen(false);
            setPauseOpen(false);
            setModalState(null);
            setSavingAndQuitting(false);
            setInGame(true);
            engineRef.current?.setPaused(false);
            engineRef.current?.loadSnapshot(msg.playerId, msg.snapshot);
            if (msg.reconnected) {
              isReconnectingRef.current = false;
              pushNotice('Reconnected to world!', 'success');
            } else {
              isReconnectingRef.current = false;
              if (Object.keys(msg.inventory.items).length === 0) {
                pushNotice('Empty-handed — gather Wood & Fiber first to craft Wooden tools!', 'info');
              }
            }
            if (msg.snapshot.mode === 'solo' && ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: 'world:request_save' }));
            }
            break;
          }
          case 'room:error': {
            if (
              isReconnectingRef.current &&
              msg.code &&
              ['NOT_FOUND', 'BANNED', 'FULL', 'INVALID_PASSWORD'].includes(msg.code)
            ) {
              activeSessionRef.current = null;
              try {
                localStorage.removeItem(SESSION_KEY);
              } catch {
                // Ignore storage errors
              }
              isReconnectingRef.current = false;
              setInGame(false);
              setPauseOpen(false);
              setModalState(null);
              setStructures([]);
              setUnlockedStage(1);
              engineRef.current?.exitToLobby();
              setLobbyError(msg.message);
              break;
            }
            isReconnectingRef.current = false;
            if (msg.code === 'PASSWORD_REQUIRED' && msg.roomCode) {
              setLobbyError(null);
              setPasswordPromptRoom({
                code: msg.roomCode,
                name: `Room #${msg.roomCode}`,
              });
            } else if (msg.code === 'INVALID_PASSWORD' && msg.roomCode) {
              setLobbyError(msg.message);
              setPasswordPromptRoom((prev) =>
                prev ?? { code: msg.roomCode!, name: `Room #${msg.roomCode}` }
              );
            } else {
              setPasswordPromptRoom(null);
              setLobbyError(msg.message);
            }
            break;
          }
          case 'room:kicked': {
            activeSessionRef.current = null;
            try {
              localStorage.removeItem(SESSION_KEY);
            } catch {
              // Ignore storage errors
            }
            intentionalLeaveRef.current = true;
            isReconnectingRef.current = false;
            voiceRef.current?.disable();
            setVoiceEnabled(false);
            setChatMessages([]);
            setChatOpen(false);
            setInGame(false);
            setPauseOpen(false);
            setModalState(null);
            setSavingAndQuitting(false);
            setPlayers([]);
            setZombies([]);
            setStructures([]);
            setUnlockedStage(1);
            setHostId('');
            setHasPassword(false);
            setBannedNames([]);
            setPasswordPromptRoom(null);
            localPlayerIdRef.current = '';
            engineRef.current?.exitToLobby();
            setLobbyError(msg.reason);
            break;
          }
          case 'room:host_updated': {
            setHostId(msg.hostId);
            setHasPassword(msg.hasPassword);
            setBannedNames(msg.bannedNames);
            break;
          }
          case 'room:saved_and_left': {
            activeSessionRef.current = null;
            try {
              localStorage.removeItem(SESSION_KEY);
            } catch {
              // Ignore storage errors
            }
            intentionalLeaveRef.current = true;
            isReconnectingRef.current = false;
            if (msg.savedWorld) {
              setSavedWorlds(upsertSavedWorld(msg.savedWorld));
            }
            voiceRef.current?.disable();
            setVoiceEnabled(false);
            setChatMessages([]);
            setChatOpen(false);
            setInGame(false);
            setPauseOpen(false);
            setModalState(null);
            setSavingAndQuitting(false);
            setPlayers([]);
            setZombies([]);
            setStructures([]);
            setUnlockedStage(1);
            setHostId('');
            setHasPassword(false);
            setBannedNames([]);
            localPlayerIdRef.current = '';
            engineRef.current?.exitToLobby();
            pushNotice(
              msg.savedWorld ? `Saved "${msg.savedWorld.name}"` : 'Left world and returned to menu',
              'success'
            );
            break;
          }
          case 'world:save_data': {
            setSavedWorlds(upsertSavedWorld(msg.savedWorld));
            break;
          }
          case 'world:pause_state': {
            setPauseOpen(msg.paused);
            break;
          }
          case 'world:tick': {
            setDayCount(msg.dayCount);
            setWorldTime(msg.worldTime);
            setIsNight(msg.isNight);
            if (typeof msg.unlockedStage === 'number') {
              setUnlockedStage(msg.unlockedStage);
            }
            setPlayers(msg.players);
            setZombies(msg.zombies);
            engineRef.current?.applyTick(msg);
            break;
          }
          case 'inventory:sync': {
            setInventory(msg.inventory);
            setHotbar((prev) => {
              const slot5 = prev[5];
              if (
                slot5 &&
                slot5.kind === 'item' &&
                slot5.id !== 'torch' &&
                (msg.inventory.items[slot5.id] ?? 0) <= 0
              ) {
                const next = [...prev];
                next[5] = { kind: 'item', id: pickBestOwnedFood(msg.inventory) };
                return next;
              }
              return prev;
            });
            break;
          }
          case 'gravestone:restored': {
            if (Array.isArray(msg.hotbar) && msg.hotbar.length === 9) {
              setHotbar(msg.hotbar);
              setActiveIndex(0);
            }
            break;
          }
          case 'structure:placed':
          case 'structure:updated': {
            engineRef.current?.upsertStructure(msg.structure);
            setStructures((prev) => {
              const idx = prev.findIndex((s) => s.id === msg.structure.id);
              if (idx === -1) return [...prev, msg.structure];
              const next = [...prev];
              next[idx] = msg.structure;
              return next;
            });
            break;
          }
          case 'structure:removed': {
            engineRef.current?.removeStructure(msg.structureId);
            setStructures((prev) => prev.filter((s) => s.id !== msg.structureId));
            break;
          }
          case 'node:updated': {
            engineRef.current?.upsertNode(msg.node);
            break;
          }
          case 'nodes:batch': {
            engineRef.current?.upsertNodesBatch(msg.nodes);
            break;
          }
          case 'toast:notice': {
            pushNotice(msg.text, msg.tone);
            break;
          }
          case 'chat:message': {
            setChatMessages((prev) => {
              if (prev.some((m) => m.id === msg.message.id)) return prev;
              return [...prev.slice(-39), msg.message];
            });
            break;
          }
          case 'voice:peer_status': {
            setPlayers((prev) =>
              prev.map((p) => (p.id === msg.playerId ? { ...p, voiceSpeaking: msg.speaking } : p))
            );
            break;
          }
          case 'voice:signal': {
            if (localPlayerIdRef.current) {
              voiceRef.current?.handleSignal(localPlayerIdRef.current, msg.fromId, msg.signal);
            }
            break;
          }
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        if (!closedByUnmount) {
          if (activeSessionRef.current && !intentionalLeaveRef.current && !isReconnectingRef.current) {
            isReconnectingRef.current = true;
            pushNotice('Connection lost — reconnecting...', 'warn');
          }
          reconnectTimer = window.setTimeout(connect, 2000);
        }
      };
    };

    connect();
    return () => {
      closedByUnmount = true;
      clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, [pushNotice]);

  // Sync hotbar slot, upgrade stones & modal state with engine (never equip unowned items)
  useEffect(() => {
    engineRef.current?.setUpgradeStoneCount(inventory.items.upgrade_stone ?? 0);
  }, [inventory.items.upgrade_stone]);

  useEffect(() => {
    const selected = hotbar[activeIndex];
    if (
      selected &&
      selected.kind === 'item' &&
      selected.id !== 'hands' &&
      (inventory.items[selected.id] ?? 0) <= 0
    ) {
      engineRef.current?.setActiveHotbarEntry({ kind: 'item', id: 'hands' });
    } else if (selected) {
      engineRef.current?.setActiveHotbarEntry(selected);
    }
  }, [hotbar, activeIndex, inventory.items]);

  useEffect(() => {
    if (!inGame) return;
    sendWs({ type: 'player:sync_hotbar', hotbar });
  }, [inGame, hotbar, sendWs]);

  useEffect(() => {
    const modalBlocking = modalState !== null || pauseOpen || chatOpen;
    engineRef.current?.setModalOpen(modalBlocking);
    if (modalBlocking) {
      sendWs({ type: 'bed:sleep_stop' });
    }
  }, [modalState, pauseOpen, chatOpen, sendWs]);

  // Keep WebRTC peers synced with active room roster
  useEffect(() => {
    if (!inGame || !voiceEnabled) return;
    voiceRef.current?.syncPeers(players.map((p) => p.id));
  }, [inGame, voiceEnabled, players]);

  const handleToggleVoice = useCallback(async () => {
    if (voiceEnabled) {
      voiceRef.current?.disable();
      setVoiceEnabled(false);
      pushNotice('Voice microphone muted', 'info');
      return;
    }
    if (!localPlayerId) return;
    const res = await voiceRef.current?.enable(
      localPlayerId,
      players.map((p) => p.id)
    );
    if (res?.ok) {
      setVoiceEnabled(true);
      pushNotice('Voice chat active — squadmates can hear you!', 'success');
    } else {
      setVoiceEnabled(false);
      pushNotice(res?.error || 'Microphone unavailable — use Text Chat [Enter]', 'warn');
    }
  }, [voiceEnabled, localPlayerId, players, pushNotice]);

  // Sync solo pause state with local engine and authoritative server
  useEffect(() => {
    if (!inGame) return;
    const isSoloPaused = roomMode === 'solo' && pauseOpen;
    engineRef.current?.setPaused(isSoloPaused);
    if (roomMode === 'solo') {
      sendWs({ type: 'world:set_paused', paused: pauseOpen });
      if (pauseOpen) {
        sendWs({ type: 'world:request_save' });
      }
    }
  }, [inGame, roomMode, pauseOpen, sendWs]);

  // Periodic auto-save for Single Player worlds
  useEffect(() => {
    if (!inGame || roomMode !== 'solo' || pauseOpen) return;
    const timer = window.setInterval(() => {
      sendWs({ type: 'world:request_save' });
    }, 25000);
    return () => window.clearInterval(timer);
  }, [inGame, roomMode, pauseOpen, sendWs]);

  // Global game shortcuts (1-9 hotbar, I/Tab inventory, C/B pocket craft, Enter/T chat, M voice, P pause, Escape close/pause)
  useEffect(() => {
    if (!inGame) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;

      if (e.code === 'KeyP') {
        e.preventDefault();
        setModalState(null);
        setChatOpen(false);
        setPauseOpen((prev) => !prev);
        return;
      }

      if (e.code === 'Escape') {
        if (chatOpen) {
          setChatOpen(false);
        } else if (modalState !== null) {
          setModalState(null);
        } else {
          setPauseOpen((prev) => !prev);
        }
        return;
      }

      if (pauseOpen || chatOpen) return;

      if (e.code === 'Enter' || e.code === 'KeyT') {
        e.preventDefault();
        setModalState(null);
        setChatOpen(true);
      } else if (e.code === 'KeyM') {
        void handleToggleVoice();
      } else if (e.code === 'KeyI' || e.code === 'Tab') {
        e.preventDefault();
        setModalState((prev) =>
          prev?.kind === 'inventory' ? null : { kind: 'inventory', initialCraftOpen: false }
        );
      } else if (e.code === 'KeyC' || e.code === 'KeyB') {
        e.preventDefault();
        setModalState((prev) =>
          prev?.kind === 'inventory' && prev.initialCraftOpen
            ? null
            : { kind: 'inventory', initialCraftOpen: true }
        );
      } else if (e.code.startsWith('Digit')) {
        const num = Number(e.code.replace('Digit', ''));
        if (num >= 1 && num <= 9) {
          setActiveIndex(num - 1);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [inGame, modalState, pauseOpen, chatOpen, handleToggleVoice]);

  const handleAssignHotbarSlot = (idx: number, entry: HotbarEntry) => {
    setHotbar((prev) => {
      const next = [...prev];
      next[idx] = entry;
      return next;
    });
    setActiveIndex(idx);
  };

  const assignItemToHotbar = (itemId: ItemId) => {
    const slotIdx = getRoleSlotIndex(itemId);
    handleAssignHotbarSlot(slotIdx, { kind: 'item', id: itemId });
  };

  const handleCraftItem = (itemId: ItemId) => {
    sendWs({ type: 'craft:item', itemId });
    const cat = ITEM_DEFINITIONS[itemId]?.category;
    if (
      itemId !== 'arrow' &&
      itemId !== 'bolt' &&
      itemId !== 'ammo' &&
      itemId !== 'upgrade_stone' &&
      cat !== 'shield' &&
      cat !== 'armor' &&
      cat !== 'food' &&
      cat !== 'relic'
    ) {
      assignItemToHotbar(itemId);
      if (itemId === 'totem_t1' || itemId === 'totem_t2' || itemId === 'totem_t3') {
        setModalState(null);
      }
    }
  };

  const handleCookItem = (itemId: ItemId, structureId?: string) => {
    sendWs({ type: 'cook:item', itemId, structureId });
  };

  const handleEquipItem = (itemId: ItemId) => {
    assignItemToHotbar(itemId);
    setModalState(null);
  };

  const handleEquipGear = (itemId: ItemId) => {
    sendWs({ type: 'player:equip_gear', itemId });
  };

  const handleEatFood = (itemId: ItemId) => {
    sendWs({ type: 'player:eat_food', itemId });
  };

  const handleTogglePov = () => {
    const next = engineRef.current?.togglePov();
    if (next) setPovMode(next);
  };

  const handleToggleMute = () => {
    const nextMuted = !muted;
    handleUpdateSettings({ muted: nextMuted });
  };

  const handleToggleMusic = () => {
    handleUpdateSettings({ musicMuted: !musicMuted });
  };

  const handleToggleSprint = () => {
    const next = engineRef.current?.toggleSprint();
    if (typeof next === 'boolean') setSprintToggled(next);
  };

  const handleCycleQuality = () => {
    const order: QualityPreset[] = ['very_low', 'low', 'medium', 'high'];
    const next = order[(order.indexOf(qualityPreset) + 1) % order.length] ?? 'low';
    handleUpdateSettings({ quality: next });
  };

  const handleCalibrateGyro = () => {
    engineRef.current?.calibrateGyro();
    pushNotice('Gyroscope level calibrated!', 'success');
  };

  const handleSaveAndQuit = () => {
    if (savingAndQuitting) return;
    intentionalLeaveRef.current = true;
    setSavingAndQuitting(true);
    sendWs({ type: 'room:save_and_quit' });
  };

  const activeEntry = hotbar[activeIndex];
  const isTouchBuildSelected = Boolean(
    activeEntry &&
      (activeEntry.kind === 'build' ||
        (activeEntry.kind === 'item' &&
          (Boolean(BLUEPRINT_TO_STRUCTURE[activeEntry.id]) || activeEntry.id.startsWith('totem_'))))
  );
  const localPlayer = players.find((p) => p.id === localPlayerId);

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#0b0e12]">
      {/* Isolated WebGL Mount Container */}
      <div ref={canvasMountRef} className="w-full h-full" />

      {!inGame && (
        <LobbyOverlay
          connected={wsConnected}
          errorMsg={lobbyError}
          initialRoomCode={initialInviteCode}
          passwordPromptRoom={passwordPromptRoom}
          settings={settings}
          savedWorlds={savedWorlds}
          onUpdateSettings={handleUpdateSettings}
          onCalibrateGyro={handleCalibrateGyro}
          onCreateRoom={(name: string, mode: RoomMode, customName?: string, password?: string) => {
            intentionalLeaveRef.current = false;
            lastJoinMetaRef.current = { playerName: name, password: password?.trim() || undefined };
            sendWs({
              type: 'room:create',
              name,
              mode,
              roomName: customName,
              password: password?.trim() || undefined,
              clientId: clientIdRef.current,
            });
          }}
          onLoadSoloWorld={(world, name) => {
            intentionalLeaveRef.current = false;
            lastJoinMetaRef.current = { playerName: name };
            sendWs({
              type: 'room:create',
              name,
              mode: 'solo',
              roomName: world.name,
              worldId: world.id,
              savedWorld: world,
              clientId: clientIdRef.current,
            });
          }}
          onDeleteSoloWorld={(worldId) => {
            setSavedWorlds(deleteSavedWorld(worldId));
          }}
          onJoinRoom={(code, name, password) => {
            intentionalLeaveRef.current = false;
            lastJoinMetaRef.current = { playerName: name, password: password?.trim() || undefined };
            sendWs({
              type: 'room:join',
              roomCode: code,
              name,
              password: password?.trim() || undefined,
              clientId: clientIdRef.current,
            });
          }}
          onOpenPasswordPrompt={(code, name) => {
            setLobbyError(null);
            setPasswordPromptRoom({ code, name });
          }}
          onClosePasswordPrompt={() => {
            setLobbyError(null);
            setPasswordPromptRoom(null);
          }}
          onQuickJoin={(name) => {
            intentionalLeaveRef.current = false;
            lastJoinMetaRef.current = { playerName: name };
            sendWs({ type: 'room:quick_join', name, clientId: clientIdRef.current });
          }}
        />
      )}

      {inGame && (
        <GameHud
          roomCode={roomCode}
          roomMode={roomMode}
          hostId={hostId}
          hasPassword={hasPassword}
          dayCount={dayCount}
          worldTime={worldTime}
          isNight={isNight}
          zombieCount={zombies.length}
          activeBosses={zombies.filter((z) => Boolean(z.bossTier))}
          players={players}
          localPlayerId={localPlayerId}
          inventory={inventory}
          hotbar={hotbar}
          activeIndex={activeIndex}
          povMode={povMode}
          muted={muted}
          musicMuted={musicMuted}
          sprintToggled={sprintToggled}
          voiceEnabled={voiceEnabled}
          touchMode={touchMode}
          telemetry={telemetry}
          notices={notices}
          onSelectSlot={(idx) => setActiveIndex(idx)}
          onOpenInventory={() => {
            if (!pauseOpen) {
              setModalState((prev) =>
                prev?.kind === 'inventory' ? null : { kind: 'inventory', initialCraftOpen: false }
              );
            }
          }}
          onTogglePov={handleTogglePov}
          onToggleMute={handleToggleMute}
          onToggleMusic={handleToggleMusic}
          onToggleSprint={handleToggleSprint}
          onToggleVoice={() => void handleToggleVoice()}
          onOpenChat={() => {
            if (!pauseOpen) {
              setModalState(null);
              setChatOpen(true);
            }
          }}
          onToggleTouchMode={() => setTouchMode((v) => !v)}
          onSkipToDusk={() => sendWs({ type: 'world:skip_to_dusk' })}
          onOpenPause={() => {
            setModalState(null);
            setChatOpen(false);
            setPauseOpen(true);
          }}
          onKickPlayer={(targetId) => sendWs({ type: 'host:kick_player', targetId })}
          onBanPlayer={(targetId) => sendWs({ type: 'host:ban_player', targetId })}
        />
      )}

      {inGame && !pauseOpen && (
        <ChatBox
          messages={chatMessages}
          chatOpen={chatOpen}
          touchMode={touchMode}
          onOpenChat={() => {
            setModalState(null);
            setChatOpen(true);
          }}
          onCloseChat={() => setChatOpen(false)}
          onSendMessage={(text) => sendWs({ type: 'chat:send', text })}
        />
      )}

      {inGame && touchMode && !modalState && !pauseOpen && !chatOpen && (
        <TouchControls
          isBuildSelected={isTouchBuildSelected}
          hasInteractPrompt={Boolean(telemetry.interactPrompt)}
          hasShield={Boolean(telemetry.equippedShield)}
          isBlocking={telemetry.isBlocking}
          isSwimming={telemetry.isSwimming}
          inBoat={telemetry.inBoat}
          sprintToggled={sprintToggled}
          onMove={(x, y, sprint) => engineRef.current?.setTouchMove(x, y, sprint)}
          onLook={(dx, dy) => engineRef.current?.applyTouchLook(dx, dy)}
          onAction={() => engineRef.current?.triggerPrimaryAction()}
          onJump={() => engineRef.current?.triggerJump()}
          onDiveChange={(diving) => engineRef.current?.setTouchDive(diving)}
          onInteract={() => engineRef.current?.triggerInteractOrRepair()}
          onToggleSprint={handleToggleSprint}
          onBlockChange={(blocking) => engineRef.current?.setTouchBlock(blocking)}
        />
      )}

      {inGame && modalState?.kind === 'inventory' && !pauseOpen && (
        <InventoryModal
          initialCraftOpen={Boolean(modalState.initialCraftOpen)}
          playerName={localPlayer?.name ?? 'Survivor'}
          playerColor={localPlayer?.color ?? '#f59e0b'}
          inventory={inventory}
          hotbar={hotbar}
          activeIndex={activeIndex}
          equippedShield={telemetry.equippedShield}
          equippedArmor={telemetry.equippedArmor}
          onClose={() => setModalState(null)}
          onSelectSlot={(idx) => setActiveIndex(idx)}
          onAssignSlot={handleAssignHotbarSlot}
          onEquipGear={handleEquipGear}
          onEatFood={handleEatFood}
          onUseMedkit={() => sendWs({ type: 'player:use_medkit' })}
          onCraftItem={handleCraftItem}
        />
      )}

      {inGame && (modalState?.kind === 'forge' || modalState?.kind === 'cook') && !pauseOpen && (
        <CraftingModal
          mode={modalState.kind}
          inventory={inventory}
          unlockedStage={unlockedStage}
          workbenchLevel={
            modalState.kind === 'forge'
              ? (structures.find((s) => s.id === modalState.structureId)?.level ?? modalState.level)
              : telemetry.workbenchLevel
          }
          targetStructureId={modalState.structureId}
          structures={structures}
          equippedShield={telemetry.equippedShield}
          equippedArmor={telemetry.equippedArmor}
          onClose={() => setModalState(null)}
          onCraftItem={handleCraftItem}
          onCookItem={handleCookItem}
          onInteractStructure={(structureId, action) =>
            sendWs({ type: 'build:interact', structureId, action })
          }
          onEquipItem={handleEquipItem}
          onEquipGear={handleEquipGear}
          onEatFood={handleEatFood}
        />
      )}

      {inGame && pauseOpen && (
        <PauseMenu
          roomMode={roomMode}
          roomName={roomName}
          dayCount={dayCount}
          hostId={hostId}
          localPlayerId={localPlayerId}
          players={players}
          hasPassword={hasPassword}
          bannedNames={bannedNames}
          povMode={povMode}
          qualityPreset={qualityPreset}
          renderDistance={settings.renderDistance}
          muted={muted}
          musicMuted={musicMuted}
          touchMode={touchMode}
          gyroEnabled={settings.gyroEnabled}
          saving={savingAndQuitting}
          onResume={() => setPauseOpen(false)}
          onSaveAndQuit={handleSaveAndQuit}
          onTogglePov={handleTogglePov}
          onCycleQuality={handleCycleQuality}
          onChangeRenderDistance={(meters) => handleUpdateSettings({ renderDistance: meters })}
          onToggleMute={handleToggleMute}
          onToggleMusic={handleToggleMusic}
          onToggleTouchMode={() => setTouchMode((v) => !v)}
          onToggleGyro={() => handleUpdateSettings({ gyroEnabled: !settings.gyroEnabled })}
          onCalibrateGyro={handleCalibrateGyro}
          onKickPlayer={(targetId) => sendWs({ type: 'host:kick_player', targetId })}
          onBanPlayer={(targetId) => sendWs({ type: 'host:ban_player', targetId })}
          onUnbanPlayer={(nameKey) => sendWs({ type: 'host:unban_player', nameKey })}
          onSetPassword={(password) => sendWs({ type: 'host:set_password', password })}
        />
      )}

      <OfflineIndicator />
    </div>
  );
}
