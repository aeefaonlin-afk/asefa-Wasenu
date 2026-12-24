import { useEffect, useState } from 'react';
import { Download, Share, X } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const DISMISS_KEY = 'nxp_pwa_prompt_dismissed_at';

export function PwaInstallPrompt() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [showIosHint, setShowIosHint] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone);
    if (isStandalone) return;

    try {
      const lastDismissed = Number(window.localStorage.getItem(DISMISS_KEY) || '0');
      if (lastDismissed > 0 && Date.now() - lastDismissed < 1000 * 60 * 60 * 24 * 3) {
        setDismissed(true);
        return;
      }
    } catch {
      // Ignore storage restrictions
    }

    const ua = window.navigator.userAgent || '';
    const isIos = /iPad|iPhone|iPod/.test(ua) && !('MSStream' in window);
    const isSafari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua);
    if (isIos && isSafari) {
      setShowIosHint(true);
    }

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setDeferredPrompt(null);
      setShowIosHint(false);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const handleDismiss = () => {
    setDismissed(true);
    setDeferredPrompt(null);
    setShowIosHint(false);
    try {
      window.localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      // Ignore storage restrictions
    }
  };

  const handleInstallClick = async () => {
    if (!deferredPrompt) return;
    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        setDeferredPrompt(null);
      }
    } catch {
      setDeferredPrompt(null);
    }
  };

  if (dismissed || (!deferredPrompt && !showIosHint)) return null;

  return (
    <div
      role="region"
      aria-label="Install NexaPlay App"
      className="fixed bottom-3 right-3 left-3 sm:left-auto sm:w-80 z-50 rounded-xl border border-emerald-400/35 bg-[#0B1714]/95 backdrop-blur-md shadow-2xl p-3 flex items-center gap-3"
    >
      <img
        src="/pwa-192x192.png"
        alt="NexaPlay"
        className="w-10 h-10 rounded-lg shrink-0 border border-white/10"
      />
      <div className="min-w-0 flex-1">
        <p className="text-xs font-bold text-white truncate">Install NexaPlay App</p>
        {deferredPrompt ? (
          <p className="text-[11px] text-slate-300 truncate">
            Fast home-screen access on mobile
          </p>
        ) : (
          <p className="text-[11px] text-slate-300 flex items-center gap-1 flex-wrap">
            Tap <Share className="w-3 h-3 text-emerald-300 inline" /> then{' '}
            <strong className="text-white">Add to Home Screen</strong>
          </p>
        )}
      </div>
      {deferredPrompt && (
        <button
          type="button"
          onClick={() => void handleInstallClick()}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#00A859] hover:brightness-110 text-white text-[11px] font-bold shrink-0 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Install</span>
        </button>
      )}
      <button
        type="button"
        onClick={handleDismiss}
        aria-label="Dismiss install prompt"
        className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-white/10 shrink-0 cursor-pointer"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
