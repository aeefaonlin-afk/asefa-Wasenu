import { useEffect, useMemo, useState } from 'react';
import {
  Maximize2,
  Minimize2,
  SlidersHorizontal,
  ArrowLeft,
  Trophy,
  Clock,
  EyeOff,
  Eye,
  BookOpen,
  RefreshCw,
  X,
  CheckCircle2,
  XCircle,
  Monitor,
  ArrowRightLeft,
  ArrowDownToLine,
  ArrowUpFromLine,
  Users,
} from 'lucide-react';
import { useNexaPlay } from '../context/NexaPlayContext';
import {
  KENO_PAYOUT_TABLE,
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

interface EvaluatedHallEntry {
  id: string;
  label: string;
  subLabel: string;
  selectedNumbers: number[];
  matchedNumbers: number[];
  matchCount: number;
  stakeCards: number;
  multiplier: number;
  payoutCards: number;
  isVoided: boolean;
}

type TvLayoutMode = 'split' | 'winners' | 'board';

function toTvMillis(ts: unknown): number | null {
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

function TvCountdownBox({
  activeDraw,
  hasActivePlay,
  drawSchedules,
  scopedTenantId,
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
  gold: string;
}) {
  const nowMs = useSyncedNowMs();

  const nextSched = !hasActivePlay
    ? drawSchedules.find(
        (s) =>
          s.isEnabled &&
          s.autoLaunch &&
          (!scopedTenantId || s.clientId === scopedTenantId) &&
          toTvMillis(s.nextRunAt)
      )
    : undefined;
  const nextRunMs = nextSched ? toTvMillis(nextSched.nextRunAt) : null;

  const countdown = computeUnifiedRoundCountdown({
    nowMs,
    draw: activeDraw,
    hasCommittedBets: hasActivePlay,
    defaultCycleSec: 60,
    nextScheduledRunMs: nextRunMs,
  });

  return (
    <div
      className="flex items-center gap-3 px-4 py-2 rounded-xl bg-[#0B120F] border"
      style={{ borderColor: `${gold}55` }}
    >
      <Clock className="w-5 h-5" style={{ color: gold }} />
      <div>
        <p className="text-[11px] font-semibold text-slate-300">
          {hasActivePlay ? `Live · ${countdown}s / 60s` : 'Waiting · Pick 1–80'}
        </p>
        <p
          className={`text-2xl lg:text-3xl font-mono font-bold tabular-nums leading-none ${
            hasActivePlay && countdown > 0 && countdown <= 10 ? 'text-rose-400' : ''
          }`}
          style={
            hasActivePlay && countdown > 0 && countdown <= 10 ? undefined : { color: gold }
          }
        >
          {activeDraw?.status === 'completed' ? '00:00' : formatCountdown(countdown)}
        </p>
      </div>
    </div>
  );
}

function TvClockReadout() {
  const nowMs = useSyncedNowMs();
  const clock = new Date(nowMs);

  return (
    <div className="hidden xl:block text-right">
      <p className="text-xs text-slate-400">
        {clock.toLocaleDateString('en-US', {
          weekday: 'short',
          month: 'short',
          day: '2-digit',
          year: 'numeric',
        })}
      </p>
      <p className="text-lg font-mono font-semibold text-white tabular-nums">
        {clock.toLocaleTimeString('en-US', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        })}
      </p>
    </div>
  );
}

export function TVDisplay() {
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

  const [selectedDrawId, setSelectedDrawId] = useState<string>('');
  const [showSettingsDrawer, setShowSettingsDrawer] = useState(false);
  const [showTierGuide, setShowTierGuide] = useState(false);
  const [showHistoryPanel, setShowHistoryPanel] = useState<boolean>(settings.showTicker ?? true);
  const [highContrastGold, setHighContrastGold] = useState(false);
  const [cinemaMode, setCinemaMode] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [layoutMode, setLayoutMode] = useState<TvLayoutMode>('split');
  const [refreshing, setRefreshing] = useState(false);
  const [counterSync, setCounterSync] = useState<TvCounterLiveState | null>(null);

  const activeTheme = useMemo(
    () => getTicketTheme((settings.cardThemeId as TicketColorThemeId) || 'emerald'),
    [settings.cardThemeId]
  );
  const accent = settings.accentColor || activeTheme.accentHex || '#10B981';
  const gold = settings.goldColor || '#D4AF37';

  useEffect(() => {
    setShowHistoryPanel(settings.showTicker ?? true);
  }, [settings.showTicker]);

  // Strictly scope TV broadcast draws when a client link (?client=) or non-owner account is active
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
      // Fullscreen may be restricted inside some embedded iframes
    }
  };

  const handleRefresh = () => {
    setRefreshing(true);
    triggerRefresh();
    window.setTimeout(() => setRefreshing(false), 600);
  };

  const drawnNumbers = activeDraw?.drawnNumbers ?? [];
  const drawnSet = useMemo(() => new Set(drawnNumbers), [drawnNumbers]);
  const latestBall = drawnNumbers.length > 0 ? drawnNumbers[drawnNumbers.length - 1] : null;
  const latestResult = results[0] || null;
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

  const drawBreakdown = useMemo(() => {
    const low = drawnNumbers.filter((n) => n <= 40).length;
    const high = drawnNumbers.length - low;
    const even = drawnNumbers.filter((n) => n % 2 === 0).length;
    const odd = drawnNumbers.length - even;
    return { low, high, even, odd };
  }, [drawnNumbers]);

  const countRoundCards = (drawId: string, drawCode: string, totalTickets?: number) => {
    const tCount = tickets.filter(
      (t) => (t.drawId === drawId || t.drawCode === drawCode) && t.status !== 'voided'
    ).length;
    const fCount = publicBetFeed.filter(
      (f) => (f.drawId === drawId || f.drawCode === drawCode) && f.status !== 'Voided'
    ).length;
    return Math.max(tCount, fCount, totalTickets ?? 0);
  };

  // Automatic Live Hall Ticket Evaluation (Admin/Owner sees full tickets; Public/Player sees own + anonymized feed)
  const hallEvaluations = useMemo(() => {
    if (!activeDraw) {
      return {
        matchedOrWinning: [] as EvaluatedHallEntry[],
        noMatchOrPending: [] as EvaluatedHallEntry[],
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

      const entries: EvaluatedHallEntry[] = [];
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
          isVoided: false,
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
            isVoided: false,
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
    const matchedOrWinning = entries
      .filter((e) => (targetFinished ? e.payoutCards > 0 : e.matchCount > 0))
      .sort((a, b) => b.payoutCards - a.payoutCards || b.matchCount - a.matchCount);

    const noMatchOrPending = entries
      .filter((e) => (targetFinished ? e.payoutCards === 0 : e.matchCount === 0))
      .sort((a, b) => b.matchCount - a.matchCount);

    return { matchedOrWinning, noMatchOrPending, fallbackDraw };
  }, [activeDraw, clientScopedDraws, tickets, publicBetFeed, role, linkEntryType]);

  const ratePerEtb = activeClient?.cardRatePerEtb && activeClient.cardRatePerEtb > 0 ? activeClient.cardRatePerEtb : 10;
  const formatTvEtb = (val: number) => {
    const rounded = Math.round(val * 100) / 100;
    return Number.isInteger(rounded) ? rounded.toLocaleString('en-US') : rounded.toFixed(2);
  };

  const bookedNumberCounts = useMemo(() => {
    const map = new Map<number, number>();
    if (drawnNumbers.length > 0) return map;
    [...hallEvaluations.matchedOrWinning, ...hallEvaluations.noMatchOrPending].forEach((entry) => {
      entry.selectedNumbers.forEach((n) => {
        map.set(n, (map.get(n) ?? 0) + 1);
      });
    });
    return map;
  }, [drawnNumbers.length, hallEvaluations.matchedOrWinning, hallEvaluations.noMatchOrPending]);

  const totalOpenTicketsOnTv =
    hallEvaluations.matchedOrWinning.length + hallEvaluations.noMatchOrPending.length;

  // Real active players currently in the active TV round (masked handles only, zero PII or secret numbers exposed)
  const activePlayersOnTv = useMemo(() => {
    if (!activeDraw) {
      return { count: 0, ticketCount: 0, chips: [] as { label: string; count: number }[] };
    }
    const ownTickets = tickets.filter(
      (t) =>
        (t.drawId === activeDraw.id || t.drawCode === activeDraw.drawCode) &&
        t.status !== 'voided'
    );
    const drawFeed = publicBetFeed.filter(
      (f) =>
        (f.drawId === activeDraw.id || f.drawCode === activeDraw.drawCode) &&
        f.status !== 'Voided'
    );

    const map = new Map<string, { label: string; count: number }>();
    if (drawFeed.length > 0) {
      drawFeed.forEach((f) => {
        const label = f.maskedPlayer || 'Player';
        const key = label.toLowerCase();
        const prev = map.get(key);
        if (prev) prev.count += 1;
        else map.set(key, { label, count: 1 });
      });
    } else {
      ownTickets.forEach((t) => {
        const label = t.username || t.ticketCode;
        const key = (t.userId || label).toLowerCase();
        const prev = map.get(key);
        if (prev) prev.count += 1;
        else map.set(key, { label, count: 1 });
      });
    }

    const chips = Array.from(map.values()).sort((a, b) => b.count - a.count);
    const ticketCount = Math.max(ownTickets.length, drawFeed.length, activeDraw.totalTickets ?? 0);
    return { count: chips.length, ticketCount, chips };
  }, [activeDraw, tickets, publicBetFeed]);

  const numbers1to80 = useMemo(() => Array.from({ length: 80 }, (_, i) => i + 1), []);

  return (
    <div
      className="min-h-screen text-white flex flex-col justify-between p-4 sm:p-6 lg:p-8 select-none"
      style={{
        background: 'linear-gradient(180deg, #14191C 0%, #0E1316 100%)',
      }}
    >
      {/* Top Broadcast Header */}
      <header
        className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b"
        style={{ borderColor: `${accent}35` }}
      >
        <div className="flex items-center gap-5">
          <NexaPlayLogo
            brandName={activeClient?.brandName || settings.brandName || 'NexaPlayKeno'}
            variant={settings.logoVariant}
            accentColor={accent}
            goldColor={gold}
            size="tv"
          />
          <div className="hidden sm:block pl-5 border-l border-white/10">
            <p className="text-xs text-slate-400">Draw</p>
            <p className="text-lg lg:text-xl font-mono font-bold text-white tabular-nums">
              {activeDraw ? activeDraw.drawCode : 'STANDBY'}
            </p>
          </div>
          <div className="hidden md:block pl-5 border-l border-white/10">
            <p className="text-xs text-slate-400">Status</p>
            <p className="text-lg font-display font-semibold capitalize" style={{ color: accent }}>
              {activeDraw ? activeDraw.status : 'Standby'} · {drawnNumbers.length}/20
            </p>
          </div>
        </div>

        {/* Countdown + Layout Switcher + Back / X Controls */}
        <div className="flex flex-wrap items-center gap-3 lg:gap-4">
          <TvCountdownBox
            activeDraw={activeDraw}
            hasActivePlay={Boolean(
              activeDraw &&
                activeDraw.status !== 'completed' &&
                ((activeDraw.drawnNumbers?.length ?? 0) > 0 ||
                  countRoundCards(activeDraw.id, activeDraw.drawCode, activeDraw.totalTickets) > 0)
            )}
            drawSchedules={drawSchedules}
            scopedTenantId={targetClientId || activeClient?.id}
            gold={gold}
          />
          <TvClockReadout />

          {cinemaMode ? (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => openAccountModal('deposit')}
                className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-emerald-500/40 bg-emerald-600/20 text-xs font-bold text-emerald-200 cursor-pointer"
              >
                <ArrowDownToLine className="w-3.5 h-3.5" />
                <span>Deposit</span>
              </button>
              <button
                type="button"
                onClick={() => openAccountModal('withdraw')}
                className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-[#D4AF37]/45 bg-[#D4AF37]/15 text-xs font-bold text-[#FDE68A] cursor-pointer"
              >
                <ArrowUpFromLine className="w-3.5 h-3.5" />
                <span>Withdraw</span>
              </button>
              <button
                type="button"
                onClick={handleRefresh}
                title="Refresh TV Live Sync"
                aria-label="Refresh TV Live Sync"
                className="p-2 rounded-lg border border-white/15 bg-[#0B120F] hover:bg-white/10 text-slate-200 transition-colors cursor-pointer"
              >
                <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-[#D4AF37]' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => setCinemaMode(false)}
                title="Show TV Controls"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/15 bg-[#0B120F] text-xs text-slate-300 hover:text-white cursor-pointer"
              >
                <Eye className="w-4 h-4" />
                <span>Controls</span>
              </button>
              <button
                type="button"
                onClick={goBack}
                title="Exit TV Display"
                aria-label="Exit TV Display"
                className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-red-400/35 bg-red-500/15 text-xs font-bold text-red-100 hover:bg-red-500/25 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => openAccountModal('deposit')}
                className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-emerald-500/40 bg-emerald-600/20 hover:bg-emerald-600/30 text-xs font-bold text-emerald-200 cursor-pointer"
              >
                <ArrowDownToLine className="w-3.5 h-3.5" />
                <span>Deposit</span>
              </button>
              <button
                type="button"
                onClick={() => openAccountModal('withdraw')}
                className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-[#D4AF37]/45 bg-[#D4AF37]/15 hover:bg-[#D4AF37]/25 text-xs font-bold text-[#FDE68A] cursor-pointer"
              >
                <ArrowUpFromLine className="w-3.5 h-3.5" />
                <span>Withdraw</span>
              </button>
              {/* Wall Layout Mode Buttons */}
              <div className="hidden sm:flex items-center gap-1 p-1 rounded-lg bg-[#0B120F] border border-white/15 text-xs">
                {(
                  [
                    { id: 'split', label: 'Hall TV' },
                    { id: 'winners', label: 'Winners' },
                    { id: 'board', label: '1–80' },
                  ] as const
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => setLayoutMode(mode.id)}
                    style={layoutMode === mode.id ? { backgroundColor: accent } : undefined}
                    className={`px-2.5 py-1.5 rounded-md font-semibold cursor-pointer transition-colors ${
                      layoutMode === mode.id ? 'text-white' : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={handleRefresh}
                title="Refresh TV Live Sync"
                aria-label="Refresh TV Live Sync"
                className="p-2.5 rounded-lg border border-white/15 bg-[#0B120F] hover:bg-white/10 text-slate-200 transition-colors cursor-pointer"
              >
                <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-[#D4AF37]' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => setShowTierGuide((prev) => !prev)}
                title="Match Rules Guide"
                className="p-2.5 rounded-lg border border-white/15 bg-[#0B120F] hover:bg-white/10 text-slate-200 transition-colors cursor-pointer"
              >
                <BookOpen className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setShowSettingsDrawer((prev) => !prev)}
                title="TV Display & Sound Settings"
                className="p-2.5 rounded-lg border border-white/15 bg-[#0B120F] hover:bg-white/10 text-slate-200 transition-colors cursor-pointer"
              >
                <SlidersHorizontal className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setCinemaMode(true);
                  setShowSettingsDrawer(false);
                }}
                title="Clean Wall TV Mode"
                className="p-2.5 rounded-lg border border-white/15 bg-[#0B120F] hover:bg-white/10 text-slate-200 transition-colors cursor-pointer"
              >
                <EyeOff className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => void toggleFullscreen()}
                title="Toggle Fullscreen"
                className="p-2.5 rounded-lg border border-white/15 bg-[#0B120F] hover:bg-white/10 text-slate-200 transition-colors cursor-pointer"
              >
                {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={goBack}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/20 bg-[#0B120F] hover:bg-white/10 text-xs font-semibold text-white transition-colors cursor-pointer whitespace-nowrap"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back</span>
              </button>
              <button
                type="button"
                onClick={goBack}
                aria-label="Close TV Display"
                className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-red-400/35 bg-red-500/15 hover:bg-red-500/25 text-xs font-bold text-red-100 cursor-pointer whitespace-nowrap"
              >
                <X className="w-4 h-4" />
                <span>Exit</span>
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Optional Display Settings Panel */}
      {showSettingsDrawer && !cinemaMode && (
        <div className="my-4 p-4 rounded-xl border border-white/15 bg-[#0E1316] grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
          <label className="space-y-1.5 block">
            <span className="text-slate-400 block">Select Broadcast Draw</span>
            <select
              value={activeDraw?.id || ''}
              onChange={(e) => setSelectedDrawId(e.target.value)}
              className="w-full rounded-lg bg-[#060A08] border border-white/15 px-3 py-2 text-white"
            >
              {clientScopedDraws.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.drawCode} — {d.title} ({d.status})
                </option>
              ))}
            </select>
          </label>

          <div className="flex items-center justify-between gap-3 pt-4 sm:pt-0">
            <span className="text-slate-300">History Strip</span>
            <button
              type="button"
              onClick={() => setShowHistoryPanel((v) => !v)}
              className={`px-3 py-1.5 rounded-md font-medium cursor-pointer ${
                showHistoryPanel ? 'bg-emerald-600 text-white' : 'bg-white/10 text-slate-300'
              }`}
            >
              {showHistoryPanel ? 'Visible' : 'Hidden'}
            </button>
          </div>

          <div className="flex items-center justify-between gap-3 pt-4 sm:pt-0">
            <span className="text-slate-300">Gold Contrast</span>
            <button
              type="button"
              onClick={() => setHighContrastGold((v) => !v)}
              className={`px-3 py-1.5 rounded-md font-medium cursor-pointer ${
                highContrastGold ? 'bg-[#D4AF37] text-slate-950' : 'bg-white/10 text-slate-300'
              }`}
            >
              {highContrastGold ? 'Active' : 'Standard'}
            </button>
          </div>
        </div>
      )}

      {/* Optional Match Tier Guide */}
      {showTierGuide && !cinemaMode && (
        <div className="my-4 p-4 rounded-xl border border-[#D4AF37]/30 bg-[#0B1310] space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-semibold text-[#D4AF37]">1–80 Payouts</p>
            </div>
            <button
              type="button"
              onClick={() => setShowTierGuide(false)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-white/15 text-slate-300 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>Close</span>
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {Array.from({ length: 10 }, (_, idx) => idx + 1).map((spot) => {
              const tiers = Object.entries(KENO_PAYOUT_TABLE[spot] || {})
                .map(([h, m]) => `${h}→${m}x`)
                .join(', ');
              return (
                <div
                  key={spot}
                  className="rounded-lg border border-white/10 bg-[#060C0A] px-2.5 py-2 font-mono text-[11px]"
                >
                  <p className="font-bold text-emerald-300">{spot}-Spot</p>
                  <p className="text-[#FDE68A] leading-snug">{tiers}</p>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Main Wall TV Stage */}
      <main className="flex-1 flex flex-col gap-5 py-4">
        {clientScopedDraws.length > 1 && !cinemaMode && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#071316] px-3.5 py-2 text-xs">
            <span className="font-mono text-slate-300">
              Round: <strong className="text-[#FDE68A]">{activeDraw?.drawCode || 'STANDBY'}</strong>
            </span>
            <select
              value={activeDraw?.id || ''}
              onChange={(e) => setSelectedDrawId(e.target.value)}
              aria-label="Select TV Round"
              className="rounded-lg bg-[#050A0D] border border-emerald-500/40 px-2.5 py-1.5 text-xs font-mono text-white"
            >
              {clientScopedDraws.slice(0, 15).map((d) => (
                <option key={d.id} value={d.id}>
                  {d.drawCode} · {d.status.toUpperCase()} · {d.drawnNumbers.length}/20 ·{' '}
                  {countRoundCards(d.id, d.drawCode, d.totalTickets)} bets
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Top Stage: 1-80 Master Board + Caller Spotlight */}
        {layoutMode !== 'winners' && (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
            {/* 1 to 80 Master Board */}
            <div
              className="xl:col-span-9 rounded-2xl border bg-[#071316] p-4 sm:p-6 flex flex-col justify-between gap-4"
              style={{ borderColor: `${accent}44` }}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Monitor className="w-5 h-5" style={{ color: accent }} />
                  <h1 className="text-lg sm:text-2xl font-display font-bold text-white">
                    {activeDraw ? activeDraw.title : '1–80 Wall TV'}
                  </h1>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-xs sm:text-sm font-mono text-slate-300 tabular-nums">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-emerald-500/35 bg-emerald-500/10 text-emerald-200 font-bold">
                    <span
                      className={`w-2 h-2 rounded-full ${
                        activePlayersOnTv.count > 0 ? 'bg-[#00E676] animate-pulse' : 'bg-amber-400/80'
                      }`}
                    />
                    <Users className="w-3.5 h-3.5" />
                    <span>
                      {activePlayersOnTv.count} Playing · {Math.max(totalOpenTicketsOnTv, activePlayersOnTv.ticketCount)} Tickets
                    </span>
                  </span>
                  <span className="hidden sm:inline">Low: {drawBreakdown.low} · High: {drawBreakdown.high}</span>
                  <span className="text-slate-600 hidden sm:inline">·</span>
                  <span style={{ color: gold }} className="font-bold">
                    {drawnNumbers.length}/20
                  </span>
                </div>
              </div>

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
                  return (
                    <div
                      key={num}
                      style={
                        isLatest
                          ? { backgroundColor: gold, borderColor: '#FEF08A', color: '#090D0B' }
                          : isDrawn && !highContrastGold
                            ? { backgroundColor: accent, borderColor: '#FFFFFF55', color: '#FFFFFF' }
                            : isCounterPicking
                              ? { backgroundColor: '#0891B2', borderColor: '#67E8F9', color: '#FFFFFF' }
                              : isCounterBooked
                                ? { backgroundColor: '#059669', borderColor: '#FDE68A', color: '#FFFFFF' }
                                : bookedCount > 0
                                  ? { backgroundColor: '#0B241C', borderColor: `${accent}88`, color: '#ECFEFF' }
                                  : undefined
                      }
                      className={`relative min-h-[46px] sm:min-h-[54px] lg:min-h-[60px] rounded-xl flex items-center justify-center font-mono text-xl sm:text-2xl lg:text-3xl font-extrabold tabular-nums border transition-colors duration-150 ${
                        isLatest || isCounterPicking || isCounterBooked
                          ? 'shadow-lg'
                          : isDrawn
                            ? highContrastGold
                              ? 'bg-[#D4AF37]/30 text-[#FDE68A] border-[#D4AF37]/70'
                              : ''
                            : bookedCount > 0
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
            </div>

            {/* Right Ball Caller Spotlight */}
            <aside className="xl:col-span-3 flex flex-col gap-4 justify-between">
              <div
                className="rounded-2xl border bg-[#0A110E] p-5 flex flex-col items-center justify-center text-center gap-3"
                style={{ borderColor: `${gold}44` }}
              >
                <p className="text-xs font-bold uppercase tracking-wider" style={{ color: gold }}>
                  Called
                </p>
                <div
                  key={latestBall ?? 'empty'}
                  style={{
                    borderColor: gold,
                    background: `linear-gradient(135deg, ${accent}, #06281E)`,
                  }}
                  className="w-28 h-28 sm:w-32 sm:h-32 rounded-full border-4 flex items-center justify-center"
                >
                  <span className="text-5xl font-mono font-extrabold text-white tabular-nums">
                    {latestBall ? String(latestBall).padStart(2, '0') : '--'}
                  </span>
                </div>
                <p className="text-xs text-slate-300 font-mono">
                  {drawnNumbers.length > 0
                    ? `${drawnNumbers.length}/20`
                    : 'Waiting'}
                </p>
              </div>

              <div className="rounded-2xl border border-white/10 bg-[#0A110E] p-4 space-y-2.5 flex-1">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-slate-300">Drawn Sequence</h3>
                  <span className="text-[11px] font-mono" style={{ color: gold }}>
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
                            : undefined
                        }
                        className={`w-9 h-8 rounded-md flex items-center justify-center font-mono text-sm font-bold tabular-nums ${
                          idx === drawnNumbers.length - 1
                            ? 'font-extrabold'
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
        )}

        {/* Automatic Live Hall Ticket Match Board (Winners vs Non-Winners on Wall TV) */}
        {layoutMode !== 'board' && (
          <section
            className="rounded-2xl border-2 bg-[#071316]/95 p-4 sm:p-5 space-y-4 shadow-2xl"
            style={{ borderColor: `${gold}55` }}
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
              <div className="flex items-center gap-2.5">
                <Trophy className="w-5 h-5" style={{ color: gold }} />
                <h2 className="text-base sm:text-lg font-display font-bold text-white">
                  Live Results
                </h2>
              </div>
              <div className="flex flex-wrap items-center gap-2.5 text-xs font-mono">
                {(() => {
                  const totalWonCards = hallEvaluations.matchedOrWinning.reduce(
                    (sum, item) => sum + (item.payoutCards || 0),
                    0
                  );
                  if (totalWonCards <= 0) return null;
                  return (
                    <span className="px-3 py-1 rounded-full bg-[#D4AF37]/20 border border-[#D4AF37]/50 text-[#FDE68A] font-extrabold tabular-nums">
                      Won: {formatTvEtb(totalWonCards / ratePerEtb)} ETB
                    </span>
                  );
                })()}
                <span className="px-3 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 font-bold">
                  Win: {hallEvaluations.matchedOrWinning.length}
                </span>
                <span className="px-3 py-1 rounded-full bg-rose-500/15 border border-rose-400/35 text-rose-200 font-bold">
                  {isDrawFinished ? 'Loss' : 'Wait'}: {hallEvaluations.noMatchOrPending.length}
                </span>
              </div>
            </div>

            {hallEvaluations.fallbackDraw && (
              <div className="rounded-xl border border-amber-400/45 bg-amber-500/10 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-amber-200 font-mono font-medium">
                  {hallEvaluations.fallbackDraw.drawCode}
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedDrawId(hallEvaluations.fallbackDraw!.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#D4AF37] hover:bg-[#E5C158] text-slate-950 font-bold cursor-pointer"
                >
                  <ArrowRightLeft className="w-3.5 h-3.5" />
                  <span>{hallEvaluations.fallbackDraw.drawCode}</span>
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Column 1: Matched & Winning Tickets */}
              <div className="rounded-xl border border-emerald-500/35 bg-[#081915] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-sm font-display font-bold text-emerald-300">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Winners</span>
                  </div>
                  <span className="text-xs font-mono text-[#D4AF37] font-bold">
                    {hallEvaluations.matchedOrWinning.length}
                  </span>
                </div>

                {hallEvaluations.matchedOrWinning.length === 0 ? (
                  <p className="text-xs text-slate-400 py-4 text-center">
                    {drawnNumbers.length === 0 ? 'Waiting' : '0'}
                  </p>
                ) : (
                  <div className="space-y-2.5 max-h-[300px] overflow-y-auto pr-1">
                    {hallEvaluations.matchedOrWinning.slice(0, 30).map((entry) => {
                      const matchedSet = new Set(entry.matchedNumbers);
                      return (
                        <div
                          key={entry.id}
                          className="rounded-xl border border-[#D4AF37]/45 bg-[#0A2019] p-3 space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="font-mono font-extrabold text-white truncate">
                                {entry.label}
                              </span>
                              <span className="text-slate-400 truncate">· {entry.subLabel}</span>
                            </div>
                            <span className="font-mono font-extrabold shrink-0">
                              <span className="text-slate-200">Bet: {formatTvEtb(entry.stakeCards / ratePerEtb)} ETB</span>
                              <span className="text-slate-500 mx-1.5">·</span>
                              <span className={entry.payoutCards > 0 ? 'text-[#D4AF37]' : 'text-emerald-300'}>
                                {entry.payoutCards > 0
                                  ? `Won: ${formatTvEtb(entry.payoutCards / ratePerEtb)} ETB (${entry.multiplier}x)`
                                  : `${entry.matchCount}/${entry.selectedNumbers.length}`}
                              </span>
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {entry.selectedNumbers.map((n) => {
                              const hit = matchedSet.has(n);
                              return (
                                <span
                                  key={n}
                                  className={`w-8 h-8 rounded-lg font-mono text-xs font-extrabold flex items-center justify-center border ${
                                    hit
                                      ? 'bg-[#D4AF37] text-slate-950 border-amber-200'
                                      : 'bg-white/10 text-slate-300 border-white/10'
                                  }`}
                                >
                                  {String(n).padStart(2, '0')}
                                </span>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Column 2: No Match / Did Not Win */}
              <div className="rounded-xl border border-rose-500/30 bg-[#170C10] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-sm font-display font-bold text-rose-300">
                    <XCircle className="w-4 h-4" />
                    <span>{isDrawFinished ? 'No Match' : 'Waiting'}</span>
                  </div>
                  <span className="text-xs font-mono text-rose-300 font-bold">
                    {hallEvaluations.noMatchOrPending.length}
                  </span>
                </div>

                {hallEvaluations.noMatchOrPending.length === 0 ? (
                  <p className="text-xs text-slate-400 py-4 text-center">0</p>
                ) : (
                  <div className="space-y-2.5 max-h-[300px] overflow-y-auto pr-1">
                    {hallEvaluations.noMatchOrPending.slice(0, 30).map((entry) => {
                      const matchedSet = new Set(entry.matchedNumbers);
                      return (
                        <div
                          key={entry.id}
                          className="rounded-xl border border-white/10 bg-[#120A0D] p-3 space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="font-mono font-bold text-slate-200 truncate">
                                {entry.label}
                              </span>
                              <span className="text-slate-500 truncate">· {entry.subLabel}</span>
                            </div>
                            <span className="font-mono font-bold shrink-0">
                              <span className="text-slate-300">Bet: {formatTvEtb(entry.stakeCards / ratePerEtb)} ETB</span>
                              <span className="text-slate-600 mx-1.5">·</span>
                              <span className="text-rose-300">
                                {isDrawFinished
                                  ? `0 (${entry.matchCount}/${entry.selectedNumbers.length})`
                                  : `${entry.matchCount}/${entry.selectedNumbers.length}`}
                              </span>
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {entry.selectedNumbers.map((n) => {
                              const hit = matchedSet.has(n);
                              return (
                                <span
                                  key={n}
                                  className={`w-8 h-8 rounded-lg font-mono text-xs font-bold flex items-center justify-center border ${
                                    hit
                                      ? 'bg-[#D4AF37]/80 text-slate-950 border-amber-200'
                                      : 'bg-white/5 text-slate-400 border-white/10'
                                  }`}
                                >
                                  {String(n).padStart(2, '0')}
                                </span>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </section>
        )}
      </main>

      {/* Bottom Recent History Strip */}
      {showHistoryPanel && (
        <footer className="pt-4 border-t border-white/10 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-3 overflow-x-auto pb-1">
            <span className="text-xs text-slate-400 whitespace-nowrap shrink-0">
              Results:
            </span>
            {results.length === 0 ? (
              <span className="text-xs text-slate-500">—</span>
            ) : (
              results.slice(0, 3).map((res) => (
                <div
                  key={res.id}
                  className="flex items-center gap-2.5 px-3 py-1.5 rounded-lg bg-[#0B120F] border border-white/10 shrink-0"
                >
                  <span className="font-mono text-xs font-semibold" style={{ color: gold }}>
                    {res.drawCode}
                  </span>
                  <span className="font-mono text-xs text-slate-200 tabular-nums">
                    {res.drawnNumbers.slice(0, 8).map((n) => String(n).padStart(2, '0')).join(' · ')}
                  </span>
                </div>
              ))
            )}
          </div>
          <p className="text-xs text-slate-500 whitespace-nowrap shrink-0">
            {(() => {
              const b = activeClient?.brandName || settings.brandName || 'NexaPlayKeno';
              return b.toLowerCase().replace(/[^a-z0-9]/g, '') === 'nexaplay' ? 'NexaPlayKeno' : b;
            })()} · {latestResult?.topMatchTier || 'Live'}
          </p>
        </footer>
      )}
    </div>
  );
}

export default TVDisplay;
