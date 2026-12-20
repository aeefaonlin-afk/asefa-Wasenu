import { ComponentType, lazy, LazyExoticComponent } from 'react';

const RELOAD_GUARD_KEY = 'nexaplay_chunk_reload_at';
const RELOAD_COOLDOWN_MS = 15_000;

export function isChunkLoadError(error: unknown): boolean {
  const msg =
    error instanceof Error
      ? `${error.name} ${error.message}`
      : typeof error === 'string'
        ? error
        : '';
  const lower = msg.toLowerCase();
  return (
    lower.includes('failed to fetch dynamically imported module') ||
    lower.includes('importing a module script failed') ||
    lower.includes('error loading dynamically imported module') ||
    lower.includes('loading chunk') ||
    lower.includes('chunkloaderror')
  );
}

export function attemptChunkRecoveryReload(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const raw = window.sessionStorage.getItem(RELOAD_GUARD_KEY);
    const lastAt = raw ? Number(raw) : 0;
    const now = Date.now();
    if (Number.isFinite(lastAt) && now - lastAt < RELOAD_COOLDOWN_MS) {
      return false;
    }
    window.sessionStorage.setItem(RELOAD_GUARD_KEY, String(now));
    const target = new URL(window.location.href);
    target.searchParams.set('_r', String(now));
    window.location.replace(target.toString());
    return true;
  } catch {
    return false;
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function lazyWithRetry<T extends ComponentType<any>>(
  importer: () => Promise<{ default: T }>
): LazyExoticComponent<T> {
  return lazy(async () => {
    const wait = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));
    let lastError: unknown;
    const delays = [0, 250, 750];

    for (let i = 0; i < delays.length; i++) {
      if (delays[i] > 0) await wait(delays[i]);
      try {
        return await importer();
      } catch (err) {
        lastError = err;
        if (!isChunkLoadError(err)) {
          throw err;
        }
      }
    }

    if (attemptChunkRecoveryReload()) {
      // Keep promise pending briefly while the browser reloads fresh HTML + asset hashes
      await wait(5_000);
    }

    throw lastError;
  });
}
