import {
  ArrowLeft,
  Compass,
  Copy,
  Eye,
  EyeOff,
  Gamepad2,
  Gauge,
  Globe,
  Hammer,
  Lock,
  Moon,
  Pickaxe,
  Play,
  Plus,
  RefreshCw,
  Settings,
  Shield,
  SlidersHorizontal,
  Smartphone,
  Sun,
  Trash2,
  Unlock,
  Users,
  Volume2,
  VolumeX,
  Wifi,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import type { PublicRoomSummary, RoomMode, SavedWorldData } from '../../shared/types.ts';
import { DAY_FRACTION, formatWorldClock } from '../../shared/worldMath.ts';
import type { PovMode, QualityPreset } from '../game/GameEngine.ts';
import { PWAInstallButton } from './PWAInstallButton.tsx';

export interface GameSettings {
  quality: QualityPreset;
  renderDistance: number;
  defaultPov: PovMode;
  touchPref: 'auto' | 'on' | 'off';
  gyroEnabled: boolean;
  muted: boolean;
  musicMuted: boolean;
  sensitivity: number;
}

interface LobbyOverlayProps {
  connected: boolean;
  errorMsg: string | null;
  initialRoomCode: string;
  passwordPromptRoom: { code: string; name: string } | null;
  settings: GameSettings;
  savedWorlds: SavedWorldData[];
  onUpdateSettings: (next: Partial<GameSettings>) => void;
  onCreateRoom: (name: string, mode: RoomMode, roomName?: string, password?: string) => void;
  onLoadSoloWorld: (world: SavedWorldData, name: string) => void;
  onDeleteSoloWorld: (worldId: string) => void;
  onJoinRoom: (code: string, name: string, password?: string) => void;
  onOpenPasswordPrompt: (code: string, roomName: string) => void;
  onClosePasswordPrompt: () => void;
  onQuickJoin: (name: string) => void;
  onCalibrateGyro?: () => void;
}

type MenuView = 'home' | 'solo_worlds' | 'multiplayer' | 'settings';
type MpTab = 'public' | 'lan';

export const LobbyOverlay: React.FC<LobbyOverlayProps> = ({
  connected,
  errorMsg,
  initialRoomCode,
  passwordPromptRoom,
  settings,
  savedWorlds,
  onUpdateSettings,
  onCreateRoom,
  onLoadSoloWorld,
  onDeleteSoloWorld,
  onJoinRoom,
  onOpenPasswordPrompt,
  onClosePasswordPrompt,
  onQuickJoin,
  onCalibrateGyro,
}) => {
  const [view, setView] = useState<MenuView>(initialRoomCode ? 'multiplayer' : 'home');
  const [mpTab, setMpTab] = useState<MpTab>('public');
  const [name, setName] = useState(() => {
    try {
      return localStorage.getItem('nh_callsign') || 'Ranger';
    } catch {
      return 'Ranger';
    }
  });
  const [roomCode, setRoomCode] = useState(initialRoomCode);
  const [customRoomName, setCustomRoomName] = useState('');
  const [hostPassword, setHostPassword] = useState('');
  const [showHostPw, setShowHostPw] = useState(false);
  const [joinPassword, setJoinPassword] = useState('');
  const [newWorldName, setNewWorldName] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [openRooms, setOpenRooms] = useState<PublicRoomSummary[]>([]);
  const [lanUrls, setLanUrls] = useState<string[]>([]);
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (!passwordPromptRoom) {
      setJoinPassword('');
    }
  }, [passwordPromptRoom]);

  const handleNameChange = (val: string) => {
    setName(val);
    try {
      localStorage.setItem('nh_callsign', val);
    } catch {
      // Ignore storage errors
    }
  };

  const fetchRooms = useCallback(async () => {
    try {
      setRefreshing(true);
      const res = await fetch('/api/rooms');
      if (res.ok) {
        const data = (await res.json()) as { rooms: PublicRoomSummary[] };
        setOpenRooms(data.rooms);
      }
    } catch {
      // Ignore transient fetch errors
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchRooms();
    const timer = setInterval(fetchRooms, 3500);
    return () => clearInterval(timer);
  }, [fetchRooms]);

  useEffect(() => {
    if (view !== 'multiplayer') return;
    fetch('/api/network-info')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { lanUrls?: string[] } | null) => {
        if (data?.lanUrls) setLanUrls(data.lanUrls);
      })
      .catch(() => {});
  }, [view]);

  const canSubmit = connected && name.trim().length > 0;
  const publicRooms = openRooms.filter((r) => r.mode === 'public');
  const lanRooms = openRooms.filter((r) => r.mode === 'lan');

  const handleCopy = (text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedUrl(text);
    setTimeout(() => setCopiedUrl(null), 1800);
  };

  return (
    <div className="fixed inset-0 z-20 flex items-start sm:items-center justify-center p-3 sm:p-5 overflow-y-auto bg-[rgba(8,11,15,0.62)]">
      <div className="w-full max-w-4xl bg-[#11161d] border border-white/10 rounded-2xl p-5 sm:p-7 md:p-8 shadow-2xl my-auto">
        {view === 'home' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            {/* Left Column: Game Identity & Survival Highlights */}
            <div className="lg:col-span-6 flex flex-col justify-between gap-5">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <div className="text-xs font-semibold tracking-wider uppercase text-amber-400">
                    3D Wilderness & Cavern Survival
                  </div>
                  <PWAInstallButton />
                </div>
                <h1 className="font-display text-5xl sm:text-6xl font-bold tracking-tight text-slate-100 leading-none mb-3 text-balance">
                  Nightfall Hollow
                </h1>
                <p className="text-sm text-slate-300 leading-relaxed">
                  Forage across five living biomes, explore deep northern caverns for cobalt crystal,
                  build timber shelters before dusk, and survive 10-minute zombie nights alone or with up to 4 players.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="bg-[#171e28] border border-white/8 rounded-lg p-3">
                  <div className="flex items-center gap-2 font-semibold text-slate-100 mb-1">
                    <Pickaxe className="w-4 h-4 text-sky-400" />
                    Cavern Mining
                  </div>
                  <span className="text-slate-400">Coal, copper, iron, and glowing cobalt ore veins.</span>
                </div>
                <div className="bg-[#171e28] border border-white/8 rounded-lg p-3">
                  <div className="flex items-center gap-2 font-semibold text-slate-100 mb-1">
                    <Hammer className="w-4 h-4 text-amber-400" />
                    Base Building
                  </div>
                  <span className="text-slate-400">Foundations, log walls, doors, roofs, and traps.</span>
                </div>
                <div className="bg-[#171e28] border border-white/8 rounded-lg p-3">
                  <div className="flex items-center gap-2 font-semibold text-slate-100 mb-1">
                    <Shield className="w-4 h-4 text-emerald-400" />
                    1st & 3rd POV
                  </div>
                  <span className="text-slate-400">Smooth camera toggle plus full mobile touch controls.</span>
                </div>
                <div className="bg-[#171e28] border border-white/8 rounded-lg p-3">
                  <div className="flex items-center gap-2 font-semibold text-slate-100 mb-1">
                    <Compass className="w-4 h-4 text-rose-400" />
                    20m Day · 10m Night
                  </div>
                  <span className="text-slate-400">Real-time daylight exploration and intense night sieges.</span>
                </div>
              </div>
            </div>

            {/* Right Column: Clean Main Menu Navigation */}
            <div className="lg:col-span-6 flex flex-col justify-between gap-4 bg-[#161c25] border border-white/8 rounded-xl p-5 sm:p-6">
              <div className="space-y-4">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-300">Survivor Callsign</span>
                  <span className={connected ? 'text-emerald-400' : 'text-amber-400'}>
                    {connected ? 'Server Online' : 'Connecting...'}
                  </span>
                </div>

                <input
                  type="text"
                  maxLength={18}
                  value={name}
                  onChange={(e) => handleNameChange(e.target.value)}
                  placeholder="Enter your name"
                  className="w-full px-3.5 py-2.5 bg-[#0d1117] border border-white/12 rounded-lg text-sm text-slate-100 focus:outline-none focus:border-amber-400"
                />

                {errorMsg && (
                  <div className="px-3 py-2 rounded-lg bg-rose-950/70 border border-rose-500/40 text-xs text-rose-200">
                    {errorMsg}
                  </div>
                )}

                <div className="space-y-2.5 pt-1">
                  {/* Primary Single Player Button -> Worlds List */}
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmDeleteId(null);
                      setView('solo_worlds');
                    }}
                    className="w-full flex items-center justify-between px-4 py-3.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 transition-colors"
                  >
                    <div className="flex items-center gap-3 text-left">
                      <Play className="w-5 h-5 fill-current shrink-0" />
                      <div>
                        <div className="font-bold text-base leading-tight">Single Player</div>
                        <div className="text-xs text-slate-900/80 font-medium">
                          {savedWorlds.length > 0
                            ? `${savedWorlds.length} saved ${savedWorlds.length === 1 ? 'world' : 'worlds'} · Create or resume`
                            : 'Create a private world · Survive solo'}
                        </div>
                      </div>
                    </div>
                  </button>

                  {/* Multiplayer Button */}
                  <button
                    type="button"
                    onClick={() => setView('multiplayer')}
                    className="w-full flex items-center justify-between px-4 py-3.5 rounded-xl bg-[#1d2633] hover:bg-[#243040] border border-white/10 text-slate-100 transition-colors"
                  >
                    <div className="flex items-center gap-3 text-left">
                      <Users className="w-5 h-5 text-sky-400 shrink-0" />
                      <div>
                        <div className="font-semibold text-base leading-tight">Multiplayer</div>
                        <div className="text-xs text-slate-400">
                          Public rooms, LAN co-op, or invite code ({openRooms.length} active)
                        </div>
                      </div>
                    </div>
                  </button>

                  {/* Settings Button */}
                  <button
                    type="button"
                    onClick={() => setView('settings')}
                    className="w-full flex items-center justify-between px-4 py-3.5 rounded-xl bg-[#19202b] hover:bg-[#202937] border border-white/8 text-slate-100 transition-colors"
                  >
                    <div className="flex items-center gap-3 text-left">
                      <Settings className="w-5 h-5 text-emerald-400 shrink-0" />
                      <div>
                        <div className="font-semibold text-base leading-tight">Settings</div>
                        <div className="text-xs text-slate-400">
                          Graphics ({settings.quality}), {settings.renderDistance}m draw, POV &amp; controls
                        </div>
                      </div>
                    </div>
                  </button>
                </div>
              </div>

              <div className="text-[11px] text-slate-400 border-t border-white/10 pt-3">
                First-time survivors enter empty-handed — punch bushes &amp; loose stones to craft your starter hatchet.
              </div>
            </div>
          </div>
        )}

        {view === 'solo_worlds' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-white/10">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setView('home')}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#18202b] hover:bg-[#212b3a] border border-white/10 text-xs font-medium text-slate-200"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Menu
                </button>
                <div>
                  <h2 className="font-display text-2xl font-bold text-slate-100 leading-none">
                    Single Player Worlds
                  </h2>
                  <p className="text-xs text-slate-400 mt-1">
                    Saved locally on this device · Pause freezes time in Solo worlds
                  </p>
                </div>
              </div>
              <span className={`text-xs font-medium ${connected ? 'text-emerald-400' : 'text-amber-400'}`}>
                {connected ? 'Ready to Play' : 'Connecting...'}
              </span>
            </div>

            {errorMsg && (
              <div className="px-3.5 py-2.5 rounded-lg bg-rose-950/70 border border-rose-500/40 text-xs text-rose-200">
                {errorMsg}
              </div>
            )}

            {/* Create New World Bar */}
            <div className="bg-[#161c25] border border-white/8 rounded-xl p-4 space-y-2.5">
              <div className="text-sm font-semibold text-slate-100">Create New World</div>
              <div className="flex flex-col sm:flex-row gap-2.5">
                <input
                  type="text"
                  maxLength={28}
                  value={newWorldName}
                  onChange={(e) => setNewWorldName(e.target.value)}
                  placeholder={`${name || 'Ranger'}'s Hollow`}
                  className="flex-1 px-3.5 py-2.5 bg-[#0d1117] border border-white/12 rounded-lg text-sm text-slate-100 focus:outline-none focus:border-amber-400"
                />
                <button
                  type="button"
                  disabled={!canSubmit}
                  onClick={() => {
                    const title = newWorldName.trim() || `${name.trim() || 'Ranger'}'s Hollow`;
                    setNewWorldName('');
                    onCreateRoom(name, 'solo', title);
                  }}
                  className="flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-45 text-slate-950 font-bold text-sm whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" />
                  Create &amp; Play
                </button>
              </div>
            </div>

            {/* Saved Worlds List */}
            <div className="bg-[#161c25] border border-white/8 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-slate-100">
                  Saved Worlds ({savedWorlds.length})
                </span>
                <span className="text-[11px] text-slate-400">
                  Auto-saves &amp; updates on Save &amp; Quit
                </span>
              </div>

              {savedWorlds.length === 0 ? (
                <div className="py-10 px-4 text-center bg-[#0d1117] border border-white/8 rounded-lg">
                  <Compass className="w-7 h-7 text-slate-500 mx-auto mb-2" />
                  <div className="text-sm font-medium text-slate-300">No saved worlds yet</div>
                  <div className="text-xs text-slate-500 mt-1">
                    Create a new survival world above to start exploring.
                  </div>
                </div>
              ) : (
                <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                  {savedWorlds.map((w) => {
                    const worldIsNight = w.worldTime >= DAY_FRACTION;
                    const savedLabel = new Date(w.savedAt).toLocaleString([], {
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    });
                    return (
                      <div
                        key={w.id}
                        className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[#0d1117] border border-white/10 hover:border-amber-400/35 transition-colors"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-sm text-slate-100 truncate">
                              {w.name}
                            </span>
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 border border-white/8 text-[11px] font-mono-num text-slate-200 shrink-0">
                              {worldIsNight ? (
                                <Moon className="w-3 h-3 text-rose-400" />
                              ) : (
                                <Sun className="w-3 h-3 text-amber-400" />
                              )}
                              Day {w.dayCount} · {formatWorldClock(w.worldTime)}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-400 mt-1 font-mono-num">
                            {w.structures.length} structures · {w.player.kills} kills · Saved {savedLabel}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {confirmDeleteId === w.id ? (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  onDeleteSoloWorld(w.id);
                                  setConfirmDeleteId(null);
                                }}
                                className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-semibold text-xs"
                              >
                                Confirm Delete
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs"
                              >
                                Cancel
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(w.id)}
                                title="Delete World"
                                className="p-2 rounded-lg bg-[#171f2b] hover:bg-rose-950/70 border border-white/10 hover:border-rose-500/40 text-slate-400 hover:text-rose-300 transition-colors"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                disabled={!canSubmit}
                                onClick={() => onLoadSoloWorld(w, name)}
                                className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-45 text-slate-950 font-bold text-xs"
                              >
                                <Play className="w-3.5 h-3.5 fill-current" />
                                Play
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {view === 'multiplayer' && (
          <div className="space-y-5">
            {/* Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-white/10">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setView('home')}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#18202b] hover:bg-[#212b3a] border border-white/10 text-xs font-medium text-slate-200"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Menu
                </button>
                <div>
                  <h2 className="font-display text-2xl font-bold text-slate-100 leading-none">
                    Multiplayer &amp; LAN Co-op
                  </h2>
                  <p className="text-xs text-slate-400 mt-1">
                    Playing as <span className="text-amber-300 font-medium">{name || 'Ranger'}</span> · Up to 4 survivors per world
                  </p>
                </div>
              </div>

              {/* Public vs LAN Mode Switcher */}
              <div className="flex items-center gap-1.5 bg-[#0d1117] p-1 rounded-lg border border-white/10">
                <button
                  type="button"
                  onClick={() => setMpTab('public')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                    mpTab === 'public'
                      ? 'bg-sky-500 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <Globe className="w-3.5 h-3.5" />
                  Public Rooms ({publicRooms.length})
                </button>
                <button
                  type="button"
                  onClick={() => setMpTab('lan')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                    mpTab === 'lan'
                      ? 'bg-emerald-500 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <Wifi className="w-3.5 h-3.5" />
                  LAN Co-op ({lanRooms.length})
                </button>
              </div>
            </div>

            {errorMsg && (
              <div className="px-3.5 py-2.5 rounded-lg bg-rose-950/70 border border-rose-500/40 text-xs text-rose-200">
                {errorMsg}
              </div>
            )}

            {mpTab === 'public' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* Left: Public Room Browser */}
                <div className="lg:col-span-7 bg-[#161c25] border border-white/8 rounded-xl p-4 flex flex-col gap-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                      <Globe className="w-4 h-4 text-sky-400" />
                      Public Rooms Made by Players
                    </div>
                    <button
                      type="button"
                      onClick={fetchRooms}
                      className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#0d1117] hover:bg-slate-800 border border-white/10 text-[11px] text-slate-300"
                    >
                      <RefreshCw className={`w-3 h-3 ${refreshing ? 'animate-spin' : ''}`} />
                      Refresh
                    </button>
                  </div>

                  {publicRooms.length === 0 ? (
                    <div className="flex-1 min-h-44 flex flex-col items-center justify-center text-center px-4 py-8 bg-[#0d1117] border border-white/8 rounded-lg">
                      <Users className="w-7 h-7 text-slate-500 mb-2" />
                      <div className="text-sm font-medium text-slate-300">No public worlds open right now</div>
                      <div className="text-xs text-slate-500 mt-1 max-w-xs">
                        Host a Public Room on the right so other players can see and join your survival world.
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                      {publicRooms.map((r) => (
                        <div
                          key={r.code}
                          className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg bg-[#0d1117] border border-white/10"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-sm text-slate-100 truncate">
                                {r.roomName}
                              </span>
                              {r.hasPassword && (
                                <span title="Password protected" className="text-amber-400 shrink-0">
                                  <Lock className="w-3.5 h-3.5" />
                                </span>
                              )}
                              <span className="font-mono-num text-[11px] text-amber-400">
                                #{r.code}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 text-[11px] text-slate-400 mt-0.5">
                              <span>Host: {r.hostName}</span>
                              <span>·</span>
                              <span className="flex items-center gap-1">
                                {r.isNight ? (
                                  <Moon className="w-3 h-3 text-rose-400" />
                                ) : (
                                  <Sun className="w-3 h-3 text-amber-400" />
                                )}
                                Day {r.dayCount}
                              </span>
                              <span>·</span>
                              <span className="font-mono-num text-slate-300">
                                {r.players}/{r.maxPlayers} Players
                              </span>
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={!canSubmit || r.players >= r.maxPlayers}
                            onClick={() =>
                              r.hasPassword
                                ? onOpenPasswordPrompt(r.code, r.roomName)
                                : onJoinRoom(r.code, name)
                            }
                            className="px-3.5 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-slate-950 font-semibold text-xs shrink-0"
                          >
                            {r.players >= r.maxPlayers ? 'Full' : r.hasPassword ? 'Unlock' : 'Join'}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Right: Host Public / Quick Join / Code Join */}
                <div className="lg:col-span-5 bg-[#161c25] border border-white/8 rounded-xl p-4 space-y-4">
                  <div className="space-y-2.5">
                    <div className="text-sm font-semibold text-slate-100">Host a World</div>
                    <input
                      type="text"
                      maxLength={28}
                      value={customRoomName}
                      onChange={(e) => setCustomRoomName(e.target.value)}
                      placeholder={`${name || 'Ranger'}'s Outpost (optional title)`}
                      className="w-full px-3 py-2 bg-[#0d1117] border border-white/12 rounded-lg text-xs text-slate-100 focus:outline-none focus:border-amber-400"
                    />
                    <div className="relative">
                      <input
                        type={showHostPw ? 'text' : 'password'}
                        maxLength={24}
                        value={hostPassword}
                        onChange={(e) => setHostPassword(e.target.value)}
                        placeholder="Room password (leave empty for public)"
                        className="w-full pl-3 pr-9 py-2 bg-[#0d1117] border border-white/12 rounded-lg text-xs text-slate-100 focus:outline-none focus:border-amber-400"
                      />
                      <button
                        type="button"
                        onClick={() => setShowHostPw((v) => !v)}
                        title={showHostPw ? 'Hide password' : 'Show password'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                      >
                        {showHostPw ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                    <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                      {hostPassword.trim() ? (
                        <>
                          <Lock className="w-3 h-3 text-amber-400 shrink-0" />
                          <span>Locked — only players with password can enter</span>
                        </>
                      ) : (
                        <>
                          <Unlock className="w-3 h-3 text-emerald-400 shrink-0" />
                          <span>No password set — open room</span>
                        </>
                      )}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={!canSubmit}
                        onClick={() => onCreateRoom(name, 'public', customRoomName, hostPassword)}
                        className="px-3.5 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-45 text-slate-950 font-semibold text-xs whitespace-nowrap"
                      >
                        Host Public Room
                      </button>
                      <button
                        type="button"
                        disabled={!canSubmit}
                        onClick={() => onCreateRoom(name, 'private', customRoomName, hostPassword)}
                        className="px-3.5 py-2.5 rounded-lg bg-[#1d2633] hover:bg-[#273345] disabled:opacity-45 border border-white/10 text-slate-100 font-medium text-xs whitespace-nowrap"
                      >
                        Host Private (Code)
                      </button>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-white/10 space-y-2">
                    <button
                      type="button"
                      disabled={!canSubmit}
                      onClick={() => onQuickJoin(name)}
                      className="w-full px-3.5 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-45 border border-white/10 text-slate-100 font-medium text-xs"
                    >
                      Quick Join Any Open World
                    </button>
                  </div>

                  <div className="pt-3 border-t border-white/10">
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">
                      Join by Room Code
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        maxLength={6}
                        value={roomCode}
                        onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
                        placeholder="e.g. NH48K"
                        className="flex-1 px-3 py-2 bg-[#0d1117] border border-white/12 rounded-lg text-xs font-mono-num uppercase text-slate-100 focus:outline-none focus:border-sky-400"
                      />
                      <button
                        type="button"
                        disabled={!canSubmit || roomCode.trim().length < 3}
                        onClick={() => onJoinRoom(roomCode, name)}
                        className="px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-45 text-slate-950 font-semibold text-xs whitespace-nowrap"
                      >
                        Join
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {mpTab === 'lan' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* Left: LAN Host & Wi-Fi Address */}
                <div className="lg:col-span-6 bg-[#161c25] border border-white/8 rounded-xl p-4 space-y-4">
                  <div>
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-100 mb-1">
                      <Wifi className="w-4 h-4 text-emerald-400" />
                      Local Network (LAN) Co-op
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      Play across PCs and Android phones on the same Wi-Fi or mobile hotspot.
                      Open the LAN address below in your friends&apos; browser, or host a LAN room and share the code.
                    </p>
                  </div>

                  <div className="space-y-2">
                    <div className="text-xs font-medium text-slate-300">Detected LAN Address</div>
                    {lanUrls.length > 0 ? (
                      <div className="space-y-1.5">
                        {lanUrls.map((url) => (
                          <div
                            key={url}
                            className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#0d1117] border border-white/10 text-xs"
                          >
                            <span className="font-mono-num text-emerald-300 truncate">{url}</span>
                            <button
                              type="button"
                              onClick={() => handleCopy(url)}
                              className="flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 shrink-0"
                            >
                              <Copy className="w-3 h-3" />
                              {copiedUrl === url ? 'Copied' : 'Copy'}
                            </button>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="px-3 py-2 rounded-lg bg-[#0d1117] border border-white/10 text-xs font-mono-num text-slate-300">
                        {window.location.origin}
                      </div>
                    )}
                  </div>

                  <div className="pt-2 border-t border-white/10 space-y-2.5">
                    <input
                      type="text"
                      maxLength={28}
                      value={customRoomName}
                      onChange={(e) => setCustomRoomName(e.target.value)}
                      placeholder={`${name || 'Ranger'}'s LAN World`}
                      className="w-full px-3 py-2 bg-[#0d1117] border border-white/12 rounded-lg text-xs text-slate-100 focus:outline-none focus:border-emerald-400"
                    />
                    <div className="relative">
                      <input
                        type={showHostPw ? 'text' : 'password'}
                        maxLength={24}
                        value={hostPassword}
                        onChange={(e) => setHostPassword(e.target.value)}
                        placeholder="Room password (optional — empty for open LAN)"
                        className="w-full pl-3 pr-9 py-2 bg-[#0d1117] border border-white/12 rounded-lg text-xs text-slate-100 focus:outline-none focus:border-emerald-400"
                      />
                      <button
                        type="button"
                        onClick={() => setShowHostPw((v) => !v)}
                        title={showHostPw ? 'Hide password' : 'Show password'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                      >
                        {showHostPw ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                    <button
                      type="button"
                      disabled={!canSubmit}
                      onClick={() => onCreateRoom(name, 'lan', customRoomName, hostPassword)}
                      className="w-full px-4 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-45 text-slate-950 font-semibold text-xs"
                    >
                      Host LAN Co-op World
                    </button>
                  </div>
                </div>

                {/* Right: Active LAN Rooms & Direct Code Join */}
                <div className="lg:col-span-6 bg-[#161c25] border border-white/8 rounded-xl p-4 flex flex-col justify-between gap-4">
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-semibold text-slate-100">Active LAN Worlds</span>
                      <button
                        type="button"
                        onClick={fetchRooms}
                        className="flex items-center gap-1 px-2 py-1 rounded bg-[#0d1117] border border-white/10 text-[11px] text-slate-300"
                      >
                        <RefreshCw className={`w-3 h-3 ${refreshing ? 'animate-spin' : ''}`} />
                        Scan
                      </button>
                    </div>

                    {lanRooms.length === 0 ? (
                      <div className="px-4 py-8 text-center bg-[#0d1117] border border-white/8 rounded-lg text-xs text-slate-400">
                        No LAN worlds hosted yet — click &quot;Host LAN Co-op World&quot; or join via code below.
                      </div>
                    ) : (
                      <div className="space-y-2 max-h-48 overflow-y-auto">
                        {lanRooms.map((r) => (
                          <div
                            key={r.code}
                            className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg bg-[#0d1117] border border-emerald-500/25"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-100 truncate">
                                <span className="truncate">{r.roomName}</span>
                                {r.hasPassword && <Lock className="w-3 h-3 text-amber-400 shrink-0" />}
                                <span className="font-mono-num text-emerald-400">#{r.code}</span>
                              </div>
                              <div className="text-[11px] text-slate-400">
                                Host: {r.hostName} · Day {r.dayCount} · {r.players}/{r.maxPlayers}
                              </div>
                            </div>
                            <button
                              type="button"
                              disabled={!canSubmit || r.players >= r.maxPlayers}
                              onClick={() =>
                                r.hasPassword
                                  ? onOpenPasswordPrompt(r.code, r.roomName)
                                  : onJoinRoom(r.code, name)
                              }
                              className="px-3 py-1.5 rounded bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 font-semibold text-xs shrink-0"
                            >
                              {r.players >= r.maxPlayers ? 'Full' : r.hasPassword ? 'Unlock' : 'Join LAN'}
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="pt-3 border-t border-white/10">
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">
                      Join LAN Room by Code
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        maxLength={6}
                        value={roomCode}
                        onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
                        placeholder="e.g. NH48K"
                        className="flex-1 px-3 py-2 bg-[#0d1117] border border-white/12 rounded-lg text-xs font-mono-num uppercase text-slate-100 focus:outline-none focus:border-emerald-400"
                      />
                      <button
                        type="button"
                        disabled={!canSubmit || roomCode.trim().length < 3}
                        onClick={() => onJoinRoom(roomCode, name)}
                        className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-45 text-slate-950 font-semibold text-xs"
                      >
                        Connect
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {view === 'settings' && (
          <div className="space-y-5">
            <div className="flex items-center justify-between pb-4 border-b border-white/10">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setView('home')}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#18202b] hover:bg-[#212b3a] border border-white/10 text-xs font-medium text-slate-200"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Menu
                </button>
                <div>
                  <h2 className="font-display text-2xl font-bold text-slate-100 leading-none">
                    Settings
                  </h2>
                  <p className="text-xs text-slate-400 mt-1">
                    Tune performance, camera POV, and controls
                  </p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Graphics Quality */}
              <div className="bg-[#161c25] border border-white/8 rounded-xl p-4 space-y-2.5">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                  <Gauge className="w-4 h-4 text-emerald-400" />
                  Graphics Quality
                </div>
                <p className="text-xs text-slate-400">
                  Use Very Low or Low on mobile or older GPUs for highest frame rate.
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                  {(['very_low', 'low', 'medium', 'high'] as QualityPreset[]).map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => onUpdateSettings({ quality: q })}
                      className={`py-2 rounded-lg border text-xs font-semibold capitalize transition-colors ${
                        settings.quality === q
                          ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                          : 'bg-[#0d1117] border-white/10 text-slate-300 hover:border-white/25'
                      }`}
                    >
                      {q === 'very_low' ? 'Very Low' : q}
                    </button>
                  ))}
                </div>
              </div>

              {/* Default Camera POV */}
              <div className="bg-[#161c25] border border-white/8 rounded-xl p-4 space-y-2.5">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                  <Eye className="w-4 h-4 text-sky-400" />
                  Default Camera Perspective
                </div>
                <p className="text-xs text-slate-400">
                  You can still press [V] anytime in-game to switch POV.
                </p>
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => onUpdateSettings({ defaultPov: 'first' })}
                    className={`py-2 rounded-lg border text-xs font-semibold transition-colors ${
                      settings.defaultPov === 'first'
                        ? 'bg-sky-500/20 border-sky-400 text-sky-300'
                        : 'bg-[#0d1117] border-white/10 text-slate-300 hover:border-white/25'
                    }`}
                  >
                    First-Person
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateSettings({ defaultPov: 'third' })}
                    className={`py-2 rounded-lg border text-xs font-semibold transition-colors ${
                      settings.defaultPov === 'third'
                        ? 'bg-sky-500/20 border-sky-400 text-sky-300'
                        : 'bg-[#0d1117] border-white/10 text-slate-300 hover:border-white/25'
                    }`}
                  >
                    Third-Person
                  </button>
                </div>
              </div>

              {/* Touch / Controls Mode */}
              <div className="bg-[#161c25] border border-white/8 rounded-xl p-4 space-y-2.5">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                  <Gamepad2 className="w-4 h-4 text-amber-400" />
                  On-Screen Touch Controls
                </div>
                <p className="text-xs text-slate-400">
                  Auto shows virtual thumbstick and action buttons on Android/touch screens.
                </p>
                <div className="grid grid-cols-3 gap-2 pt-1">
                  {([
                    { id: 'auto', label: 'Auto' },
                    { id: 'on', label: 'Always On' },
                    { id: 'off', label: 'Off' },
                  ] as const).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onUpdateSettings({ touchPref: opt.id })}
                      className={`py-2 rounded-lg border text-xs font-semibold transition-colors ${
                        settings.touchPref === opt.id
                          ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                          : 'bg-[#0d1117] border-white/10 text-slate-300 hover:border-white/25'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <div className="pt-2 border-t border-white/8 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs text-slate-300">
                    <Smartphone className="w-3.5 h-3.5 text-sky-400" />
                    <span>Android Gyroscope Look</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {settings.gyroEnabled && onCalibrateGyro && (
                      <button
                        type="button"
                        onClick={onCalibrateGyro}
                        className="px-2.5 py-1 rounded-md border border-sky-400/35 bg-sky-500/15 hover:bg-sky-500/25 text-xs font-semibold text-sky-200 transition-colors"
                      >
                        Calibrate
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onUpdateSettings({ gyroEnabled: !settings.gyroEnabled })}
                      className={`px-3 py-1 rounded-md border text-xs font-semibold transition-colors ${
                        settings.gyroEnabled
                          ? 'bg-sky-500/20 border-sky-400 text-sky-300'
                          : 'bg-[#0d1117] border-white/10 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {settings.gyroEnabled ? 'On' : 'Off'}
                    </button>
                  </div>
                </div>
              </div>

              {/* Audio & Look Sensitivity */}
              <div className="bg-[#161c25] border border-white/8 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                    {settings.muted ? (
                      <VolumeX className="w-4 h-4 text-rose-400" />
                    ) : (
                      <Volume2 className="w-4 h-4 text-emerald-400" />
                    )}
                    Sound &amp; Sensitivity
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onUpdateSettings({ muted: !settings.muted })}
                      className={`px-2.5 py-1 rounded-md border text-xs font-semibold ${
                        settings.muted
                          ? 'bg-rose-500/20 border-rose-400 text-rose-300'
                          : 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                      }`}
                    >
                      {settings.muted ? 'SFX Muted' : 'SFX On'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdateSettings({ musicMuted: !settings.musicMuted })}
                      className={`px-2.5 py-1 rounded-md border text-xs font-semibold ${
                        settings.musicMuted
                          ? 'bg-slate-800 border-white/15 text-slate-400'
                          : 'bg-amber-500/20 border-amber-400 text-amber-300'
                      }`}
                    >
                      {settings.musicMuted ? 'Music Off' : 'Music On'}
                    </button>
                  </div>
                </div>

                <div>
                  <div className="flex justify-between text-xs text-slate-300 mb-1.5">
                    <span>Camera Look Sensitivity</span>
                    <span className="font-mono-num text-amber-300">{settings.sensitivity.toFixed(1)}x</span>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={2.0}
                    step={0.1}
                    value={settings.sensitivity}
                    onChange={(e) => onUpdateSettings({ sensitivity: Number(e.target.value) })}
                    className="w-full accent-amber-400 cursor-pointer"
                  />
                </div>
              </div>

              {/* Infinite World Render Distance */}
              <div className="md:col-span-2 bg-[#161c25] border border-white/8 rounded-xl p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                    <SlidersHorizontal className="w-4 h-4 text-sky-400" />
                    Infinite World Render Distance
                  </div>
                  <span className="font-mono-num text-xs font-semibold text-sky-300">
                    {settings.renderDistance}m ({Math.ceil(settings.renderDistance / 32)} chunks)
                  </span>
                </div>
                <p className="text-xs text-slate-400">
                  Controls how far terrain, trees, and structures render around you. Lower distances boost FPS on mobile &amp; older devices.
                </p>
                <input
                  type="range"
                  min={64}
                  max={208}
                  step={16}
                  value={settings.renderDistance}
                  onChange={(e) => onUpdateSettings({ renderDistance: Number(e.target.value) })}
                  className="w-full accent-sky-400 cursor-pointer"
                />
                <div className="flex justify-between text-[11px] text-slate-500 font-mono-num">
                  <span>64m (Fastest)</span>
                  <span>128m (Balanced)</span>
                  <span>208m (Far Horizon)</span>
                </div>
              </div>

              {/* Android App / Mobile Install Card */}
              <div className="md:col-span-2 bg-[#161c25] border border-white/8 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="text-sm font-semibold text-slate-100">
                    Install Mobile App (Android / iOS)
                  </div>
                  <p className="text-xs text-slate-400">
                    Add Nightfall Hollow to your Android home screen for fullscreen play, or build the included Capacitor Android project for a standalone APK.
                  </p>
                </div>
                <PWAInstallButton />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Password Prompt Modal when joining locked rooms */}
      {passwordPromptRoom && (
        <div className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-[rgba(6,9,13,0.82)]">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!joinPassword.trim() || !canSubmit) return;
              onJoinRoom(passwordPromptRoom.code, name, joinPassword);
            }}
            className="w-full max-w-sm bg-[#11161d] border border-amber-400/35 rounded-2xl p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-lg bg-amber-500/15 border border-amber-400/30 text-amber-400">
                <Lock className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="font-display text-xl font-bold text-slate-100 leading-tight truncate">
                  Password Required
                </h3>
                <p className="text-xs text-slate-400 truncate">
                  {passwordPromptRoom.name} · #{passwordPromptRoom.code}
                </p>
              </div>
            </div>

            {errorMsg && (
              <div className="px-3 py-2 rounded-lg bg-rose-950/70 border border-rose-500/40 text-xs text-rose-200">
                {errorMsg}
              </div>
            )}

            <input
              type="password"
              autoFocus
              maxLength={24}
              value={joinPassword}
              onChange={(e) => setJoinPassword(e.target.value)}
              placeholder="Enter room password..."
              className="w-full px-3.5 py-2.5 bg-[#0d1117] border border-white/15 rounded-lg text-sm text-slate-100 focus:outline-none focus:border-amber-400"
            />

            <div className="flex gap-2 justify-end">
              <button
                type="button"
                onClick={onClosePasswordPrompt}
                className="px-4 py-2 rounded-lg bg-[#1a222e] hover:bg-[#232d3d] border border-white/10 text-xs font-medium text-slate-200"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!canSubmit || !joinPassword.trim()}
                className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-45 text-slate-950 font-bold text-xs"
              >
                Unlock &amp; Join
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
