import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';
import { attemptChunkRecoveryReload, isChunkLoadError } from './lib/lazyRetry';
import { CANONICAL_PUBLIC_ORIGIN } from './lib/publicLinks';

const SW_RELOAD_GUARD_KEY = 'nxp_sw_reload_at';
const SW_RELOAD_COOLDOWN_MS = 15_000;

function registerAutoUpdatePwa(): void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  const host = window.location.hostname;
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host.startsWith('ais-dev-') ||
    host.startsWith('ais-pre-')
  ) {
    return;
  }

  let hadController = Boolean(navigator.serviceWorker.controller);
  let reloadedForSw = false;

  const triggerCleanReload = () => {
    if (reloadedForSw) return;
    try {
      const lastReload = Number(window.sessionStorage.getItem(SW_RELOAD_GUARD_KEY) || '0');
      if (Number.isFinite(lastReload) && Date.now() - lastReload < SW_RELOAD_COOLDOWN_MS) {
        return;
      }
      window.sessionStorage.setItem(SW_RELOAD_GUARD_KEY, String(Date.now()));
    } catch {
      // Proceed if sessionStorage is restricted
    }
    reloadedForSw = true;
    const nextUrl = new URL(window.location.href);
    nextUrl.searchParams.set('_r', String(Date.now()));
    window.location.replace(nextUrl.toString());
  };

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) {
      hadController = true;
      return;
    }
    triggerCleanReload();
  });

  const updateSW = registerSW({
    immediate: true,
    onNeedRefresh() {
      void updateSW(true);
    },
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;
      const checkForUpdate = () => {
        if (navigator.onLine) {
          void registration.update().catch(() => {});
        }
      };
      checkForUpdate();
      window.setInterval(checkForUpdate, 60_000);
      window.addEventListener('online', checkForUpdate);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          checkForUpdate();
        }
      });
    },
  });
}

if (typeof window !== 'undefined') {
  const currentUrl = new URL(window.location.href);
  if (currentUrl.hostname.startsWith('ais-pre-')) {
    window.location.replace(
      `${CANONICAL_PUBLIC_ORIGIN}${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`
    );
  }
  if (currentUrl.searchParams.has('_r')) {
    currentUrl.searchParams.delete('_r');
    window.history.replaceState(null, '', currentUrl.pathname + currentUrl.search + currentUrl.hash);
  }
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault();
    attemptChunkRecoveryReload();
  });
  window.addEventListener('unhandledrejection', (event) => {
    if (isChunkLoadError(event.reason)) {
      attemptChunkRecoveryReload();
      return;
    }
    const reasonMsg =
      event.reason instanceof Error
        ? event.reason.message
        : typeof event.reason === 'string'
          ? event.reason
          : '';
    if (reasonMsg.toLowerCase().includes('target id already exists')) {
      event.preventDefault();
    }
  });
  registerAutoUpdatePwa();
  (window as unknown as { __nxpMounted?: boolean }).__nxpMounted = true;
}

createRoot(document.getElementById('root')!).render(<App />);
