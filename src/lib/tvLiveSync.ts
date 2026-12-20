export type TvCounterPhase = 'idle' | 'picking' | 'booked';

export interface TvCounterLiveState {
  clientId: string;
  drawId: string;
  drawCode: string;
  customerLabel: string;
  selectedNumbers: number[];
  stakeEtb: number;
  cardsCount: number;
  phase: TvCounterPhase;
  ticketCode?: string;
  updatedAt: number;
}

const CHANNEL_NAME = 'nexaplay-tv-live-sync';
const STORAGE_PREFIX = 'nexaplay:tv-live-sync:';
const PICKING_TTL_MS = 90_000;
const BOOKED_TTL_MS = 6_000;

function storageKey(clientId: string): string {
  return `${STORAGE_PREFIX}${clientId || 'default'}`;
}

export function isTvCounterStateFresh(
  state: TvCounterLiveState | null | undefined,
  nowMs = Date.now()
): state is TvCounterLiveState {
  if (!state) return false;
  const age = nowMs - state.updatedAt;
  if (age < 0) return true;
  if (state.phase === 'booked') return age <= BOOKED_TTL_MS;
  if (state.phase === 'picking') return age <= PICKING_TTL_MS && state.selectedNumbers.length > 0;
  return false;
}

export function readTvCounterSync(clientId: string): TvCounterLiveState | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(storageKey(clientId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as TvCounterLiveState;
    return isTvCounterStateFresh(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function publishTvCounterSync(state: TvCounterLiveState): void {
  if (typeof window === 'undefined') return;
  const normalized: TvCounterLiveState = {
    ...state,
    selectedNumbers: [...state.selectedNumbers].sort((a, b) => a - b),
    updatedAt: state.updatedAt || Date.now(),
  };

  try {
    if (normalized.phase === 'idle') {
      window.localStorage.removeItem(storageKey(normalized.clientId));
    } else {
      window.localStorage.setItem(storageKey(normalized.clientId), JSON.stringify(normalized));
    }
  } catch {
    // Ignore storage quota / private-browsing blocks
  }

  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const bc = new BroadcastChannel(CHANNEL_NAME);
      bc.postMessage(normalized);
      bc.close();
    }
  } catch {
    // BroadcastChannel unavailable in restricted contexts
  }
}

export function subscribeTvCounterSync(
  clientId: string,
  onUpdate: (state: TvCounterLiveState | null) => void
): () => void {
  if (typeof window === 'undefined') return () => undefined;

  const targetKey = storageKey(clientId);
  onUpdate(readTvCounterSync(clientId));

  let bc: BroadcastChannel | null = null;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      bc = new BroadcastChannel(CHANNEL_NAME);
      bc.onmessage = (event: MessageEvent<TvCounterLiveState>) => {
        const msg = event.data;
        if (!msg || msg.clientId !== clientId) return;
        onUpdate(isTvCounterStateFresh(msg) ? msg : null);
      };
    }
  } catch {
    bc = null;
  }

  const onStorage = (e: StorageEvent) => {
    if (e.key !== targetKey) return;
    if (!e.newValue) {
      onUpdate(null);
      return;
    }
    try {
      const parsed = JSON.parse(e.newValue) as TvCounterLiveState;
      onUpdate(isTvCounterStateFresh(parsed) ? parsed : null);
    } catch {
      onUpdate(null);
    }
  };

  window.addEventListener('storage', onStorage);

  const expiryTimer = window.setInterval(() => {
    onUpdate(readTvCounterSync(clientId));
  }, 1500);

  return () => {
    window.removeEventListener('storage', onStorage);
    window.clearInterval(expiryTimer);
    if (bc) {
      try {
        bc.close();
      } catch {
        // Ignore close error
      }
    }
  };
}
