import { useEffect, useState } from 'react';

let clockOffsetMs = 0;
let hasSyncedClock = false;
const clockListeners = new Set<() => void>();

export function hasServerClockSynced(): boolean {
  return hasSyncedClock;
}

export function getClockOffsetMs(): number {
  return clockOffsetMs;
}

export function getSyncedNowMs(): number {
  return Date.now() + clockOffsetMs;
}

export function syncServerClock(serverTimeMs: number, roundTripMs = 0): void {
  if (!Number.isFinite(serverTimeMs) || serverTimeMs <= 0) return;
  const clampedRtt = Number.isFinite(roundTripMs)
    ? Math.max(0, Math.min(4000, roundTripMs))
    : 0;
  const estimatedClientMidMs = Date.now() - Math.round(clampedRtt / 2);
  const nextOffset = Math.round(serverTimeMs - estimatedClientMidMs);
  const prevOffset = clockOffsetMs;
  clockOffsetMs = nextOffset;
  hasSyncedClock = true;
  if (Math.abs(nextOffset - prevOffset) >= 1000) {
    clockListeners.forEach((listener) => listener());
  }
}

export function subscribeServerClock(listener: () => void): () => void {
  clockListeners.add(listener);
  return () => {
    clockListeners.delete(listener);
  };
}

export function useSyncedNowMs(): number {
  const [nowMs, setNowMs] = useState<number>(() => getSyncedNowMs());

  useEffect(() => {
    const refreshNow = () => {
      setNowMs(getSyncedNowMs());
    };
    const unsub = subscribeServerClock(refreshNow);

    let timerId: number | undefined;
    const scheduleNextSecond = () => {
      const current = getSyncedNowMs();
      const msUntilNextSec = Math.max(50, 1000 - (current % 1000) + 15);
      timerId = window.setTimeout(() => {
        if (typeof document === 'undefined' || !document.hidden) {
          setNowMs(getSyncedNowMs());
        }
        scheduleNextSecond();
      }, msUntilNextSec);
    };
    scheduleNextSecond();

    const onWake = () => {
      if (typeof document === 'undefined' || !document.hidden) {
        setNowMs(getSyncedNowMs());
      }
    };
    window.addEventListener('focus', onWake);
    document.addEventListener('visibilitychange', onWake);

    return () => {
      unsub();
      if (timerId !== undefined) window.clearTimeout(timerId);
      window.removeEventListener('focus', onWake);
      document.removeEventListener('visibilitychange', onWake);
    };
  }, []);

  return nowMs;
}

export function toTimestampMs(ts: unknown): number | null {
  if (!ts) return null;
  if (ts instanceof Date) return Number.isNaN(ts.getTime()) ? null : ts.getTime();
  if (typeof ts === 'number') return Number.isFinite(ts) ? ts : null;
  if (typeof ts === 'string') {
    const parsed = Date.parse(ts);
    return Number.isNaN(parsed) ? null : parsed;
  }
  if (typeof ts === 'object' && ts !== null) {
    if ('toDate' in ts && typeof (ts as { toDate: () => Date }).toDate === 'function') {
      const d = (ts as { toDate: () => Date }).toDate();
      return Number.isNaN(d.getTime()) ? null : d.getTime();
    }
    if ('seconds' in ts && typeof (ts as { seconds: number }).seconds === 'number') {
      return (ts as { seconds: number }).seconds * 1000;
    }
  }
  return null;
}

export const FIXED_ROUND_SECONDS = 60;
export const MIN_FULL_ROUND_SECONDS = FIXED_ROUND_SECONDS;

export function getAlignedCycleTargetMs(
  nowMs: number,
  _cycleSec = FIXED_ROUND_SECONDS,
  _minLeadSec = FIXED_ROUND_SECONDS
): { targetMs: number; countdownSeconds: number } {
  const targetMs = nowMs + FIXED_ROUND_SECONDS * 1000;
  return {
    targetMs,
    countdownSeconds: FIXED_ROUND_SECONDS,
  };
}

export function isOnAlignedBoundary(targetMs: number, _cycleSec = FIXED_ROUND_SECONDS): boolean {
  const cycleMs = FIXED_ROUND_SECONDS * 1000;
  const mod = targetMs % cycleMs;
  return mod <= 1500 || cycleMs - mod <= 1500;
}

export interface UnifiedCountdownDrawLike {
  status?: string;
  scheduledAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
  countdownSeconds?: number;
  totalTickets?: number;
  drawnNumbers?: number[];
}

export function getRoundTargetMs(
  draw: UnifiedCountdownDrawLike | null | undefined,
  hasCommittedBets: boolean
): number | null {
  if (!draw || draw.status === 'completed' || draw.status === 'cancelled') return null;
  const drawnLen = draw.drawnNumbers?.length ?? 0;
  if (!hasCommittedBets && drawnLen === 0) return null;

  const schedMs = toTimestampMs(draw.scheduledAt);
  const updatedMs = toTimestampMs(draw.updatedAt);
  const createdMs = toTimestampMs(draw.createdAt);
  const ticketsCount =
    typeof draw.totalTickets === 'number' ? Math.max(0, Math.round(draw.totalTickets)) : 0;

  // On the very first bet (totalTickets === 1, no balls drawn yet), updatedAt is the authoritative
  // Firestore server request.time of that first bet. Never allow a stale pre-bet scheduledAt or a
  // skewed phone clock behind server time to fire Ball #1 before the full 60 seconds finish.
  if (drawnLen === 0 && ticketsCount === 1 && updatedMs) {
    if (!schedMs || schedMs < updatedMs + 45_000) {
      return updatedMs + FIXED_ROUND_SECONDS * 1000;
    }
  }

  // Reject impossible scheduledAt values earlier than draw creation + 45s while still pre-draw
  if (drawnLen === 0 && ticketsCount > 0 && schedMs && createdMs && schedMs < createdMs + 45_000) {
    return (updatedMs && ticketsCount === 1 ? updatedMs : createdMs) + FIXED_ROUND_SECONDS * 1000;
  }

  if (schedMs) return schedMs;
  if (updatedMs && ticketsCount === 1) return updatedMs + FIXED_ROUND_SECONDS * 1000;
  return createdMs ? createdMs + FIXED_ROUND_SECONDS * 1000 : null;
}

export function computeUnifiedRoundCountdown(params: {
  nowMs: number;
  draw: UnifiedCountdownDrawLike | null | undefined;
  hasCommittedBets: boolean;
  defaultCycleSec?: number;
  nextScheduledRunMs?: number | null;
}): number {
  const {
    nowMs,
    draw,
    hasCommittedBets,
  } = params;

  if (draw?.status === 'completed' || draw?.status === 'cancelled') return 0;
  if ((draw?.drawnNumbers?.length ?? 0) > 0) return 0;

  if (hasCommittedBets && draw) {
    const targetMs = getRoundTargetMs(draw, true);
    if (targetMs) {
      return Math.max(0, Math.min(FIXED_ROUND_SECONDS, Math.ceil((targetMs - nowMs) / 1000)));
    }
    return FIXED_ROUND_SECONDS;
  }

  // Waiting for first player bet: hold cleanly at exact 60s across all screens (never 2 min, never auto-starts)
  return FIXED_ROUND_SECONDS;
}

