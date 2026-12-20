import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Maximize2,
  Minimize2,
  ArrowLeft,
  Trophy,
  Clock,
  Eye,
  EyeOff,
  RefreshCw,
  X,
  CheckCircle2,
  XCircle,
  Radio,
  Sun,
  Moon,
  Sparkles,
  ArrowRightLeft,
  ArrowDownToLine,
  ArrowUpFromLine,
} from 'lucide-react';
import { useNexaPlay } from '../context/NexaPlayContext';
import {
  calculateKenoPayout,
  formatCountdown,
} from '../lib/sound';
import {
  computeUnifiedRoundCountdown,
  useSyncedNowMs,
} from '../lib/serverClock';
import { TicketColorThemeId, getTicketTheme } from '../lib/ticketThemes';
import { TvCounterLiveState, subscribeTvCounterSync } from '../lib/tvLiveSync';
import { NexaPlayLogo } from './NexaPlayLogo';

interface WakeLockSentinelLike extends EventTarget {
  released: boolean;
  type: 'screen';
  release: () => Promise<void>;
  onrelease: ((this: WakeLockSentinelLike, ev: Event) => unknown) | null;
}

interface NavigatorWithWakeLock {
  wakeLock?: {
    request: (type: 'screen') => Promise<WakeLockSentinelLike>;
  };
}

interface LiveBroadcastEntry {
  id: string;
  label: string;
  subLabel: string;
  selectedNumbers: number[];
  matchedNumbers: number[];
  matchCount: number;
  stakeCards: number;
  multiplier: number;
  payoutCards: number;
}

function toMillis(ts: unknown): number | null {
  if (!ts) return null;
  if (ts instanceof Date) return Number.isNaN(ts.getTime()) ? null : ts.getTime();
  if (typeof ts === 'string' || typeof ts === 'number') {
    const ms = new Date(ts).getTime();
    return Number.isNaN(ms) ? null : ms;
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

function BroadcastClockText() {
  const nowMs = useSyncedNowMs();
  const clock = new Date(nowMs);
  return (
    <span className="text-slate-300 hidden sm:inline">
      {clock.toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })}
    </span>
  );
}

function BroadcastCountdownBox({
  activeDraw,
  hasActivePlay,
  drawSchedules,
  scopedTenantId,
  headerGradient,
  gold,
}: {
  activeDraw: {
    status: string;
    scheduledAt?: unknown;
    createdAt?: unknown;
    updatedAt?: unknown;
    countdownSeconds: number;
    totalTickets?: number;
    drawnNumbers?: number[];
  } | null;
  hasActivePlay: boolean;
  drawSchedules: Array<{ isEnabled: boolean; autoLaunch?: boolean; clientId: string; nextRunAt?: unknown }>;
  scopedTenantId?: string;
  headerGradient: string;
  gold: string;
}) {
  const nowMs = useSyncedNowMs();

  const nextSched = !hasActivePlay
    ? drawSchedules.find(
        (s) =>
          s.isEnabled &&
          s.autoLaunch &&
          (!scopedTenantId || s.clientId === scopedTenantId) &&
          toMillis(s.nextRunAt)
      )
    : undefined;
  const nextRunMs = nextSched ? toMillis(nextSched.nextRunAt) : null;

  const countdown = computeUnifiedRoundCountdown({
    nowMs,
    draw: activeDraw,
    hasCommittedBets: hasActivePlay,
    defaultCycleSec: 60,
    nextScheduledRunMs: nextRunMs,
  });

  return (
    <div
      className="flex items-center gap-3 px-4 py-2 rounded-xl border shadow-lg"
      style={{
        background: headerGradient,
        borderColor: gold,
      }}
    >
      <Clock className="w-5 h-5 text-amber-200 shrink-0" />
      <div>
        <p className="text-[10px] font-semibold text-amber-100/90">
          {hasActivePlay ? `Live · ${countdown}s / 60s` : 'Waiting · 60s'}
        </p>
        <p
          className={`text-2xl lg:text-3xl font-mono font-extrabold tabular-nums leading-none ${
            hasActivePlay && countdown > 0 && countdown <= 10 ? 'text-rose-300' : 'text-white'
          }`}
        >
          {activeDraw?.status === 'completed' ? '00:00' : formatCountdown(countdown)}
        </p>
      </div>
    </div>
  );
}

export function BroadcastView() {
  const {
    role,
    linkEntryType,
    draws,
    drawSchedules,
    results,
    tickets,
    publicBetFeed,
    activeClient,
    targetClientId,
    settings,
    goBack,
    triggerRefresh,
    openAccountModal,
  } = useNexaPlay();

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [cinemaMode, setCinemaMode] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedDrawId, setSelectedDrawId] = useState<string>('');
  const [counterSync, setCounterSync] = useState<TvCounterLiveState | null>(null);

  // Screen Wake Lock API state (opt-in to avoid mobile iframe stall on mount)
  const wakeLockSupported =
    typeof navigator !== 'undefined' &&
    'wakeLock' in navigator &&
    typeof (navigator as unknown as NavigatorWithWakeLock).wakeLock?.request === 'function';
  const [wakeLockWanted, setWakeLockWanted] = useState<boolean>(false);
  const [wakeLockActive, setWakeLockActive] = useState<boolean>(false);
  const [wakeLockNotice, setWakeLockNotice] = useState<string | null>(null);
  const wakeSentinelRef = useRef<WakeLockSentinelLike | null>(null);

  const activeTheme = useMemo(
    () => getTicketTheme((settings.cardThemeId as TicketColorThemeId) || 'emerald'),
    [settings.cardThemeId]
  );
  const accent = settings.accentColor || activeTheme.accentHex || '#10B981';
  const secondary = activeTheme.secondaryHex || '#06B6D4';
  const tertiary = activeTheme.tertiaryHex || '#FBBF24';
  const gold = settings.goldColor || '#D4AF37';

  const releaseWakeLock = useCallback(async () => {
    const sentinel = wakeSentinelRef.current;
    wakeSentinelRef.current = null;
    if (sentinel && !sentinel.released) {
      try {
        await sentinel.release();
      } catch {
        // Ignore release errors on unmount
      }
    }
    setWakeLockActive(false);
  }, []);

  const acquireWakeLock = useCallback(async () => {
    if (!wakeLockSupported) {
      setWakeLockActive(false);
      setWakeLockNotice('Screen sleep lock unsupported');
      return;
    }
    try {
      const nav = navigator as unknown as NavigatorWithWakeLock;
      const sentinel = await nav.wakeLock!.request('screen');
      wakeSentinelRef.current = sentinel;
      setWakeLockActive(!sentinel.released);
      setWakeLockNotice(null);
      sentinel.addEventListener('release', () => {
        setWakeLockActive(false);
      });
    } catch {
      setWakeLockActive(false);
      setWakeLockNotice('Screen awake lock restricted');
    }
  }, [wakeLockSupported]);

  // Manage Screen Wake Lock lifecycle + re-acquire on visibilitychange
  useEffect(() => {
    if (!wakeLockWanted) {
      void releaseWakeLock();
      return;
    }
    void acquireWakeLock();

    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && wakeLockWanted) {
        void acquireWakeLock();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      void releaseWakeLock();
    };
  }, [wakeLockWanted, acquireWakeLock, releaseWakeLock]);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Fullscreen may be restricted in nested iframes
    }
  };

  const clientScopedDraws = useMemo(() => {
    const scopedTenantId = targetClientId || (role !== 'owner' ? activeClient?.id : null);
    if (scopedTenantId) {
      return draws.filter((d) => d.clientId === scopedTenantId);
    }
    if (activeClient) {
      const match = draws.filter((d) => d.clientId === activeClient.id);
      if (match.length > 0) return match;
    }
    return draws;
  }, [draws, activeClient, targetClientId, role]);

  const clientScopedResults = useMemo(() => {
    const scopedTenantId = targetClientId || (role !== 'owner' ? activeClient?.id : null);
    if (scopedTenantId) {
      const scoped = results.filter((r) => r.clientId === scopedTenantId);
      if (scoped.length > 0) return scoped;
    }
    return results;
  }, [results, activeClient?.id, targetClientId, role]);

  const activeDraw = useMemo(() => {
    if (selectedDrawId) {
      const match = clientScopedDraws.find((d) => d.id === selectedDrawId);
      const hasNewerOpen = clientScopedDraws.some((d) => d.status === 'live' || d.status === 'scheduled');
      if (match && !(match.status === 'completed' && hasNewerOpen)) return match;
    }
    return (
      clientScopedDraws.find((d) => d.status === 'live') ||
      clientScopedDraws.find((d) => d.status === 'scheduled') ||
      clientScopedDraws[0] ||
      null
    );
  }, [clientScopedDraws, selectedDrawId]);

  useEffect(() => {
    if (!selectedDrawId) return;
    const match = clientScopedDraws.find((d) => d.id === selectedDrawId);
    const hasNewerOpen = clientScopedDraws.some((d) => d.status === 'live' || d.status === 'scheduled');
    if (!match || (match.status === 'completed' && hasNewerOpen)) {
      setSelectedDrawId('');
    }
  }, [clientScopedDraws, selectedDrawId]);

  const drawnNumbers = activeDraw?.drawnNumbers ?? [];
  const drawnSet = useMemo(() => new Set(drawnNumbers), [drawnNumbers]);
  const latestBall = drawnNumbers.length > 0 ? drawnNumbers[drawnNumbers.length - 1] : null;
  const isDrawFinished = activeDraw?.status === 'completed' || drawnNumbers.length >= 20;

  const syncBranchId = targetClientId || activeDraw?.clientId || activeClient?.id || '';
  useEffect(() => {
    if (!syncBranchId) {
      setCounterSync(null);
      return;
    }
    return subscribeTvCounterSync(syncBranchId, setCounterSync);
  }, [syncBranchId]);

  const activeCounterSync = useMemo(() => {
    if (!counterSync || drawnNumbers.length > 0) return null;
    if (counterSync.drawId && activeDraw?.id && counterSync.drawId !== activeDraw.id) {
      return null;
    }
    return counterSync;
  }, [counterSync, drawnNumbers.length, activeDraw?.id]);

  const counterPickingSet = useMemo(
    () =>
      new Set(
        activeCounterSync?.phase === 'picking' ? activeCounterSync.selectedNumbers : []
      ),
    [activeCounterSync]
  );

  const counterBookedSet = useMemo(
    () =>
      new Set(
        activeCounterSync?.phase === 'booked' ? activeCounterSync.selectedNumbers : []
      ),
    [activeCounterSync]
  );

  const countRoundCards = (drawId: string, drawCode: string, totalTickets?: number) => {
    const tCount = tickets.filter(
      (t) => (t.drawId === drawId || t.drawCode === drawCode) && t.status !== 'voided'
    ).length;
    const fCount = publicBetFeed.filter(
      (f) => (f.drawId === drawId || f.drawCode === drawCode) && f.status !== 'Voided'
    ).length;
    return Math.max(tCount, fCount, totalTickets ?? 0);
  };

  // Live Winning Results matching against current draw balls (with branch sibling fallback)
  const liveEvaluations = useMemo(() => {
    if (!activeDraw) {
      return {
        winners: [] as LiveBroadcastEntry[],
        nonWinners: [] as LiveBroadcastEntry[],
        fallbackDraw: null as typeof activeDraw,
      };
    }

    const evaluateRound = (target: NonNullable<typeof activeDraw>) => {
      const targetDrawnSet = new Set(target.drawnNumbers ?? []);
      const drawTickets = tickets.filter(
        (t) => (t.drawId === target.id || t.drawCode === target.drawCode) && t.status !== 'voided'
      );
      const drawFeed = publicBetFeed.filter(
        (f) => (f.drawId === target.id || f.drawCode === target.drawCode) && f.status !== 'Voided'
      );

      const entries: LiveBroadcastEntry[] = [];
      const seenCounts = new Map<string, number>();

      drawTickets.forEach((t) => {
        const sig = `${t.selectedNumbers.join('-')}_${t.stakeCards ?? 2}`;
        seenCounts.set(sig, (seenCounts.get(sig) ?? 0) + 1);
        const matched = t.selectedNumbers.filter((n) => targetDrawnSet.has(n));
        const stake = t.stakeCards ?? 2;
        const payout = calculateKenoPayout(t.selectedNumbers.length, matched.length, stake);
        entries.push({
          id: t.id,
          label:
            role === 'admin' || role === 'owner' || t.fundingSource === 'client'
              ? t.ticketCode
              : `${t.ticketCode} (You)`,
          subLabel: t.fundingSource === 'client' ? `Cash · ${t.username}` : t.username,
          selectedNumbers: t.selectedNumbers,
          matchedNumbers: matched,
          matchCount: matched.length,
          stakeCards: stake,
          multiplier: (t.payoutMultiplier ?? 0) > 0 ? (t.payoutMultiplier ?? 0) : payout.multiplier,
          payoutCards: (t.payoutCards ?? 0) > 0 ? (t.payoutCards ?? 0) : payout.payoutCards,
        });
      });

      if (role === 'admin' || role === 'owner') {
        drawFeed.forEach((f) => {
          if (!Array.isArray(f.selectedNumbers) || f.selectedNumbers.length === 0) return;
          const sig = `${f.selectedNumbers.join('-')}_${f.stakeCards}`;
          const existing = seenCounts.get(sig) ?? 0;
          if (existing > 0) {
            seenCounts.set(sig, existing - 1);
            return;
          }
          const matched = f.selectedNumbers.filter((n) => targetDrawnSet.has(n));
          const payout = calculateKenoPayout(f.selectedNumbers.length, matched.length, f.stakeCards);
          entries.push({
            id: f.id,
            label: f.maskedPlayer,
            subLabel: `${f.selectedNumbers.length} numbers`,
            selectedNumbers: f.selectedNumbers,
            matchedNumbers: matched,
            matchCount: matched.length,
            stakeCards: f.stakeCards,
            multiplier: payout.multiplier,
            payoutCards: payout.payoutCards,
          });
        });
      }

      return entries;
    };

    let target = activeDraw;
    let entries = evaluateRound(activeDraw);
    let fallbackDraw: typeof activeDraw | null = null;

    if (entries.length === 0) {
      const siblings = clientScopedDraws
        .filter(
          (d) =>
            d.id !== activeDraw.id &&
            d.clientId === activeDraw.clientId &&
            (d.status === 'live' || d.status === 'scheduled')
        )
        .sort((a, b) => {
          const rank = (s: string) => (s === 'live' ? 0 : 1);
          return rank(a.status) - rank(b.status);
        });
      for (const sibling of siblings) {
        const siblingEntries = evaluateRound(sibling);
        if (siblingEntries.length > 0) {
          entries = siblingEntries;
          target = sibling;
          fallbackDraw = sibling;
          break;
        }
      }
    }

    const targetFinished = target.status === 'completed' || (target.drawnNumbers?.length ?? 0) >= 20;
    const winners = entries
      .filter((e) => (targetFinished ? e.payoutCards > 0 : e.matchCount > 0))
      .sort((a, b) => b.payoutCards - a.payoutCards || b.matchCount - a.matchCount);
    const nonWinners = entries
      .filter((e) => (targetFinished ? e.payoutCards === 0 : e.matchCount === 0))
      .sort((a, b) => b.matchCount - a.matchCount);

    return { winners, nonWinners, fallbackDraw };
  }, [activeDraw, clientScopedDraws, tickets, publicBetFeed, role, linkEntryType]);

  const ratePerEtb = activeClient?.cardRatePerEtb && activeClient.cardRatePerEtb > 0 ? activeClient.cardRatePerEtb : 10;
  const formatBroadcastEtb = (val: number) => {
    const rounded = Math.round(val * 100) / 100;
    return Number.isInteger(rounded) ? rounded.toLocaleString('en-US') : rounded.toFixed(2);
  };

  const numbers1to80 = useMemo(() => Array.from({ length: 80 }, (_, i) => i + 1), []);

  const handleRefresh = () => {
    setRefreshing(true);
    triggerRefresh();
    window.setTimeout(() => setRefreshing(false), 600);
  };

  return (
    <div
      className="min-h-screen text-white flex flex-col justify-between p-4 sm:p-6 lg:p-8 select-none overflow-x-hidden"
      style={{
        background: 'linear-gradient(180deg, #14191C 0%, #0E1316 100%)',
      }}
    >
      {/* Top Broadcast Control Bar */}
      <header
        className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b"
        style={{ borderColor: `${accent}44` }}
      >
        <div className="flex items-center gap-4 sm:gap-6">
          <NexaPlayLogo
            brandName={activeClient?.brandName || settings.brandName || 'NexaPlayKeno'}
            variant={settings.logoVariant}
            accentColor={accent}
            goldColor={gold}
            size="tv"
          />

          <div className="flex flex-wrap items-center gap-3 sm:pl-4 sm:border-l sm:border-white/15">
            <div>
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                <Radio className="w-3.5 h-3.5 text-rose-400" />
                <span>Live</span>
              </div>
              <p className="text-base sm:text-lg lg:text-xl font-mono font-bold text-white tabular-nums">
                {activeDraw ? activeDraw.drawCode : 'STANDBY'}
              </p>
            </div>

            {clientScopedDraws.length > 1 && !cinemaMode && (
              <select
                value={activeDraw?.id || ''}
                onChange={(e) => setSelectedDrawId(e.target.value)}
                aria-label="Select Broadcast Draw"
                className="rounded-lg bg-[#081317] border border-emerald-500/40 px-2.5 py-1.5 text-xs text-white font-mono"
              >
                {clientScopedDraws.slice(0, 15).map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.drawCode} · {d.status.toUpperCase()} · {countRoundCards(d.id, d.drawCode, d.totalTickets)} bets
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {/* Countdown + Screen Wake Lock + Fullscreen / Exit Controls */}
        <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
          <BroadcastCountdownBox
            activeDraw={activeDraw}
            hasActivePlay={Boolean(
              activeDraw &&
                activeDraw.status !== 'completed' &&
                ((activeDraw.drawnNumbers?.length ?? 0) > 0 ||
                  countRoundCards(activeDraw.id, activeDraw.drawCode, activeDraw.totalTickets) > 0)
            )}
            drawSchedules={drawSchedules}
            scopedTenantId={targetClientId || activeClient?.id}
            headerGradient={activeTheme.headerGradient}
            gold={gold}
          />

          {/* Screen Wake Lock Toggle Button */}
          <button
            type="button"
            onClick={() => setWakeLockWanted((prev) => !prev)}
            title={
              wakeLockActive
                ? 'Keep Screen Awake: ON'
                : wakeLockNotice || 'Keep Screen Awake'
            }
            className={`inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl border text-xs font-semibold cursor-pointer transition-colors ${
              wakeLockActive
                ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200'
                : wakeLockWanted
                  ? 'border-amber-400/40 bg-amber-500/15 text-amber-200'
                  : 'border-white/15 bg-[#0A1318] text-slate-300 hover:text-white'
            }`}
          >
            {wakeLockWanted ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            <span className="hidden md:inline">
              {wakeLockActive
                ? 'Awake: ON'
                : wakeLockWanted
                  ? 'Awake'
                  : 'Awake: OFF'}
            </span>
          </button>

          {!cinemaMode && (
            <>
              <button
                type="button"
                onClick={() => openAccountModal('deposit')}
                className="inline-flex items-center gap-1 px-2.5 py-2.5 rounded-xl border border-emerald-500/40 bg-emerald-600/20 hover:bg-emerald-600/30 text-xs font-bold text-emerald-200 cursor-pointer"
              >
                <ArrowDownToLine className="w-3.5 h-3.5" />
                <span>Deposit</span>
              </button>
              <button
                type="button"
                onClick={() => openAccountModal('withdraw')}
                className="inline-flex items-center gap-1 px-2.5 py-2.5 rounded-xl border border-[#D4AF37]/45 bg-[#D4AF37]/15 hover:bg-[#D4AF37]/25 text-xs font-bold text-[#FDE68A] cursor-pointer"
              >
                <ArrowUpFromLine className="w-3.5 h-3.5" />
                <span>Withdraw</span>
              </button>
              <button
                type="button"
                onClick={handleRefresh}
                title="Refresh Broadcast Sync"
                aria-label="Refresh Broadcast Sync"
                className="p-2.5 rounded-xl border border-white/15 bg-[#0A1318] hover:bg-white/10 text-slate-200 cursor-pointer"
              >
                <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-[#D4AF37]' : ''}`} />
              </button>

              <button
                type="button"
                onClick={() => setCinemaMode(true)}
                title="Hide Controls for TV Wall"
                className="p-2.5 rounded-xl border border-white/15 bg-[#0A1318] hover:bg-white/10 text-slate-200 cursor-pointer"
              >
                <EyeOff className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => void toggleFullscreen()}
                title={isFullscreen ? 'Exit Fullscreen' : 'Enter TV Fullscreen'}
                className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl border text-xs font-bold text-white cursor-pointer hover:brightness-110"
                style={{ backgroundColor: accent, borderColor: gold }}
              >
                {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                <span className="hidden sm:inline">{isFullscreen ? 'Windowed' : 'Fullscreen TV'}</span>
              </button>

              <button
                type="button"
                onClick={goBack}
                className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-white/20 bg-[#0A1318] hover:bg-white/10 text-xs font-semibold text-white cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back</span>
              </button>

              <button
                type="button"
                onClick={goBack}
                aria-label="Close Broadcast View"
                className="p-2.5 rounded-xl border border-red-400/35 bg-red-500/15 hover:bg-red-500/25 text-red-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </>
          )}

          {cinemaMode && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => openAccountModal('deposit')}
                className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl border border-emerald-500/40 bg-emerald-600/20 text-xs font-bold text-emerald-200 cursor-pointer"
              >
                <ArrowDownToLine className="w-3.5 h-3.5" />
                <span>Deposit</span>
              </button>
              <button
                type="button"
                onClick={() => openAccountModal('withdraw')}
                className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl border border-[#D4AF37]/45 bg-[#D4AF37]/15 text-xs font-bold text-[#FDE68A] cursor-pointer"
              >
                <ArrowUpFromLine className="w-3.5 h-3.5" />
                <span>Withdraw</span>
              </button>
              <button
                type="button"
                onClick={handleRefresh}
                title="Refresh Broadcast Sync"
                aria-label="Refresh Broadcast Sync"
                className="p-2 rounded-xl border border-white/15 bg-[#0A1318] hover:bg-white/10 text-slate-200 cursor-pointer"
              >
                <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-[#D4AF37]' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => setCinemaMode(false)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-white/15 bg-[#0A1318] text-xs font-semibold text-slate-200 hover:text-white cursor-pointer"
              >
                <Eye className="w-4 h-4" />
                <span>Controls</span>
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Main Broadcast TV Stage */}
      <main className="flex-1 flex flex-col gap-5 py-5">

        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
          {/* 1-80 Master Broadcast Grid (9 cols) */}
          <section
            className="xl:col-span-9 rounded-2xl border-2 bg-[#071319] p-4 sm:p-6 flex flex-col justify-between gap-4 shadow-xl"
            style={{ borderColor: `${accent}55` }}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Sparkles className="w-5 h-5" style={{ color: gold }} />
                <h1 className="text-xl sm:text-2xl font-display font-extrabold text-white">
                  {activeDraw ? activeDraw.title : 'Live Stage'}
                </h1>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs sm:text-sm font-mono tabular-nums">
                <span
                  className="px-2.5 py-1 rounded-lg border font-bold"
                  style={{ borderColor: `${secondary}66`, color: secondary }}
                >
                  {drawnNumbers.length}/20
                </span>
                <BroadcastClockText />
              </div>
            </div>

            {(() => {
              const bookedNumberCounts = new Map<number, number>();
              if (drawnNumbers.length === 0) {
                [...liveEvaluations.winners, ...liveEvaluations.nonWinners].forEach((entry) => {
                  entry.selectedNumbers.forEach((n) => {
                    bookedNumberCounts.set(n, (bookedNumberCounts.get(n) ?? 0) + 1);
                  });
                });
              }
              return (
                <>
                  {drawnNumbers.length === 0 && activeCounterSync && (
                    <div
                      className={`rounded-xl border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm font-mono ${
                        activeCounterSync.phase === 'booked'
                          ? 'border-emerald-400/60 bg-emerald-500/15 text-emerald-100'
                          : 'border-cyan-400/60 bg-cyan-500/15 text-cyan-100'
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <span className="font-extrabold uppercase tracking-wider">
                          {activeCounterSync.phase === 'booked' ? 'Booked' : 'Selecting'}
                        </span>
                        <span className="text-white/40">·</span>
                        <span className="font-sans font-bold text-white truncate">
                          {activeCounterSync.customerLabel || 'Walk-In'}
                        </span>
                        {activeCounterSync.ticketCode && (
                          <>
                            <span className="text-white/40">·</span>
                            <span className="text-[#FDE68A] font-bold">{activeCounterSync.ticketCode}</span>
                          </>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {activeCounterSync.selectedNumbers.map((num) => (
                          <span
                            key={num}
                            className={`px-2 py-0.5 rounded font-bold tabular-nums ${
                              activeCounterSync.phase === 'booked'
                                ? 'bg-emerald-500 text-slate-950'
                                : 'bg-cyan-400 text-slate-950'
                            }`}
                          >
                            {String(num).padStart(2, '0')}
                          </span>
                        ))}
                        <span className="text-white/40 mx-1">·</span>
                        <span className="font-extrabold text-[#FDE68A] tabular-nums">
                          {activeCounterSync.stakeEtb.toLocaleString()} ETB
                        </span>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-5 sm:grid-cols-10 gap-2 sm:gap-2.5 flex-1">
                    {numbers1to80.map((num) => {
                      const isDrawn = drawnSet.has(num);
                      const isLatest = latestBall === num;
                      const isCounterPicking = drawnNumbers.length === 0 && counterPickingSet.has(num);
                      const isCounterBooked = drawnNumbers.length === 0 && counterBookedSet.has(num);
                      const bookedCount = drawnNumbers.length === 0 ? bookedNumberCounts.get(num) ?? 0 : 0;
                      const bandBg =
                        num <= 20
                          ? accent
                          : num <= 40
                            ? secondary
                            : num <= 60
                              ? activeTheme.qrFrameBorder
                              : tertiary;
                      return (
                        <div
                          key={num}
                          style={
                            isLatest
                              ? {
                                  backgroundColor: gold,
                                  borderColor: '#FFFFFF',
                                  color: '#090D0B',
                                }
                              : isDrawn
                                ? {
                                    backgroundColor: bandBg,
                                    borderColor: 'rgba(255,255,255,0.45)',
                                    color: '#FFFFFF',
                                  }
                                : isCounterPicking
                                  ? {
                                      backgroundColor: '#0891B2',
                                      borderColor: '#67E8F9',
                                      color: '#FFFFFF',
                                    }
                                  : isCounterBooked
                                    ? {
                                        backgroundColor: '#059669',
                                        borderColor: '#FDE68A',
                                        color: '#FFFFFF',
                                      }
                                    : bookedCount > 0
                                      ? {
                                          backgroundColor: '#0A221B',
                                          borderColor: `${accent}88`,
                                          color: '#ECFEFF',
                                        }
                                      : undefined
                          }
                          className={`relative min-h-[48px] sm:min-h-[58px] lg:min-h-[64px] rounded-xl flex items-center justify-center font-mono text-xl sm:text-2xl lg:text-3xl font-extrabold tabular-nums border transition-colors duration-150 ${
                            isLatest || isDrawn || isCounterPicking || isCounterBooked || bookedCount > 0
                              ? ''
                              : 'bg-[#162024] text-slate-100 border-white/15'
                          }`}
                        >
                          {String(num).padStart(2, '0')}
                          {drawnNumbers.length === 0 && bookedCount > 0 && !isCounterPicking && (
                            <span className="absolute top-1 right-1.5 text-[10px] font-mono font-bold text-[#FDE68A] tabular-nums leading-none">
                              {bookedCount}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </>
              );
            })()}
          </section>

          {/* Right Column: Live Ball Spotlight + Sequence (3 cols) */}
          <aside className="xl:col-span-3 flex flex-col gap-4 justify-between">
            <div
              className="rounded-2xl border-2 bg-[#08141A] p-5 flex flex-col items-center justify-center text-center gap-3 shadow-xl"
              style={{ borderColor: `${gold}66` }}
            >
              <p className="text-xs font-bold uppercase tracking-widest" style={{ color: gold }}>
                Called
              </p>
              <div
                key={latestBall ?? 'idle'}
                style={{
                  borderColor: gold,
                  background: `linear-gradient(135deg, ${accent}, ${secondary})`,
                }}
                className="w-32 h-32 sm:w-36 sm:h-36 rounded-full border-4 flex items-center justify-center"
              >
                <span className="text-5xl sm:text-6xl font-mono font-extrabold text-white tabular-nums">
                  {latestBall ? String(latestBall).padStart(2, '0') : '--'}
                </span>
              </div>
              <p className="text-xs font-mono text-slate-300">
                {drawnNumbers.length > 0
                  ? `${drawnNumbers.length}/20`
                  : 'Waiting'}
              </p>
            </div>

            <div className="rounded-2xl border border-white/10 bg-[#08141A]/95 p-4 space-y-3 flex-1">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                  Drawn Sequence
                </h2>
                <span className="text-xs font-mono font-bold" style={{ color: gold }}>
                  {drawnNumbers.length}/20
                </span>
              </div>
              {drawnNumbers.length === 0 ? (
                <p className="text-xs text-slate-500">No balls yet.</p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {drawnNumbers.map((num, idx) => (
                    <span
                      key={num}
                      style={
                        idx === drawnNumbers.length - 1
                          ? { backgroundColor: gold, color: '#090D0B' }
                          : { borderColor: `${secondary}44` }
                      }
                      className={`w-9 h-8 rounded-lg flex items-center justify-center font-mono text-sm font-bold tabular-nums border ${
                        idx === drawnNumbers.length - 1
                          ? 'border-white font-extrabold'
                          : 'bg-white/10 text-white'
                      }`}
                    >
                      {String(num).padStart(2, '0')}
                    </span>
                  ))}
                </div>
              )}
            </div>

          </aside>
        </div>

        {/* Live Winning Results & Matched Tickets Showcase */}
        <section
          className="rounded-2xl border-2 bg-[#071319]/95 p-4 sm:p-5 space-y-4 shadow-2xl"
          style={{ borderColor: `${gold}55` }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
            <div className="flex items-center gap-2.5">
              <Trophy className="w-5 h-5" style={{ color: gold }} />
              <h2 className="text-base sm:text-lg font-display font-bold text-white">
                Live Results
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
              {(() => {
                const totalWonCards = liveEvaluations.winners.reduce(
                  (sum, item) => sum + (item.payoutCards || 0),
                  0
                );
                if (totalWonCards <= 0) return null;
                return (
                  <span className="px-3 py-1 rounded-full bg-[#D4AF37]/20 border border-[#D4AF37]/50 text-[#FDE68A] font-extrabold tabular-nums">
                    Won: {formatBroadcastEtb(totalWonCards / ratePerEtb)} ETB
                  </span>
                );
              })()}
              <span className="px-3 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 font-bold">
                Win: {liveEvaluations.winners.length}
              </span>
              <span className="px-3 py-1 rounded-full bg-rose-500/15 border border-rose-400/35 text-rose-200 font-bold">
                {isDrawFinished ? 'Loss' : 'Wait'}: {liveEvaluations.nonWinners.length}
              </span>
            </div>
          </div>

          {liveEvaluations.fallbackDraw && (
            <div className="rounded-xl border border-amber-400/45 bg-amber-500/10 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-amber-200 font-mono font-medium">
                {liveEvaluations.fallbackDraw.drawCode}
              </span>
              <button
                type="button"
                onClick={() => setSelectedDrawId(liveEvaluations.fallbackDraw!.id)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#D4AF37] hover:bg-[#E5C158] text-slate-950 font-bold cursor-pointer"
              >
                <ArrowRightLeft className="w-3.5 h-3.5" />
                <span>{liveEvaluations.fallbackDraw.drawCode}</span>
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-xl border border-emerald-500/35 bg-[#081A17] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-display font-bold text-emerald-300">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Winners</span>
                </div>
                <span className="text-xs font-mono font-bold text-[#D4AF37]">
                  {liveEvaluations.winners.length}
                </span>
              </div>

              {liveEvaluations.winners.length === 0 ? (
                <p className="text-xs text-slate-400 py-4 text-center">
                  {drawnNumbers.length === 0 ? 'Waiting' : '0'}
                </p>
              ) : (
                <div className="space-y-2.5 max-h-[260px] overflow-y-auto pr-1">
                  {liveEvaluations.winners.slice(0, 30).map((entry) => {
                    const matchedSet = new Set(entry.matchedNumbers);
                    return (
                      <div
                        key={entry.id}
                        className="rounded-xl border border-[#D4AF37]/45 bg-[#0A201A] p-3 space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-mono font-extrabold text-white truncate">
                            {entry.label} <span className="text-slate-400 font-normal">· {entry.subLabel}</span>
                          </span>
                          <span className="font-mono font-extrabold shrink-0">
                            <span className="text-slate-200">Bet: {formatBroadcastEtb(entry.stakeCards / ratePerEtb)} ETB</span>
                            <span className="text-slate-500 mx-1.5">·</span>
                            <span className={entry.payoutCards > 0 ? 'text-[#D4AF37]' : 'text-emerald-300'}>
                              {entry.payoutCards > 0
                                ? `Won: ${formatBroadcastEtb(entry.payoutCards / ratePerEtb)} ETB (${entry.multiplier}x)`
                                : `${entry.matchCount}/${entry.selectedNumbers.length}`}
                            </span>
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {entry.selectedNumbers.map((n) => (
                            <span
                              key={n}
                              className={`w-8 h-8 rounded-lg font-mono text-xs font-extrabold flex items-center justify-center border ${
                                matchedSet.has(n)
                                  ? 'bg-[#D4AF37] text-slate-950 border-amber-200'
                                  : 'bg-white/10 text-slate-300 border-white/10'
                              }`}
                            >
                              {String(n).padStart(2, '0')}
                            </span>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="rounded-xl border border-rose-500/30 bg-[#170C12] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-display font-bold text-rose-300">
                  <XCircle className="w-4 h-4" />
                  <span>{isDrawFinished ? 'No Match' : 'Waiting'}</span>
                </div>
                <span className="text-xs font-mono font-bold text-rose-300">
                  {liveEvaluations.nonWinners.length}
                </span>
              </div>

              {liveEvaluations.nonWinners.length === 0 ? (
                <p className="text-xs text-slate-400 py-4 text-center">0</p>
              ) : (
                <div className="space-y-2.5 max-h-[260px] overflow-y-auto pr-1">
                  {liveEvaluations.nonWinners.slice(0, 30).map((entry) => {
                    const matchedSet = new Set(entry.matchedNumbers);
                    return (
                      <div
                        key={entry.id}
                        className="rounded-xl border border-white/10 bg-[#120A0E] p-3 space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-mono font-bold text-slate-200 truncate">
                            {entry.label} <span className="text-slate-500 font-normal">· {entry.subLabel}</span>
                          </span>
                          <span className="font-mono font-bold shrink-0">
                            <span className="text-slate-300">Bet: {formatBroadcastEtb(entry.stakeCards / ratePerEtb)} ETB</span>
                            <span className="text-slate-600 mx-1.5">·</span>
                            <span className="text-rose-300">
                              {isDrawFinished
                                ? `0 (${entry.matchCount}/${entry.selectedNumbers.length})`
                                : `${entry.matchCount}/${entry.selectedNumbers.length}`}
                            </span>
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {entry.selectedNumbers.map((n) => (
                            <span
                              key={n}
                              className={`w-8 h-8 rounded-lg font-mono text-xs font-bold flex items-center justify-center border ${
                                matchedSet.has(n)
                                  ? 'bg-[#D4AF37]/80 text-slate-950 border-amber-200'
                                  : 'bg-white/5 text-slate-400 border-white/10'
                              }`}
                            >
                              {String(n).padStart(2, '0')}
                            </span>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </section>
      </main>

      {/* Bottom Official Verified Results Strip */}
      <footer className="pt-4 border-t border-white/10 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-3 overflow-x-auto pb-1">
          <span className="text-xs font-semibold text-slate-300 whitespace-nowrap shrink-0">
            Results:
          </span>
          {clientScopedResults.length === 0 ? (
            <span className="text-xs text-slate-500">—</span>
          ) : (
            clientScopedResults.slice(0, 4).map((res) => (
              <div
                key={res.id}
                className="flex items-center gap-2.5 px-3 py-1.5 rounded-lg bg-[#081318] border border-white/15 shrink-0"
              >
                <span className="font-mono text-xs font-bold" style={{ color: gold }}>
                  {res.drawCode}
                </span>
                <span className="font-mono text-xs text-slate-200 tabular-nums">
                  {res.drawnNumbers.slice(0, 8).map((n) => String(n).padStart(2, '0')).join(' · ')}
                </span>
                <span className="text-[10px] font-semibold text-emerald-300">
                  {res.matchedTicketsCount} win
                </span>
              </div>
            ))
          )}
        </div>
        <p className="text-xs text-slate-400 whitespace-nowrap shrink-0">
          {(() => {
            const b = activeClient?.brandName || settings.brandName || 'NexaPlayKeno';
            return b.toLowerCase().replace(/[^a-z0-9]/g, '') === 'nexaplay' ? 'NexaPlayKeno' : b;
          })()}
        </p>
      </footer>
    </div>
  );
}

export default BroadcastView;
