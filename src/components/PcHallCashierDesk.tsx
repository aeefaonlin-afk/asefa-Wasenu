import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Banknote,
  Check,
  CheckCircle2,
  Copy,
  FileDown,
  Keyboard,
  Printer,
  RotateCcw,
  ScanLine,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Trophy,
  Wallet,
  X,
  AlertTriangle,
  Clock,
} from 'lucide-react';
import { useNexaPlay } from '../context/NexaPlayContext';
import { downloadHall1to80Pdf } from '../lib/hallSlipPdf';
import { buildPlayerLink, copyTextReliable } from '../lib/publicLinks';
import {
  calculateKenoPayout,
  formatTimestamp,
  getSpotPayoutTiers,
  playSoundCue,
  unlockAudioContext,
} from '../lib/sound';
import { publishTvCounterSync } from '../lib/tvLiveSync';
import {
  createNewDraw,
  drawRandomUniqueNumbers,
  getDrawById,
  issueDigitalTicket,
  lookupTicketByQrOrCode,
  redeemDigitalTicket,
} from '../services/nexaplayService';
import { DigitalTicket, DrawRecord } from '../types/nexaplay';
import { CardPayoutTable, SpotPayoutQuickGuide } from './CardPayoutTable';

interface PcHallCashierDeskProps {
  storeTickets: DigitalTicket[];
  branchDraws: DrawRecord[];
  ratePerEtb: number;
  cardBalance: number;
  targetBranchId: string;
}

const STAKE_PRESETS_ETB = [10, 20, 50, 100, 200, 500];

function formatEtb(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return Number.isInteger(rounded) ? rounded.toLocaleString('en-US') : rounded.toFixed(2);
}

function toMs(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (typeof val === 'object' && val !== null) {
    const obj = val as { toMillis?: () => number; seconds?: number };
    if (typeof obj.toMillis === 'function') return obj.toMillis();
    if (typeof obj.seconds === 'number') return obj.seconds * 1000;
  }
  return 0;
}

function parseTypedNumbers(raw: string): { valid: number[]; invalid: string[] } {
  const tokens = raw
    .trim()
    .split(/[\s,;.\-/]+/)
    .filter(Boolean);
  const validSet = new Set<number>();
  const invalid: string[] = [];
  for (const tok of tokens) {
    const n = Number(tok);
    if (Number.isInteger(n) && n >= 1 && n <= 80) {
      validSet.add(n);
    } else {
      invalid.push(tok);
    }
  }
  return {
    valid: Array.from(validSet).sort((a, b) => a - b),
    invalid,
  };
}

export function PcHallCashierDesk({
  storeTickets,
  branchDraws,
  ratePerEtb,
  cardBalance,
  targetBranchId,
}: PcHallCashierDeskProps) {
  const {
    profile,
    activeClient,
    settings,
    setSelectedTicketForPrint,
    setActiveSection,
    openAccountModal,
  } = useNexaPlay();

  const safeRate = ratePerEtb > 0 ? ratePerEtb : 1;
  const numbers1to80 = useMemo(() => Array.from({ length: 80 }, (_, i) => i + 1), []);
  const quickEntryInputRef = useRef<HTMLInputElement | null>(null);
  const verifyInputRef = useRef<HTMLInputElement | null>(null);

  // Left side: Fast PC Counter Booking State
  const [slipLabel, setSlipLabel] = useState('');
  const [typedNumbers, setTypedNumbers] = useState('');
  const [selectedNumbers, setSelectedNumbers] = useState<number[]>([]);
  const [stakeEtb, setStakeEtb] = useState<number>(20);
  const [stakeText, setStakeText] = useState<string>('20');
  const [booking, setBooking] = useState(false);
  const bookingLockRef = useRef(false);
  const [bookError, setBookError] = useState<string | null>(null);
  const [lastBookedTicket, setLastBookedTicket] = useState<DigitalTicket | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [pdfPages, setPdfPages] = useState<number>(5);
  const [generatingPdf, setGeneratingPdf] = useState(false);

  // Right side: Winning Ticket Checker & Cash Payout State
  const [verifyQuery, setVerifyQuery] = useState('');
  const [checking, setChecking] = useState(false);
  const [activeCheckTicket, setActiveCheckTicket] = useState<DigitalTicket | null>(null);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [checkSuccess, setCheckSuccess] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);

  const openPickableDraw = useMemo(
    () =>
      branchDraws.find(
        (d) =>
          (d.status === 'live' || d.status === 'scheduled') &&
          (d.drawnNumbers?.length ?? 0) === 0
      ) || null,
    [branchDraws]
  );

  const activeDrawingRound = useMemo(
    () =>
      branchDraws.find(
        (d) =>
          (d.status === 'live' || d.status === 'scheduled') &&
          (d.drawnNumbers?.length ?? 0) > 0 &&
          (d.drawnNumbers?.length ?? 0) < 20
      ) || null,
    [branchDraws]
  );

  const nextWalkInNum = useMemo(() => {
    const drawId = openPickableDraw?.id;
    if (!drawId) return 1;
    const count = storeTickets.filter(
      (t) => t.drawId === drawId && t.status !== 'voided'
    ).length;
    return count + 1;
  }, [storeTickets, openPickableDraw?.id]);

  // Real Today PC Counter Cash Drawer Summary
  const todayCashSummary = useMemo(() => {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const cutoff = startOfToday.getTime();
    let cashInEtb = 0;
    let cashPaidEtb = 0;
    let unpaidWinnersEtb = 0;
    let unpaidWinnersCount = 0;
    let ticketsToday = 0;

    for (const t of storeTickets) {
      if (t.status === 'voided') continue;
      const tMs = toMs(t.createdAt);
      const isToday = tMs === 0 || tMs >= cutoff;
      const tStakeEtb = (t.stakeCards ?? 0) / safeRate;
      const tPayoutEtb = (t.payoutCards ?? 0) / safeRate;

      if (isToday) {
        cashInEtb += tStakeEtb;
        ticketsToday += 1;
        if (t.redeemed) {
          cashPaidEtb += tPayoutEtb;
        }
      }
      if (t.status === 'evaluated' && (t.payoutCards ?? 0) > 0 && !t.redeemed) {
        unpaidWinnersEtb += tPayoutEtb;
        unpaidWinnersCount += 1;
      }
    }
    return {
      cashInEtb,
      cashPaidEtb,
      netDrawerEtb: cashInEtb - cashPaidEtb,
      unpaidWinnersEtb,
      unpaidWinnersCount,
      ticketsToday,
    };
  }, [storeTickets, safeRate]);

  // Unpaid winning tickets queue (newest first)
  const unpaidWinners = useMemo(
    () =>
      storeTickets
        .filter((t) => t.status === 'evaluated' && (t.payoutCards ?? 0) > 0 && !t.redeemed)
        .sort((a, b) => toMs(b.createdAt) - toMs(a.createdAt))
        .slice(0, 20),
    [storeTickets]
  );

  // Quick live search matches from local branch tickets (matches Ticket ID, Player/Slip label, Draw code, or picked numbers)
  const quickSearchMatches = useMemo(() => {
    const q = verifyQuery.trim().toLowerCase();
    if (!q || q.length < 2) return [];
    const parsedNums = /^[\d\s,;.\-/]+$/.test(q) ? parseTypedNumbers(q) : null;
    const isNumberQuery =
      parsedNums !== null && parsedNums.valid.length > 0 && parsedNums.invalid.length === 0;
    return storeTickets
      .filter((t) => {
        if (
          t.ticketCode.toLowerCase().includes(q) ||
          (t.username || '').toLowerCase().includes(q) ||
          (t.drawCode || '').toLowerCase().includes(q)
        ) {
          return true;
        }
        if (isNumberQuery && parsedNums) {
          const pickedSet = new Set(t.selectedNumbers);
          return parsedNums.valid.every((num) => pickedSet.has(num));
        }
        return false;
      })
      .slice(0, 8);
  }, [storeTickets, verifyQuery]);

  const selectedSet = useMemo(() => new Set(selectedNumbers), [selectedNumbers]);
  const stakeCards = Math.max(1, Math.round(stakeEtb * safeRate));
  const branchWalletEtb = cardBalance / safeRate;
  const hasWalletFunds = Boolean(activeClient?.status === 'active' && cardBalance >= stakeCards);
  const spotTiers = useMemo(
    () => (selectedNumbers.length > 0 ? getSpotPayoutTiers(selectedNumbers.length, stakeCards) : []),
    [selectedNumbers.length, stakeCards]
  );
  const maxWinEtb = useMemo(() => {
    if (spotTiers.length === 0) return 0;
    const maxCards = Math.max(...spotTiers.map((r) => r.payoutCards));
    return maxCards / safeRate;
  }, [spotTiers, safeRate]);

  // Live Wall TV preview sync while cashier enters a walk-in card
  useEffect(() => {
    if (!targetBranchId) return;
    if (selectedNumbers.length === 0) return;
    const label = slipLabel.trim() || `Walk-In #${nextWalkInNum}`;
    publishTvCounterSync({
      clientId: targetBranchId,
      drawId: openPickableDraw?.id || '',
      drawCode: openPickableDraw?.drawCode || 'LIVE',
      customerLabel: label,
      selectedNumbers,
      stakeEtb,
      cardsCount: stakeCards,
      phase: 'picking',
      updatedAt: Date.now(),
    });
  }, [
    selectedNumbers,
    slipLabel,
    nextWalkInNum,
    stakeEtb,
    stakeCards,
    targetBranchId,
    openPickableDraw?.id,
    openPickableDraw?.drawCode,
  ]);

  const toggleNumber = (num: number) => {
    unlockAudioContext();
    setBookError(null);
    setSelectedNumbers((prev) => {
      if (prev.includes(num)) return prev.filter((n) => n !== num);
      if (prev.length >= 10) {
        setBookError('Maximum 10 numbers per card (1–10).');
        return prev;
      }
      return [...prev, num].sort((a, b) => a - b);
    });
  };

  const applyTypedNumbers = () => {
    if (!typedNumbers.trim()) return;
    const parsed = parseTypedNumbers(typedNumbers);
    if (parsed.invalid.length > 0) {
      setBookError(`Ignored invalid entries: ${parsed.invalid.join(', ')} (use 1–80).`);
    } else {
      setBookError(null);
    }
    if (parsed.valid.length > 10) {
      setBookError('Maximum 10 numbers per card — kept first 10.');
    }
    setSelectedNumbers(parsed.valid.slice(0, 10));
    setTypedNumbers('');
  };

  const handleBookCashTicket = async () => {
    if (!profile) {
      setBookError('Sign in first.');
      return;
    }
    unlockAudioContext();
    setBookError(null);

    // If the operator typed numbers and forgot to press Enter first, apply them automatically
    let numsToBook = [...selectedNumbers];
    if (numsToBook.length === 0 && typedNumbers.trim()) {
      const parsed = parseTypedNumbers(typedNumbers);
      if (parsed.valid.length > 0) {
        numsToBook = parsed.valid.slice(0, 10);
        setSelectedNumbers(numsToBook);
        setTypedNumbers('');
      }
    }

    if (numsToBook.length === 0) {
      setBookError('Pick or type 1–10 numbers from the paper card first.');
      quickEntryInputRef.current?.focus();
      return;
    }

    const parsedStake = Math.floor(Number(stakeText));
    const finalStakeEtb = Number.isFinite(parsedStake) && parsedStake >= 1 ? Math.min(5000, parsedStake) : stakeEtb;
    const finalStakeCards = Math.max(1, Math.round(finalStakeEtb * safeRate));
    setStakeEtb(finalStakeEtb);
    setStakeText(String(finalStakeEtb));

    if (!activeClient || activeClient.status !== 'active') {
      setBookError('Branch account is paused.');
      return;
    }
    if (cardBalance < finalStakeCards) {
      openAccountModal('deposit');
      setBookError(`Low branch wallet (${formatEtb(branchWalletEtb)} ETB). Load Cards first.`);
      return;
    }

    const resolvedLabel = slipLabel.trim() || `Walk-In #${nextWalkInNum}`;
    if (bookingLockRef.current) return;
    bookingLockRef.current = true;
    setBooking(true);
    try {
      let drawForBet = openPickableDraw;
      if (!drawForBet) {
        const dateTag = new Date().toISOString().slice(2, 10).replace(/-/g, '');
        const randSuffix = Math.floor(100 + Math.random() * 899);
        const drawCode = `NXP-${dateTag}-${randSuffix}`;
        const newDrawId = await createNewDraw(profile, {
          title: 'Hall Counter 1–80',
          drawCode,
          clientId: targetBranchId,
          countdownSeconds: 60,
          status: 'live',
          ifNoneOpen: true,
        });
        const fetched = await getDrawById(newDrawId);
        if (!fetched) throw new Error('Could not open round — try again.');
        drawForBet = fetched;
      }

      const sortedNums = [...numsToBook].sort((a, b) => a - b);
      const created = await issueDigitalTicket(profile, drawForBet, sortedNums, finalStakeCards, {
        customerName: resolvedLabel,
        fundingSource: 'client',
      });

      publishTvCounterSync({
        clientId: drawForBet.clientId,
        drawId: drawForBet.id,
        drawCode: drawForBet.drawCode,
        customerLabel: created.username,
        selectedNumbers: sortedNums,
        stakeEtb: finalStakeEtb,
        cardsCount: finalStakeCards,
        phase: 'booked',
        ticketCode: created.ticketCode,
        updatedAt: Date.now(),
      });

      playSoundCue('ticket_generated', { dedupeKey: `pc-book-${created.id}` });
      setLastBookedTicket(created);
      setSelectedNumbers([]);
      setTypedNumbers('');
      setSlipLabel('');
      setSelectedTicketForPrint(created);
      window.setTimeout(() => quickEntryInputRef.current?.focus(), 60);
    } catch (err) {
      setBookError(err instanceof Error ? err.message : 'Unable to book cash ticket.');
    } finally {
      bookingLockRef.current = false;
      setBooking(false);
    }
  };

  const handleDownloadBlankSlips = async () => {
    setGeneratingPdf(true);
    setBookError(null);
    try {
      await downloadHall1to80Pdf({
        brandName: activeClient?.brandName || settings.brandName || 'NexaPlayKeno',
        branchName: activeClient?.name || 'Main Hall',
        playerUrl: buildPlayerLink(targetBranchId),
        pages: pdfPages,
        accentHex: settings.accentColor || '#00A859',
      });
    } catch (err) {
      setBookError(err instanceof Error ? err.message : 'Could not generate blank 1–80 slips PDF.');
    } finally {
      setGeneratingPdf(false);
    }
  };

  const handleVerifyLookup = async (raw?: string) => {
    const q = (raw ?? verifyQuery).trim();
    if (!q) return;
    setChecking(true);
    setCheckError(null);
    setCheckSuccess(null);
    try {
      const qLower = q.toLowerCase();
      // First check fast local branch tickets (instant exact code or player slip name match)
      const localExact = storeTickets.find(
        (t) => t.ticketCode.toLowerCase() === qLower || t.id.toLowerCase() === qLower
      );
      if (localExact) {
        setActiveCheckTicket(localExact);
        return;
      }
      const localByName = storeTickets.filter((t) =>
        (t.username || '').toLowerCase().includes(qLower)
      );
      if (localByName.length === 1) {
        setActiveCheckTicket(localByName[0]);
        return;
      }
      // Fallback to direct Firestore QR / Ticket ID lookup
      const found = await lookupTicketByQrOrCode(q);
      if (!found) {
        setActiveCheckTicket(null);
        setCheckError(
          localByName.length > 1
            ? `Multiple cards matched "${q}" — pick one from the list below.`
            : 'Ticket not found. Check the Ticket ID, Slip Name, or QR code.'
        );
      } else {
        setActiveCheckTicket(found);
      }
    } catch (err) {
      setCheckError(err instanceof Error ? err.message : 'Unable to check ticket.');
    } finally {
      setChecking(false);
    }
  };

  const activeCheckDraw = useMemo(() => {
    if (!activeCheckTicket) return null;
    return (
      branchDraws.find(
        (d) => d.id === activeCheckTicket.drawId || d.drawCode === activeCheckTicket.drawCode
      ) || null
    );
  }, [activeCheckTicket, branchDraws]);

  const activeCheckEval = useMemo(() => {
    if (!activeCheckTicket) return null;
    const drawnNumbers = activeCheckDraw?.drawnNumbers || [];
    const drawnSet = new Set(drawnNumbers);
    const liveMatches =
      activeCheckTicket.matchedNumbers?.length > 0
        ? activeCheckTicket.matchedNumbers
        : activeCheckTicket.selectedNumbers.filter((n) => drawnSet.has(n));
    const payoutCalc = calculateKenoPayout(
      activeCheckTicket.spotCount || activeCheckTicket.selectedNumbers.length,
      liveMatches.length,
      activeCheckTicket.stakeCards ?? 2
    );
    const isFinalized =
      activeCheckTicket.status === 'evaluated' ||
      activeCheckDraw?.status === 'completed' ||
      drawnNumbers.length >= 20;
    const payoutCards =
      activeCheckTicket.status === 'evaluated'
        ? activeCheckTicket.payoutCards ?? payoutCalc.payoutCards
        : payoutCalc.payoutCards;
    const multiplier =
      activeCheckTicket.status === 'evaluated'
        ? activeCheckTicket.payoutMultiplier ?? payoutCalc.multiplier
        : payoutCalc.multiplier;
    const stakeEtbVal = (activeCheckTicket.stakeCards ?? 2) / safeRate;
    const payoutEtbVal = payoutCards / safeRate;

    return {
      drawnNumbers,
      matchedSet: new Set(liveMatches),
      matchCount: liveMatches.length,
      isFinalized,
      payoutCards,
      payoutEtbVal,
      stakeEtbVal,
      multiplier,
      isWinner: isFinalized && payoutCards > 0,
    };
  }, [activeCheckTicket, activeCheckDraw, safeRate]);

  const handlePayCash = async () => {
    if (!profile || !activeCheckTicket) return;
    setPaying(true);
    setCheckError(null);
    setCheckSuccess(null);
    try {
      const updated = await redeemDigitalTicket(profile, activeCheckTicket);
      setActiveCheckTicket(updated);
      const paidEtb = (updated.payoutCards ?? 0) / safeRate;
      playSoundCue('winner', { dedupeKey: `pc-pay-${updated.id}` });
      setCheckSuccess(
        `PAID ${formatEtb(paidEtb)} ETB cash for ${updated.ticketCode} (${updated.username}). Marked Paid — cannot be paid twice.`
      );
      window.setTimeout(() => verifyInputRef.current?.focus(), 100);
    } catch (err) {
      setCheckError(err instanceof Error ? err.message : 'Unable to mark ticket paid.');
    } finally {
      setPaying(false);
    }
  };

  return (
    <section className="rounded-2xl border border-emerald-500/30 bg-[#0A1311] overflow-hidden shadow-2xl">
      {/* Top Cashier Header + Blank 1–80 Slip PDF Printer */}
      <div className="px-5 py-4 border-b border-white/10 bg-[#0D1A16] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-400/35 flex items-center justify-center shrink-0">
            <Keyboard className="w-5 h-5 text-emerald-300" />
          </div>
          <div>
            <h2 className="text-lg font-display font-bold text-white">
              PC Hall Cashier Desk (1–80 Paper Cards)
            </h2>
            <p className="text-xs text-slate-400">
              Take cash → Book player numbers on PC → Check winning cards &amp; pay cash safely
            </p>
          </div>
        </div>

        {/* Print Blank 1–80 Paper Slips */}
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={pdfPages}
            onChange={(e) => setPdfPages(Number(e.target.value))}
            aria-label="Number of A4 slip pages to print"
            className="rounded-lg bg-[#07100D] border border-white/15 px-2.5 py-2 text-xs text-white font-mono"
          >
            <option value={1}>1 Page (4 Slips)</option>
            <option value={5}>5 Pages (20 Slips)</option>
            <option value={10}>10 Pages (40 Slips)</option>
            <option value={20}>20 Pages (80 Slips)</option>
          </select>
          <button
            type="button"
            disabled={generatingPdf}
            onClick={() => void handleDownloadBlankSlips()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#D4AF37]/45 bg-[#D4AF37]/15 hover:bg-[#D4AF37]/25 text-[#FDE68A] text-xs font-bold cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <FileDown className="w-4 h-4" />
            <span>{generatingPdf ? 'Preparing PDF...' : 'Print 1–80 Slips PDF'}</span>
          </button>
        </div>
      </div>

      {/* Today's Cash Drawer Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 p-4 border-b border-white/10 bg-[#080F0D]">
        <div className="rounded-xl border border-white/10 bg-[#0D1714] px-3.5 py-2.5">
          <p className="text-[11px] text-slate-400">Cash In (Today)</p>
          <p className="text-lg font-mono font-extrabold text-white tabular-nums">
            {formatEtb(todayCashSummary.cashInEtb)} ETB
          </p>
          <p className="text-[10px] font-mono text-slate-400">
            {todayCashSummary.ticketsToday} cards booked
          </p>
        </div>
        <div className="rounded-xl border border-white/10 bg-[#0D1714] px-3.5 py-2.5">
          <p className="text-[11px] text-slate-400">Paid Out (Today)</p>
          <p className="text-lg font-mono font-extrabold text-[#FDE68A] tabular-nums">
            {formatEtb(todayCashSummary.cashPaidEtb)} ETB
          </p>
          <p className="text-[10px] font-mono text-slate-400">Cash redeemed</p>
        </div>
        <div className="rounded-xl border border-amber-400/30 bg-[#1B170A] px-3.5 py-2.5">
          <p className="text-[11px] text-amber-200">Unpaid Winners</p>
          <p className="text-lg font-mono font-extrabold text-[#FDE68A] tabular-nums">
            {formatEtb(todayCashSummary.unpaidWinnersEtb)} ETB
          </p>
          <p className="text-[10px] font-mono text-amber-200/80">
            {todayCashSummary.unpaidWinnersCount} waiting at desk
          </p>
        </div>
        <div className="rounded-xl border border-emerald-500/30 bg-[#0A1E16] px-3.5 py-2.5">
          <p className="text-[11px] text-emerald-300">Cash In Drawer (Net)</p>
          <p
            className={`text-lg font-mono font-extrabold tabular-nums ${
              todayCashSummary.netDrawerEtb >= 0 ? 'text-emerald-300' : 'text-rose-400'
            }`}
          >
            {todayCashSummary.netDrawerEtb >= 0 ? '+' : ''}
            {formatEtb(todayCashSummary.netDrawerEtb)} ETB
          </p>
          <p className="text-[10px] font-mono text-emerald-200/80">
            Wallet: {formatEtb(branchWalletEtb)} ETB
          </p>
        </div>
      </div>

      {/* Main Split PC Counter Desk */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-0 divide-y xl:divide-y-0 xl:divide-x divide-white/10">
        {/* LEFT COLUMN: Fast Walk-In Booking (7 cols on XL) */}
        <div className="xl:col-span-7 p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Banknote className="w-4 h-4 text-emerald-400" />
              <h3 className="text-sm font-display font-bold text-white">
                1. Book Walk-In Cash Card
              </h3>
            </div>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
              {openPickableDraw
                ? `Open: ${openPickableDraw.drawCode}`
                : activeDrawingRound
                  ? `Drawing: ${activeDrawingRound.drawnNumbers.length}/20 (Next auto-opens)`
                  : 'Ready — Auto-opens 60s round'}
            </span>
          </div>

          {/* Slip Label + Fast Keyboard Numbers Row */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
            <div className="sm:col-span-4 space-y-1">
              <label htmlFor="pc-slip-label" className="text-[11px] text-slate-400 block">
                Player / Slip #
              </label>
              <input
                id="pc-slip-label"
                type="text"
                value={slipLabel}
                onChange={(e) => setSlipLabel(e.target.value)}
                placeholder={`Walk-In #${nextWalkInNum}`}
                className="w-full rounded-lg bg-[#060B09] border border-white/15 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
              />
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                applyTypedNumbers();
              }}
              className="sm:col-span-8 space-y-1"
            >
              <label htmlFor="pc-fast-numbers" className="text-[11px] text-slate-400 block">
                Type numbers from card (e.g. <span className="font-mono text-emerald-300">5 14 23 41 68</span>) + Enter
              </label>
              <div className="flex gap-2">
                <input
                  id="pc-fast-numbers"
                  ref={quickEntryInputRef}
                  type="text"
                  value={typedNumbers}
                  onChange={(e) => setTypedNumbers(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                      e.preventDefault();
                      void handleBookCashTicket();
                    }
                  }}
                  placeholder="Type 1–80 numbers separated by space..."
                  className="flex-1 rounded-lg bg-[#060B09] border border-white/15 px-3 py-2 text-xs font-mono text-white placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
                />
                <button
                  type="submit"
                  className="px-3 py-2 rounded-lg border border-emerald-500/40 bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-200 text-xs font-bold cursor-pointer whitespace-nowrap"
                >
                  Apply
                </button>
              </div>
            </form>
          </div>

          {/* Compact 10x8 PC 1–80 Selection Grid */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-mono text-slate-300">
                Selected ({selectedNumbers.length}/10):{' '}
                <strong className="text-[#FDE68A]">
                  {selectedNumbers.length > 0
                    ? selectedNumbers.map((n) => String(n).padStart(2, '0')).join(' · ')
                    : 'Click or type numbers'}
                </strong>
              </span>
              <div className="flex items-center gap-1.5">
                {[3, 5, 7, 10].map((cnt) => (
                  <button
                    key={cnt}
                    type="button"
                    onClick={() => setSelectedNumbers(drawRandomUniqueNumbers(cnt).sort((a, b) => a - b))}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded border border-white/15 bg-white/5 hover:bg-white/10 text-[11px] font-mono text-slate-200 cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3 text-[#D4AF37]" />
                    <span>+{cnt}</span>
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    setSelectedNumbers([]);
                    setTypedNumbers('');
                    setBookError(null);
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded border border-white/15 bg-white/5 hover:bg-rose-500/20 text-[11px] text-slate-300 hover:text-rose-200 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Clear</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-10 gap-1 sm:gap-1.5 p-2 rounded-xl bg-[#050A08] border border-white/10">
              {numbers1to80.map((num) => {
                const picked = selectedSet.has(num);
                return (
                  <button
                    key={num}
                    type="button"
                    onClick={() => toggleNumber(num)}
                    className={`h-8 sm:h-9 rounded-md font-mono text-xs font-bold tabular-nums transition-all cursor-pointer border ${
                      picked
                        ? 'bg-[#00A859] border-[#A7F3D0] text-white shadow-[0_0_10px_rgba(0,168,89,0.5)] scale-[1.03]'
                        : 'bg-[#0E1916] border-white/10 text-slate-200 hover:bg-[#162823] hover:border-emerald-400/40'
                    }`}
                  >
                    {num}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Stake ETB Input + Quick Presets + Live Max Win + Book Button */}
          <div className="rounded-xl border border-white/10 bg-[#060C0A] p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-slate-400 mr-1">Cash Stake:</span>
                {STAKE_PRESETS_ETB.map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => {
                      setStakeEtb(amt);
                      setStakeText(String(amt));
                    }}
                    className={`px-2.5 py-1 rounded-md font-mono text-xs font-bold cursor-pointer border ${
                      stakeEtb === amt
                        ? 'bg-[#D4AF37] border-amber-200 text-slate-950'
                        : 'bg-white/5 border-white/10 text-slate-200 hover:bg-white/10'
                    }`}
                  >
                    {amt}
                  </button>
                ))}
                <div className="flex items-center rounded-md bg-[#0B1411] border border-emerald-500/40 px-2 py-1">
                  <input
                    type="number"
                    min={1}
                    max={5000}
                    value={stakeText}
                    onChange={(e) => {
                      setStakeText(e.target.value);
                      const v = Math.floor(Number(e.target.value));
                      if (Number.isFinite(v) && v >= 1) setStakeEtb(Math.min(5000, v));
                    }}
                    aria-label="Cash stake in ETB"
                    className="w-16 bg-transparent font-mono text-xs font-bold text-white focus:outline-none tabular-nums"
                  />
                  <span className="text-[10px] font-mono text-emerald-300 ml-1">ETB</span>
                </div>
              </div>

              {selectedNumbers.length > 0 && (
                <div className="text-xs font-mono text-right">
                  <span className="text-slate-400">Max Win: </span>
                  <strong className="text-[#34D399]">{formatEtb(maxWinEtb)} ETB</strong>
                </div>
              )}
            </div>

            {selectedNumbers.length === 0 ? (
              <SpotPayoutQuickGuide
                stakeEtb={stakeEtb}
                ratePerEtb={safeRate}
                onSelectSpotCount={(spot) => {
                  const picks = drawRandomUniqueNumbers(spot).sort((a, b) => a - b);
                  setSelectedNumbers(picks);
                  setTypedNumbers(picks.map((n) => String(n).padStart(2, '0')).join(' '));
                  setBookError(null);
                }}
              />
            ) : (
              <CardPayoutTable
                selectedNumbers={selectedNumbers}
                stakeCards={stakeCards}
                ratePerEtb={safeRate}
              />
            )}

            {bookError && (
              <div className="p-2.5 rounded-lg border border-rose-500/35 bg-rose-500/10 text-xs text-rose-200 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{bookError}</span>
              </div>
            )}

            {!hasWalletFunds && (
              <div className="p-2.5 rounded-lg border border-amber-500/35 bg-amber-500/10 text-xs text-amber-200 flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>
                    Branch balance ({formatEtb(branchWalletEtb)} ETB) is below {formatEtb(stakeEtb)} ETB stake.
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => openAccountModal('deposit')}
                  className="px-2.5 py-1 rounded-md bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-100 font-bold text-[11px] cursor-pointer"
                >
                  Load Balance
                </button>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-[11px] font-mono text-slate-400">
                Charge: <strong className="text-white">{formatEtb(stakeEtb)} ETB</strong> ({stakeCards.toLocaleString()} Cards)
              </div>
              <button
                type="button"
                disabled={booking || !hasWalletFunds}
                onClick={() => void handleBookCashTicket()}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#00A859] hover:brightness-110 disabled:opacity-50 text-white text-xs font-extrabold cursor-pointer shadow-lg"
              >
                <Wallet className="w-4 h-4" />
                <span>{booking ? 'Booking...' : `BOOK CASH TICKET (${formatEtb(stakeEtb)} ETB)`}</span>
              </button>
            </div>
          </div>

          {/* Instant Confirmation Receipt Banner */}
          {lastBookedTicket && (
            <div className="rounded-xl border border-emerald-400/40 bg-[#0B221A] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-0.5 min-w-0">
                <div className="flex items-center gap-2 text-xs font-bold text-emerald-300">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>Booked! Give code to player or print receipt</span>
                </div>
                <p className="font-mono text-sm font-extrabold text-white">
                  {lastBookedTicket.ticketCode}{' '}
                  <span className="font-normal text-slate-300">· {lastBookedTicket.username}</span>
                </p>
                <p className="font-mono text-[11px] text-[#FDE68A]">
                  Numbers: {lastBookedTicket.selectedNumbers.map((n) => String(n).padStart(2, '0')).join(' ')} ·{' '}
                  {formatEtb((lastBookedTicket.stakeCards ?? 0) / safeRate)} ETB
                </p>
                <CardPayoutTable
                  selectedNumbers={lastBookedTicket.selectedNumbers}
                  stakeCards={lastBookedTicket.stakeCards ?? stakeCards}
                  ratePerEtb={safeRate}
                  compact
                />
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={async () => {
                    const ok = await copyTextReliable(lastBookedTicket.ticketCode);
                    if (ok) {
                      setCopiedCode(true);
                      window.setTimeout(() => setCopiedCode(false), 1600);
                    }
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-white/15 hover:bg-white/10 text-xs text-white cursor-pointer"
                >
                  {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedCode ? 'Copied' : 'Code'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedTicketForPrint(lastBookedTicket);
                    setActiveSection('print');
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#D4AF37] hover:bg-[#E5C158] text-slate-950 text-xs font-extrabold cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print Slip</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* RIGHT COLUMN: Instant Winning Ticket Checker & Cash Payout (5 cols on XL) */}
        <div className="xl:col-span-5 p-4 sm:p-5 space-y-4 bg-[#08100E]">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ScanLine className="w-4 h-4 text-[#D4AF37]" />
              <h3 className="text-sm font-display font-bold text-white">
                2. Check Winning Card &amp; Pay Cash
              </h3>
            </div>
            <span className="text-[11px] font-mono text-amber-300">
              {unpaidWinners.length} unpaid
            </span>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleVerifyLookup();
            }}
            className="flex gap-2"
          >
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={verifyInputRef}
                type="text"
                value={verifyQuery}
                onChange={(e) => setVerifyQuery(e.target.value)}
                placeholder="Ticket ID, QR, Name, or Numbers (5 14 23)..."
                className="w-full rounded-lg bg-[#050908] border border-white/15 pl-9 pr-3 py-2 text-xs text-white font-mono placeholder:text-slate-500 focus:border-[#D4AF37] focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={checking || !verifyQuery.trim()}
              className="px-4 py-2 rounded-lg bg-[#D4AF37] hover:bg-[#E5C158] disabled:opacity-50 text-slate-950 text-xs font-extrabold cursor-pointer whitespace-nowrap"
            >
              {checking ? '...' : 'Check'}
            </button>
          </form>

          {/* Fast Live Search Matches */}
          {quickSearchMatches.length > 0 && !activeCheckTicket && (
            <div className="rounded-lg border border-white/10 bg-[#050A08] divide-y divide-white/5 max-h-44 overflow-y-auto">
              {quickSearchMatches.map((t) => {
                const winEtb = (t.payoutCards ?? 0) / safeRate;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setActiveCheckTicket(t);
                      setCheckError(null);
                      setCheckSuccess(null);
                    }}
                    className="w-full px-3 py-2 text-left hover:bg-white/[0.05] flex items-center justify-between gap-2 text-xs cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="font-mono font-bold text-white truncate">{t.ticketCode}</p>
                      <p className="text-[11px] text-slate-400 truncate">
                        {t.username} · {t.drawCode} ·{' '}
                        <span className="font-mono text-[#FDE68A]">
                          {t.selectedNumbers.map((n) => String(n).padStart(2, '0')).join(' ')}
                        </span>
                      </p>
                    </div>
                    <span
                      className={`font-mono text-[11px] font-bold shrink-0 ${
                        t.redeemed
                          ? 'text-slate-400'
                          : winEtb > 0
                            ? 'text-[#34D399]'
                            : 'text-slate-400'
                      }`}
                    >
                      {t.redeemed ? 'PAID' : winEtb > 0 ? `WIN ${formatEtb(winEtb)}` : t.status}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {checkError && (
            <div className="p-2.5 rounded-lg border border-rose-500/35 bg-rose-500/10 text-xs text-rose-200 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{checkError}</span>
            </div>
          )}

          {checkSuccess && (
            <div className="p-2.5 rounded-lg border border-emerald-500/35 bg-emerald-500/15 text-xs text-emerald-200 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{checkSuccess}</span>
            </div>
          )}

          {/* Active Ticket Verification Result */}
          {activeCheckTicket && activeCheckEval ? (
            <div className="rounded-xl border border-white/15 bg-[#060E0C] p-3.5 space-y-3">
              {/* Giant Clear Status Banner */}
              <div
                className={`rounded-lg px-3.5 py-2.5 flex items-center justify-between gap-2 ${
                  activeCheckTicket.redeemed
                    ? 'bg-slate-700/50 border border-slate-500/40 text-slate-100'
                    : activeCheckEval.isWinner
                      ? 'bg-emerald-600/25 border border-emerald-400/50 text-emerald-200'
                      : !activeCheckEval.isFinalized
                        ? 'bg-amber-500/15 border border-amber-400/40 text-amber-200'
                        : 'bg-rose-500/15 border border-rose-500/30 text-rose-200'
                }`}
              >
                <div className="min-w-0">
                  <p className="text-xs font-extrabold tracking-wide uppercase flex items-center gap-1.5">
                    {activeCheckTicket.redeemed ? (
                      <>
                        <ShieldCheck className="w-4 h-4 text-slate-200" />
                        <span>ALREADY PAID — DO NOT PAY AGAIN</span>
                      </>
                    ) : activeCheckEval.isWinner ? (
                      <>
                        <Trophy className="w-4 h-4 text-[#FDE68A]" />
                        <span>WINNER — PAY {formatEtb(activeCheckEval.payoutEtbVal)} ETB</span>
                      </>
                    ) : !activeCheckEval.isFinalized ? (
                      <>
                        <Clock className="w-4 h-4" />
                        <span>WAIT — DRAW {activeCheckEval.drawnNumbers.length} / 20</span>
                      </>
                    ) : (
                      <span>NO WIN — 0 ETB</span>
                    )}
                  </p>
                  {activeCheckTicket.redeemed && (
                    <p className="text-[10px] font-mono text-slate-300 mt-0.5">
                      Paid by {activeCheckTicket.redeemedByName || 'Cashier'} ·{' '}
                      {formatTimestamp(activeCheckTicket.redeemedAt)}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setActiveCheckTicket(null);
                    setCheckError(null);
                    setCheckSuccess(null);
                  }}
                  aria-label="Close ticket verification"
                  className="p-1 rounded hover:bg-white/10 text-slate-300 cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Ticket Meta */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <p className="font-mono font-bold text-white">{activeCheckTicket.ticketCode}</p>
                  <p className="text-[11px] text-slate-400">
                    {activeCheckTicket.username} · {activeCheckTicket.drawCode}
                  </p>
                </div>
                <div className="text-right font-mono text-[11px]">
                  <p className="text-slate-300">
                    Stake: <strong className="text-white">{formatEtb(activeCheckEval.stakeEtbVal)} ETB</strong>
                  </p>
                  <p className="text-emerald-300 font-bold">
                    Hits: {activeCheckEval.matchCount} / {activeCheckTicket.spotCount} ({activeCheckEval.multiplier}x)
                  </p>
                </div>
              </div>

              {/* Player Picked Numbers (Matches highlighted Gold!) */}
              <div className="space-y-1">
                <p className="text-[10px] text-slate-400 uppercase font-semibold">
                  Player Card Numbers (Gold = Match)
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {activeCheckTicket.selectedNumbers.map((n) => {
                    const hit = activeCheckEval.matchedSet.has(n);
                    return (
                      <span
                        key={n}
                        className={`w-7 h-7 rounded-md font-mono text-xs font-bold flex items-center justify-center border tabular-nums ${
                          hit
                            ? 'bg-[#D4AF37] border-amber-200 text-slate-950 shadow-sm'
                            : 'bg-white/5 border-white/15 text-slate-300'
                        }`}
                      >
                        {String(n).padStart(2, '0')}
                      </span>
                    );
                  })}
                </div>
              </div>

              <CardPayoutTable
                selectedNumbers={activeCheckTicket.selectedNumbers}
                stakeCards={activeCheckTicket.stakeCards ?? 2}
                ratePerEtb={safeRate}
                matchedCount={activeCheckEval.matchCount}
                isDrawComplete={activeCheckEval.isFinalized}
                compact
              />

              {/* Official 20 Drawn Winning Balls for visual double-check */}
              {activeCheckEval.drawnNumbers.length > 0 && (
                <div className="space-y-1 pt-1 border-t border-white/10">
                  <p className="text-[10px] text-slate-400 uppercase font-semibold">
                    Official Drawn Balls ({activeCheckEval.drawnNumbers.length}/20)
                  </p>
                  <div className="flex flex-wrap gap-1">
                    {activeCheckEval.drawnNumbers.map((n) => {
                      const isPick = activeCheckTicket.selectedNumbers.includes(n);
                      return (
                        <span
                          key={n}
                          className={`w-6 h-6 rounded-full font-mono text-[10px] font-bold flex items-center justify-center border tabular-nums ${
                            isPick
                              ? 'bg-[#00A859] border-emerald-200 text-white'
                              : 'bg-white/5 border-white/10 text-slate-400'
                          }`}
                        >
                          {n}
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Actions: Pay Cash & Mark Paid / Print / Reset */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedTicketForPrint(activeCheckTicket);
                      setActiveSection('print');
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-white/15 hover:bg-white/5 text-xs text-slate-200 cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Print</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveCheckTicket(null);
                      setVerifyQuery('');
                      setCheckError(null);
                      setCheckSuccess(null);
                      verifyInputRef.current?.focus();
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-white/15 hover:bg-white/5 text-xs text-slate-300 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Next</span>
                  </button>
                </div>

                {activeCheckTicket.status === 'evaluated' &&
                  (activeCheckTicket.payoutCards ?? 0) > 0 &&
                  !activeCheckTicket.redeemed && (
                    <button
                      type="button"
                      disabled={paying}
                      onClick={() => void handlePayCash()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#D4AF37] hover:bg-[#E5C158] disabled:opacity-50 text-slate-950 text-xs font-extrabold cursor-pointer shadow-md"
                    >
                      <Banknote className="w-4 h-4" />
                      <span>
                        {paying
                          ? 'Saving...'
                          : `PAY ${formatEtb(activeCheckEval.payoutEtbVal)} ETB & MARK PAID`}
                      </span>
                    </button>
                  )}
              </div>
            </div>
          ) : (
            /* Unpaid Winners Quick Queue so cashier spots winners in 1 second */
            <div className="space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                <Trophy className="w-3.5 h-3.5" />
                <span>Unpaid Winners Queue ({unpaidWinners.length})</span>
              </p>
              {unpaidWinners.length === 0 ? (
                <div className="rounded-xl border border-dashed border-white/10 bg-[#050A08] p-5 text-center text-xs text-slate-400">
                  No unpaid winning cards right now. Search a ticket ID or slip name above anytime.
                </div>
              ) : (
                <div className="rounded-xl border border-amber-400/25 bg-[#0C100B] divide-y divide-white/5 max-h-[290px] overflow-y-auto">
                  {unpaidWinners.map((wt) => {
                    const winEtb = (wt.payoutCards ?? 0) / safeRate;
                    return (
                      <div
                        key={wt.id}
                        className="px-3 py-2.5 flex items-center justify-between gap-2 text-xs hover:bg-white/[0.03]"
                      >
                        <div className="min-w-0">
                          <p className="font-mono font-bold text-white truncate">
                            {wt.ticketCode}{' '}
                            <span className="font-normal text-slate-300">· {wt.username}</span>
                          </p>
                          <p className="text-[10px] font-mono text-slate-400 truncate">
                            {wt.drawCode} · {wt.matchCount}/{wt.spotCount} hits ({wt.payoutMultiplier}x)
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setActiveCheckTicket(wt);
                            setCheckError(null);
                            setCheckSuccess(null);
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-[#D4AF37] hover:bg-[#E5C158] text-slate-950 font-mono text-[11px] font-extrabold shrink-0 cursor-pointer"
                        >
                          Pay {formatEtb(winEtb)} ETB
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
