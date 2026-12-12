import {
  Ban,
  Crown,
  Eye,
  Gamepad2,
  Gauge,
  Lock,
  LogOut,
  Music,
  Play,
  SlidersHorizontal,
  Smartphone,
  Unlock,
  UserCheck,
  UserX,
  Volume2,
  VolumeX,
} from 'lucide-react';
import React, { useState } from 'react';
import type { PlayerState, RoomMode } from '../../shared/types.ts';
import type { PovMode, QualityPreset } from '../game/GameEngine.ts';

interface PauseMenuProps {
  roomMode: RoomMode;
  roomName: string;
  dayCount: number;
  hostId: string;
  localPlayerId: string;
  players: PlayerState[];
  hasPassword: boolean;
  bannedNames: string[];
  povMode: PovMode;
  qualityPreset: QualityPreset;
  renderDistance: number;
  muted: boolean;
  musicMuted: boolean;
  touchMode: boolean;
  gyroEnabled: boolean;
  saving: boolean;
  onResume: () => void;
  onSaveAndQuit: () => void;
  onTogglePov: () => void;
  onCycleQuality: () => void;
  onChangeRenderDistance: (meters: number) => void;
  onToggleMute: () => void;
  onToggleMusic: () => void;
  onToggleTouchMode: () => void;
  onToggleGyro: () => void;
  onCalibrateGyro: () => void;
  onKickPlayer: (targetId: string) => void;
  onBanPlayer: (targetId: string) => void;
  onUnbanPlayer: (nameKey: string) => void;
  onSetPassword: (password: string) => void;
}

export const PauseMenu: React.FC<PauseMenuProps> = ({
  roomMode,
  roomName,
  dayCount,
  hostId,
  localPlayerId,
  players,
  hasPassword,
  bannedNames,
  povMode,
  qualityPreset,
  renderDistance,
  muted,
  musicMuted,
  touchMode,
  gyroEnabled,
  saving,
  onResume,
  onSaveAndQuit,
  onTogglePov,
  onCycleQuality,
  onChangeRenderDistance,
  onToggleMute,
  onToggleMusic,
  onToggleTouchMode,
  onToggleGyro,
  onCalibrateGyro,
  onKickPlayer,
  onBanPlayer,
  onUnbanPlayer,
  onSetPassword,
}) => {
  const isSolo = roomMode === 'solo';
  const isHost = !isSolo && hostId === localPlayerId;
  const [newPassword, setNewPassword] = useState('');
  const otherPlayers = players.filter((p) => p.id !== localPlayerId);

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center p-4 overflow-y-auto bg-[rgba(8,11,15,0.72)]">
      <div className="w-full max-w-md bg-[#11161d] border border-white/12 rounded-2xl p-5 sm:p-6 shadow-2xl space-y-4 my-auto">
        <div className="space-y-1.5 border-b border-white/10 pb-3.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-3xl font-bold text-slate-100 leading-none">
              {isSolo ? 'Game Paused' : 'Pause Menu'}
            </h2>
            <span
              className={`px-2.5 py-1 rounded-md border text-[11px] font-semibold ${
                isSolo
                  ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                  : 'bg-sky-500/15 border-sky-400/40 text-sky-300'
              }`}
            >
              {isSolo ? 'World Paused' : 'Live Multiplayer'}
            </span>
          </div>
          <p className="text-xs text-slate-400">
            <span className="text-slate-200 font-medium">{roomName}</span> · Day {dayCount}
          </p>
          {!isSolo && (
            <p className="text-[11px] text-sky-300/90 pt-0.5">
              Multiplayer worlds continue running live in the background while this menu is open.
            </p>
          )}
        </div>

        {/* Quick In-Game Options */}
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={onTogglePov}
            className="flex items-center justify-between px-3 py-2.5 rounded-xl bg-[#171f2b] hover:bg-[#1e2838] border border-white/10 text-xs font-medium text-slate-100"
          >
            <span className="flex items-center gap-2">
              <Eye className="w-4 h-4 text-sky-400" />
              Camera
            </span>
            <span className="text-slate-300 font-semibold">
              {povMode === 'first' ? '1st POV' : '3rd POV'}
            </span>
          </button>

          <button
            type="button"
            onClick={onCycleQuality}
            className="flex items-center justify-between px-3 py-2.5 rounded-xl bg-[#171f2b] hover:bg-[#1e2838] border border-white/10 text-xs font-medium text-slate-100"
          >
            <span className="flex items-center gap-2">
              <Gauge className="w-4 h-4 text-emerald-400" />
              Graphics
            </span>
            <span className="text-slate-300 font-semibold capitalize">
              {qualityPreset === 'very_low' ? 'Very Low' : qualityPreset}
            </span>
          </button>

          <button
            type="button"
            onClick={onToggleMute}
            className="flex items-center justify-between px-3 py-2.5 rounded-xl bg-[#171f2b] hover:bg-[#1e2838] border border-white/10 text-xs font-medium text-slate-100"
          >
            <span className="flex items-center gap-2">
              {muted ? (
                <VolumeX className="w-4 h-4 text-rose-400" />
              ) : (
                <Volume2 className="w-4 h-4 text-emerald-400" />
              )}
              Sound
            </span>
            <span className="text-slate-300 font-semibold">{muted ? 'Muted' : 'On'}</span>
          </button>

          <button
            type="button"
            onClick={onToggleTouchMode}
            className="flex items-center justify-between px-3 py-2.5 rounded-xl bg-[#171f2b] hover:bg-[#1e2838] border border-white/10 text-xs font-medium text-slate-100"
          >
            <span className="flex items-center gap-2">
              <Gamepad2 className="w-4 h-4 text-amber-400" />
              Touch HUD
            </span>
            <span className="text-slate-300 font-semibold">{touchMode ? 'On' : 'Off'}</span>
          </button>

          <button
            type="button"
            onClick={onToggleMusic}
            className="flex items-center justify-between px-3 py-2.5 rounded-xl bg-[#171f2b] hover:bg-[#1e2838] border border-white/10 text-xs font-medium text-slate-100"
          >
            <span className="flex items-center gap-2">
              <Music className={`w-4 h-4 ${musicMuted ? 'text-slate-500' : 'text-amber-300'}`} />
              Music
            </span>
            <span className="text-slate-300 font-semibold">{musicMuted ? 'Off' : 'On'}</span>
          </button>

          <button
            type="button"
            onClick={onToggleGyro}
            className="flex items-center justify-between px-3 py-2.5 rounded-xl bg-[#171f2b] hover:bg-[#1e2838] border border-white/10 text-xs font-medium text-slate-100"
          >
            <span className="flex items-center gap-2">
              <Smartphone className={`w-4 h-4 ${gyroEnabled ? 'text-sky-400' : 'text-slate-500'}`} />
              Gyroscope
            </span>
            <span className="text-slate-300 font-semibold">{gyroEnabled ? 'On' : 'Off'}</span>
          </button>
        </div>

        {gyroEnabled && (
          <button
            type="button"
            onClick={onCalibrateGyro}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/35 text-xs font-semibold text-sky-200 transition-colors"
          >
            <Smartphone className="w-3.5 h-3.5" />
            Calibrate Gyroscope Level
          </button>
        )}

        {/* Live Render Distance Slider */}
        <div className="px-3.5 py-2.5 rounded-xl bg-[#161c25] border border-white/10 space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="flex items-center gap-1.5 font-medium text-slate-200">
              <SlidersHorizontal className="w-3.5 h-3.5 text-sky-400" />
              Render Distance
            </span>
            <span className="font-mono-num font-semibold text-sky-300">
              {renderDistance}m ({Math.ceil(renderDistance / 32)} chunks)
            </span>
          </div>
          <input
            type="range"
            min={64}
            max={208}
            step={16}
            value={renderDistance}
            onChange={(e) => onChangeRenderDistance(Number(e.target.value))}
            className="w-full accent-sky-400 cursor-pointer"
          />
        </div>

        {/* Host Server Controls (Password, Kick, Ban, Unban) */}
        {isHost && (
          <div className="px-3.5 py-3 rounded-xl bg-[#161c25] border border-amber-400/25 space-y-3 max-h-56 overflow-y-auto">
            <div className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-1.5 font-semibold text-amber-300">
                <Crown className="w-3.5 h-3.5" />
                Host Server Controls
              </span>
              <span className="flex items-center gap-1 text-[11px] text-slate-300">
                {hasPassword ? (
                  <>
                    <Lock className="w-3 h-3 text-amber-400" /> Locked
                  </>
                ) : (
                  <>
                    <Unlock className="w-3 h-3 text-emerald-400" /> Open
                  </>
                )}
              </span>
            </div>

            {/* Room Password Updater */}
            <div className="flex gap-1.5">
              <input
                type="password"
                maxLength={24}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder={hasPassword ? 'Set new password...' : 'Add password (optional)...'}
                className="flex-1 min-w-0 px-2.5 py-1.5 bg-[#0d1117] border border-white/12 rounded-lg text-xs text-slate-100 focus:outline-none focus:border-amber-400"
              />
              <button
                type="button"
                disabled={!newPassword.trim()}
                onClick={() => {
                  onSetPassword(newPassword);
                  setNewPassword('');
                }}
                className="px-2.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 font-semibold text-xs shrink-0"
              >
                Set
              </button>
              {hasPassword && (
                <button
                  type="button"
                  onClick={() => {
                    onSetPassword('');
                    setNewPassword('');
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs shrink-0"
                >
                  Open
                </button>
              )}
            </div>

            {/* Connected Players Kick/Ban */}
            {otherPlayers.length > 0 ? (
              <div className="space-y-1.5">
                <div className="text-[11px] text-slate-400 font-medium">Squad Moderation</div>
                {otherPlayers.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#0d1117] border border-white/8 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2 h-2 rounded-sm shrink-0"
                        style={{ backgroundColor: p.color }}
                      />
                      <span className="truncate text-slate-200">{p.name}</span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onKickPlayer(p.id)}
                        className="flex items-center gap-1 px-2 py-1 rounded bg-amber-500/15 hover:bg-amber-500/30 border border-amber-400/30 text-amber-300 text-[11px] font-medium"
                      >
                        <UserX className="w-3 h-3" />
                        Kick
                      </button>
                      <button
                        type="button"
                        onClick={() => onBanPlayer(p.id)}
                        className="flex items-center gap-1 px-2 py-1 rounded bg-rose-500/15 hover:bg-rose-500/30 border border-rose-500/35 text-rose-300 text-[11px] font-medium"
                      >
                        <Ban className="w-3 h-3" />
                        Ban
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-[11px] text-slate-500">
                No other survivors in this session yet.
              </div>
            )}

            {/* Banned Players Unban List */}
            {bannedNames.length > 0 && (
              <div className="space-y-1 pt-1 border-t border-white/10">
                <div className="text-[11px] text-rose-300 font-medium">
                  Banned ({bannedNames.length})
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {bannedNames.map((bn) => (
                    <button
                      key={bn}
                      type="button"
                      onClick={() => onUnbanPlayer(bn.toLowerCase())}
                      title={`Unban ${bn}`}
                      className="flex items-center gap-1 px-2 py-1 rounded bg-rose-950/60 hover:bg-emerald-950/60 border border-rose-500/35 hover:border-emerald-400/40 text-[11px] text-slate-200"
                    >
                      <span>{bn}</span>
                      <UserCheck className="w-3 h-3 text-emerald-400" />
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        <div className="px-3 py-2 rounded-xl bg-[#0d1117] border border-white/8 text-[11px] text-slate-400 leading-relaxed">
          <span className="text-slate-200 font-medium">Controls:</span> WASD Move · Shift Sprint ·
          Left-Click Attack/Mine · Right-Click Aim / Shield · G Block · E Interact / Hearth / Forge · Q Eat/Heal · R Rotate/Repair · I / Tab Inventory · Enter/T Chat · M Voice · P Pause
        </div>

        <div className="space-y-2 pt-1">
          <button
            type="button"
            onClick={onResume}
            className="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm transition-colors"
          >
            <Play className="w-4 h-4 fill-current" />
            Resume Game
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={onSaveAndQuit}
            className="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-[#1a222d] hover:bg-rose-950/60 border border-white/10 hover:border-rose-500/40 disabled:opacity-50 text-slate-100 font-semibold text-sm transition-colors"
          >
            <LogOut className="w-4 h-4 text-rose-400" />
            {saving
              ? 'Saving World...'
              : isSolo
                ? 'Save & Quit to Menu'
                : 'Save & Quit'}
          </button>
        </div>
      </div>
    </div>
  );
};
