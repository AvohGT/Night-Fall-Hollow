import {
  Backpack,
  Ban,
  BedDouble,
  ChevronDown,
  ChevronUp,
  CloudLightning,
  CloudRain,
  Copy,
  Crown,
  Droplets,
  Eye,
  Gamepad2,
  Heart,
  Lock,
  MessageSquare,
  Mic,
  MicOff,
  Moon,
  Music,
  Pause,
  Skull,
  Snowflake,
  Sun,
  UserX,
  Utensils,
  Volume2,
  VolumeX,
  Wind,
  Zap,
} from 'lucide-react';
import React, { useState } from 'react';
import { ITEM_DEFINITIONS, STRUCTURE_DEFINITIONS } from '../../shared/recipes.ts';
import type { HotbarEntry, PlayerInventory, PlayerState, RoomMode, ZombieState } from '../../shared/types.ts';
import { BIOME_LABELS, formatWorldClock } from '../../shared/worldMath.ts';
import type { HudTelemetry, PovMode } from '../game/GameEngine.ts';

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
  muted: boolean;
  musicMuted: boolean;
  sprintToggled: boolean;
  voiceEnabled: boolean;
  touchMode: boolean;
  telemetry: HudTelemetry;
  notices: Array<{ id: string; text: string; tone: 'info' | 'warn' | 'success' }>;
  onSelectSlot: (idx: number) => void;
  onOpenInventory: () => void;
  onTogglePov: () => void;
  onToggleMute: () => void;
  onToggleMusic: () => void;
  onToggleSprint: () => void;
  onToggleVoice: () => void;
  onOpenChat: () => void;
  onToggleTouchMode: () => void;
  onSkipToDusk: () => void;
  onOpenPause: () => void;
  onKickPlayer: (targetId: string) => void;
  onBanPlayer: (targetId: string) => void;
}

const SHORT_NAMES: Partial<Record<string, string>> = {
  wood_hatchet: 'W.Axe',
  hatchet: 'S.Axe',
  wood_pickaxe: 'W.Pick',
  stone_pickaxe: 'S.Pick',
  copper_pickaxe: 'C.Pick',
  pickaxe: 'I.Pick',
  wood_spear: 'W.Spr',
  spear: 'C.Spr',
  battleaxe: 'B.Axe',
  crystal_blade: 'C.Bld',
  bow: 'Bow',
  crossbow: 'X-Bow',
  rifle: 'Rifle',
  wood_shield: 'W.Shld',
  iron_shield: 'I.Shld',
  berries: 'Berry',
  raw_meat: 'R.Meat',
  cooked_meat: 'Steak',
  raw_fish: 'Fish',
  cooked_fish: 'G.Fish',
  jerky: 'Jerky',
  hearty_stew: 'Stew',
  fishing_rod: 'Rod',
  boat: 'Boat',
  torch: 'Torch',
  medkit: 'Meds',
  totem_t1: 'Boss1',
  totem_t2: 'Boss2',
  totem_t3: 'Boss3',
  blueprint_workbench: 'BP.Frg',
  blueprint_campfire: 'BP.Hrth',
  blueprint_foundation: 'BP.Flr',
  blueprint_wall: 'BP.Wall',
  blueprint_doorway: 'BP.Door',
  blueprint_window_wall: 'BP.Win',
  blueprint_roof: 'BP.Roof',
  blueprint_stairs: 'BP.Str',
  blueprint_torch_post: 'BP.Lmp',
  blueprint_bed: 'BP.Bed',
  blueprint_spike_trap: 'BP.Trap',
};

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
  muted,
  musicMuted,
  sprintToggled,
  voiceEnabled,
  touchMode,
  telemetry,
  notices,
  onSelectSlot,
  onOpenInventory,
  onTogglePov,
  onToggleMute,
  onToggleMusic,
  onToggleSprint,
  onToggleVoice,
  onOpenChat,
  onToggleTouchMode,
  onSkipToDusk,
  onOpenPause,
  onKickPlayer,
  onBanPlayer,
}) => {
  const [squadCollapsed, setSquadCollapsed] = useState(false);
  const [copied, setCopied] = useState(false);
  const isHost = roomMode !== 'solo' && hostId === localPlayerId;

  const me = players.find((p) => p.id === localPlayerId);
  const clockStr = formatWorldClock(worldTime);
  const hpPct = Math.max(0, Math.min(100, (telemetry.hp / telemetry.maxHp) * 100));
  const hungerPct = Math.max(0, Math.min(100, telemetry.hunger));
  const armorPct = telemetry.equippedArmor
    ? Math.round((ITEM_DEFINITIONS[telemetry.equippedArmor]?.defense ?? 0) * 100)
    : 0;
  const shieldPct = telemetry.equippedShield
    ? Math.round((ITEM_DEFINITIONS[telemetry.equippedShield]?.defense ?? 0) * 100)
    : 0;
  const upgradeStones = inventory.items.upgrade_stone ?? 0;

  const handleCopyCode = () => {
    const shareUrl = `${window.location.origin}/?room=${roomCode}`;
    navigator.clipboard?.writeText(shareUrl).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const getSlotLabel = (entry: HotbarEntry) => {
    if (entry.kind === 'item') {
      const def = ITEM_DEFINITIONS[entry.id];
      if (entry.id === 'hands') {
        return { name: 'Hand', fullName: def.name, badge: '', available: true };
      }
      const count = inventory.items[entry.id] ?? 0;
      const ammoCount = def.ammoId ? inventory.items[def.ammoId] ?? 0 : null;
      return {
        name: SHORT_NAMES[entry.id] ?? def.name.split(' ').slice(-1)[0],
        fullName: def.name,
        badge: ammoCount !== null ? `${ammoCount}` : count > 1 ? `${count}` : '',
        available: count > 0,
      };
    }
    const sDef = STRUCTURE_DEFINITIONS[entry.type];
    return {
      name: sDef.name.split(' ').slice(-1)[0],
      fullName: sDef.name,
      badge: 'B',
      available: true,
    };
  };

  const biomeLabel = telemetry.inCave ? BIOME_LABELS.alpine_cavern : BIOME_LABELS[telemetry.biome];
  const activeBubbles = Math.max(0, Math.min(10, Math.ceil(telemetry.oxygen)));
  const showOxygen = telemetry.isUnderwater || telemetry.oxygen < 9.95;
  const weatherLabel =
    telemetry.weather === 'storm'
      ? 'Storm'
      : telemetry.weather === 'rain'
        ? 'Rain'
        : telemetry.weather === 'snow'
          ? 'Snow'
          : telemetry.weather === 'breeze'
            ? 'Breeze'
            : 'Clear';

  return (
    <div className="fixed inset-0 z-10 pointer-events-none select-none">
      {/* Underwater Blue Vignette */}
      {telemetry.isUnderwater && (
        <div className="fixed inset-0 pointer-events-none bg-[rgba(12,68,104,0.28)] shadow-[inset_0_0_90px_rgba(6,38,62,0.75)]" />
      )}
      {/* Top-Left: Compact Clock, Biome & Key Resources */}
      <div className="absolute top-2.5 left-2.5 sm:top-3 sm:left-3 pointer-events-auto">
        <div className="bg-[rgba(11,15,21,0.78)] border border-white/10 rounded-lg px-2.5 py-1.5 w-[178px] sm:w-[216px]">
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1.5 min-w-0">
              {isNight ? (
                <Moon className="w-3.5 h-3.5 text-rose-400 shrink-0" />
              ) : (
                <Sun className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              )}
              <span className="text-[11px] font-semibold text-slate-100 font-mono-num whitespace-nowrap">
                D{dayCount} · {clockStr}
              </span>
            </div>
            <div className="flex items-center gap-1 min-w-0">
              <span
                className="flex items-center gap-1 text-[10px] text-slate-300 truncate"
                title={`${biomeLabel} · ${weatherLabel}`}
              >
                {telemetry.weather === 'storm' ? (
                  <CloudLightning className="w-3 h-3 text-amber-300 shrink-0" />
                ) : telemetry.weather === 'rain' ? (
                  <CloudRain className="w-3 h-3 text-sky-400 shrink-0" />
                ) : telemetry.weather === 'snow' ? (
                  <Snowflake className="w-3 h-3 text-sky-200 shrink-0" />
                ) : telemetry.weather === 'breeze' ? (
                  <Wind className="w-3 h-3 text-emerald-300 shrink-0" />
                ) : null}
                <span className="truncate">
                  {isNight ? `${zombieCount} hostiles` : biomeLabel.split(' ')[0]}
                </span>
              </span>
              {!isNight && (
                <button
                  type="button"
                  onClick={onSkipToDusk}
                  title="Skip to Dusk"
                  className="px-1.5 py-0.5 rounded bg-white/8 hover:bg-amber-500/20 text-[10px] font-medium text-amber-300 transition-colors shrink-0"
                >
                  Dusk
                </button>
              )}
            </div>
          </div>

          {(armorPct > 0 || shieldPct > 0 || telemetry.isBlocking || telemetry.isSprinting) && (
            <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[10px] font-mono-num">
              {armorPct > 0 && (
                <span className="text-sky-300 font-medium">ARM {armorPct}%</span>
              )}
              {shieldPct > 0 && (
                <span className={telemetry.isBlocking ? 'text-amber-300 font-bold' : 'text-slate-300'}>
                  {telemetry.isBlocking ? 'BLOCKING' : `SHD ${shieldPct}%`}
                </span>
              )}
              {telemetry.isSprinting && (
                <span className="text-amber-300 font-semibold">RUN</span>
              )}
            </div>
          )}

          {/* Compact Resource Row */}
          <div className="flex items-center justify-between text-[10px] font-mono-num text-slate-300 mt-1 pt-1 border-t border-white/8">
            <span title="Timber">W {inventory.resources.wood}</span>
            <span title="Granite">S {inventory.resources.stone}</span>
            <span title="Iron Ore">I {inventory.resources.iron}</span>
            <span title="Cobalt Crystal" className="text-sky-400">
              C {inventory.resources.crystal}
            </span>
            {inventory.resources.hide > 0 && (
              <span title="Animal Hide" className="text-orange-300">
                H {inventory.resources.hide}
              </span>
            )}
            {upgradeStones > 0 && (
              <span title="Upgrade Stones" className="text-amber-300 font-semibold">
                U {upgradeStones}
              </span>
            )}
          </div>
        </div>

        {!touchMode && (
          <div className="mt-1.5">
            <button
              type="button"
              onClick={onToggleSprint}
              title="Toggle Sprint [Shift]"
              className={`flex items-center gap-1 px-2 py-1 rounded-md border text-[10px] font-semibold transition-colors ${
                sprintToggled || telemetry.isSprinting
                  ? 'bg-amber-500/25 border-amber-400/60 text-amber-200'
                  : 'bg-[rgba(11,15,21,0.78)] border-white/10 text-slate-300 hover:text-white'
              }`}
            >
              <Zap className="w-3 h-3" />
              Sprint
            </button>
          </div>
        )}
      </div>

      {/* Top-Center: Thin Horizontal Compass Line with RGB Player Dots & Gravestone Skulls */}
      <div className="absolute top-2.5 left-1/2 -translate-x-1/2 pointer-events-none flex flex-col items-center">
        <div className="relative w-44 sm:w-72 h-5 flex items-center justify-center">
          <div className="w-full h-[1.5px] bg-white/30 rounded-full relative">
            <div className="absolute left-1/2 -top-[3px] -translate-x-1/2 w-[1.5px] h-2 bg-white/60" />
            {telemetry.compassMarkers.map((m) => {
              const clampedAngle = Math.max(-Math.PI * 0.55, Math.min(Math.PI * 0.55, m.relAngle));
              const pct = 50 + (clampedAngle / (Math.PI * 0.55)) * 46;
              return (
                <div
                  key={m.id}
                  style={{ left: `${pct}%` }}
                  className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 flex flex-col items-center"
                >
                  {m.kind === 'skull' ? (
                    <Skull
                      className="w-3.5 h-3.5 drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)]"
                      style={{ color: m.color }}
                    />
                  ) : (
                    <span
                      className="w-2.5 h-2.5 rounded-full border border-white/80 shadow-[0_0_5px_rgba(0,0,0,0.9)]"
                      style={{ backgroundColor: m.color }}
                    />
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Top-Center: Active Tiered Boss Health Bar */}
      {activeBosses.length > 0 && (
        <div className="absolute top-8 left-1/2 -translate-x-1/2 flex flex-col gap-1 w-64 sm:w-80 pointer-events-none">
          {activeBosses.map((boss) => {
            const pct = Math.max(0, Math.min(100, (boss.hp / boss.maxHp) * 100));
            const tierColor =
              boss.bossTier === 3
                ? 'border-sky-400/50'
                : boss.bossTier === 2
                  ? 'border-rose-400/50'
                  : 'border-amber-400/50';
            const barColor =
              boss.bossTier === 3
                ? 'bg-sky-400'
                : boss.bossTier === 2
                  ? 'bg-rose-500'
                  : 'bg-amber-400';
            return (
              <div
                key={boss.id}
                className={`bg-[rgba(11,15,21,0.9)] border rounded-lg px-3 py-1.5 shadow-xl ${tierColor}`}
              >
                <div className="flex items-center justify-between gap-2 text-[11px] mb-1">
                  <span className="font-display font-bold tracking-wide text-slate-100 truncate">
                    {boss.bossName ?? 'Apex Fiend'}
                  </span>
                  <span className="font-mono-num text-[10px] text-slate-200 shrink-0">
                    {Math.max(0, Math.ceil(boss.hp))} / {boss.maxHp}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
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

      {/* Top-Right: Compact Utility Strip & Multiplayer Squad */}
      <div className="absolute top-2.5 right-2.5 sm:top-3 sm:right-3 flex flex-col items-end gap-1.5 pointer-events-auto">
        <div className="bg-[rgba(11,15,21,0.82)] border border-white/10 rounded-lg p-1 flex items-center gap-0.5">
          <button
            type="button"
            onClick={onTogglePov}
            title={`Camera View (${povMode === 'first' ? '1st' : '3rd'} POV) [V]`}
            className="w-7 h-7 rounded-md hover:bg-white/10 text-slate-300 hover:text-white flex items-center justify-center transition-colors"
          >
            <Eye className="w-3.5 h-3.5 text-emerald-400" />
          </button>
          <button
            type="button"
            onClick={onOpenChat}
            title="Chat [Enter / T]"
            className="w-7 h-7 rounded-md hover:bg-white/10 text-slate-300 hover:text-white flex items-center justify-center transition-colors"
          >
            <MessageSquare className="w-3.5 h-3.5 text-sky-400" />
          </button>
          <button
            type="button"
            onClick={onToggleVoice}
            title="Voice Chat [M]"
            className={`w-7 h-7 rounded-md flex items-center justify-center transition-colors ${
              voiceEnabled
                ? 'bg-emerald-500/20 text-emerald-300'
                : 'text-slate-300 hover:text-white hover:bg-white/10'
            }`}
          >
            {voiceEnabled ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={onToggleMute}
            title={muted ? 'Unmute Audio' : 'Mute Audio'}
            className="hidden sm:flex w-7 h-7 rounded-md hover:bg-white/10 text-slate-300 hover:text-white items-center justify-center transition-colors"
          >
            {muted ? <VolumeX className="w-3.5 h-3.5 text-slate-400" /> : <Volume2 className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={onToggleMusic}
            title={musicMuted ? 'Unmute Music' : 'Mute Music'}
            className={`hidden sm:flex w-7 h-7 rounded-md items-center justify-center transition-colors ${
              !musicMuted && !muted
                ? 'text-emerald-300 hover:bg-white/10'
                : 'text-slate-500 hover:bg-white/10'
            }`}
          >
            <Music className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onToggleTouchMode}
            title="Touch Controls"
            className={`hidden sm:flex w-7 h-7 rounded-md items-center justify-center transition-colors ${
              touchMode
                ? 'bg-sky-500/20 text-sky-300'
                : 'text-slate-300 hover:text-white hover:bg-white/10'
            }`}
          >
            <Gamepad2 className="w-3.5 h-3.5" />
          </button>
          <div className="w-px h-4 bg-white/10 mx-0.5" />
          <button
            type="button"
            onClick={onOpenPause}
            title="Pause [P]"
            className="w-7 h-7 rounded-md hover:bg-white/10 text-slate-200 hover:text-white flex items-center justify-center transition-colors"
          >
            <Pause className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Multiplayer Squad Roster */}
        {roomMode !== 'solo' && (
          <div className="bg-[rgba(11,15,21,0.82)] border border-white/10 rounded-lg px-2.5 py-1.5 min-w-[164px] max-w-[216px]">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setSquadCollapsed((v) => !v)}
                className="flex items-center gap-1 text-[11px] font-semibold text-slate-200 font-mono-num hover:text-white"
              >
                {hasPassword && <Lock className="w-3 h-3 text-amber-400" />}
                <span>
                  {roomCode} · {players.length}/4
                </span>
                {squadCollapsed ? (
                  <ChevronDown className="w-3 h-3 text-slate-400" />
                ) : (
                  <ChevronUp className="w-3 h-3 text-slate-400" />
                )}
              </button>
              <button
                type="button"
                onClick={handleCopyCode}
                className="flex items-center gap-1 text-[10px] text-amber-400 hover:text-amber-300 font-medium"
              >
                <Copy className="w-2.5 h-2.5" />
                {copied ? 'Copied' : 'Invite'}
              </button>
            </div>

            {!squadCollapsed && (
              <div className="mt-1.5 pt-1.5 border-t border-white/8 space-y-1">
                {players.map((p) => {
                  const showModButtons = isHost && p.id !== localPlayerId;
                  return (
                    <div key={p.id} className="flex items-center justify-between gap-1.5 text-[11px]">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className="w-2 h-2 rounded-xs shrink-0"
                          style={{ backgroundColor: p.color }}
                        />
                        <span className="truncate text-slate-200">
                          {p.name}
                          {p.id === localPlayerId ? ' (You)' : ''}
                        </span>
                        {p.id === hostId && <Crown className="w-2.5 h-2.5 text-amber-400 shrink-0" />}
                        {p.voiceSpeaking && <Volume2 className="w-2.5 h-2.5 text-emerald-400 shrink-0" />}
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <span className="font-mono-num text-[10px] text-slate-400">
                          {p.alive ? `${Math.ceil(p.hp)}` : 'Down'}
                        </span>
                        {showModButtons && (
                          <>
                            <button
                              type="button"
                              onClick={() => onKickPlayer(p.id)}
                              title={`Kick ${p.name}`}
                              className="p-0.5 rounded bg-slate-800 hover:bg-amber-500/25 text-amber-300"
                            >
                              <UserX className="w-2.5 h-2.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onBanPlayer(p.id)}
                              title={`Ban ${p.name}`}
                              className="p-0.5 rounded bg-slate-800 hover:bg-rose-500/30 text-rose-400"
                            >
                              <Ban className="w-2.5 h-2.5" />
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
        )}
      </div>

      {/* Center Crosshair & Contextual Prompt */}
      <div className="absolute inset-0 flex items-center justify-center">
        <div className="relative flex flex-col items-center">
          <div className="w-1.5 h-1.5 rounded-full bg-white/90 shadow" />
          {telemetry.interactPrompt && (
            <div className="mt-5 px-2.5 py-1 rounded bg-[rgba(10,14,19,0.85)] border border-white/12 text-[11px] font-medium text-slate-100 whitespace-nowrap">
              {telemetry.interactPrompt}
            </div>
          )}
        </div>
      </div>

      {/* Sleeping Progress Overlay */}
      {telemetry.sleeping && me && me.alive && (
        <div className="absolute inset-x-0 top-16 flex justify-center pointer-events-none px-4">
          <div className="bg-[rgba(11,15,21,0.9)] border border-indigo-400/45 rounded-xl px-5 py-3 w-72 shadow-2xl text-center">
            <div className="flex items-center justify-center gap-2 text-xs font-semibold text-indigo-200 mb-1.5">
              <BedDouble className="w-4 h-4 text-indigo-400" />
              <span>Sleeping until dawn...</span>
            </div>
            <div className="h-2 rounded-full bg-slate-800 overflow-hidden mb-1.5">
              <div
                className="h-full bg-indigo-400 transition-all duration-100"
                style={{ width: `${Math.min(100, (telemetry.sleepProgress / 10) * 100)}%` }}
              />
            </div>
            <div className="text-[11px] font-mono-num text-slate-300">
              {telemetry.sleepProgress.toFixed(1)}s / 10.0s · Move to wake up
            </div>
          </div>
        </div>
      )}

      {/* Respawn Banner */}
      {me && !me.alive && (
        <div className="absolute inset-0 flex items-center justify-center bg-[rgba(15,8,10,0.65)]">
          <div className="bg-[#141820] border border-rose-500/40 rounded-xl px-7 py-5 text-center">
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-rose-400 mb-1">
              Downed by the Horde
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 font-mono-num">
              Respawning at camp in {Math.ceil(me.respawnTimer)}s...
            </p>
          </div>
        </div>
      )}

      {/* Top-Center Toast Feed (clear of bottom viewport) */}
      {notices.length > 0 && (
        <div
          className={`absolute left-1/2 -translate-x-1/2 flex flex-col items-center gap-1 w-full max-w-sm px-3 ${
            activeBosses.length > 0 ? 'top-24 sm:top-28' : 'top-8'
          }`}
        >
          {notices.map((n) => (
            <div
              key={n.id}
              className={`px-3 py-1 rounded-md text-[11px] font-medium border text-center ${
                n.tone === 'warn'
                  ? 'bg-[rgba(69,10,10,0.9)] border-rose-500/40 text-rose-100'
                  : n.tone === 'success'
                    ? 'bg-[rgba(6,46,35,0.9)] border-emerald-500/40 text-emerald-100'
                    : 'bg-[rgba(11,15,21,0.88)] border-white/12 text-slate-100'
              }`}
            >
              {n.text}
            </div>
          ))}
        </div>
      )}

      {/* Transparent Thin Health, Hunger & Oxygen Bars Above Hotbar */}
      <div className="fixed bottom-[52px] sm:bottom-[60px] left-1/2 -translate-x-1/2 pointer-events-none flex flex-col items-center gap-1 w-[250px] sm:w-[340px] bg-transparent">
        {showOxygen && (
          <div className="flex items-center gap-1.5 w-full px-1 mb-0.5" title="Oxygen Bubbles">
            <Droplets
              className={`w-3 h-3 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)] shrink-0 ${
                activeBubbles === 0 ? 'text-rose-400 animate-pulse' : 'text-sky-400'
              }`}
            />
            <div className="flex items-center justify-between flex-1 gap-1">
              {Array.from({ length: 10 }, (_, idx) => {
                const intact = idx < activeBubbles;
                return (
                  <span
                    key={idx}
                    className={`w-2.5 h-2.5 rounded-full border transition-all duration-150 ${
                      intact
                        ? 'bg-sky-400/90 border-sky-200 shadow-[0_0_4px_rgba(56,189,248,0.65)] scale-100'
                        : 'bg-slate-800/40 border-white/15 scale-75 opacity-30'
                    }`}
                  />
                );
              })}
            </div>
          </div>
        )}

        <div className="flex items-center gap-2 w-full">
          <div className="flex items-center gap-1.5 flex-1">
            <Heart className="w-3 h-3 text-rose-400 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)] shrink-0" />
            <div className="h-[5px] flex-1 rounded-full bg-white/18 overflow-hidden shadow-[0_1px_3px_rgba(0,0,0,0.75)]">
              <div
                className="h-full bg-rose-500 transition-all duration-150"
                style={{ width: `${hpPct}%` }}
              />
            </div>
            <span className="font-mono-num text-[10px] font-semibold text-white/90 drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)] w-6 text-right">
              {Math.ceil(telemetry.hp)}
            </span>
          </div>

          <div className="flex items-center gap-1.5 flex-1">
            <Utensils
              className={`w-3 h-3 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)] shrink-0 ${
                hungerPct <= 20 ? 'text-rose-400' : 'text-amber-400'
              }`}
            />
            <div className="h-[5px] flex-1 rounded-full bg-white/18 overflow-hidden shadow-[0_1px_3px_rgba(0,0,0,0.75)]">
              <div
                className={`h-full transition-all duration-150 ${
                  hungerPct <= 20 ? 'bg-rose-500 animate-pulse' : 'bg-amber-400'
                }`}
                style={{ width: `${hungerPct}%` }}
              />
            </div>
            <span className="font-mono-num text-[10px] font-semibold text-amber-100/90 drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)] w-6 text-right">
              {Math.ceil(telemetry.hunger)}
            </span>
          </div>
        </div>
      </div>

      {/* Bottom-Center Slim Single-Row Hotbar */}
      <div className="fixed bottom-2 sm:bottom-3 left-1/2 -translate-x-1/2 pointer-events-auto max-w-[calc(100vw-12px)]">
        <div className="bg-[rgba(11,15,21,0.84)] border border-white/12 rounded-xl p-1 flex items-center gap-0.5 sm:gap-1">
          {hotbar.map((entry, idx) => {
            const meta = getSlotLabel(entry);
            const isSelected = idx === activeIndex;
            return (
              <button
                key={`${idx}_${meta.fullName}`}
                type="button"
                onClick={() => onSelectSlot(idx)}
                title={meta.fullName}
                className={`relative w-[30px] h-9 sm:w-11 sm:h-10 rounded-lg border flex flex-col items-center justify-center px-0.5 transition-colors shrink-0 ${
                  isSelected
                    ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                    : 'bg-[#171d26] border-white/8 text-slate-300 hover:border-white/25'
                } ${!meta.available ? 'opacity-40' : ''}`}
              >
                <span className="absolute top-0.5 left-1 text-[8px] sm:text-[9px] font-mono-num text-slate-400 leading-none">
                  {idx + 1}
                </span>
                {meta.badge && (
                  <span className="absolute top-0.5 right-0.5 sm:right-1 text-[8px] sm:text-[9px] font-mono-num text-sky-300 leading-none">
                    {meta.badge}
                  </span>
                )}
                <span className="text-[9px] sm:text-[10px] font-medium truncate w-full text-center mt-2 leading-tight">
                  {meta.name}
                </span>
              </button>
            );
          })}

          <div className="w-px h-6 bg-white/10 mx-0.5 shrink-0" />

          <button
            type="button"
            onClick={onOpenInventory}
            title="Inventory [I / Tab]"
            className="h-9 px-2 sm:h-10 sm:px-3 rounded-lg bg-[#19212c] hover:bg-[#222c3b] border border-white/10 text-xs font-medium text-slate-100 flex items-center justify-center gap-1.5 shrink-0"
          >
            <Backpack className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className="hidden sm:inline">Inventory</span>
          </button>
        </div>
      </div>
    </div>
  );
};
