import {
  Ban,
  ChevronDown,
  ChevronUp,
  Copy,
  Crown,
  Eye,
  Flashlight,
  Gamepad2,
  Gauge,
  Hammer,
  Lock,
  MessageSquare,
  Mic,
  MicOff,
  Moon,
  Pause,
  Shield,
  Sun,
  UserX,
  Volume2,
  VolumeX,
} from 'lucide-react';
import React, { useState } from 'react';
import { ITEM_DEFINITIONS, STRUCTURE_DEFINITIONS } from '../../shared/recipes.ts';
import type { HotbarEntry, PlayerInventory, PlayerState, RoomMode, ZombieState } from '../../shared/types.ts';
import { BIOME_LABELS, formatWorldClock } from '../../shared/worldMath.ts';
import type { HudTelemetry, PovMode, QualityPreset } from '../game/GameEngine.ts';

interface GameHudProps {
  roomCode: string;
  roomMode: RoomMode;
  hostId: string;
  hasPassword: boolean;
  dayCount: number;
  worldTime: number;
  isNight: boolean;
  zombieCount: number;
  activeBosses: ZombieState[];
  players: PlayerState[];
  localPlayerId: string;
  inventory: PlayerInventory;
  hotbar: HotbarEntry[];
  activeIndex: number;
  povMode: PovMode;
  flashlightOn: boolean;
  muted: boolean;
  voiceEnabled: boolean;
  touchMode: boolean;
  qualityPreset: QualityPreset;
  telemetry: HudTelemetry;
  notices: Array<{ id: string; text: string; tone: 'info' | 'warn' | 'success' }>;
  onSelectSlot: (idx: number) => void;
  onOpenModal: (tab: 'craft' | 'build') => void;
  onTogglePov: () => void;
  onToggleFlashlight: () => void;
  onToggleMute: () => void;
  onToggleVoice: () => void;
  onOpenChat: () => void;
  onToggleTouchMode: () => void;
  onCycleQuality: () => void;
  onSkipToDusk: () => void;
  onFocusCanvas: () => void;
  onOpenPause: () => void;
  onKickPlayer: (targetId: string) => void;
  onBanPlayer: (targetId: string) => void;
}

export const GameHud: React.FC<GameHudProps> = ({
  roomCode,
  roomMode,
  hostId,
  hasPassword,
  dayCount,
  worldTime,
  isNight,
  zombieCount,
  activeBosses,
  players,
  localPlayerId,
  inventory,
  hotbar,
  activeIndex,
  povMode,
  flashlightOn,
  muted,
  voiceEnabled,
  touchMode,
  qualityPreset,
  telemetry,
  notices,
  onSelectSlot,
  onOpenModal,
  onTogglePov,
  onToggleFlashlight,
  onToggleMute,
  onToggleVoice,
  onOpenChat,
  onToggleTouchMode,
  onCycleQuality,
  onSkipToDusk,
  onFocusCanvas,
  onOpenPause,
  onKickPlayer,
  onBanPlayer,
}) => {
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [copied, setCopied] = useState(false);
  const isHost = roomMode !== 'solo' && hostId === localPlayerId;

  const me = players.find((p) => p.id === localPlayerId);
  const clockStr = formatWorldClock(worldTime);

  const handleCopyCode = () => {
    const shareUrl = `${window.location.origin}/?room=${roomCode}`;
    navigator.clipboard?.writeText(shareUrl).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const SHORT_NAMES: Partial<Record<string, string>> = {
    wood_hatchet: 'W.Axe',
    hatchet: 'S.Axe',
    wood_pickaxe: 'W.Pick',
    stone_pickaxe: 'S.Pick',
    copper_pickaxe: 'C.Pick',
    pickaxe: 'I.Pick',
    wood_spear: 'W.Spear',
    spear: 'C.Spear',
    battleaxe: 'B.Axe',
    crystal_blade: 'C.Blade',
    bow: 'Bow',
    crossbow: 'X-Bow',
    rifle: 'Carbine',
    torch: 'Torch',
    medkit: 'Medkit',
    totem_t1: 'Boss I',
    totem_t2: 'Boss II',
    totem_t3: 'Boss III',
    upgrade_stone: 'U.Stone',
  };

  const getSlotLabel = (entry: HotbarEntry) => {
    if (entry.kind === 'item') {
      const def = ITEM_DEFINITIONS[entry.id];
      if (entry.id === 'hands') {
        return {
          name: 'Hands',
          fullName: def.name,
          badge: '',
          available: true,
        };
      }
      const count = inventory.items[entry.id] ?? 0;
      const ammoCount = def.ammoId ? inventory.items[def.ammoId] ?? 0 : null;
      return {
        name: SHORT_NAMES[entry.id] ?? def.name.split(' ').slice(-1)[0],
        fullName: def.name,
        badge: ammoCount !== null ? `${ammoCount}` : count > 1 ? `x${count}` : '',
        available: count > 0,
      };
    }
    const sDef = STRUCTURE_DEFINITIONS[entry.type];
    return {
      name: sDef.name.split(' ').slice(-1)[0],
      fullName: sDef.name,
      badge: 'Build',
      available: true,
    };
  };

  // Compass direction hint toward Cave Entrance (0, -24)
  const dxCave = 0 - telemetry.pos.x;
  const dzCave = -24 - telemetry.pos.z;
  const distToCave = Math.round(Math.hypot(dxCave, dzCave));

  return (
    <div className="fixed inset-0 z-10 pointer-events-none select-none">
      {/* Top-Left: Vitals & Day/Night Clock */}
      <div className="absolute top-3 left-3 sm:top-4 sm:left-4 flex flex-col gap-2 pointer-events-auto">
        <div className="bg-[rgba(12,16,22,0.86)] border border-white/10 rounded-lg px-3 py-2 sm:px-4 sm:py-2.5 flex items-center gap-3 sm:gap-4">
          <div className="flex items-center gap-2">
            {isNight ? (
              <Moon className="w-4 h-4 text-rose-400" />
            ) : (
              <Sun className="w-4 h-4 text-amber-400" />
            )}
            <div>
              <div className="text-xs font-semibold text-slate-100 font-mono-num">
                Day {dayCount} · {clockStr}
              </div>
              <div className="text-[11px] text-slate-400">
                {isNight
                  ? `Night Horde (${zombieCount}) · ${BIOME_LABELS[telemetry.biome]}`
                  : telemetry.inCave
                    ? BIOME_LABELS.alpine_cavern
                    : `${BIOME_LABELS[telemetry.biome]} · Cave ${distToCave}m`}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {!isNight && (
              <button
                type="button"
                onClick={onSkipToDusk}
                className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-white/10 text-[11px] font-medium text-amber-300 transition-colors whitespace-nowrap"
              >
                Dusk
              </button>
            )}
            <button
              type="button"
              onClick={onOpenPause}
              title="Pause Menu [P]"
              className="flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-white/10 text-[11px] font-medium text-slate-200 transition-colors whitespace-nowrap"
            >
              <Pause className="w-3 h-3" />
              <span className="hidden sm:inline">Pause</span>
            </button>
          </div>
        </div>

        {/* Health & Stamina Bars */}
        <div className="bg-[rgba(12,16,22,0.86)] border border-white/10 rounded-lg px-3 py-2 w-48 sm:w-64 space-y-1.5 sm:space-y-2">
          <div>
            <div className="flex justify-between text-[11px] mb-1">
              <span className="text-slate-300 font-medium">Health</span>
              <span className="font-mono-num text-slate-100">
                {Math.ceil(telemetry.hp)} / {telemetry.maxHp}
              </span>
            </div>
            <div className="h-2 rounded bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-rose-500 transition-all duration-150"
                style={{ width: `${Math.max(0, Math.min(100, (telemetry.hp / telemetry.maxHp) * 100))}%` }}
              />
            </div>
          </div>

          <div>
            <div className="flex justify-between text-[11px] mb-1">
              <span className="text-slate-400">Stamina</span>
              <span className="font-mono-num text-slate-300">{Math.round(telemetry.stamina)}%</span>
            </div>
            <div className="h-1.5 rounded bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-amber-400 transition-all duration-100"
                style={{ width: `${Math.max(0, Math.min(100, telemetry.stamina))}%` }}
              />
            </div>
          </div>

          <div className="flex items-center justify-between text-[11px] text-slate-400 pt-0.5 font-mono-num">
            <span>Wood {inventory.resources.wood}</span>
            <span>Stone {inventory.resources.stone}</span>
            <span>Iron {inventory.resources.iron}</span>
            <span className="text-sky-400">Crys {inventory.resources.crystal}</span>
          </div>
          {(inventory.items.upgrade_stone ?? 0) > 0 && (
            <div className="flex items-center justify-between text-[11px] font-semibold text-amber-300 bg-amber-500/12 border border-amber-400/35 rounded px-2 py-0.5 font-mono-num">
              <span>Upgrade Stones</span>
              <span>{inventory.items.upgrade_stone}</span>
            </div>
          )}
        </div>
      </div>

      {/* Top-Center: Active Tiered Boss Health Bar */}
      {activeBosses.length > 0 && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 flex flex-col gap-1.5 w-72 sm:w-96 pointer-events-none">
          {activeBosses.map((boss) => {
            const pct = Math.max(0, Math.min(100, (boss.hp / boss.maxHp) * 100));
            const tierColor =
              boss.bossTier === 3
                ? 'border-sky-400/50 text-sky-300'
                : boss.bossTier === 2
                  ? 'border-rose-400/50 text-rose-300'
                  : 'border-amber-400/50 text-amber-300';
            const barColor =
              boss.bossTier === 3
                ? 'bg-sky-400'
                : boss.bossTier === 2
                  ? 'bg-rose-500'
                  : 'bg-amber-400';
            return (
              <div
                key={boss.id}
                className={`bg-[rgba(12,16,22,0.92)] border rounded-lg px-3.5 py-2 shadow-xl ${tierColor}`}
              >
                <div className="flex items-center justify-between gap-2 text-xs mb-1">
                  <span className="font-display font-bold tracking-wide text-slate-100 truncate">
                    Tier {boss.bossTier} Boss · {boss.bossName ?? 'Apex Fiend'}
                  </span>
                  <span className="font-mono-num text-[11px] text-slate-200 shrink-0">
                    {Math.max(0, Math.ceil(boss.hp))} / {boss.maxHp}
                  </span>
                </div>
                <div className="h-2.5 rounded bg-slate-800 overflow-hidden border border-white/10">
                  <div
                    className={`h-full transition-all duration-150 ${barColor}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Top-Right: Co-op Squad Roster & Room Invite */}
      <div className="absolute top-4 right-4 flex flex-col items-end gap-2 pointer-events-auto">
        <div className="bg-[rgba(12,16,22,0.86)] border border-white/10 rounded-lg px-3.5 py-2.5 min-w-56">
          <div className="flex items-center justify-between gap-3 pb-2 mb-2 border-b border-white/8">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-200 font-mono-num">
              {hasPassword && (
                <span title="Password protected">
                  <Lock className="w-3 h-3 text-amber-400" />
                </span>
              )}
              Squad {players.length}/4 · {roomCode}
            </span>
            <button
              type="button"
              onClick={handleCopyCode}
              className="flex items-center gap-1 text-[11px] text-amber-400 hover:text-amber-300 font-medium"
            >
              <Copy className="w-3 h-3" />
              {copied ? 'Copied' : 'Invite'}
            </button>
          </div>
          <div className="space-y-1.5">
            {players.map((p) => {
              const showModButtons = isHost && p.id !== localPlayerId;
              return (
                <div key={p.id} className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-sm shrink-0"
                      style={{ backgroundColor: p.color }}
                    />
                    <span className="truncate text-slate-200 font-medium">
                      {p.name}
                      {p.id === localPlayerId ? ' (You)' : ''}
                    </span>
                    {roomMode !== 'solo' && p.id === hostId && (
                      <span title="Room Host" className="text-amber-400 shrink-0">
                        <Crown className="w-3 h-3" />
                      </span>
                    )}
                    {p.voiceSpeaking && (
                      <Volume2 className="w-3 h-3 text-emerald-400 shrink-0" />
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="font-mono-num text-[11px] text-slate-400">
                      {p.alive ? `${Math.ceil(p.hp)} HP` : 'Down'} · {p.kills}K
                    </span>
                    {showModButtons && (
                      <>
                        <button
                          type="button"
                          onClick={() => onKickPlayer(p.id)}
                          title={`Kick ${p.name}`}
                          className="p-1 rounded bg-slate-800/90 hover:bg-amber-500/25 border border-white/10 text-amber-300"
                        >
                          <UserX className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onBanPlayer(p.id)}
                          title={`Ban ${p.name}`}
                          className="p-1 rounded bg-slate-800/90 hover:bg-rose-500/30 border border-white/10 text-rose-400"
                        >
                          <Ban className="w-3 h-3" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Center Crosshair & Contextual Prompt */}
      <div className="absolute inset-0 flex items-center justify-center">
        <div className="relative flex flex-col items-center">
          <div className="w-1.5 h-1.5 rounded-full bg-white/90 shadow" />
          {telemetry.interactPrompt && (
            <div className="mt-6 px-3 py-1 rounded bg-[rgba(10,14,19,0.85)] border border-white/12 text-xs font-medium text-slate-100 whitespace-nowrap">
              {telemetry.interactPrompt}
            </div>
          )}
          {!touchMode && !telemetry.pointerLocked && (
            telemetry.pointerLockSupported ? (
              <button
                type="button"
                onClick={onFocusCanvas}
                className="mt-10 pointer-events-auto px-3 py-1 rounded bg-[rgba(12,16,22,0.82)] border border-white/12 text-[11px] text-slate-300 hover:text-white"
              >
                Click viewport to lock mouse look (or hold Right-Click to look)
              </button>
            ) : (
              <div className="mt-10 px-3 py-1 rounded bg-[rgba(12,16,22,0.82)] border border-white/12 text-[11px] text-slate-300">
                Hold Right-Click + drag to look · Arrow Left/Right to turn
              </div>
            )
          )}
        </div>
      </div>

      {/* Respawn Banner */}
      {me && !me.alive && (
        <div className="absolute inset-0 flex items-center justify-center bg-[rgba(15,8,10,0.65)]">
          <div className="bg-[#141820] border border-rose-500/40 rounded-xl px-8 py-6 text-center">
            <h2 className="font-display text-3xl font-bold text-rose-400 mb-1">Downed by the Horde</h2>
            <p className="text-sm text-slate-300 font-mono-num">
              Respawning at camp in {Math.ceil(me.respawnTimer)}s...
            </p>
          </div>
        </div>
      )}

      {/* Subtle Toast Feed above dock */}
      <div className="absolute bottom-28 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1.5 w-full max-w-md px-4">
        {notices.map((n) => (
          <div
            key={n.id}
            className={`px-3.5 py-1.5 rounded-md text-xs font-medium border ${
              n.tone === 'warn'
                ? 'bg-[rgba(69,10,10,0.9)] border-rose-500/40 text-rose-100'
                : n.tone === 'success'
                  ? 'bg-[rgba(6,46,35,0.9)] border-emerald-500/40 text-emerald-100'
                  : 'bg-[rgba(12,16,22,0.88)] border-white/12 text-slate-100'
            }`}
          >
            {n.text}
          </div>
        ))}
      </div>

      {/* Bottom-Center Collapsible Control & Hotbar Dock */}
      <div
        className={`fixed bottom-4 left-1/2 -translate-x-1/2 flex flex-col items-center pointer-events-auto transition-transform duration-200 ${
          dockCollapsed ? 'translate-y-[calc(100%-24px)]' : 'translate-y-0'
        }`}
      >
        <button
          type="button"
          onClick={() => setDockCollapsed((v) => !v)}
          className="flex items-center gap-1 px-3 py-0.5 rounded-t-md bg-[rgba(12,16,22,0.9)] border border-b-0 border-white/10 text-[11px] text-slate-300 hover:text-white"
        >
          {dockCollapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          {dockCollapsed ? 'Show Controls' : 'Hide Controls'}
        </button>

        <div className="bg-[rgba(12,16,22,0.92)] border border-white/12 rounded-xl p-2 flex flex-wrap items-center justify-center gap-2 max-w-[94vw]">
          {/* Hotbar Slots 1-8 */}
          <div className="flex items-center gap-1.5">
            {hotbar.map((entry, idx) => {
              const meta = getSlotLabel(entry);
              const isSelected = idx === activeIndex;
              return (
                <button
                  key={`${idx}_${meta.fullName}`}
                  type="button"
                  onClick={() => onSelectSlot(idx)}
                  title={meta.fullName}
                  className={`relative w-14 h-12 rounded-lg border flex flex-col items-center justify-center px-1 transition-colors ${
                    isSelected
                      ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                      : 'bg-[#171d26] border-white/8 text-slate-300 hover:border-white/25'
                  } ${!meta.available ? 'opacity-45' : ''}`}
                >
                  <span className="absolute top-0.5 left-1 text-[10px] font-mono-num text-slate-400">
                    {idx + 1}
                  </span>
                  {meta.badge && (
                    <span className="absolute top-0.5 right-1 text-[10px] font-mono-num text-sky-300">
                      {meta.badge}
                    </span>
                  )}
                  <span className="text-[11px] font-medium truncate w-full text-center mt-2">
                    {meta.name}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="h-8 w-px bg-white/10 hidden sm:block" />

          {/* Action Buttons */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onOpenModal('craft')}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#19212c] hover:bg-[#222c3b] border border-white/10 text-xs font-medium text-slate-100 whitespace-nowrap"
            >
              <Shield className="w-3.5 h-3.5 text-amber-400" />
              Craft [C]
            </button>
            <button
              type="button"
              onClick={() => onOpenModal('build')}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#19212c] hover:bg-[#222c3b] border border-white/10 text-xs font-medium text-slate-100 whitespace-nowrap"
            >
              <Hammer className="w-3.5 h-3.5 text-sky-400" />
              Build [B]
            </button>
            <button
              type="button"
              onClick={onTogglePov}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#19212c] hover:bg-[#222c3b] border border-white/10 text-xs font-medium text-slate-100 whitespace-nowrap"
            >
              <Eye className="w-3.5 h-3.5 text-emerald-400" />
              {povMode === 'first' ? '1st POV [V]' : '3rd POV [V]'}
            </button>
            <button
              type="button"
              onClick={onToggleFlashlight}
              className={`p-2 rounded-lg border transition-colors ${
                flashlightOn
                  ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                  : 'bg-[#19212c] border-white/10 text-slate-300 hover:text-white'
              }`}
              title="Toggle Flashlight [F]"
            >
              <Flashlight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onOpenChat}
              className="flex items-center gap-1.5 px-2.5 py-2 rounded-lg bg-[#19212c] hover:bg-[#222c3b] border border-white/10 text-xs font-medium text-slate-100 whitespace-nowrap"
              title="Open Squad Chat [Enter / T]"
            >
              <MessageSquare className="w-3.5 h-3.5 text-sky-400" />
              <span className="hidden sm:inline">Chat</span>
            </button>
            <button
              type="button"
              onClick={onToggleVoice}
              className={`flex items-center gap-1.5 px-2.5 py-2 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                voiceEnabled
                  ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                  : 'bg-[#19212c] border-white/10 text-slate-300 hover:text-white'
              }`}
              title="Toggle Voice Chat [M]"
            >
              {voiceEnabled ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{voiceEnabled ? 'Mic On' : 'Voice'}</span>
            </button>
            <button
              type="button"
              onClick={onToggleMute}
              className="p-2 rounded-lg bg-[#19212c] hover:bg-[#222c3b] border border-white/10 text-slate-300 hover:text-white"
              title="Toggle Sound"
            >
              {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={onToggleTouchMode}
              className={`p-2 rounded-lg border transition-colors ${
                touchMode
                  ? 'bg-sky-500/20 border-sky-400 text-sky-300'
                  : 'bg-[#19212c] border-white/10 text-slate-300 hover:text-white'
              }`}
              title="Toggle Touch Controls"
            >
              <Gamepad2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onCycleQuality}
              className="flex items-center gap-1 px-2.5 py-2 rounded-lg bg-[#19212c] hover:bg-[#222c3b] border border-white/10 text-xs font-medium text-slate-200 whitespace-nowrap"
              title="Cycle Graphics Quality (Low / Med / High)"
            >
              <Gauge className="w-3.5 h-3.5 text-emerald-400" />
              {qualityPreset === 'low' ? 'Low' : qualityPreset === 'medium' ? 'Med' : 'High'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
