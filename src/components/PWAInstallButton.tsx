import { Download, Smartphone, X } from 'lucide-react';
import React, { useState } from 'react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall.ts';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, isAndroid, install } = usePWAInstall();
  const [guideOpen, setGuideOpen] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs transition-colors shadow-sm"
      >
        <Download className="w-3.5 h-3.5" />
        Install Android App
      </button>
    );
  }

  if (!isIOS && !isAndroid) {
    return null;
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setGuideOpen(true)}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#19222e] hover:bg-[#222e3e] border border-emerald-400/35 text-emerald-300 font-semibold text-xs transition-colors"
      >
        <Smartphone className="w-3.5 h-3.5" />
        {isIOS ? 'Install on iOS' : 'Install on Android'}
      </button>

      {guideOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[rgba(6,9,13,0.82)]"
          onClick={(e) => {
            if (e.target === e.currentTarget) setGuideOpen(false);
          }}
        >
          <div className="w-full max-w-sm rounded-2xl bg-[#11161d] border border-white/12 p-5 shadow-2xl space-y-3.5">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-xl font-bold text-slate-100">
                {isIOS ? 'Install on iPhone / iPad' : 'Install on Android'}
              </h3>
              <button
                type="button"
                onClick={() => setGuideOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {isIOS ? (
              <p className="text-xs text-slate-300 leading-relaxed">
                1. Tap the <strong className="text-white">Share</strong> button in Safari.
                <br />
                2. Scroll down and tap <strong className="text-white">Add to Home Screen</strong>.
              </p>
            ) : (
              <p className="text-xs text-slate-300 leading-relaxed">
                1. Open this game URL directly in <strong className="text-white">Chrome</strong> (not inside an embedded preview frame).
                <br />
                2. Tap the <strong className="text-white">⋮ Menu</strong> and select <strong className="text-white">Install app</strong> to install Nightfall Hollow directly to your Android home screen in fullscreen.
              </p>
            )}
            <button
              type="button"
              onClick={() => setGuideOpen(false)}
              className="w-full py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 shadow-lg pointer-events-none">
      <span className="h-2 w-2 rounded-full bg-slate-950 animate-pulse" />
      Offline Mode — Cached assets active.
    </div>
  );
};
