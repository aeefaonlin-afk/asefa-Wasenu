import { useEffect, useMemo, useState } from 'react';
import {
  Play,
  Zap,
  CheckCircle2,
  Hash,
  Pause,
  Timer,
  AlertTriangle,
  Radio,
  Tv,
  Copy,
  Check,
  Wallet,
  Crown,
  Store,
  Sparkles,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { useNexaPlay } from '../context/NexaPlayContext';
import {
  buildAdminConsoleLink,
  buildPlayerLink,
  buildStoreLink,
  copyTextReliable,
} from '../lib/publicLinks';
import {
  addManualBallToDraw,
  completeAndVerifyDraw,
  createNewDraw,
  drawBatchNumbersForLiveDraw,
  drawNextBallForLiveDraw,
  updateDrawStatus,
} from '../services/nexaplayService';
import { DrawRecord } from '../types/nexaplay';
import { LiveBookedCardsPanel } from './LiveBookedCardsPanel';

interface OwnerLiveControlHubProps {
  compact?: boolean;
  selectedDrawOverride?: DrawRecord | null;
  onSelectDraw?: (drawId: string) => void;
}

export function OwnerLiveControlHub({
  compact = false,
  selectedDrawOverride = null,
  onSelectDraw,
}: OwnerLiveControlHubProps) {
  const {
    profile,
    role,
    linkEntryType,
    clients,
    activeClient,
    draws,
    tickets,
    publicBetFeed,
    setActiveSection,
    autoPlayDrawId,
    autoPlayIntervalSec,
    setAutoPlayIntervalSec,
    startAutoPlay,
    stopAutoPlay,
  } = useNexaPlay();

  const [callerDrawId, setCallerDrawId] = useState<string>('');

  const [selectedClientId, setSelectedClientId] = useState<string>(
    activeClient?.id || clients[0]?.id || 'client-nexaplay-hq'
  );
  const [newTitle, setNewTitle] = useState('Live 1–80 Studio Round');
  const [countdownSeconds, setCountdownSeconds] = useState(60);
  const [manualBall, setManualBall] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [errorNote, setErrorNote] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<'play' | 'store' | 'admin' | null>(null);
  const [collapsed, setCollapsed] = useState(false);

  const isOwner = role === 'owner';
  const isStoreBuyer = role === 'admin';
  const lockedBranchId = useMemo(() => {
    if (!isStoreBuyer) return null;
    return activeClient?.id || profile?.clientId || clients[0]?.id || 'client-nexaplay-hq';
  }, [isStoreBuyer, activeClient?.id, profile?.clientId, clients]);

  useEffect(() => {
    if (isStoreBuyer && lockedBranchId) {
      if (selectedClientId !== lockedBranchId) {
        setSelectedClientId(lockedBranchId);
      }
      return;
    }
    if (!selectedClientId && (activeClient?.id || clients[0]?.id)) {
      setSelectedClientId(activeClient?.id || clients[0]?.id || 'client-nexaplay-hq');
    }
  }, [isStoreBuyer, lockedBranchId, activeClient?.id, clients, selectedClientId]);

  const targetClient = useMemo(() => {
    if (isStoreBuyer && lockedBranchId) {
      return clients.find((c) => c.id === lockedBranchId) || activeClient || clients[0] || null;
    }
    return clients.find((c) => c.id === selectedClientId) || activeClient || clients[0] || null;
  }, [isStoreBuyer, lockedBranchId, clients, selectedClientId, activeClient]);

  const activeDraws = useMemo(() => {
    const eligible = draws
      .filter((d) => {
        if (d.status !== 'live' && d.status !== 'scheduled') return false;
        if (isStoreBuyer && lockedBranchId && d.clientId !== lockedBranchId) return false;
        return true;
      })
      .sort((a, b) => {
        if (a.status === b.status) return 0;
        return a.status === 'live' ? -1 : 1;
      });
    if (
      selectedDrawOverride &&
      (selectedDrawOverride.status === 'live' || selectedDrawOverride.status === 'scheduled') &&
      (!isStoreBuyer || !lockedBranchId || selectedDrawOverride.clientId === lockedBranchId)
    ) {
      return [selectedDrawOverride, ...eligible.filter((d) => d.id !== selectedDrawOverride.id)];
    }
    if (callerDrawId) {
      const chosen = eligible.find((d) => d.id === callerDrawId);
      if (chosen) {
        return [chosen, ...eligible.filter((d) => d.id !== chosen.id)];
      }
    }
    return eligible;
  }, [draws, selectedDrawOverride, isStoreBuyer, lockedBranchId, callerDrawId]);

  const currentDraw = activeDraws[0] || null;

  const handleRoundSwitch = (drawId: string) => {
    setCallerDrawId(drawId);
    onSelectDraw?.(drawId);
  };

  const countBookedCardsForDraw = (d: DrawRecord): number => {
    const tCount = tickets.filter(
      (t) => (t.drawId === d.id || t.drawCode === d.drawCode) && t.status !== 'voided'
    ).length;
    const fCount = publicBetFeed.filter(
      (f) => (f.drawId === d.id || f.drawCode === d.drawCode) && f.status !== 'Voided'
    ).length;
    return Math.max(tCount, fCount, d.totalTickets ?? 0);
  };

  const currentDrawBookedCount = currentDraw ? countBookedCardsForDraw(currentDraw) : 0;

  const autoDrawActive = Boolean(currentDraw && autoPlayDrawId === currentDraw.id);

  // Strictly allow System Owner or Store Buyer (when NOT on public ?view=play player link)
  if ((!isOwner && !isStoreBuyer) || linkEntryType === 'play' || !profile) {
    return null;
  }

  const branchWalletCards = targetClient?.cardBalance ?? 0;
  const branchActive = Boolean(targetClient && targetClient.status === 'active' && branchWalletCards > 0);
  const openDrawReady = Boolean(currentDraw);

  const handleStartNewGame = async (forceNew = false) => {
    if (!profile) return;
    setBusyAction('start');
    setErrorNote(null);
    setStatusNote(null);
    stopAutoPlay();
    try {
      // Prevent accidentally orphaning booked player cards on an undrawn round
      if (!forceNew && currentDraw && currentDraw.drawnNumbers.length === 0 && (currentDrawBookedCount > 0 || currentDraw.status === 'scheduled')) {
        if (currentDraw.status === 'scheduled') {
          await updateDrawStatus(profile, currentDraw.id, currentDraw.drawCode, 'live', currentDraw.clientId);
          setStatusNote(
            `${currentDraw.drawCode} (${currentDrawBookedCount} card(s)) is now LIVE — ready to draw numbers!`
          );
          return;
        }
        if (currentDrawBookedCount > 0) {
          setStatusNote(
            `${currentDraw.drawCode} has ${currentDrawBookedCount} booked card(s) ready — tap Draw +1 or Auto-Draw to call numbers.`
          );
          return;
        }
      }

      const dateTag = new Date().toISOString().slice(2, 10).replace(/-/g, '');
      const randSuffix = Math.floor(100 + Math.random() * 899);
      const drawCode = `NXP-${dateTag}-${randSuffix}`;
      const createdId = await createNewDraw(profile, {
        title: newTitle.trim() || 'Live 1–80 Studio Round',
        drawCode,
        clientId: targetClient?.id || 'client-nexaplay-hq',
        countdownSeconds: 60,
        status: 'live',
      });
      handleRoundSwitch(createdId);
      setStatusNote(`Live game ${drawCode} started! Ready for tickets & ball calling.`);
    } catch (err) {
      setErrorNote(err instanceof Error ? err.message : 'Unable to start live game.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleGoLive = async (draw: DrawRecord) => {
    setBusyAction('golive');
    setErrorNote(null);
    try {
      await updateDrawStatus(profile, draw.id, draw.drawCode, 'live', draw.clientId);
      setStatusNote(`${draw.drawCode} is now LIVE.`);
    } catch (err) {
      setErrorNote(err instanceof Error ? err.message : 'Unable to set draw live.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDrawOne = async () => {
    if (!currentDraw) return;
    setBusyAction('draw1');
    setErrorNote(null);
    try {
      const nextLen = currentDraw.drawnNumbers.length + 1;
      const res = await drawNextBallForLiveDraw(profile, currentDraw, { allowEarlyManual: true });
      setStatusNote(
        res.completed
          ? `Ball #${String(res.numberDrawn).padStart(2, '0')} completed 20/20 on ${currentDraw.drawCode} · Credited ${(res.totalPayoutCards ?? 0).toLocaleString()} (${res.creditedUsersCount ?? 0} account(s)).`
          : `Ball #${String(res.numberDrawn).padStart(2, '0')} drawn on ${currentDraw.drawCode} (${nextLen}/20).`
      );
    } catch (err) {
      setErrorNote(err instanceof Error ? err.message : 'Unable to draw next number.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDrawFive = async () => {
    if (!currentDraw) return;
    setBusyAction('draw5');
    setErrorNote(null);
    try {
      const res = await drawBatchNumbersForLiveDraw(profile, currentDraw, 5);
      setStatusNote(
        res.completed
          ? `Balls ${res.numbersDrawn.join(', ')} completed 20/20 on ${currentDraw.drawCode} · Credited ${(res.totalPayoutCards ?? 0).toLocaleString()}.`
          : `Drew ${res.numbersDrawn.length} balls (${res.numbersDrawn.join(', ')}) on ${currentDraw.drawCode}.`
      );
    } catch (err) {
      setErrorNote(err instanceof Error ? err.message : 'Unable to draw 5 numbers.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleManualBall = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentDraw) return;
    const parsed = Number(manualBall);
    setBusyAction('manual');
    setErrorNote(null);
    try {
      const updated = await addManualBallToDraw(profile, currentDraw, parsed);
      setManualBall('');
      setStatusNote(
        updated.length >= 20
          ? `Ball #${String(parsed).padStart(2, '0')} completed 20/20 on ${currentDraw.drawCode}.`
          : `Added Ball #${String(parsed).padStart(2, '0')} (${updated.length}/20).`
      );
    } catch (err) {
      setErrorNote(err instanceof Error ? err.message : 'Unable to record ball.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleCompleteAndSettle = async () => {
    if (!currentDraw) return;
    stopAutoPlay();
    setBusyAction('settle');
    setErrorNote(null);
    try {
      const summary = await completeAndVerifyDraw(profile, currentDraw);
      setStatusNote(
        `Finished ${currentDraw.drawCode} (20/20) · ${summary.winningTicketsCount} winner(s), ${summary.totalPayoutCards.toLocaleString()} Cards auto-credited!`
      );
    } catch (err) {
      setErrorNote(err instanceof Error ? err.message : 'Unable to complete & verify draw.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleCopyQuickLink = async (key: 'play' | 'store' | 'admin') => {
    const clientId = targetClient?.id || 'client-nexaplay-hq';
    const url =
      key === 'play'
        ? buildPlayerLink(clientId)
        : key === 'store'
          ? buildStoreLink(clientId)
          : buildAdminConsoleLink();
    const ok = await copyTextReliable(url);
    if (ok) {
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } else {
      setErrorNote('Clipboard blocked — copy links from System Owner or Store.');
    }
  };

  if (compact) {
    return (
      <section className="rounded-xl border border-emerald-500/35 bg-[#09161B] px-3.5 py-3 space-y-2.5 shadow-xl">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs">
            {isStoreBuyer ? (
              <Store className="w-4 h-4 text-emerald-400" />
            ) : (
              <Crown className="w-4 h-4 text-[#D4AF37]" />
            )}
            <span className="font-display font-bold text-white">
              {isStoreBuyer ? 'Store Draw Caller' : 'Operator Quick Caller'}
            </span>
            {activeDraws.length > 1 && currentDraw ? (
              <select
                value={currentDraw.id}
                onChange={(e) => handleRoundSwitch(e.target.value)}
                aria-label="Select Active Round"
                className="rounded-md bg-[#050C0F] border border-emerald-500/40 px-2 py-0.5 text-[11px] font-mono text-emerald-300"
              >
                {activeDraws.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.drawCode} ({d.drawnNumbers.length}/20 · {countBookedCardsForDraw(d)} cards)
                  </option>
                ))}
              </select>
            ) : (
              <span className="font-mono text-emerald-300">
                {currentDraw ? `${currentDraw.drawCode} (${currentDraw.drawnNumbers.length}/20)` : 'No Active Round'}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setCollapsed((v) => !v)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-white/15 hover:bg-white/5 text-[11px] text-slate-300 cursor-pointer"
            >
              {collapsed ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
              <span>{collapsed ? 'Show Caller' : 'Minimize'}</span>
            </button>
          </div>
        </div>

        {!collapsed && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleStartNewGame()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#D4AF37] hover:bg-[#E5C158] disabled:opacity-50 text-slate-950 font-bold cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              <span>Start New Game</span>
            </button>

            {currentDraw && currentDraw.status === 'scheduled' && (
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void handleGoLive(currentDraw)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600/25 border border-emerald-500/45 text-emerald-200 font-semibold cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Go Live</span>
              </button>
            )}

            {currentDraw && currentDraw.drawnNumbers.length < 20 && (
              <>
                <button
                  type="button"
                  disabled={busyAction !== null && busyAction !== 'auto-draw'}
                  onClick={() => void handleDrawOne()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold cursor-pointer"
                >
                  <Zap className="w-3.5 h-3.5" />
                  <span>Draw +1</span>
                </button>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void handleDrawFive()}
                  className="px-3 py-1.5 rounded-lg border border-emerald-500/40 bg-emerald-950/60 hover:bg-emerald-900/70 disabled:opacity-50 text-emerald-200 font-semibold cursor-pointer"
                >
                  Draw +5
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (autoDrawActive) {
                      stopAutoPlay();
                    } else if (currentDraw) {
                      startAutoPlay(currentDraw);
                    }
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border font-semibold cursor-pointer ${
                    autoDrawActive
                      ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                      : 'bg-[#D4AF37]/20 border-[#D4AF37]/50 text-[#FDE68A] hover:bg-[#D4AF37]/30'
                  }`}
                >
                  {autoDrawActive ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 fill-current" />}
                  <span>{autoDrawActive ? `Stop (${autoPlayIntervalSec}s)` : 'Play'}</span>
                </button>
                <form onSubmit={(e) => void handleManualBall(e)} className="inline-flex items-center gap-1">
                  <input
                    type="number"
                    min={1}
                    max={80}
                    value={manualBall}
                    onChange={(e) => setManualBall(e.target.value)}
                    placeholder="1-80"
                    className="w-16 rounded-lg bg-[#050C0F] border border-white/15 px-2 py-1 text-white font-mono text-xs"
                  />
                  <button
                    type="submit"
                    disabled={busyAction !== null || !manualBall}
                    className="px-2.5 py-1.5 rounded-lg border border-white/15 hover:bg-white/10 text-white font-semibold cursor-pointer disabled:opacity-45"
                  >
                    Add
                  </button>
                </form>
              </>
            )}

            {currentDraw && (
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void handleCompleteAndSettle()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D4AF37]/50 bg-[#D4AF37]/15 hover:bg-[#D4AF37]/25 disabled:opacity-50 text-[#D4AF37] font-bold cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Complete &amp; Verify</span>
              </button>
            )}

            {statusNote && <span className="text-emerald-300 font-medium">{statusNote}</span>}
            {errorNote && <span className="text-rose-300 font-medium">{errorNote}</span>}

            {currentDraw && (
              <div className="w-full pt-1">
                <LiveBookedCardsPanel
                  compact
                  showDrawnNumbers={false}
                  draw={currentDraw}
                  draws={draws}
                  onSelectDraw={handleRoundSwitch}
                  tickets={tickets}
                  publicBetFeed={publicBetFeed}
                  role={role}
                  linkEntryType={linkEntryType}
                  maxHeightClass="max-h-[210px]"
                />
              </div>
            )}
          </div>
        )}
      </section>
    );
  }

  return (
    <section className="rounded-2xl border border-emerald-500/30 bg-gradient-to-br from-[#0A1D1B] via-[#091418] to-[#0D1512] p-5 sm:p-6 space-y-5 shadow-xl">
      {/* Header + Launch Readiness Indicators */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-white/10">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#D4AF37]">
            {isStoreBuyer ? <Store className="w-4 h-4" /> : <Crown className="w-4 h-4" />}
            <span>Live Caller</span>
          </div>
          <h2 className="text-lg sm:text-xl font-display font-bold text-white">
            1–80 Caller
          </h2>
        </div>

        {/* Wallet Indicator */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {isOwner ? (
            <button
              type="button"
              onClick={() => setActiveSection('owner')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border cursor-pointer ${
                branchActive
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                  : 'border-amber-400/50 bg-amber-500/15 text-amber-200'
              }`}
            >
              <Wallet className="w-3.5 h-3.5" />
              <span>{branchWalletCards.toLocaleString()} Cards</span>
            </button>
          ) : (
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border ${
                branchActive
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                  : 'border-amber-400/50 bg-amber-500/15 text-amber-200'
              }`}
            >
              <Wallet className="w-3.5 h-3.5" />
              <span>{branchWalletCards.toLocaleString()} Cards</span>
            </span>
          )}

          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border ${
              openDrawReady
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                : 'border-white/15 bg-white/5 text-slate-300'
            }`}
          >
            {openDrawReady ? (
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <AlertTriangle className="w-3.5 h-3.5 text-amber-300" />
            )}
            <span>{openDrawReady ? currentDraw?.drawCode : 'Standby'}</span>
          </span>
        </div>
      </div>

      {/* Step 1: Start a Game | Step 2: Call Numbers */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Step 1: Start New Live Game */}
        <div className="lg:col-span-5 rounded-xl border border-white/10 bg-[#071014]/90 p-4 space-y-4 flex flex-col justify-between">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                New Round
              </span>
              <span className="text-[11px] font-mono text-slate-400">
                {targetClient?.name || 'Main'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              <div className="space-y-1">
                <span className="text-slate-400 block">Branch</span>
                {isStoreBuyer ? (
                  <div className="w-full rounded-lg bg-[#050B0E] border border-emerald-500/30 px-2.5 py-2 text-emerald-200 font-medium truncate">
                    {targetClient?.name || 'My Store'} ({(targetClient?.cardBalance ?? 0).toLocaleString()} Cards)
                  </div>
                ) : (
                  <select
                    value={targetClient?.id || selectedClientId}
                    onChange={(e) => setSelectedClientId(e.target.value)}
                    aria-label="Branch / Client"
                    className="w-full rounded-lg bg-[#050B0E] border border-white/15 px-2.5 py-2 text-white"
                  >
                    {clients.length === 0 ? (
                      <option value="client-nexaplay-hq">NexaPlayKeno Main Studio</option>
                    ) : (
                      clients.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({(c.cardBalance ?? 0).toLocaleString()} Cards)
                        </option>
                      ))
                    )}
                  </select>
                )}
              </div>

              <label className="space-y-1">
                <span className="text-slate-400 block">Timer (Fixed)</span>
                <select
                  value={60}
                  onChange={() => setCountdownSeconds(60)}
                  className="w-full rounded-lg bg-[#050B0E] border border-white/15 px-2.5 py-2 text-white font-mono"
                >
                  <option value={60}>60s (1 min)</option>
                </select>
              </label>

              <label className="space-y-1 sm:col-span-2">
                <span className="text-slate-400 block">Game Title</span>
                <input
                  type="text"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  maxLength={80}
                  className="w-full rounded-lg bg-[#050B0E] border border-white/15 px-3 py-2 text-white"
                />
              </label>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleStartNewGame(false)}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold cursor-pointer transition-colors"
            >
              <Play className="w-4 h-4" />
              <span>{busyAction === 'start' ? '...' : 'Start Game'}</span>
            </button>

            {currentDraw?.status === 'scheduled' && (
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void handleGoLive(currentDraw)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg bg-[#D4AF37] hover:bg-[#E5C158] disabled:opacity-50 text-slate-950 text-xs font-bold cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Go Live</span>
              </button>
            )}

            {currentDraw && currentDraw.drawnNumbers.length === 0 && currentDrawBookedCount > 0 && (
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void handleStartNewGame(true)}
                className="px-3 py-2.5 rounded-lg border border-white/15 hover:bg-white/10 disabled:opacity-50 text-slate-300 text-xs font-medium cursor-pointer"
              >
                New Round
              </button>
            )}
          </div>
        </div>

        {/* Step 2: Draw / Call 1-80 Numbers */}
        <div className="lg:col-span-7 rounded-xl border border-white/10 bg-[#071014]/90 p-4 space-y-4 flex flex-col justify-between">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-[#D4AF37]">
                Call 1–80
              </span>
              {activeDraws.length > 1 && currentDraw ? (
                <select
                  value={currentDraw.id}
                  onChange={(e) => handleRoundSwitch(e.target.value)}
                  aria-label="Select Active Round"
                  className="rounded-md bg-[#050B0E] border border-emerald-500/40 px-2.5 py-1 text-xs font-mono font-bold text-emerald-300"
                >
                  {activeDraws.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.drawCode} · {d.drawnNumbers.length}/20 · {countBookedCardsForDraw(d)} cards
                    </option>
                  ))}
                </select>
              ) : (
                currentDraw && (
                  <span className="font-mono text-xs font-bold text-emerald-300 tabular-nums">
                    {currentDraw.drawCode} · {currentDraw.drawnNumbers.length}/20
                  </span>
                )
              )}
            </div>

            {currentDraw ? (
              <>
                {/* Main Calling Buttons */}
                <div className="flex flex-wrap items-center gap-2.5">
                  {currentDraw.drawnNumbers.length < 20 && (
                    <>
                      <button
                        type="button"
                        disabled={busyAction !== null && busyAction !== 'auto-draw'}
                        onClick={() => void handleDrawOne()}
                        className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                      >
                        <Zap className="w-4 h-4" />
                        <span>{busyAction === 'draw1' ? '...' : 'Draw +1'}</span>
                      </button>

                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => void handleDrawFive()}
                        className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg border border-emerald-500/45 bg-emerald-950/60 hover:bg-emerald-900/70 disabled:opacity-50 text-emerald-200 text-xs font-bold cursor-pointer"
                      >
                        <span>{busyAction === 'draw5' ? '...' : 'Draw +5'}</span>
                      </button>

                      <div className="inline-flex items-center rounded-lg border border-white/15 bg-[#050B0E] overflow-hidden">
                        <button
                          type="button"
                          onClick={() => {
                            if (autoDrawActive) {
                              stopAutoPlay();
                            } else if (currentDraw) {
                              startAutoPlay(currentDraw);
                            }
                          }}
                          className={`inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-bold cursor-pointer ${
                            autoDrawActive
                              ? 'bg-amber-500 text-slate-950'
                              : 'bg-[#D4AF37]/15 hover:bg-[#D4AF37]/25 text-[#FDE68A]'
                          }`}
                        >
                          {autoDrawActive ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 fill-current" />}
                          <span>{autoDrawActive ? 'Pause' : 'Play'}</span>
                        </button>
                        <select
                          value={autoPlayIntervalSec}
                          onChange={(e) => setAutoPlayIntervalSec(Number(e.target.value))}
                          aria-label="Auto-Draw speed in seconds"
                          className="bg-[#050B0E] border-l border-white/15 px-2 py-2.5 text-xs font-mono text-amber-300"
                        >
                          <option value={2}>2s</option>
                          <option value={3}>3s</option>
                          <option value={4}>4s</option>
                          <option value={6}>6s</option>
                          <option value={10}>10s</option>
                        </select>
                      </div>
                    </>
                  )}

                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => void handleCompleteAndSettle()}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#D4AF37] hover:bg-[#E5C158] disabled:opacity-50 text-slate-950 text-xs font-extrabold cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{busyAction === 'settle' ? '...' : 'Complete & Verify'}</span>
                  </button>
                </div>

                {/* Physical Cage Manual Ball Input */}
                {currentDraw.drawnNumbers.length < 20 && (
                  <form onSubmit={(e) => void handleManualBall(e)} className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                    <span className="inline-flex items-center gap-1 text-slate-400">
                      <Hash className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Ball (1–80):</span>
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={80}
                      value={manualBall}
                      onChange={(e) => setManualBall(e.target.value)}
                      placeholder="1–80"
                      required
                      className="w-24 rounded-lg bg-[#050B0E] border border-white/15 px-3 py-1.5 text-white font-mono"
                    />
                    <button
                      type="submit"
                      disabled={busyAction !== null || !manualBall}
                      className="px-3 py-1.5 rounded-lg border border-white/15 hover:bg-white/10 disabled:opacity-50 text-white font-semibold cursor-pointer"
                    >
                      Add
                    </button>
                  </form>
                )}
              </>
            ) : (
              <div className="rounded-lg border border-dashed border-white/15 bg-[#050B0E] p-4 text-xs text-slate-400">
                No active round
              </div>
            )}
          </div>

          {/* TV & Link Launch Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-white/10 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveSection('broadcast')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-cyan-400/40 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-200 font-semibold cursor-pointer"
              >
                <Radio className="w-3.5 h-3.5" />
                <span>Broadcast</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveSection('tv')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/15 hover:bg-white/5 text-white font-semibold cursor-pointer"
              >
                <Tv className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>TV</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopyQuickLink('play')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-200 font-medium cursor-pointer"
              >
                {copiedKey === 'play' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedKey === 'play' ? 'Copied' : 'Player Link'}</span>
              </button>
              {isOwner && (
                <>
                  <button
                    type="button"
                    onClick={() => void handleCopyQuickLink('store')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-white/15 hover:bg-white/5 text-slate-200 font-medium cursor-pointer"
                  >
                    {copiedKey === 'store' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedKey === 'store' ? 'Copied' : 'Store Link'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopyQuickLink('admin')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#D4AF37]/40 bg-[#D4AF37]/10 hover:bg-[#D4AF37]/20 text-[#FDE68A] font-medium cursor-pointer"
                  >
                    {copiedKey === 'admin' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedKey === 'admin' ? 'Copied' : 'Admin Link'}</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      {currentDraw && (
        <LiveBookedCardsPanel
          showDrawnNumbers={false}
          draw={currentDraw}
          draws={draws}
          onSelectDraw={handleRoundSwitch}
          tickets={tickets}
          publicBetFeed={publicBetFeed}
          role={role}
          linkEntryType={linkEntryType}
          maxHeightClass="max-h-[280px]"
        />
      )}

      {statusNote && (
        <div className="p-3 rounded-lg border border-emerald-500/35 bg-emerald-500/15 text-xs text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{statusNote}</span>
        </div>
      )}
      {errorNote && (
        <div className="p-3 rounded-lg border border-rose-500/35 bg-rose-500/15 text-xs text-rose-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorNote}</span>
        </div>
      )}
    </section>
  );
}

export default OwnerLiveControlHub;
