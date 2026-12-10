import { ArrowUp, Crosshair, RotateCw } from 'lucide-react';
import React, { useRef, useState } from 'react';

interface TouchControlsProps {
  isBuildSelected: boolean;
  hasInteractPrompt: boolean;
  onMove: (x: number, y: number, sprint: boolean) => void;
  onLook: (dx: number, dy: number) => void;
  onAction: () => void;
  onJump: () => void;
  onInteract: () => void;
}

export const TouchControls: React.FC<TouchControlsProps> = ({
  isBuildSelected,
  hasInteractPrompt,
  onMove,
  onLook,
  onAction,
  onJump,
  onInteract,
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
    const sprint = dist / maxRadius > 0.82;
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
        className="fixed top-20 right-0 bottom-28 left-1/3 pointer-events-auto touch-none"
      />

      {/* Left Virtual Analog Stick */}
      <div
        ref={padRef}
        onTouchStart={handlePadTouchStart}
        onTouchMove={handlePadTouchMove}
        onTouchEnd={handlePadTouchEnd}
        onTouchCancel={handlePadTouchEnd}
        className="fixed bottom-28 left-4 w-32 h-32 rounded-full bg-[rgba(12,16,22,0.58)] border border-white/20 flex items-center justify-center pointer-events-auto touch-none"
      >
        <div
          className="w-12 h-12 rounded-full bg-amber-400/85 border-2 border-white/60 shadow-lg pointer-events-none"
          style={{
            transform: `translate3d(${knob.x}px, ${knob.y}px, 0)`,
          }}
        />
      </div>

      {/* Right Action Cluster */}
      <div className="fixed bottom-28 right-4 flex items-end gap-3 pointer-events-auto touch-none">
        {(hasInteractPrompt || isBuildSelected) && (
          <button
            type="button"
            onTouchStart={(e) => {
              e.stopPropagation();
              onInteract();
            }}
            onClick={onInteract}
            className="w-12 h-12 rounded-full bg-[rgba(17,24,33,0.85)] border border-sky-400/50 text-sky-300 flex items-center justify-center active:scale-95"
            aria-label={isBuildSelected ? 'Rotate structure' : 'Interact'}
          >
            <RotateCw className="w-5 h-5" />
          </button>
        )}

        <button
          type="button"
          onTouchStart={(e) => {
            e.stopPropagation();
            onJump();
          }}
          onClick={onJump}
          className="w-13 h-13 rounded-full bg-[rgba(17,24,33,0.85)] border border-white/20 text-slate-100 flex items-center justify-center active:scale-95"
          aria-label="Jump"
        >
          <ArrowUp className="w-6 h-6" />
        </button>

        <button
          type="button"
          onTouchStart={startHoldAction}
          onTouchEnd={stopHoldAction}
          onTouchCancel={stopHoldAction}
          onClick={onAction}
          className="w-16 h-16 rounded-full bg-amber-500/90 border-2 border-amber-200/70 text-slate-950 font-bold flex items-center justify-center shadow-lg active:scale-95"
          aria-label="Attack or Harvest or Place"
        >
          <Crosshair className="w-7 h-7" />
        </button>
      </div>
    </div>
  );
};
