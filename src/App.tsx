import { useCallback, useEffect, useRef, useState } from 'react';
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
  StructureType,
  Vec3,
  ZombieState,
} from '../shared/types.ts';
import { ChatBox } from './components/ChatBox.tsx';
import { CraftingModal } from './components/CraftingModal.tsx';
import { GameHud } from './components/GameHud.tsx';
import { LobbyOverlay, type GameSettings } from './components/LobbyOverlay.tsx';
import { PauseMenu } from './components/PauseMenu.tsx';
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
  { kind: 'item', id: 'torch' },
  { kind: 'item', id: 'medkit' },
  { kind: 'item', id: 'totem_t1' },
  { kind: 'build', type: 'wall' },
];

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
  if (itemId === 'torch') return 5;
  if (itemId === 'medkit') return 6;
  if (itemId === 'totem_t1' || itemId === 'totem_t2' || itemId === 'totem_t3') return 7;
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
    { kind: 'item', id: 'torch' },
    { kind: 'item', id: 'medkit' },
    { kind: 'item', id: pickBest(['totem_t1', 'totem_t2', 'totem_t3'], 'totem_t1') },
    { kind: 'build', type: 'wall' },
  ];
}

const EMPTY_INVENTORY: PlayerInventory = {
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

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<GameEngine | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const voiceRef = useRef<VoiceChatManager | null>(null);
  const localPlayerIdRef = useRef('');
  const clientIdRef = useRef<string>(getOrCreateClientId());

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
  const [players, setPlayers] = useState<PlayerState[]>([]);
  const [zombies, setZombies] = useState<ZombieState[]>([]);
  const [inventory, setInventory] = useState<PlayerInventory>(EMPTY_INVENTORY);
  const [hotbar, setHotbar] = useState<HotbarEntry[]>(DEFAULT_HOTBAR);
  const [activeIndex, setActiveIndex] = useState(0);

  const isCoarsePointer =
    typeof window !== 'undefined' &&
    (window.matchMedia?.('(pointer: coarse)').matches || navigator.maxTouchPoints > 0);

  const [settings, setSettings] = useState<GameSettings>(() => {
    const fallback: GameSettings = {
      quality: isCoarsePointer ? 'low' : 'medium',
      renderDistance: isCoarsePointer ? 88 : 128,
      defaultPov: 'first',
      touchPref: 'auto',
      muted: false,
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
  const [flashlightOn, setFlashlightOn] = useState(false);
  const [muted, setMuted] = useState(settings.muted);
  const [touchMode, setTouchMode] = useState(() =>
    settings.touchPref === 'auto' ? isCoarsePointer : settings.touchPref === 'on'
  );
  const [qualityPreset, setQualityPreset] = useState<QualityPreset>(settings.quality);
  const [modalTab, setModalTab] = useState<'craft' | 'build' | null>(null);
  const [notices, setNotices] = useState<Array<{ id: string; text: string; tone: 'info' | 'warn' | 'success' }>>([]);
  const [telemetry, setTelemetry] = useState<HudTelemetry>({
    hp: 100,
    maxHp: 100,
    stamina: 100,
    inCave: false,
    biome: 'meadow',
    nearCampfire: false,
    nearWorkbench: false,
    workbenchLevel: 0,
    nearestWorkbenchId: null,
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
      onUseMedkit: () => {
        sendWs({ type: 'player:use_medkit' });
      },
      onHudUpdate: (hud) => {
        setTelemetry(hud);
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
    soundEngine.muted = settings.muted;
    setQualityPreset(engine.getQualityPreset());
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, [sendWs]);

  const handleUpdateSettings = useCallback(
    (patch: Partial<GameSettings>) => {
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
        if (patch.muted !== undefined) {
          soundEngine.muted = patch.muted;
          setMuted(patch.muted);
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
            setPlayers(msg.snapshot.players);
            setZombies(msg.snapshot.zombies);
            setInventory(msg.inventory);
            setHotbar(buildHotbarForInventory(msg.inventory));
            setActiveIndex(0);
            setChatMessages(msg.snapshot.chatHistory ?? []);
            setChatOpen(false);
            setPauseOpen(false);
            setModalTab(null);
            setSavingAndQuitting(false);
            setInGame(true);
            engineRef.current?.setPaused(false);
            engineRef.current?.loadSnapshot(msg.playerId, msg.snapshot);
            if (Object.keys(msg.inventory.items).length === 0) {
              pushNotice('Empty-handed — gather Wood & Fiber first to craft Wooden tools!', 'info');
            }
            if (msg.snapshot.mode === 'solo' && ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: 'world:request_save' }));
            }
            break;
          }
          case 'room:error': {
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
            voiceRef.current?.disable();
            setVoiceEnabled(false);
            setChatMessages([]);
            setChatOpen(false);
            setInGame(false);
            setPauseOpen(false);
            setModalTab(null);
            setSavingAndQuitting(false);
            setPlayers([]);
            setZombies([]);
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
            if (msg.savedWorld) {
              setSavedWorlds(upsertSavedWorld(msg.savedWorld));
            }
            voiceRef.current?.disable();
            setVoiceEnabled(false);
            setChatMessages([]);
            setChatOpen(false);
            setInGame(false);
            setPauseOpen(false);
            setModalTab(null);
            setSavingAndQuitting(false);
            setPlayers([]);
            setZombies([]);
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
            setPlayers(msg.players);
            setZombies(msg.zombies);
            engineRef.current?.applyTick(msg);
            break;
          }
          case 'inventory:sync': {
            setInventory(msg.inventory);
            break;
          }
          case 'structure:placed':
          case 'structure:updated': {
            engineRef.current?.upsertStructure(msg.structure);
            break;
          }
          case 'structure:removed': {
            engineRef.current?.removeStructure(msg.structureId);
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
    engineRef.current?.setModalOpen(modalTab !== null || pauseOpen || chatOpen);
  }, [modalTab, pauseOpen, chatOpen]);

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

  // Global game shortcuts (1-8 hotbar, C craft, B build, Enter/T chat, M voice, P pause, Escape close/pause)
  useEffect(() => {
    if (!inGame) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;

      if (e.code === 'KeyP') {
        e.preventDefault();
        setModalTab(null);
        setChatOpen(false);
        setPauseOpen((prev) => !prev);
        return;
      }

      if (e.code === 'Escape') {
        if (chatOpen) {
          setChatOpen(false);
        } else if (modalTab !== null) {
          setModalTab(null);
        } else {
          setPauseOpen((prev) => !prev);
        }
        return;
      }

      if (pauseOpen || chatOpen) return;

      if (e.code === 'Enter' || e.code === 'KeyT') {
        e.preventDefault();
        setModalTab(null);
        setChatOpen(true);
      } else if (e.code === 'KeyM') {
        void handleToggleVoice();
      } else if (e.code === 'KeyC' || e.code === 'Tab') {
        e.preventDefault();
        setModalTab((prev) => (prev === 'craft' ? null : 'craft'));
      } else if (e.code === 'KeyB') {
        setModalTab((prev) => (prev === 'build' ? null : 'build'));
      } else if (e.code === 'KeyF') {
        setFlashlightOn((v) => !v);
      } else if (e.code.startsWith('Digit')) {
        const num = Number(e.code.replace('Digit', ''));
        if (num >= 1 && num <= 9) {
          setActiveIndex(num - 1);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [inGame, modalTab, pauseOpen, chatOpen, handleToggleVoice]);

  const handleSelectBuildBlueprint = (structureType: StructureType) => {
    setHotbar((prev) => {
      const next = [...prev];
      next[8] = { kind: 'build', type: structureType };
      return next;
    });
    setActiveIndex(8);
    setModalTab(null);
    pushNotice(`Selected blueprint: ${structureType.replace('_', ' ')} — Left Click to place, R to rotate`, 'info');
  };

  const assignItemToHotbar = (itemId: ItemId) => {
    const slotIdx = getRoleSlotIndex(itemId);
    setHotbar((prev) => {
      const next = [...prev];
      next[slotIdx] = { kind: 'item', id: itemId };
      return next;
    });
    setActiveIndex(slotIdx);
  };

  const handleCraftItem = (itemId: ItemId) => {
    sendWs({ type: 'craft:item', itemId });
    if (itemId !== 'arrow' && itemId !== 'bolt' && itemId !== 'ammo' && itemId !== 'upgrade_stone') {
      assignItemToHotbar(itemId);
      if (itemId === 'totem_t1' || itemId === 'totem_t2' || itemId === 'totem_t3') {
        setModalTab(null);
      }
    }
  };

  const handleEquipItem = (itemId: ItemId) => {
    assignItemToHotbar(itemId);
    setModalTab(null);
  };

  const handleTogglePov = () => {
    const next = engineRef.current?.togglePov();
    if (next) setPovMode(next);
  };

  const handleToggleMute = () => {
    soundEngine.muted = !soundEngine.muted;
    setMuted(soundEngine.muted);
  };

  const handleCycleQuality = () => {
    const next: QualityPreset =
      qualityPreset === 'low' ? 'medium' : qualityPreset === 'medium' ? 'high' : 'low';
    engineRef.current?.setQualityPreset(next);
    setQualityPreset(next);
  };

  const handleSaveAndQuit = () => {
    if (savingAndQuitting) return;
    setSavingAndQuitting(true);
    sendWs({ type: 'room:save_and_quit' });
  };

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
          onCreateRoom={(name: string, mode: RoomMode, customName?: string, password?: string) =>
            sendWs({
              type: 'room:create',
              name,
              mode,
              roomName: customName,
              password: password?.trim() || undefined,
              clientId: clientIdRef.current,
            })
          }
          onLoadSoloWorld={(world, name) =>
            sendWs({
              type: 'room:create',
              name,
              mode: 'solo',
              roomName: world.name,
              worldId: world.id,
              savedWorld: world,
              clientId: clientIdRef.current,
            })
          }
          onDeleteSoloWorld={(worldId) => {
            setSavedWorlds(deleteSavedWorld(worldId));
          }}
          onJoinRoom={(code, name, password) =>
            sendWs({
              type: 'room:join',
              roomCode: code,
              name,
              password: password?.trim() || undefined,
              clientId: clientIdRef.current,
            })
          }
          onOpenPasswordPrompt={(code, name) => {
            setLobbyError(null);
            setPasswordPromptRoom({ code, name });
          }}
          onClosePasswordPrompt={() => {
            setLobbyError(null);
            setPasswordPromptRoom(null);
          }}
          onQuickJoin={(name) =>
            sendWs({ type: 'room:quick_join', name, clientId: clientIdRef.current })
          }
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
          flashlightOn={flashlightOn}
          muted={muted}
          voiceEnabled={voiceEnabled}
          touchMode={touchMode}
          qualityPreset={qualityPreset}
          telemetry={telemetry}
          notices={notices}
          onSelectSlot={(idx) => setActiveIndex(idx)}
          onOpenModal={(tab) => {
            if (!pauseOpen) setModalTab(tab);
          }}
          onTogglePov={handleTogglePov}
          onToggleFlashlight={() => {
            const next = engineRef.current?.toggleFlashlight();
            if (typeof next === 'boolean') setFlashlightOn(next);
          }}
          onToggleMute={handleToggleMute}
          onToggleVoice={() => void handleToggleVoice()}
          onOpenChat={() => {
            if (!pauseOpen) {
              setModalTab(null);
              setChatOpen(true);
            }
          }}
          onToggleTouchMode={() => setTouchMode((v) => !v)}
          onCycleQuality={handleCycleQuality}
          onSkipToDusk={() => sendWs({ type: 'world:skip_to_dusk' })}
          onFocusCanvas={() => engineRef.current?.requestLock()}
          onOpenPause={() => {
            setModalTab(null);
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
            setModalTab(null);
            setChatOpen(true);
          }}
          onCloseChat={() => setChatOpen(false)}
          onSendMessage={(text) => sendWs({ type: 'chat:send', text })}
        />
      )}

      {inGame && touchMode && !modalTab && !pauseOpen && !chatOpen && (
        <TouchControls
          isBuildSelected={
            hotbar[activeIndex]?.kind === 'build' ||
            (hotbar[activeIndex]?.kind === 'item' && hotbar[activeIndex]?.id.startsWith('totem_'))
          }
          hasInteractPrompt={Boolean(telemetry.interactPrompt)}
          onMove={(x, y, sprint) => engineRef.current?.setTouchMove(x, y, sprint)}
          onLook={(dx, dy) => engineRef.current?.applyTouchLook(dx, dy)}
          onAction={() => engineRef.current?.triggerPrimaryAction()}
          onJump={() => engineRef.current?.triggerJump()}
          onInteract={() => engineRef.current?.triggerInteractOrRepair()}
        />
      )}

      {inGame && modalTab && !pauseOpen && (
        <CraftingModal
          initialTab={modalTab}
          inventory={inventory}
          nearWorkbench={telemetry.nearWorkbench}
          workbenchLevel={telemetry.workbenchLevel}
          nearestWorkbenchId={telemetry.nearestWorkbenchId}
          onClose={() => setModalTab(null)}
          onCraftItem={handleCraftItem}
          onEquipItem={handleEquipItem}
          onSelectBuild={handleSelectBuildBlueprint}
          onUpgradeWorkbench={(workbenchId) =>
            sendWs({ type: 'build:interact', structureId: workbenchId, action: 'upgrade_workbench' })
          }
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
          touchMode={touchMode}
          saving={savingAndQuitting}
          onResume={() => setPauseOpen(false)}
          onSaveAndQuit={handleSaveAndQuit}
          onTogglePov={handleTogglePov}
          onCycleQuality={handleCycleQuality}
          onChangeRenderDistance={(meters) => handleUpdateSettings({ renderDistance: meters })}
          onToggleMute={handleToggleMute}
          onToggleTouchMode={() => setTouchMode((v) => !v)}
          onKickPlayer={(targetId) => sendWs({ type: 'host:kick_player', targetId })}
          onBanPlayer={(targetId) => sendWs({ type: 'host:ban_player', targetId })}
          onUnbanPlayer={(nameKey) => sendWs({ type: 'host:unban_player', nameKey })}
          onSetPassword={(password) => sendWs({ type: 'host:set_password', password })}
        />
      )}
    </div>
  );
}
