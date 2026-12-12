import { ArrowDown, ArrowUp, Hand, LogOut, RotateCw, Shield, Swords, Zap } from 'lucide-react';
import React, { useRef, useState } from 'react';

interface TouchControlsProps {
  isBuildSelected: boolean;
  hasInteractPrompt: boolean;
  hasShield: boolean;
  isBlocking: boolean;
  isSwimming: boolean;
  inBoat?: boolean;
  sprintToggled: boolean;
  onMove: (x: number, y: number, sprint: boolean) => void;
  onLook: (dx: number, dy: number) => void;
  onAction: () => void;
  onJump: () => void;
  onDiveChange: (diving: boolean) => void;
  onInteract: () => void;
  onToggleSprint: () => void;
  onBlockChange: (blocking: boolean) => void;
}

export const TouchControls: React.FC<TouchControlsProps> = ({
  isBuildSelected,
  hasInteractPrompt,
  hasShield,
  isBlocking,
  isSwimming,
  inBoat = false,
  sprintToggled,
  onMove,
  onLook,
  onAction,
  onJump,
  onDiveChange,
  onInteract,
  onToggleSprint,
  onBlockChange,
}) => {
  const padRef = useRef<HTMLDivElement | null>(null);
  const moveTouchId = useRef<number | null>(null);
  const lookTouchId = useRef<number | null>(null);
  const lastLookPos = useRef<{ x: number; y: number } | null>(null);
  const actionInterval = useRef<number | null>(null);

  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const maxRadius = 42;

  const updateJoystick = (clientX: number, clientY: number) => {
    const pad = padRef.current;
    if (!pad) return;
    const rect = pad.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxRadius) {
      dx = (dx / dist) * maxRadius;
      dy = (dy / dist) * maxRadius;
    }
    setKnob({ x: dx, y: dy });
    const nx = dx / maxRadius;
    const ny = -dy / maxRadius; // Up on screen = forward (+1)
    const sprint = sprintToggled || dist / maxRadius > 0.85;
    onMove(nx, ny, sprint);
  };

  const resetJoystick = () => {
    moveTouchId.current = null;
    setKnob({ x: 0, y: 0 });
    onMove(0, 0, false);
  };

  const handlePadTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (moveTouchId.current !== null) return;
    const touch = e.changedTouches[0];
    if (!touch) return;
    moveTouchId.current = touch.identifier;
    updateJoystick(touch.clientX, touch.clientY);
  };

  const handlePadTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    e.stopPropagation();
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (t.identifier === moveTouchId.current) {
        updateJoystick(t.clientX, t.clientY);
        break;
      }
    }
  };

  const handlePadTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    e.stopPropagation();
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === moveTouchId.current) {
        resetJoystick();
        break;
      }
    }
  };

  const handleLookTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (lookTouchId.current !== null) return;
    const t = e.changedTouches[0];
    if (!t) return;
    lookTouchId.current = t.identifier;
    lastLookPos.current = { x: t.clientX, y: t.clientY };
  };

  const handleLookTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (t.identifier === lookTouchId.current && lastLookPos.current) {
        const dx = t.clientX - lastLookPos.current.x;
        const dy = t.clientY - lastLookPos.current.y;
        lastLookPos.current = { x: t.clientX, y: t.clientY };
        onLook(dx, dy);
        break;
      }
    }
  };

  const handleLookTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === lookTouchId.current) {
        lookTouchId.current = null;
        lastLookPos.current = null;
        break;
      }
    }
  };

  const startHoldAction = (e: React.TouchEvent) => {
    e.stopPropagation();
    onAction();
    if (actionInterval.current === null) {
      actionInterval.current = window.setInterval(() => {
        onAction();
      }, 360);
    }
  };

  const stopHoldAction = (e: React.TouchEvent) => {
    e.stopPropagation();
    if (actionInterval.current !== null) {
      clearInterval(actionInterval.current);
      actionInterval.current = null;
    }
  };

  return (
    <div className="fixed inset-0 z-10 pointer-events-none touch-none select-none">
      {/* Right-half Look Surface (sits behind HUD buttons) */}
      <div
        onTouchStart={handleLookTouchStart}
        onTouchMove={handleLookTouchMove}
        onTouchEnd={handleLookTouchEnd}
        onTouchCancel={handleLookTouchEnd}
        className="fixed top-14 right-0 bottom-16 left-1/3 pointer-events-auto touch-none"
      />

      {/* Left Virtual Analog Stick */}
      <div
        ref={padRef}
        onTouchStart={handlePadTouchStart}
        onTouchMove={handlePadTouchMove}
        onTouchEnd={handlePadTouchEnd}
        onTouchCancel={handlePadTouchEnd}
        className="fixed bottom-16 left-3 w-28 h-28 rounded-full bg-[rgba(12,16,22,0.54)] border border-white/20 flex items-center justify-center pointer-events-auto touch-none"
      >
        <div
          className="w-11 h-11 rounded-full bg-amber-400/85 border-2 border-white/60 shadow-lg pointer-events-none"
          style={{
            transform: `translate3d(${knob.x}px, ${knob.y}px, 0)`,
          }}
        />
      </div>

      {/* Sprint Toggle Button above Analog Stick */}
      <button
        type="button"
        onTouchStart={(e) => {
          e.stopPropagation();
          onToggleSprint();
        }}
        onClick={onToggleSprint}
        className={`fixed bottom-48 left-4 px-2.5 py-1.5 rounded-full border text-[11px] font-semibold flex items-center gap-1 pointer-events-auto touch-none active:scale-95 ${
          sprintToggled
            ? 'bg-amber-500/85 border-amber-200 text-slate-950 shadow-lg'
            : 'bg-[rgba(17,24,33,0.85)] border-white/20 text-slate-200'
        }`}
        aria-label="Toggle Sprint"
      >
        <Zap className="w-3.5 h-3.5" />
        Sprint
      </button>

      {/* Right Action Cluster */}
      <div className="fixed bottom-16 right-3 flex items-end gap-2.5 pointer-events-auto touch-none">
        {hasShield && (
          <button
            type="button"
            onTouchStart={(e) => {
              e.stopPropagation();
              onBlockChange(true);
            }}
            onTouchEnd={(e) => {
              e.stopPropagation();
              onBlockChange(false);
            }}
            onTouchCancel={(e) => {
              e.stopPropagation();
              onBlockChange(false);
            }}
            className={`w-12 h-12 rounded-full border flex items-center justify-center active:scale-95 ${
              isBlocking
                ? 'bg-sky-500/85 border-sky-200 text-slate-950 shadow-lg'
                : 'bg-[rgba(17,24,33,0.85)] border-sky-400/50 text-sky-300'
            }`}
            aria-label="Hold to Block with Shield"
          >
            <Shield className="w-5 h-5" />
          </button>
        )}

        <button
          type="button"
          onTouchStart={(e) => {
            e.stopPropagation();
            onInteract();
          }}
          onClick={onInteract}
          className={`w-12 h-12 rounded-full border flex flex-col items-center justify-center active:scale-95 transition-colors ${
            hasInteractPrompt || isBuildSelected
              ? 'bg-sky-500/25 border-sky-300 text-sky-200 shadow-lg'
              : 'bg-[rgba(17,24,33,0.85)] border-white/20 text-slate-300'
          }`}
          aria-label={isBuildSelected ? 'Rotate Structure' : 'Interact'}
          title={isBuildSelected ? 'Rotate Structure' : 'Interact'}
        >
          {isBuildSelected ? <RotateCw className="w-5 h-5" /> : <Hand className="w-5 h-5" />}
        </button>

        {isSwimming && !inBoat && (
          <button
            type="button"
            onTouchStart={(e) => {
              e.stopPropagation();
              onDiveChange(true);
            }}
            onTouchEnd={(e) => {
              e.stopPropagation();
              onDiveChange(false);
            }}
            onTouchCancel={(e) => {
              e.stopPropagation();
              onDiveChange(false);
            }}
            className="w-12 h-12 rounded-full bg-[rgba(12,56,88,0.85)] border border-sky-300/50 text-sky-200 flex items-center justify-center active:scale-95"
            aria-label="Dive Down"
          >
            <ArrowDown className="w-5 h-5" />
          </button>
        )}

        <button
          type="button"
          onTouchStart={(e) => {
            e.stopPropagation();
            onJump();
          }}
          onClick={onJump}
          className={`w-13 h-13 rounded-full border flex items-center justify-center active:scale-95 ${
            inBoat
              ? 'bg-[rgba(180,83,9,0.75)] border-amber-300/60 text-amber-100'
              : isSwimming
                ? 'bg-[rgba(12,56,88,0.85)] border-sky-300/50 text-sky-100'
                : 'bg-[rgba(17,24,33,0.85)] border-white/20 text-slate-100'
          }`}
          aria-label={inBoat ? 'Disembark Boat' : isSwimming ? 'Swim Up' : 'Jump'}
        >
          {inBoat ? <LogOut className="w-5 h-5" /> : <ArrowUp className="w-6 h-6" />}
        </button>

        <button
          type="button"
          onTouchStart={startHoldAction}
          onTouchEnd={stopHoldAction}
          onTouchCancel={stopHoldAction}
          onClick={onAction}
          className="w-16 h-16 rounded-full bg-amber-500/90 border-2 border-amber-200/70 text-slate-950 font-bold flex items-center justify-center shadow-lg active:scale-95"
          aria-label="Attack, Mine, or Break"
          title="Attack / Mine / Break"
        >
          <Swords className="w-7 h-7" />
        </button>
      </div>
    </div>
  );
};
