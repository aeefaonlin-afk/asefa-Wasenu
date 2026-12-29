import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ShieldCheck,
  Shield,
  LayoutDashboard,
  Menu,
  X,
  HelpCircle,
  Minus,
  Plus,
  Tv,
  Printer,
  LogOut,
  QrCode,
  RefreshCw,
  Store,
  Crown,
  Award,
  AlertTriangle,
  ArrowLeft,
  Ticket,
  Radio,
  UserCheck,
  Play,
  Wallet,
  Copy,
  Check,
  History,
  BarChart3,
  ArrowDownToLine,
  ArrowUpFromLine,
  Bell,
  Users,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useNexaPlay } from '../context/NexaPlayContext';
import { buildTicketVerifyLink, copyTextReliable, normalizePublicShareUrl } from '../lib/publicLinks';
import {
  KENO_PAYOUT_TABLE,
  calculateKenoPayout,
  formatTimestamp,
  generateUniqueId,
  getSpotPayoutTiers,
} from '../lib/sound';
import {
  computeUnifiedRoundCountdown,
  getAlignedCycleTargetMs,
  getRoundTargetMs,
  getSyncedNowMs,
  subscribeServerClock,
  useSyncedNowMs,
} from '../lib/serverClock';
import { TicketColorThemeId, getTicketTheme } from '../lib/ticketThemes';
import { publishTvCounterSync } from '../lib/tvLiveSync';
import {
  claimCompletedRoundOwnTickets,
  createOrGetOpenDraw,
  drawRandomUniqueNumbers,
  getDrawById,
  issueDigitalTicket,
  lookupTicketByQrOrCode,
  markNotificationRead,
  redeemDigitalTicket,
  topUpClientCardWallet,
  voidDigitalTicket,
} from '../services/nexaplayService';
import { DigitalTicket, DrawRecord, PublicBetFeedItem } from '../types/nexaplay';
import { CompactPassCard } from './PrintableTicket';
import { TicketHoloSealSvg, TicketSecurityBannerSvg, TicketWatermarkPatternSvg } from './TicketArtwork';
import { NexaPlayLogo } from './NexaPlayLogo';
import { CardPayoutTable, SpotPayoutQuickGuide } from './CardPayoutTable';

function toMillis(ts: unknown): number | null {
  if (!ts) return null;
  if (ts instanceof Date) return Number.isNaN(ts.getTime()) ? null : ts.getTime();
  if (typeof ts === 'number') return Number.isFinite(ts) ? ts : null;
  if (typeof ts === 'string') {
    const ms = Date.parse(ts);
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

function formatEtbDisplay(val: number): string {
  const rounded = Math.round(val * 100) / 100;
  if (Number.isInteger(rounded)) {
    return rounded.toLocaleString('en-US').replace(/,/g, ' ');
  }
  return rounded.toFixed(2);
}

function maskPlayerHandleLocal(userCode?: string, uid?: string): string {
  const digits = (userCode || uid || 'NXP').replace(/[^0-9A-Za-z]/g, '');
  const first = digits.slice(0, 1) || 'N';
  const last = digits.slice(-1) || 'P';
  return `${first}***${last}`;
}

function LivePlayCountdown({
  targetDraw,
  hasBets,
  align = 'center',
  overrideTargetMs = null,
}: {
  targetDraw: DrawRecord | null;
  hasBets: boolean;
  align?: 'center' | 'end';
  overrideTargetMs?: number | null;
}) {
  const nowMs = useSyncedNowMs();

  const rawDiffSec =
    hasBets && overrideTargetMs && overrideTargetMs > 0
      ? Math.max(0, Math.min(60, Math.ceil((overrideTargetMs - nowMs) / 1000)))
      : computeUnifiedRoundCountdown({
          nowMs,
          draw: targetDraw,
          hasCommittedBets: hasBets,
          defaultCycleSec: 60,
        });
  const diffSec = rawDiffSec;

  const pct = Math.max(0, Math.min(100, (diffSec / 60) * 100));
  const isUrgent = hasBets && diffSec > 0 && diffSec <= 10;
  const isWarning = hasBets && diffSec > 10 && diffSec <= 20;

  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  const countdownText = `${String(mins).padStart(2, '0')} : ${String(secs).padStart(2, '0')}`;

  return (
    <div
      className={`flex flex-col justify-center gap-1 ${
        align === 'end' ? 'items-end min-w-[116px] sm:min-w-[140px]' : 'items-center w-full max-w-[240px]'
      }`}
    >
      <div className="flex items-baseline gap-2">
        <span
          className={`font-mono ${
            align === 'end' ? 'text-xl sm:text-2xl' : 'text-2xl sm:text-3xl'
          } font-extrabold tracking-[0.12em] tabular-nums leading-none transition-colors ${
            isUrgent
              ? 'text-rose-400'
              : isWarning
                ? 'text-amber-300'
                : 'text-white'
          }`}
        >
          {countdownText}
        </span>
      </div>
      <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-700 ease-linear ${
            isUrgent
              ? 'bg-rose-400'
              : isWarning
                ? 'bg-amber-300'
                : hasBets
                  ? 'bg-[#10B981]'
                  : 'bg-amber-300/60'
          }`}
          style={{ width: `${hasBets ? pct : 100}%` }}
        />
      </div>
      <span
        className={`text-[10px] sm:text-[11px] font-semibold tracking-wide whitespace-nowrap ${
          isUrgent
            ? 'text-rose-300'
            : hasBets
              ? 'text-[#34D399]'
              : 'text-amber-300/90'
        }`}
      >
        {hasBets ? `Live · ${diffSec}s / 60s` : 'Waiting · Pick 1–80'}
      </span>
    </div>
  );
}

export function PlayerBetView() {
  const {
    profile,
    role,
    draws,
    tickets,
    users,
    clients,
    publicBetFeed,
    activeClient,
    targetClientId,
    linkEntryType,
    settings,
    autoPlayDrawId,
    setActiveSection,
    goBack,
    canGoBack,
    setSelectedTicketForPrint,
    playerPreviewMode,
    setPlayerPreviewMode,
    setNewTicketModalOpen,
    signOutUser,
    verifyTicketParam,
    setVerifyTicketParam,
    triggerRefresh,
    openAccountModal,
    notifications,
  } = useNexaPlay();

  const [menuOpen, setMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [readBroadcastIds, setReadBroadcastIds] = useState<string[]>([]);
  const [refreshingData, setRefreshingData] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [helpTab, setHelpTab] = useState<'rules' | 'fairness'>('rules');
  const [selectedNumbers, setSelectedNumbers] = useState<number[]>([]);
  const [stakeEtb, setStakeEtb] = useState<number>(10);
  const [stakeInputText, setStakeInputText] = useState<string>('10');
  const [holderMode, setHolderMode] = useState<'wallet' | 'self' | 'customer'>('wallet');
  const [selectedPlayerUid, setSelectedPlayerUid] = useState<string>('');
  const [customerName, setCustomerName] = useState<string>('');
  const [subPage, setSubPage] = useState<'game' | 'history' | 'results' | 'stats' | 'leaders'>('game');
  const [feedTab, setFeedTab] = useState<'all' | 'my_tickets' | 'my_bets'>('all');
  const [feedRenderCap, setFeedRenderCap] = useState<number>(30);
  const [submitting, setSubmitting] = useState(false);
  const [betAcceptedFlash, setBetAcceptedFlash] = useState(false);
  const [quickFixing, setQuickFixing] = useState<'draw' | 'wallet' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [modalTicket, setModalTicket] = useState<DigitalTicket | null>(null);
  const [pendingAutoPrintTicket, setPendingAutoPrintTicket] = useState<DigitalTicket | null>(null);
  const [copiedPassLink, setCopiedPassLink] = useState(false);
  const [claimingTicketId, setClaimingTicketId] = useState<string | null>(null);
  const [claimFeedback, setClaimFeedback] = useState<{ ticketId: string; msg: string; isError?: boolean } | null>(null);

  // QR ?verify= modal state
  const [verifiedTicket, setVerifiedTicket] = useState<DigitalTicket | null>(null);
  const [verifyLoading, setVerifyLoading] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [redeemingQr, setRedeemingQr] = useState(false);
  const [selectedPlayDrawId, setSelectedPlayDrawId] = useState<string>('');
  const [heldCompletedDrawId, setHeldCompletedDrawId] = useState<string | null>(null);
  const [countdownZeroReached, setCountdownZeroReached] = useState(false);
  const [recentCreatedDraw, setRecentCreatedDraw] = useState<DrawRecord | null>(null);
  const [recentSubmittedTickets, setRecentSubmittedTickets] = useState<DigitalTicket[]>([]);
  const [pendingOptimisticBets, setPendingOptimisticBets] = useState<
    { id: string; fundingSource: 'user' | 'client'; cards: number }[]
  >([]);
  const [optimisticTargetsByDrawId, setOptimisticTargetsByDrawId] = useState<Record<string, number>>({});
  const betQueueRef = useRef<Promise<void>>(Promise.resolve());
  const lastQuickTapRef = useRef<{ sig: string; at: number } | null>(null);
  const betFlashTimerRef = useRef<number | null>(null);
  const holderTouchedRef = useRef(false);
  const justBookedTvAtRef = useRef(0);

  useEffect(() => {
    return () => {
      if (betFlashTimerRef.current !== null) {
        window.clearTimeout(betFlashTimerRef.current);
      }
    };
  }, []);

  const isOperator = role === 'admin' || role === 'owner';
  const isPlayerLinkLocked =
    role === 'user' ||
    linkEntryType === 'play' ||
    linkEntryType === 'tv' ||
    linkEntryType === 'broadcast' ||
    playerPreviewMode;
  const isOwnerDirect = role === 'owner' && linkEntryType === 'direct' && !playerPreviewMode;
  const isOperatorSession = isOperator && !isPlayerLinkLocked;
  const isPlayerWalletMode = isPlayerLinkLocked;

  useEffect(() => {
    if (!isOperatorSession || holderTouchedRef.current) return;
    if (role === 'admin' || ((profile?.rewardBalance ?? 0) <= 0 && (activeClient?.cardBalance ?? 0) > 0)) {
      setHolderMode('customer');
    }
  }, [isOperatorSession, role, profile?.rewardBalance, activeClient?.cardBalance]);

  useEffect(() => {
    if (!isOperatorSession && subPage !== 'game' && subPage !== 'history') {
      setSubPage('game');
    }
  }, [isOperatorSession, subPage]);
  const unreadNotifCount = useMemo(
    () =>
      notifications.filter(
        (n) => !n.isRead && !(n.scope === 'broadcast' && readBroadcastIds.includes(n.id))
      ).length,
    [notifications, readBroadcastIds]
  );

  const handleMarkNotifRead = (item: { id: string; userId: string; scope: string; isRead: boolean }) => {
    if (item.isRead) return;
    if (item.scope === 'broadcast' && item.userId !== profile?.uid && role === 'user') {
      setReadBroadcastIds((prev) => (prev.includes(item.id) ? prev : [...prev, item.id]));
      return;
    }
    void markNotificationRead(item.id).catch(() => undefined);
  };

  const activePaymentAlert = useMemo(() => {
    if (!profile?.uid) return null;
    return (
      notifications.find(
        (n) =>
          !n.isRead &&
          n.userId === profile.uid &&
          (n.title.includes('Deposit Approved') ||
            n.title.includes('Deposit Rejected') ||
            n.title.includes('Withdraw') ||
            n.title.startsWith('Admin Reply'))
      ) || null
    );
  }, [notifications, profile?.uid]);

  // Strictly driven by System Owner's global settings
  const activeTheme = useMemo(
    () => getTicketTheme((settings.cardThemeId as TicketColorThemeId) || 'emerald'),
    [settings.cardThemeId]
  );
  const ownerAccentHex = settings.accentColor || activeTheme.accentHex;
  const ownerGoldHex = settings.goldColor || '#D4AF37';

  // Resolve QR ?verify=TCK-... deep link if present
  useEffect(() => {
    if (!verifyTicketParam) return;
    let active = true;
    setVerifyLoading(true);
    setVerifyError(null);
    void lookupTicketByQrOrCode(verifyTicketParam)
      .then((found) => {
        if (!active) return;
        if (found) {
          setVerifiedTicket(found);
        } else {
          setVerifiedTicket(null);
          setVerifyError('Not found.');
        }
      })
      .catch((err) => {
        if (!active) return;
        setVerifyError(err instanceof Error ? err.message : 'Error');
      })
      .finally(() => {
        if (active) setVerifyLoading(false);
      });
    return () => {
      active = false;
    };
  }, [verifyTicketParam]);

  const closeVerifyModal = () => {
    setVerifyTicketParam(null);
    setVerifiedTicket(null);
    setVerifyError(null);
    if (typeof window !== 'undefined' && window.location.search.includes('verify=')) {
      const url = new URL(window.location.href);
      url.searchParams.delete('verify');
      window.history.replaceState({}, '', url.toString());
    }
  };

  const handleManualRefresh = () => {
    setRefreshingData(true);
    triggerRefresh();
    window.setTimeout(() => setRefreshingData(false), 700);
  };

  const scopedBranchDraws = useMemo(() => {
    const mergedDraws =
      recentCreatedDraw && !draws.some((d) => d.id === recentCreatedDraw.id)
        ? [recentCreatedDraw, ...draws]
        : draws;
    const scopedTenantId = targetClientId || activeClient?.id || profile?.clientId || null;
    if (scopedTenantId) {
      const tenantMatch = mergedDraws.filter((d) => d.clientId === scopedTenantId);
      if (tenantMatch.length > 0) return tenantMatch;
    }
    return mergedDraws;
  }, [draws, recentCreatedDraw, activeClient?.id, targetClientId, profile?.clientId]);

  const mergedTickets = useMemo(() => {
    const extras = recentSubmittedTickets.filter(
      (rt) => !tickets.some((t) => t.id === rt.id)
    );
    return extras.length > 0 ? [...extras, ...tickets] : tickets;
  }, [tickets, recentSubmittedTickets]);

  const drawHasActiveBets = (d: DrawRecord): boolean =>
    (d.totalTickets ?? 0) > 0 ||
    mergedTickets.some(
      (t) => (t.drawId === d.id || t.drawCode === d.drawCode) && t.status !== 'voided'
    ) ||
    publicBetFeed.some(
      (f) => (f.drawId === d.id || f.drawCode === d.drawCode) && f.status !== 'Voided'
    );

  const hasUserTicketInDraw = (d: DrawRecord | null | undefined): boolean => {
    if (!d) return false;
    const recentIds = new Set(recentSubmittedTickets.map((rt) => rt.id));
    return mergedTickets.some(
      (t) =>
        t.status !== 'voided' &&
        (!profile?.uid || t.userId === profile.uid || recentIds.has(t.id)) &&
        (t.drawId === d.id || t.drawCode === d.drawCode)
    );
  };

  const isDrawPastCountdown = (d: DrawRecord): boolean => {
    if (d.status === 'completed' || d.status === 'cancelled') return true;
    if (d.drawnNumbers.length > 0) return true;
    if ((d.totalTickets ?? 0) <= 0) return false;
    const optimisticMs = optimisticTargetsByDrawId[d.id] ?? null;
    if (optimisticMs && getSyncedNowMs() < optimisticMs) return false;
    const targetMs = d.scheduledAt ? getRoundTargetMs(d, true) : null;
    if (targetMs && getSyncedNowMs() >= targetMs) return true;
    return false;
  };

  const openDraws = useMemo(() => {
    const eligible = scopedBranchDraws.filter(
      (d) => (d.status === 'live' || d.status === 'scheduled') && d.drawnNumbers.length < 20
    );
    return [...eligible].sort((a, b) => {
      // 1. Always keep a round where THIS player already placed a bet locked first
      const aMine = hasUserTicketInDraw(a) ? 1 : 0;
      const bMine = hasUserTicketInDraw(b) ? 1 : 0;
      if (aMine !== bMine) return bMine - aMine;
      // 2. Otherwise always prefer a fresh, pickable 1–80 round over any mid-draw or expired round
      const aPickable = a.drawnNumbers.length === 0 && !isDrawPastCountdown(a) ? 1 : 0;
      const bPickable = b.drawnNumbers.length === 0 && !isDrawPastCountdown(b) ? 1 : 0;
      if (aPickable !== bPickable) return bPickable - aPickable;
      // 3. Among pickable rounds, prefer one with active bets (shared countdown) then live status
      const aBets = drawHasActiveBets(a) ? 1 : 0;
      const bBets = drawHasActiveBets(b) ? 1 : 0;
      if (aBets !== bBets) return bBets - aBets;
      const aMid = a.drawnNumbers.length > 0 ? 1 : 0;
      const bMid = b.drawnNumbers.length > 0 ? 1 : 0;
      if (aMid !== bMid) return bMid - aMid;
      if (a.status !== b.status) return a.status === 'live' ? -1 : 1;
      return 0;
    });
  }, [scopedBranchDraws, mergedTickets, recentSubmittedTickets, profile?.uid, publicBetFeed, optimisticTargetsByDrawId]);

  const targetDraw = useMemo(() => {
    if (selectedPlayDrawId) {
      const explicit = openDraws.find((d) => d.id === selectedPlayDrawId);
      if (explicit) return explicit;
    }
    return openDraws[0] || null;
  }, [openDraws, selectedPlayDrawId]);

  const pickableTargetDraw = useMemo(() => {
    if (targetDraw && targetDraw.drawnNumbers.length === 0 && !isDrawPastCountdown(targetDraw)) {
      return targetDraw;
    }
    return openDraws.find((d) => d.drawnNumbers.length === 0 && !isDrawPastCountdown(d)) || null;
  }, [targetDraw, openDraws, optimisticTargetsByDrawId]);

  // Track open draws observed in this session so we ONLY hold freshly-finished 20/20 rounds (never stale old draws)
  const latestBranchCompleted = useMemo(
    () =>
      scopedBranchDraws.find(
        (d) =>
          d.drawnNumbers.length >= 20 &&
          (d.status === 'completed' || d.status === 'live' || d.status === 'scheduled')
      ) || null,
    [scopedBranchDraws]
  );

  const observedOpenDrawIdsRef = useRef<Set<string>>(new Set());
  const dismissedCompletedIdsRef = useRef<Set<string>>(new Set());
  const displayDrawIdRef = useRef<string>('');
  const revealedCountRef = useRef<number>(0);
  const lastDrawnCountRef = useRef<number>(0);
  const lastHeldDrawObjRef = useRef<DrawRecord | null>(null);
  useEffect(() => {
    openDraws.forEach((d) => observedOpenDrawIdsRef.current.add(d.id));
  }, [openDraws]);

  const dismissCompletedRound = (completedId?: string | null) => {
    if (completedId) {
      dismissedCompletedIdsRef.current.add(completedId);
    }
    if (!completedId || lastHeldDrawObjRef.current?.id === completedId) {
      lastHeldDrawObjRef.current = null;
    }
    setHeldCompletedDrawId((prev) =>
      !completedId || prev === completedId ? null : prev
    );
    setSelectedNumbers([]);
    setSelectedPlayDrawId('');
    setCountdownZeroReached(false);
    setErrorMsg(null);
    setRecentCreatedDraw((prev) =>
      prev && (prev.id === completedId || prev.status === 'completed' || prev.drawnNumbers.length >= 20)
        ? null
        : prev
    );
    if (completedId) {
      setRecentSubmittedTickets((prev) =>
        prev.filter((t) => t.drawId !== completedId)
      );
      setOptimisticTargetsByDrawId((prev) => {
        if (!(completedId in prev)) return prev;
        const next = { ...prev };
        delete next[completedId];
        return next;
      });
    }
  };

  useEffect(() => {
    if (!latestBranchCompleted) return;
    const completedId = latestBranchCompleted.id;
    if (dismissedCompletedIdsRef.current.has(completedId)) return;

    // If another completed round is already actively counting out its 20 balls, do not hijack it
    if (heldCompletedDrawId && heldCompletedDrawId !== completedId) {
      return;
    }

    const wasObservedLive =
      observedOpenDrawIdsRef.current.has(completedId) ||
      displayDrawIdRef.current === completedId;
    const isActivelyAnimatingThis =
      displayDrawIdRef.current === completedId &&
      lastDrawnCountRef.current > 0 &&
      revealedCountRef.current < 20;
    const hasTicketNow = hasUserTicketInDraw(latestBranchCompleted);
    const shouldHoldResults =
      wasObservedLive &&
      (hasTicketNow ||
        isActivelyAnimatingThis ||
        (isOperatorSession && !playerPreviewMode));

    if (!shouldHoldResults) {
      if (!wasObservedLive) {
        dismissedCompletedIdsRef.current.add(completedId);
      }
      setHeldCompletedDrawId((prev) => (prev === completedId ? null : prev));
      return;
    }

    lastHeldDrawObjRef.current = latestBranchCompleted;
    setHeldCompletedDrawId(completedId);

    // Runaway-tab fallback only: never interrupts a normal 40s draw + 5s summary
    const safetyTimer = window.setTimeout(() => {
      dismissCompletedRound(completedId);
    }, 120_000);
    return () => window.clearTimeout(safetyTimer);
  }, [
    latestBranchCompleted?.id,
    heldCompletedDrawId,
    isOperatorSession,
    playerPreviewMode,
  ]);

  // Keep cached snapshot of the held completed draw fresh without ever dropping it mid-animation
  useEffect(() => {
    if (!heldCompletedDrawId) return;
    const matched = scopedBranchDraws.find((d) => d.id === heldCompletedDrawId);
    if (matched) {
      lastHeldDrawObjRef.current = matched;
    }
  }, [heldCompletedDrawId, scopedBranchDraws]);

  // Clear local optimistic draw once superseded or marked completed in Firestore
  useEffect(() => {
    if (!recentCreatedDraw) return;
    const synced = draws.find((d) => d.id === recentCreatedDraw.id);
    if (
      synced?.status === 'completed' ||
      (synced?.drawnNumbers.length ?? 0) >= 20 ||
      (targetDraw && targetDraw.id !== recentCreatedDraw.id)
    ) {
      setRecentCreatedDraw(null);
    }
  }, [draws, recentCreatedDraw, targetDraw]);

  const displayDraw = useMemo(() => {
    if (heldCompletedDrawId) {
      const heldMatch = scopedBranchDraws.find((d) => d.id === heldCompletedDrawId);
      if (heldMatch) return heldMatch;
      if (lastHeldDrawObjRef.current?.id === heldCompletedDrawId) {
        return lastHeldDrawObjRef.current;
      }
    }
    if (selectedPlayDrawId) {
      const explicit = scopedBranchDraws.find((d) => d.id === selectedPlayDrawId);
      if (explicit && explicit.status !== 'completed') return explicit;
    }
    if (targetDraw) return targetDraw;
    return null;
  }, [heldCompletedDrawId, selectedPlayDrawId, scopedBranchDraws, targetDraw]);

  const prevTargetDrawIdRef = useRef<string | null>(null);
  useEffect(() => {
    const nextOpenId = targetDraw?.id ?? null;
    if (nextOpenId && nextOpenId !== prevTargetDrawIdRef.current) {
      if (prevTargetDrawIdRef.current !== null && !heldCompletedDrawId) {
        setSelectedNumbers([]);
        setCountdownZeroReached(false);
        setFeedRenderCap(30);
        setErrorMsg(null);
      }
      prevTargetDrawIdRef.current = nextOpenId;
    }
    if (!heldCompletedDrawId && nextOpenId && selectedPlayDrawId) {
      const chosen = scopedBranchDraws.find((d) => d.id === selectedPlayDrawId);
      if (chosen?.status === 'completed') {
        setSelectedPlayDrawId('');
      }
    }
  }, [targetDraw?.id, selectedPlayDrawId, scopedBranchDraws, heldCompletedDrawId]);

  // Real drawn & historical indicators — defer heavy 80-number scan unless on Stats or Game grid
  const recentHotSet = useMemo(() => {
    const currentSet = new Set<number>();
    if (displayDraw?.drawnNumbers) {
      displayDraw.drawnNumbers.forEach((n) => currentSet.add(n));
    }
    return currentSet;
  }, [displayDraw?.drawnNumbers]);

  const { historicalHotSet, historicalWarmSet, hotStatsList, coldStatsList } = useMemo(() => {
    if (subPage !== 'stats' && subPage !== 'game') {
      return {
        historicalHotSet: new Set<number>(),
        historicalWarmSet: new Set<number>(),
        hotStatsList: [] as [number, number][],
        coldStatsList: [] as [number, number][],
      };
    }
    const realDraws = draws
      .filter((d) => d.drawnNumbers.length > 0 && (d.totalTickets ?? 0) > 0)
      .slice(0, 15);
    const counts = new Map<number, number>();
    for (let i = 1; i <= 80; i++) counts.set(i, 0);
    realDraws.forEach((d) => {
      d.drawnNumbers.forEach((n) => {
        counts.set(n, (counts.get(n) ?? 0) + 1);
      });
    });

    const sorted = Array.from(counts.entries()).sort((a, b) => b[1] - a[1] || a[0] - b[0]);
    const hasDrawnHistory = realDraws.length > 0;
    const hotSet = new Set<number>();
    const warmSet = new Set<number>();
    if (hasDrawnHistory) {
      sorted.slice(0, 5).forEach(([n]) => hotSet.add(n));
      sorted.slice(-5).forEach(([n]) => warmSet.add(n));
    }

    return {
      historicalHotSet: hotSet,
      historicalWarmSet: warmSet,
      hotStatsList: subPage === 'stats' ? sorted.slice(0, 10) : [],
      coldStatsList: subPage === 'stats' ? [...sorted].reverse().slice(0, 10) : [],
    };
  }, [draws, subPage]);

  const completedBranchDraws = useMemo(
    () =>
      scopedBranchDraws
        .filter(
          (d) =>
            d.status === 'completed' &&
            d.drawnNumbers.length > 0 &&
            ((d.totalTickets ?? 0) > 0 ||
              mergedTickets.some((t) => t.drawId === d.id || t.drawCode === d.drawCode) ||
              publicBetFeed.some((f) => f.drawId === d.id || f.drawCode === d.drawCode))
        )
        .slice(0, 12),
    [scopedBranchDraws, mergedTickets, publicBetFeed]
  );

  // Current user's tickets in the displayed round (ordered oldest-to-newest for numbering "1 My Ticket", "2 My Ticket")
  const myCurrentRoundTickets = useMemo(() => {
    if (!displayDraw) return [];
    const recentIds = new Set(recentSubmittedTickets.map((rt) => rt.id));
    const own = mergedTickets.filter(
      (t) =>
        t.status !== 'voided' &&
        (!profile?.uid || t.userId === profile.uid || recentIds.has(t.id)) &&
        (t.drawId === displayDraw.id || t.drawCode === displayDraw.drawCode)
    );
    return [...own].reverse();
  }, [mergedTickets, recentSubmittedTickets, displayDraw, profile?.uid]);

  const myRoundSelectedSet = useMemo(() => {
    const set = new Set<number>();
    myCurrentRoundTickets.forEach((t) => {
      t.selectedNumbers.forEach((n) => set.add(n));
    });
    return set;
  }, [myCurrentRoundTickets]);

  const myRoundTotalBet = useMemo(
    () => myCurrentRoundTickets.reduce((sum, t) => sum + (t.stakeCards ?? 2), 0),
    [myCurrentRoundTickets]
  );

  // Shared public feed for the current/latest branch round — deduplicate current user's rows and show all players' booked numbers publicly (masked IDs only)
  const visibleFeedItems = useMemo(() => {
    const feedSource = displayDraw;
    if (!feedSource) {
      return {
        totalCount: 0,
        ownNewestFirst: [] as { ticket: DigitalTicket; label: string }[],
        others: [] as PublicBetFeedItem[],
      };
    }
    const raw = publicBetFeed.filter(
      (item) =>
        (item.drawId === feedSource.id || item.drawCode === feedSource.drawCode) &&
        item.status !== 'Voided'
    );
    const ownHandleStakeCounts = new Map<string, number>();
    myCurrentRoundTickets.forEach((t) => {
      const candidates = new Set<string>([
        maskPlayerHandleLocal(profile?.userCode, t.userId),
        maskPlayerHandleLocal(t.username, t.userId),
        maskPlayerHandleLocal(profile?.userCode, profile?.uid),
      ]);
      const stakeVal = t.stakeCards ?? 2;
      candidates.forEach((h) => {
        const key = `${h}_${stakeVal}`;
        ownHandleStakeCounts.set(key, (ownHandleStakeCounts.get(key) ?? 0) + 1);
      });
    });
    const usedOwnKeys = new Map<string, number>();
    const maxOwnByStake = new Map<number, number>();
    myCurrentRoundTickets.forEach((t) => {
      const stakeVal = t.stakeCards ?? 2;
      maxOwnByStake.set(stakeVal, (maxOwnByStake.get(stakeVal) ?? 0) + 1);
    });
    const consumedByStake = new Map<number, number>();
    const others = raw.filter((item) => {
      const key = `${item.maskedPlayer}_${item.stakeCards}`;
      const avail = ownHandleStakeCounts.get(key) ?? 0;
      const usedForStake = consumedByStake.get(item.stakeCards) ?? 0;
      const maxForStake = maxOwnByStake.get(item.stakeCards) ?? 0;
      const usedForKey = usedOwnKeys.get(key) ?? 0;
      if (avail > usedForKey && usedForStake < maxForStake) {
        usedOwnKeys.set(key, usedForKey + 1);
        consumedByStake.set(item.stakeCards, usedForStake + 1);
        return false;
      }
      return true;
    });
    return {
      totalCount: myCurrentRoundTickets.length + others.length,
      ownNewestFirst: myCurrentRoundTickets
        .map((t, idx) => ({ ticket: t, label: `You · #${idx + 1}` }))
        .reverse(),
      others,
    };
  }, [publicBetFeed, displayDraw, myCurrentRoundTickets, profile?.userCode, profile?.uid]);

  const targetBranch = useMemo(() => {
    if (displayDraw) {
      return clients.find((c) => c.id === displayDraw.clientId) || activeClient || clients[0] || null;
    }
    return activeClient || clients[0] || null;
  }, [clients, displayDraw, activeClient]);

  const unresolvedPendingBets = useMemo(() => {
    if (pendingOptimisticBets.length === 0) return [];
    const syncedIds = new Set(tickets.map((t) => t.id));
    return pendingOptimisticBets.filter((b) => !syncedIds.has(b.id));
  }, [pendingOptimisticBets, tickets]);

  useEffect(() => {
    if (pendingOptimisticBets.length === 0) return;
    const syncedIds = new Set(tickets.map((t) => t.id));
    if (pendingOptimisticBets.some((b) => syncedIds.has(b.id))) {
      setPendingOptimisticBets((prev) => prev.filter((b) => !syncedIds.has(b.id)));
    }
  }, [tickets, pendingOptimisticBets]);

  const rawCardBalance = targetBranch?.cardBalance ?? 0;
  const rawPersonalRewardCards = profile?.rewardBalance ?? 0;
  const pendingUserDeductCards = unresolvedPendingBets
    .filter((b) => b.fundingSource === 'user')
    .reduce((sum, b) => sum + b.cards, 0);
  const pendingBranchDeductCards = unresolvedPendingBets
    .filter((b) => b.fundingSource === 'client')
    .reduce((sum, b) => sum + b.cards, 0);
  const cardBalance = Math.max(0, rawCardBalance - pendingBranchDeductCards);
  const ratePerEtb =
    targetBranch?.cardRatePerEtb && targetBranch.cardRatePerEtb > 0
      ? targetBranch.cardRatePerEtb
      : 10;
  const personalRewardCards = Math.max(0, rawPersonalRewardCards - pendingUserDeductCards);
  const personalEtb = personalRewardCards / ratePerEtb;
  const branchEtb = cardBalance / ratePerEtb;
  const effectiveWalletMode =
    isPlayerWalletMode || (isOperatorSession && !playerPreviewMode && holderMode === 'wallet');
  const displayBalanceEtb = effectiveWalletMode ? personalEtb : branchEtb;
  const myRoundTotalBetEtb = myRoundTotalBet / ratePerEtb;

  // Real active players currently participating in the displayed round (zero mock counts, masked handles only)
  const activePlayersSummary = useMemo(() => {
    const byPlayer = new Map<
      string,
      { label: string; ticketsCount: number; stakeCards: number; isMe: boolean }
    >();

    if (myCurrentRoundTickets.length > 0) {
      const ownStake = myCurrentRoundTickets.reduce((s, t) => s + (t.stakeCards ?? 2), 0);
      byPlayer.set('__me__', {
        label: 'You',
        ticketsCount: myCurrentRoundTickets.length,
        stakeCards: ownStake,
        isMe: true,
      });
    }

    visibleFeedItems.others.forEach((f) => {
      const key = (f.maskedPlayer || f.id).toLowerCase();
      const existing = byPlayer.get(key);
      if (existing) {
        existing.ticketsCount += 1;
        existing.stakeCards += f.stakeCards;
      } else {
        byPlayer.set(key, {
          label: f.maskedPlayer || 'Player',
          ticketsCount: 1,
          stakeCards: f.stakeCards,
          isMe: false,
        });
      }
    });

    const players = Array.from(byPlayer.values()).sort((a, b) => {
      if (a.isMe !== b.isMe) return a.isMe ? -1 : 1;
      return b.stakeCards - a.stakeCards || b.ticketsCount - a.ticketsCount;
    });

    const totalStakeCards = players.reduce((s, p) => s + p.stakeCards, 0);
    return {
      playerCount: players.length,
      ticketCount: visibleFeedItems.totalCount,
      totalPotEtb: ratePerEtb > 0 ? totalStakeCards / ratePerEtb : totalStakeCards,
      players,
    };
  }, [myCurrentRoundTickets, visibleFeedItems, ratePerEtb]);

  const numbers1to80 = useMemo(() => Array.from({ length: 80 }, (_, i) => i + 1), []);
  const selectedSet = useMemo(() => new Set(selectedNumbers), [selectedNumbers]);
  const selectedSpotTiers = useMemo(
    () =>
      selectedNumbers.length > 0
        ? getSpotPayoutTiers(selectedNumbers.length, Math.max(1, Math.round(stakeEtb * ratePerEtb)))
        : [],
    [selectedNumbers.length, stakeEtb, ratePerEtb]
  );
  const liveDrawnNumbers = displayDraw?.drawnNumbers ?? [];
  const currentDrawId = displayDraw?.id || '';
  const totalDrawnCount = liveDrawnNumbers.length;

  // Strict one-by-one 2.0s Sequential Reveal Queue (2s x 20 = 40s exact) + real DOM coordinate glide
  const [revealedCount, setRevealedCount] = useState<number>(0);
  const [ballSubSec, setBallSubSec] = useState<number>(0);
  const [activeRevealPhase, setActiveRevealPhase] = useState<'idle' | 'spotlight' | 'gliding'>('idle');
  const [glideFlightDelta, setGlideFlightDelta] = useState<{
    dx: number;
    dy: number;
    scale: number;
  } | null>(null);
  const [glideArmed, setGlideArmed] = useState(false);
  const stageHeroRef = useRef<HTMLDivElement | null>(null);
  const rackSlotRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const lastObservedDrawIdRef = useRef<string>('');
  displayDrawIdRef.current = currentDrawId;
  revealedCountRef.current = revealedCount;
  lastDrawnCountRef.current = totalDrawnCount;

  useEffect(() => {
    if (lastObservedDrawIdRef.current !== currentDrawId) {
      lastObservedDrawIdRef.current = currentDrawId;
      setActiveRevealPhase('idle');
      setGlideFlightDelta(null);
      setGlideArmed(false);
      // Animate from 0 when starting fresh (0 or 1 ball), animate newest ball on mid-round join, or show all 20 if already complete
      const initialRevealed =
        totalDrawnCount === 0 ? 0 : totalDrawnCount < 20 ? totalDrawnCount - 1 : 20;
      setRevealedCount(initialRevealed);
      return;
    }
    if (totalDrawnCount < revealedCount) {
      setActiveRevealPhase('idle');
      setGlideFlightDelta(null);
      setGlideArmed(false);
      setRevealedCount(totalDrawnCount);
    }
  }, [currentDrawId, totalDrawnCount, revealedCount]);

  const activeBallIndex =
    currentDrawId && revealedCount < totalDrawnCount ? revealedCount : -1;
  const activeBallNumber =
    activeBallIndex >= 0 ? (liveDrawnNumbers[activeBallIndex] ?? null) : null;

  useEffect(() => {
    if (!currentDrawId || activeBallIndex < 0) {
      setActiveRevealPhase('idle');
      setGlideFlightDelta(null);
      setGlideArmed(false);
      setBallSubSec(0);
      return;
    }

    let cancelled = false;
    let raf1 = 0;
    let raf2 = 0;

    setActiveRevealPhase('spotlight');
    setGlideFlightDelta(null);
    setGlideArmed(false);
    setBallSubSec(0);

    // Tick halfway through the 2.0s ball slot so the 00s / 40s clock advances cleanly second by second
    const halfSecTimer = window.setTimeout(() => {
      if (cancelled) return;
      setBallSubSec(1);
    }, 1000);

    const launchTimer = window.setTimeout(() => {
      if (cancelled) return;
      const heroEl = stageHeroRef.current;
      const slotEl = rackSlotRefs.current[activeBallIndex];
      const col = activeBallIndex % 10;
      const row = Math.floor(activeBallIndex / 10);

      let dx = (col - 4.5) * 32;
      let dy = -(118 + (1 - row) * 38);
      let scale = 0.29;

      if (heroEl && slotEl) {
        const heroRect = heroEl.getBoundingClientRect();
        const slotRect = slotEl.getBoundingClientRect();
        if (heroRect.width > 0 && slotRect.width > 0) {
          dx = slotRect.left + slotRect.width / 2 - (heroRect.left + heroRect.width / 2);
          dy = slotRect.top + slotRect.height / 2 - (heroRect.top + heroRect.height / 2);
          scale = Math.max(0.22, Math.min(0.42, slotRect.width / heroRect.width));
        }
      }

      setGlideFlightDelta({ dx, dy, scale });
      setActiveRevealPhase('gliding');

      raf1 = window.requestAnimationFrame(() => {
        if (cancelled) return;
        raf2 = window.requestAnimationFrame(() => {
          if (cancelled) return;
          setGlideArmed(true);
        });
      });
    }, 500);

    // Exact 2000ms per ball so 20 balls always complete in a full 40 seconds (2s x 20 = 40s)
    const settleTimer = window.setTimeout(() => {
      if (cancelled) return;
      setActiveRevealPhase('idle');
      setGlideFlightDelta(null);
      setGlideArmed(false);
      setBallSubSec(0);
      setRevealedCount((prev) => Math.max(prev, activeBallIndex + 1));
    }, 2000);

    return () => {
      cancelled = true;
      window.clearTimeout(halfSecTimer);
      window.clearTimeout(launchTimer);
      window.clearTimeout(settleTimer);
      if (raf1) window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
    };
  }, [currentDrawId, activeBallIndex]);

  const effectiveSettledCount = Math.min(totalDrawnCount, revealedCount);
  const drawElapsedSeconds = Math.min(40, effectiveSettledCount * 2 + (activeBallIndex >= 0 ? ballSubSec : 0));
  const rackBalls = liveDrawnNumbers.slice(0, effectiveSettledCount);
  const showCompletionSummary =
    totalDrawnCount >= 20 && effectiveSettledCount >= 20;

  // Hold the 20/20 Results & Winners summary visible for 5 full seconds after Ball #20 settles
  useEffect(() => {
    if (!heldCompletedDrawId || displayDraw?.id !== heldCompletedDrawId) return;
    if (!showCompletionSummary) return;
    const completedId = heldCompletedDrawId;
    const holdTimer = window.setTimeout(() => {
      dismissCompletedRound(completedId);
    }, 5_000);
    return () => window.clearTimeout(holdTimer);
  }, [heldCompletedDrawId, displayDraw?.id, showCompletionSummary]);

  const [clockSyncRev, setClockSyncRev] = useState(0);
  useEffect(() => {
    return subscribeServerClock(() => {
      setClockSyncRev((n) => n + 1);
    });
  }, []);

  const displayDrawHasServerCommittedBets = Boolean(
    displayDraw && (displayDraw.totalTickets ?? 0) > 0
  );
  const displayDrawOptimisticTargetMs = displayDraw
    ? (optimisticTargetsByDrawId[displayDraw.id] ?? null)
    : null;
  const displayDrawHasCommittedBets = Boolean(
    displayDraw &&
      (displayDrawHasServerCommittedBets ||
        visibleFeedItems.totalCount > 0 ||
        Boolean(displayDrawOptimisticTargetMs))
  );

  // Never trust a stale pre-bet scheduledAt while the server transaction is still writing the first bet
  const getEffectiveRoundTargetMs = (
    drawObj: DrawRecord | null | undefined,
    serverCommitted: boolean
  ): number | null => {
    if (!drawObj || drawObj.status === 'completed' || drawObj.status === 'cancelled') {
      return null;
    }
    const optimisticMs = optimisticTargetsByDrawId[drawObj.id] ?? null;
    if (!serverCommitted) {
      return optimisticMs;
    }
    const serverMs = drawObj.scheduledAt ? getRoundTargetMs(drawObj, true) : null;
    if (optimisticMs && (!serverMs || serverMs < optimisticMs - 10_000)) {
      return optimisticMs;
    }
    return serverMs;
  };

  const activeDisplayTargetMs = displayDraw
    ? getEffectiveRoundTargetMs(displayDraw, displayDrawHasServerCommittedBets)
    : null;

  // Drop optimistic target once the server returns an authoritative future/synced target with committed tickets
  useEffect(() => {
    if (!displayDraw || !displayDrawHasServerCommittedBets) return;
    const optimisticMs = optimisticTargetsByDrawId[displayDraw.id];
    if (!optimisticMs) return;
    const serverMs = displayDraw.scheduledAt ? getRoundTargetMs(displayDraw, true) : null;
    if (serverMs && serverMs >= optimisticMs - 10_000) {
      setOptimisticTargetsByDrawId((prev) => {
        if (!(displayDraw.id in prev)) return prev;
        const next = { ...prev };
        delete next[displayDraw.id];
        return next;
      });
    }
  }, [displayDraw, displayDrawHasServerCommittedBets, optimisticTargetsByDrawId]);

  useEffect(() => {
    if (
      !displayDraw ||
      displayDraw.status === 'completed' ||
      displayDraw.status === 'cancelled' ||
      !displayDrawHasServerCommittedBets ||
      liveDrawnNumbers.length > 0
    ) {
      setCountdownZeroReached(false);
      return;
    }
    const targetMs = activeDisplayTargetMs;
    if (!targetMs) {
      setCountdownZeroReached(false);
      return;
    }
    const remainingMs = targetMs - getSyncedNowMs();
    if (remainingMs <= 0) {
      setCountdownZeroReached(true);
      return;
    }
    setCountdownZeroReached(false);
    const t = window.setTimeout(() => {
      setCountdownZeroReached(true);
    }, remainingMs);
    return () => window.clearTimeout(t);
  }, [
    displayDraw?.id,
    displayDraw?.status,
    displayDrawHasServerCommittedBets,
    activeDisplayTargetMs,
    liveDrawnNumbers.length,
    clockSyncRev,
  ]);

  const displayDrawHasMyTicket = displayDraw ? hasUserTicketInDraw(displayDraw) : false;
  const isOperatorLiveTheater = isOperatorSession && !playerPreviewMode;
  const isHeldCompletedActive = Boolean(
    heldCompletedDrawId && displayDraw?.id === heldCompletedDrawId
  );
  const rawDrawInProgress = Boolean(
    displayDraw &&
      (isHeldCompletedActive ||
        displayDraw.status === 'completed' ||
        liveDrawnNumbers.length > 0 ||
        (displayDrawHasServerCommittedBets &&
          countdownZeroReached &&
          activeDisplayTargetMs !== null &&
          getSyncedNowMs() >= activeDisplayTargetMs))
  );

  // Strict lock: players ALWAYS see the 1–80 picking grid (including right after depositing money)
  // until they pick numbers, place their bet, AND the full 60s countdown finishes.
  // Only then does the screen transition to the 1–20 draw screen — and once held, it NEVER closes
  // until all 20 balls finish counting and the 5-second Result card timer completes.
  const isDrawStage = Boolean(
    rawDrawInProgress &&
      (isHeldCompletedActive ||
        displayDrawHasMyTicket ||
        (isOperatorLiveTheater &&
          (displayDraw?.status === 'completed' || liveDrawnNumbers.length > 0)))
  );

  const prevDrawStageRef = useRef<boolean>(false);
  useEffect(() => {
    if (isDrawStage && !prevDrawStageRef.current) {
      setSubPage('game');
      setSelectedNumbers([]);
    } else if (!isDrawStage && prevDrawStageRef.current) {
      setSubPage('game');
      setSelectedNumbers([]);
      setCountdownZeroReached(false);
      setFeedRenderCap(30);
      setErrorMsg(null);
    }
    prevDrawStageRef.current = isDrawStage;
  }, [isDrawStage]);

  const branchActive = Boolean(targetBranch && targetBranch.status === 'active');
  const availablePlayCards = effectiveWalletMode ? personalRewardCards : cardBalance;
  const availablePlayEtb = availablePlayCards / ratePerEtb;
  const maxAllowedStakeEtb =
    availablePlayEtb >= 1 ? Math.min(5000, Math.floor(availablePlayEtb)) : 1;
  const hasPlayableBalance = branchActive && availablePlayEtb >= 1;
  const stakeCardsToCharge = Math.max(1, Math.round(stakeEtb * ratePerEtb));
  const hasEnoughCards =
    hasPlayableBalance && availablePlayCards >= stakeCardsToCharge;

  useEffect(() => {
    if (hasPlayableBalance && stakeEtb > maxAllowedStakeEtb) {
      setStakeEtb(maxAllowedStakeEtb);
      setStakeInputText(String(maxAllowedStakeEtb));
    }
  }, [hasPlayableBalance, stakeEtb, maxAllowedStakeEtb]);

  const claimLockRef = useRef<string | null>(null);

  const handleClaimTicketWin = async (ticket: DigitalTicket) => {
    if (!profile || claimingTicketId || claimLockRef.current) return;
    claimLockRef.current = ticket.id;
    setClaimingTicketId(ticket.id);
    setClaimFeedback(null);
    try {
      let target = draws.find((d) => d.id === ticket.drawId) || null;
      if (!target) {
        target = await getDrawById(ticket.drawId);
      }
      if (!target || target.status !== 'completed' || target.drawnNumbers.length < 20) {
        setClaimFeedback({
          ticketId: ticket.id,
          msg: 'Round is still finishing. Please wait a moment.',
          isError: true,
        });
        return;
      }
      const addedCards = await claimCompletedRoundOwnTickets(profile, target);
      if (addedCards > 0) {
        const addedEtb = addedCards / ratePerEtb;
        setClaimFeedback({
          ticketId: ticket.id,
          msg: `+${formatEtbDisplay(addedEtb)} ETB added to your balance!`,
        });
        if (modalTicket && modalTicket.id === ticket.id) {
          setModalTicket({ ...modalTicket, autoCredited: true });
        }
      } else {
        setClaimFeedback({
          ticketId: ticket.id,
          msg: 'Balance already updated.',
        });
      }
    } catch (err) {
      setClaimFeedback({
        ticketId: ticket.id,
        msg: err instanceof Error ? err.message : 'Could not add win yet. Retry.',
        isError: true,
      });
    } finally {
      claimLockRef.current = null;
      setClaimingTicketId(null);
    }
  };

  useEffect(() => {
    if (!hasPlayableBalance && selectedNumbers.length > 0) {
      setSelectedNumbers([]);
    }
  }, [hasPlayableBalance, selectedNumbers.length]);

  const myTickets = useMemo(
    () => (profile?.uid ? mergedTickets.filter((t) => t.userId === profile.uid) : mergedTickets),
    [mergedTickets, profile?.uid]
  );

  const myRoundWinSummary = useMemo(() => {
    const empty = {
      winningCount: 0,
      totalWonCards: 0,
      totalWonEtb: 0,
      totalStakeEtb: 0,
      bestHits: 0,
      bestSpots: 0,
      topTicket: null as DigitalTicket | null,
      isFinalized: false,
      allWinningSettled: false,
    };
    if (!displayDraw || displayDraw.drawnNumbers.length === 0) return empty;
    const drawNums = new Set(displayDraw.drawnNumbers);
    const roundTickets = myTickets.filter(
      (t) =>
        (t.drawId === displayDraw.id || t.drawCode === displayDraw.drawCode) &&
        t.status !== 'voided'
    );
    let winningCount = 0;
    let settledWinningCount = 0;
    let totalWonCards = 0;
    let totalStakeCards = 0;
    let bestHits = 0;
    let bestSpots = 0;
    let topTicket: DigitalTicket | null = null;
    let topTicketPayout = 0;

    for (const t of roundTickets) {
      totalStakeCards += t.stakeCards ?? 2;
      const matchedCount =
        t.matchedNumbers.length > 0
          ? t.matchedNumbers.length
          : t.selectedNumbers.filter((n) => drawNums.has(n)).length;
      const calc = calculateKenoPayout(
        t.spotCount || t.selectedNumbers.length,
        matchedCount,
        t.stakeCards ?? 2
      );
      const payout = (t.payoutCards ?? 0) > 0 ? (t.payoutCards ?? 0) : calc.payoutCards;
      if (payout > 0) {
        winningCount += 1;
        if (t.autoCredited) {
          settledWinningCount += 1;
        }
        totalWonCards += payout;
        if (payout >= topTicketPayout) {
          topTicketPayout = payout;
          topTicket = t;
          bestHits = matchedCount;
          bestSpots = t.spotCount || t.selectedNumbers.length;
        }
      }
    }

    return {
      winningCount,
      totalWonCards,
      totalWonEtb: ratePerEtb > 0 ? totalWonCards / ratePerEtb : totalWonCards,
      totalStakeEtb: ratePerEtb > 0 ? totalStakeCards / ratePerEtb : totalStakeCards,
      bestHits,
      bestSpots,
      topTicket,
      isFinalized: displayDraw.status === 'completed' || displayDraw.drawnNumbers.length >= 20,
      allWinningSettled: winningCount > 0 && settledWinningCount === winningCount,
    };
  }, [displayDraw, myTickets, ratePerEtb]);

  const roundOutcomeSummary = useMemo(() => {
    if (!displayDraw || displayDraw.drawnNumbers.length < 20) {
      return { winnersCount: 0, nonWinnersCount: 0, topWinEtb: 0 };
    }
    const drawNums = new Set(displayDraw.drawnNumbers);
    let winnersCount = 0;
    let nonWinnersCount = 0;
    let topWinCards = 0;

    myCurrentRoundTickets.forEach((t) => {
      const hits =
        t.matchedNumbers.length > 0
          ? t.matchedNumbers.length
          : t.selectedNumbers.filter((n) => drawNums.has(n)).length;
      const calc = calculateKenoPayout(t.spotCount || t.selectedNumbers.length, hits, t.stakeCards ?? 2);
      const payoutC = (t.payoutCards ?? 0) > 0 ? (t.payoutCards ?? 0) : calc.payoutCards;
      if (payoutC > 0) {
        winnersCount += 1;
        if (payoutC > topWinCards) topWinCards = payoutC;
      } else {
        nonWinnersCount += 1;
      }
    });

    visibleFeedItems.others.forEach((f) => {
      const hits = f.selectedNumbers.filter((n) => drawNums.has(n)).length;
      const calc = calculateKenoPayout(f.selectedNumbers.length, hits, f.stakeCards);
      if (calc.payoutCards > 0) {
        winnersCount += 1;
        if (calc.payoutCards > topWinCards) topWinCards = calc.payoutCards;
      } else {
        nonWinnersCount += 1;
      }
    });

    return {
      winnersCount,
      nonWinnersCount,
      topWinEtb: ratePerEtb > 0 ? topWinCards / ratePerEtb : topWinCards,
    };
  }, [displayDraw, myCurrentRoundTickets, visibleFeedItems.others, ratePerEtb]);

  const roundLeaderEntries = useMemo(() => {
    if (subPage !== 'leaders') {
      return [] as {
        id: string;
        maskedId: string;
        betEtb: number;
        winEtb: number;
        hits: number;
        spots: number;
        isMe: boolean;
        drawCode: string;
        tsMs: number;
      }[];
    }

    const candidateDrawsMap = new Map<string, DrawRecord>();
    if (displayDraw && displayDraw.drawnNumbers.length > 0) {
      candidateDrawsMap.set(displayDraw.id, displayDraw);
    }
    completedBranchDraws.forEach((d) => {
      if (d.drawnNumbers.length > 0) {
        candidateDrawsMap.set(d.id, d);
      }
    });
    if (candidateDrawsMap.size === 0) {
      return [];
    }

    const drawByIdOrCode = new Map<string, DrawRecord>();
    candidateDrawsMap.forEach((d) => {
      drawByIdOrCode.set(d.id, d);
      if (d.drawCode) drawByIdOrCode.set(d.drawCode, d);
    });

    const list: {
      id: string;
      maskedId: string;
      betEtb: number;
      winEtb: number;
      hits: number;
      spots: number;
      isMe: boolean;
      drawCode: string;
      tsMs: number;
    }[] = [];

    const ownSigCounts = new Map<string, number>();

    mergedTickets.forEach((t) => {
      if (t.status === 'voided') return;
      const dObj = drawByIdOrCode.get(t.drawId) || drawByIdOrCode.get(t.drawCode);
      if (!dObj) return;

      const sig = `${dObj.id}|${t.selectedNumbers.join('-')}|${t.stakeCards ?? 2}`;
      ownSigCounts.set(sig, (ownSigCounts.get(sig) ?? 0) + 1);

      const drawNums = new Set(dObj.drawnNumbers);
      const hits =
        t.matchedNumbers.length > 0
          ? t.matchedNumbers.length
          : t.selectedNumbers.filter((n) => drawNums.has(n)).length;
      const stakeC = t.stakeCards ?? 2;
      const calc = calculateKenoPayout(t.spotCount || t.selectedNumbers.length, hits, stakeC);
      const payoutC = (t.payoutCards ?? 0) > 0 ? (t.payoutCards ?? 0) : calc.payoutCards;
      if (payoutC > 0) {
        const code = t.username || t.userId.slice(0, 5);
        const masked = code.length >= 4 ? `${code[0]}***${code[code.length - 1]}` : code;
        list.push({
          id: `ldr-tck-${t.id}`,
          maskedId: profile?.uid === t.userId ? `${masked} (You)` : masked,
          betEtb: stakeC / ratePerEtb,
          winEtb: payoutC / ratePerEtb,
          hits,
          spots: t.spotCount || t.selectedNumbers.length,
          isMe: profile?.uid === t.userId,
          drawCode: dObj.drawCode,
          tsMs: toMillis(t.createdAt) ?? 0,
        });
      }
    });

    publicBetFeed.forEach((f) => {
      if (f.status === 'Voided') return;
      const dObj = drawByIdOrCode.get(f.drawId) || drawByIdOrCode.get(f.drawCode);
      if (!dObj) return;

      const sig = `${dObj.id}|${f.selectedNumbers.join('-')}|${f.stakeCards}`;
      const rem = ownSigCounts.get(sig) ?? 0;
      if (rem > 0) {
        ownSigCounts.set(sig, rem - 1);
        return;
      }

      const drawNums = new Set(dObj.drawnNumbers);
      const hits = f.selectedNumbers.filter((n) => drawNums.has(n)).length;
      const calc = calculateKenoPayout(f.selectedNumbers.length, hits, f.stakeCards);
      if (calc.payoutCards > 0) {
        list.push({
          id: `ldr-feed-${f.id}`,
          maskedId: f.maskedPlayer,
          betEtb: f.stakeCards / ratePerEtb,
          winEtb: calc.payoutCards / ratePerEtb,
          hits,
          spots: f.selectedNumbers.length,
          isMe: false,
          drawCode: dObj.drawCode,
          tsMs: toMillis(f.createdAt) ?? 0,
        });
      }
    });

    return list
      .sort((a, b) => b.winEtb - a.winEtb || b.hits - a.hits || b.tsMs - a.tsMs)
      .slice(0, 20);
  }, [subPage, displayDraw, completedBranchDraws, publicBetFeed, mergedTickets, ratePerEtb, profile?.uid]);

  const sortedHistoryTickets = useMemo(() => {
    if (subPage !== 'history') return [] as DigitalTicket[];
    const scoreTicket = (t: DigitalTicket): number => {
      if (t.status === 'voided') return -1;
      const dObj = draws.find((d) => d.id === t.drawId || d.drawCode === t.drawCode);
      const drawSet = new Set(dObj?.drawnNumbers || []);
      const matchedCount =
        t.matchedNumbers.length > 0
          ? t.matchedNumbers.length
          : t.selectedNumbers.filter((n) => drawSet.has(n)).length;
      const calc = calculateKenoPayout(
        t.spotCount || t.selectedNumbers.length,
        matchedCount,
        t.stakeCards ?? 2
      );
      return (t.payoutCards ?? 0) > 0 ? (t.payoutCards ?? 0) : calc.payoutCards;
    };
    return [...myTickets]
      .sort((a, b) => {
        const diff = scoreTicket(b) - scoreTicket(a);
        if (diff !== 0) return diff;
        return (toMillis(b.createdAt) ?? 0) - (toMillis(a.createdAt) ?? 0);
      })
      .slice(0, 25);
  }, [subPage, myTickets, draws]);

  const selectablePlayers = useMemo(
    () => users.filter((u) => u.status !== 'suspended'),
    [users]
  );

  const selectedPlayerObj = useMemo(
    () => selectablePlayers.find((u) => u.uid === selectedPlayerUid) || null,
    [selectablePlayers, selectedPlayerUid]
  );

  const toggleNumber = (num: number) => {
    setErrorMsg(null);
    if (!selectedSet.has(num) && !hasPlayableBalance) {
      openAccountModal('deposit');
      return;
    }
    setSelectedNumbers((prev) => {
      if (prev.includes(num)) return prev.filter((n) => n !== num);
      if (prev.length >= 10) {
        setErrorMsg('Max 10');
        return prev;
      }
      return [...prev, num].sort((a, b) => a - b);
    });
  };

  const handleQuickPickFour = () => {
    setErrorMsg(null);
    if (!hasPlayableBalance) {
      openAccountModal('deposit');
      return;
    }
    setSelectedNumbers(drawRandomUniqueNumbers(4).sort((a, b) => a - b));
  };

  const handleStepStake = (delta: number) => {
    setStakeEtb((prev) => {
      const next = Math.max(1, Math.min(maxAllowedStakeEtb, prev + delta));
      setStakeInputText(String(next));
      return next;
    });
  };

  const handleQuickTopUp = async () => {
    if (!profile || !isOwnerDirect || !targetBranch) return;
    setQuickFixing('wallet');
    setErrorMsg(null);
    try {
      await topUpClientCardWallet(profile, targetBranch, 1000, 10000, 'Quick studio wallet load');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error');
    } finally {
      setQuickFixing(null);
    }
  };

  const triggerBetAcceptedFlash = () => {
    if (betFlashTimerRef.current !== null) {
      window.clearTimeout(betFlashTimerRef.current);
    }
    setBetAcceptedFlash(true);
    betFlashTimerRef.current = window.setTimeout(() => {
      setBetAcceptedFlash(false);
      betFlashTimerRef.current = null;
    }, 1200);
  };

  const nextWalkInLabel = `Walk-In #${myCurrentRoundTickets.length + 1}`;

  useEffect(() => {
    if (!isOperatorSession || playerPreviewMode) return;
    const syncClientId = targetBranch?.id || activeClient?.id || profile?.clientId;
    if (!syncClientId) return;

    if (selectedNumbers.length === 0) {
      if (Date.now() - justBookedTvAtRef.current < 1500) {
        return;
      }
      publishTvCounterSync({
        clientId: syncClientId,
        drawId: displayDraw?.id || '',
        drawCode: displayDraw?.drawCode || 'LIVE',
        customerLabel: '',
        selectedNumbers: [],
        stakeEtb,
        cardsCount: Math.max(1, Math.round(stakeEtb * ratePerEtb)),
        phase: 'idle',
        updatedAt: Date.now(),
      });
      return;
    }

    if (isDrawStage) return;
    const activeCustomerLabel =
      holderMode === 'customer'
        ? customerName.trim() || selectedPlayerObj?.displayName || nextWalkInLabel
        : holderMode === 'self'
          ? `${targetBranch?.brandName || 'Counter'} Desk`
          : profile?.displayName || 'Counter';

    publishTvCounterSync({
      clientId: syncClientId,
      drawId: displayDraw?.id || '',
      drawCode: displayDraw?.drawCode || 'LIVE',
      customerLabel: activeCustomerLabel,
      selectedNumbers,
      stakeEtb,
      cardsCount: Math.max(1, Math.round(stakeEtb * ratePerEtb)),
      phase: 'picking',
      updatedAt: Date.now(),
    });
  }, [
    isOperatorSession,
    playerPreviewMode,
    isDrawStage,
    selectedNumbers,
    stakeEtb,
    ratePerEtb,
    holderMode,
    customerName,
    selectedPlayerObj?.displayName,
    nextWalkInLabel,
    targetBranch?.id,
    targetBranch?.brandName,
    activeClient?.id,
    profile?.clientId,
    profile?.displayName,
    displayDraw?.id,
    displayDraw?.drawCode,
  ]);

  const dispatchOptimisticBet = (
    drawForBet: DrawRecord,
    pickedNumbers: number[],
    cardsToCharge: number
  ) => {
    if (!profile) return;
    const preTicketId = generateUniqueId('TCK');
    const fundingSource: 'user' | 'client' = effectiveWalletMode ? 'user' : 'client';
    const isCustomerMode = !effectiveWalletMode && isOperator && holderMode === 'customer';
    const resolvedCustomerName = isCustomerMode
      ? customerName.trim() || selectedPlayerObj?.displayName || nextWalkInLabel
      : '';
    const holderUid =
      isCustomerMode && selectedPlayerObj ? selectedPlayerObj.uid : profile.uid;
    const holderDisplayName = (
      isCustomerMode
        ? resolvedCustomerName
        : profile.displayName || 'Player'
    ).slice(0, 80);
    const nowDate = new Date();
    const optimisticTicket: DigitalTicket = {
      id: preTicketId,
      ticketCode: preTicketId,
      userId: holderUid,
      username: holderDisplayName,
      drawId: drawForBet.id,
      drawCode: drawForBet.drawCode,
      clientId: drawForBet.clientId,
      selectedNumbers: pickedNumbers,
      spotCount: pickedNumbers.length,
      stakeCards: cardsToCharge,
      fundingSource,
      matchedNumbers: [],
      matchCount: 0,
      outcomeLabel: 'Pending Draw',
      payoutMultiplier: 0,
      payoutCards: 0,
      redeemed: false,
      status: 'active',
      qrPayload: buildTicketVerifyLink(preTicketId, drawForBet.clientId).slice(0, 256),
      createdAt: nowDate,
      updatedAt: nowDate,
    };

    if (isOperatorSession && !playerPreviewMode) {
      justBookedTvAtRef.current = Date.now();
      publishTvCounterSync({
        clientId: drawForBet.clientId,
        drawId: drawForBet.id,
        drawCode: drawForBet.drawCode,
        customerLabel: holderDisplayName,
        selectedNumbers: pickedNumbers,
        stakeEtb: Math.max(1, Math.round((cardsToCharge / ratePerEtb) * 100) / 100),
        cardsCount: cardsToCharge,
        phase: 'booked',
        ticketCode: preTicketId,
        updatedAt: Date.now(),
      });
    }

    setErrorMsg(null);
    setSubPage('game');
    setSelectedPlayDrawId(drawForBet.id);
    const isFirstBetOnRound = (drawForBet.totalTickets ?? 0) === 0;
    const freshCycle = isFirstBetOnRound ? getAlignedCycleTargetMs(getSyncedNowMs(), 60, 60) : null;
    if (freshCycle) {
      setOptimisticTargetsByDrawId((prev) => ({
        ...prev,
        [drawForBet.id]: freshCycle.targetMs,
      }));
    }
    setPendingOptimisticBets((prev) => [
      ...prev,
      { id: preTicketId, fundingSource, cards: cardsToCharge },
    ]);
    setRecentCreatedDraw((prev) =>
      prev && prev.id === drawForBet.id
        ? {
            ...prev,
            totalTickets: Math.max(1, prev.totalTickets + 1),
            ...(freshCycle ? { scheduledAt: new Date(freshCycle.targetMs) } : {}),
          }
        : prev
    );
    setRecentSubmittedTickets((prev) => [
      optimisticTicket,
      ...prev.filter((t) => t.id !== preTicketId).slice(0, 19),
    ]);
    setSelectedTicketForPrint(optimisticTicket);
    setSelectedNumbers([]);
    triggerBetAcceptedFlash();

    const issueOpts = effectiveWalletMode
      ? { ticketId: preTicketId, fundingSource: 'user' as const }
      : isCustomerMode
        ? {
            ticketId: preTicketId,
            customerName: resolvedCustomerName,
            targetPlayer: selectedPlayerObj,
          }
        : { ticketId: preTicketId };

    betQueueRef.current = betQueueRef.current
      .catch(() => undefined)
      .then(async () => {
        const created = await issueDigitalTicket(
          profile,
          drawForBet,
          pickedNumbers,
          cardsToCharge,
          issueOpts
        );
        setRecentSubmittedTickets((prev) =>
          prev.map((t) => (t.id === preTicketId ? created : t))
        );
        setSelectedTicketForPrint(created);
        if (settings.autoPrintTicket) {
          setPendingAutoPrintTicket(created);
        }
        window.setTimeout(() => {
          setPendingOptimisticBets((prev) => prev.filter((b) => b.id !== preTicketId));
        }, 3000);
      })
      .catch((err) => {
        setPendingOptimisticBets((prev) => prev.filter((b) => b.id !== preTicketId));
        setRecentSubmittedTickets((prev) => prev.filter((t) => t.id !== preTicketId));
        if ((drawForBet.totalTickets ?? 0) === 0) {
          setOptimisticTargetsByDrawId((prev) => {
            if (!(drawForBet.id in prev)) return prev;
            const next = { ...prev };
            delete next[drawForBet.id];
            return next;
          });
        }
        const rawMsg = err instanceof Error ? err.message : 'Unable to place bet.';
        const friendlyMsg =
          rawMsg.includes('Missing or insufficient permissions') || rawMsg.startsWith('{"error":')
            ? 'Round is updating or closed. Please refresh once and try again on the next 60s round.'
            : rawMsg;
        if (rawMsg.includes('Round') || rawMsg.includes('permissions')) {
          setSelectedPlayDrawId('');
          setRecentCreatedDraw(null);
        }
        setErrorMsg(friendlyMsg);
      });
  };

  const handlePlaceBet = async () => {
    if (!profile) {
      setErrorMsg('Sign in');
      return;
    }
    const parsedInput = Math.floor(Number(stakeInputText));
    if (stakeInputText.trim() === '' || !Number.isFinite(parsedInput) || parsedInput < 1) {
      setStakeInputText(String(stakeEtb));
      setErrorMsg('Enter bet amount');
      return;
    }
    const clampedStakeEtb = Math.max(1, Math.min(maxAllowedStakeEtb, parsedInput));
    if (clampedStakeEtb !== stakeEtb || String(clampedStakeEtb) !== stakeInputText) {
      setStakeEtb(clampedStakeEtb);
      setStakeInputText(String(clampedStakeEtb));
    }
    const cardsToCharge = Math.max(1, Math.round(clampedStakeEtb * ratePerEtb));
    if (!branchActive || availablePlayCards < cardsToCharge) {
      openAccountModal('deposit');
      setErrorMsg(!branchActive ? 'Paused' : 'Deposit');
      return;
    }
    if (selectedNumbers.length === 0) {
      setErrorMsg('1–10');
      return;
    }

    const pickedNumbers = [...selectedNumbers].sort((a, b) => a - b);

    if (targetDraw) {
      const targetHasServerBets = (targetDraw.totalTickets ?? 0) > 0;
      const targetDrawTargetMs = getEffectiveRoundTargetMs(targetDraw, targetHasServerBets);
      const targetIsClosed =
        targetDraw.status === 'completed' ||
        targetDraw.status === 'cancelled' ||
        targetDraw.drawnNumbers.length > 0 ||
        autoPlayDrawId === targetDraw.id ||
        (targetHasServerBets &&
          ((displayDraw?.id === targetDraw.id && countdownZeroReached) ||
            (targetDrawTargetMs !== null && getSyncedNowMs() >= targetDrawTargetMs)));
      if (targetIsClosed) {
        if (hasUserTicketInDraw(targetDraw)) {
          setErrorMsg('Round closed — wait for the next 60s round');
          return;
        }
        // Player has NO ticket in this expired/mid-draw round — fall through to open a fresh 60s 1–80 round
      } else {
        const tapSig = `${targetDraw.id}|${pickedNumbers.join(',')}|${cardsToCharge}|${
          effectiveWalletMode ? 'user' : holderMode
        }`;
        const nowMs = Date.now();
        if (
          lastQuickTapRef.current &&
          lastQuickTapRef.current.sig === tapSig &&
          nowMs - lastQuickTapRef.current.at < 2000
        ) {
          setErrorMsg('Already submitted — please wait a moment');
          return;
        }
        lastQuickTapRef.current = { sig: tapSig, at: nowMs };
        dispatchOptimisticBet(targetDraw, pickedNumbers, cardsToCharge);
        return;
      }
    }

    setSubmitting(true);
    setErrorMsg(null);
    try {
      const branchId =
        targetBranch?.id ||
        targetClientId ||
        activeClient?.id ||
        profile.clientId ||
        'client-nexaplay-hq';
      const dateTag = new Date().toISOString().slice(2, 10).replace(/-/g, '');
      const randSuffix = Math.floor(100 + Math.random() * 899);
      const drawCode = `NXP-${dateTag}-${randSuffix}`;
      const aligned = getAlignedCycleTargetMs(getSyncedNowMs(), 60, 60);
      const fetchedDraw = await createOrGetOpenDraw(profile, {
        title: 'NexaPlay Keno 1–80',
        drawCode,
        clientId: branchId,
        countdownSeconds: aligned.countdownSeconds,
        status: 'live',
      });
      if (fetchedDraw.drawnNumbers.length > 0) {
        setErrorMsg('Round drawing — wait for next round');
        return;
      }
      setRecentCreatedDraw(fetchedDraw);
      dispatchOptimisticBet(fetchedDraw, pickedNumbers, cardsToCharge);
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : 'Error';
      setErrorMsg(
        rawMsg.includes('Missing or insufficient permissions') || rawMsg.startsWith('{"error":')
          ? 'Round is updating. Please refresh once and try again.'
          : rawMsg
      );
    } finally {
      setSubmitting(false);
    }
  };

  const copyCustomerPassLink = async (ticket: DigitalTicket) => {
    const link = normalizePublicShareUrl(ticket.qrPayload, ticket.ticketCode, ticket.clientId);
    const ok = await copyTextReliable(link);
    if (ok) {
      setCopiedPassLink(true);
      window.setTimeout(() => setCopiedPassLink(false), 1800);
    }
  };

  useEffect(() => {
    if (!pendingAutoPrintTicket) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      setPendingAutoPrintTicket(null);
      window.print();
    }, 120);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [pendingAutoPrintTicket]);

  const verifiedEval = useMemo(() => {
    if (!verifiedTicket) return null;
    const drawObj = draws.find(
      (d) => d.id === verifiedTicket.drawId || d.drawCode === verifiedTicket.drawCode
    );
    const drawNums = new Set(drawObj?.drawnNumbers || []);
    const matched =
      verifiedTicket.matchedNumbers.length > 0
        ? verifiedTicket.matchedNumbers
        : verifiedTicket.selectedNumbers.filter((n) => drawNums.has(n));
    const payout = calculateKenoPayout(
      verifiedTicket.spotCount,
      matched.length,
      verifiedTicket.stakeCards ?? 2
    );
    return {
      matchedSet: new Set(matched),
      matchCount: matched.length,
      multiplier: verifiedTicket.payoutMultiplier ?? payout.multiplier,
      payoutCards: verifiedTicket.payoutCards ?? payout.payoutCards,
    };
  }, [verifiedTicket, draws]);

  const handleRedeemVerified = async () => {
    if (!profile || !verifiedTicket) return;
    setRedeemingQr(true);
    setVerifyError(null);
    try {
      const updated = await redeemDigitalTicket(profile, verifiedTicket);
      setVerifiedTicket(updated);
    } catch (err) {
      setVerifyError(err instanceof Error ? err.message : 'Unable to redeem ticket.');
    } finally {
      setRedeemingQr(false);
    }
  };

  const canOpenStore = role === 'admin';
  const isOwner = role === 'owner';
  const maskedHeaderId = (
    profile?.userCode || (profile?.uid ? `NXP-${profile.uid.slice(0, 6).toUpperCase()}` : '—')
  ).replace(/[^0-9A-Za-z-—]/g, '');

  return (
    <>
      <div
        className={`no-print relative min-h-screen text-slate-100 overflow-x-hidden ${isOperatorSession ? 'pb-20' : 'pb-8'}`}
        style={{
          background:
            'radial-gradient(circle at 50% 0%, rgba(0, 168, 89, 0.12) 0%, #11171A 48%, #0C1114 100%)',
        }}
      >
        <div className="relative z-10 max-w-lg mx-auto px-3 pt-2.5 space-y-2.5">
          {/* Top Header: Big Glowing NexaPlayKeno Brand + Quick Actions */}
          <header className="relative space-y-2 pt-0.5 pb-0.5">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0 shrink overflow-visible py-0.5">
                <NexaPlayLogo
                  brandName={activeClient?.brandName || settings.brandName || 'NexaPlayKeno'}
                  variant={settings.logoVariant}
                  accentColor={ownerAccentHex}
                  goldColor={ownerGoldHex}
                  size="md"
                />
              </div>

              <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
                <button
                  type="button"
                  onClick={handleManualRefresh}
                  aria-label="Refresh"
                  title="Refresh"
                  className="relative w-9 h-9 flex items-center justify-center rounded-lg hover:bg-white/10 text-slate-200 cursor-pointer shrink-0"
                >
                  <RefreshCw
                    className={`w-[18px] h-[18px] ${refreshingData ? 'animate-spin text-[#00A859]' : 'text-slate-200'}`}
                  />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setNotifOpen((prev) => !prev);
                  }}
                  aria-label="Notifications"
                  className="relative w-9 h-9 flex items-center justify-center rounded-lg hover:bg-white/10 text-slate-200 cursor-pointer shrink-0"
                >
                  <Bell className="w-[18px] h-[18px] sm:w-5 sm:h-5 text-[#D4AF37]" />
                  {unreadNotifCount > 0 && (
                    <span className="absolute top-0.5 right-0.5 min-w-[16px] h-[16px] px-1 rounded-full bg-emerald-500 text-slate-950 font-mono text-[10px] font-extrabold flex items-center justify-center">
                      {unreadNotifCount}
                    </span>
                  )}
                </button>

                {isOperatorSession ? (
                  <button
                    type="button"
                    onClick={() => setMenuOpen((prev) => !prev)}
                    aria-label="Menu"
                    style={{ color: '#00A859' }}
                    className="relative w-9 h-9 flex items-center justify-center rounded-lg hover:bg-white/10 cursor-pointer shrink-0"
                  >
                    {menuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      setHelpOpen(true);
                    }}
                    aria-label="Rules and Payouts"
                    title="Rules & Payouts"
                    style={{ color: '#00A859' }}
                    className="relative w-9 h-9 flex items-center justify-center rounded-lg hover:bg-white/10 cursor-pointer shrink-0"
                  >
                    <HelpCircle className="w-5 h-5" />
                  </button>
                )}
              </div>
            </div>

            {/* Balance Bar directly beneath the glowing logo */}
            <div className="flex items-center justify-between gap-2 px-1 py-1.5 border-y border-white/10">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-mono text-slate-300 truncate">
                <ShieldCheck className="w-3.5 h-3.5 text-[#00A859] shrink-0" />
                <span className="truncate">ID: {maskedHeaderId}</span>
              </span>

              <button
                type="button"
                onClick={() => openAccountModal('deposit')}
                title="Account Balance · Deposit / Withdraw"
                className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1 rounded-xl border border-emerald-500/45 bg-[#10261D] hover:bg-[#153226] transition-colors cursor-pointer whitespace-nowrap shrink-0 shadow-sm"
              >
                <Wallet className="w-3.5 h-3.5 text-[#00A859] shrink-0" />
                <span className="font-mono text-xs sm:text-sm font-extrabold text-white tabular-nums">
                  {formatEtbDisplay(displayBalanceEtb)}{' '}
                  <span className="text-[10px] font-bold text-[#34D399]">ETB</span>
                </span>
              </button>
            </div>



            {isOperatorSession && menuOpen && (
              <div className="absolute right-0 top-11 z-40 w-56 rounded-xl border border-white/15 bg-[#12181B] shadow-2xl p-2.5 space-y-1.5 text-xs">
                <div className="pb-2 border-b border-white/10 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-white truncate">{profile?.displayName || 'Player'}</p>
                    <p className="text-[11px] font-mono text-emerald-300 truncate">
                      {!effectiveWalletMode ? `Branch: ${displayBalanceEtb.toFixed(2)} ETB` : `${displayBalanceEtb.toFixed(2)} ETB`}
                    </p>
                    {!effectiveWalletMode && (
                      <p className="text-[10px] font-mono text-amber-300 truncate">
                        Wallet: {personalEtb.toFixed(2)} ETB
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setMenuOpen(false)}
                    aria-label="Close menu"
                    className="p-1 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {canGoBack && (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      goBack();
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-white/5 text-slate-200 cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    <span>Back</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    openAccountModal('deposit');
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-200 font-bold cursor-pointer"
                >
                  <ArrowDownToLine className="w-4 h-4" />
                  <span>Deposit</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    openAccountModal('withdraw');
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-lg bg-[#D4AF37]/15 hover:bg-[#D4AF37]/25 text-[#FDE68A] font-bold cursor-pointer"
                >
                  <ArrowUpFromLine className="w-4 h-4" />
                  <span>Withdraw</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setActiveSection('tv');
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-white/5 text-emerald-200 font-semibold cursor-pointer"
                >
                  <Tv className="w-4 h-4" />
                  <span>TV</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setHelpOpen(true);
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-white/5 text-slate-200 cursor-pointer"
                >
                  <HelpCircle className="w-4 h-4 text-cyan-400" />
                  <span>Payouts</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    handleManualRefresh();
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-white/5 text-slate-200 cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4 text-[#D4AF37]" />
                  <span>Refresh</span>
                </button>

                {isOperatorSession && (
                  <div className="pt-1 border-t border-white/10 space-y-1">
                    {isOwner && linkEntryType === 'direct' && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setMenuOpen(false);
                            setPlayerPreviewMode(false);
                            setActiveSection('approve');
                          }}
                          className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200 font-bold cursor-pointer"
                        >
                          <span className="flex items-center gap-2">
                            <UserCheck className="w-4 h-4 text-emerald-400" />
                            <span>Approve</span>
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setMenuOpen(false);
                            setPlayerPreviewMode(false);
                            setActiveSection('admin');
                          }}
                          className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg hover:bg-white/5 text-slate-200 font-semibold cursor-pointer"
                        >
                          <span className="flex items-center gap-2">
                            <Shield className="w-4 h-4 text-emerald-400" />
                            <span>Admin Console</span>
                          </span>
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        setNewTicketModalOpen(true);
                      }}
                      className="w-full flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-white/5 text-white font-semibold cursor-pointer"
                    >
                      <Ticket className="w-4 h-4 text-[#D4AF37]" />
                      <span>New Ticket</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        setActiveSection('broadcast');
                      }}
                      className="w-full flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-white/5 text-cyan-200 cursor-pointer"
                    >
                      <Radio className="w-4 h-4" />
                      <span>Broadcast</span>
                    </button>
                    {tickets[0] && (
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          setSelectedTicketForPrint(tickets[0]);
                          setActiveSection('print');
                        }}
                        className="w-full flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-white/5 text-slate-200 cursor-pointer"
                      >
                        <Printer className="w-4 h-4 text-[#D4AF37]" />
                        <span>Print</span>
                      </button>
                    )}
                    {(canOpenStore || (isOwner && linkEntryType === 'direct')) && (
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          setPlayerPreviewMode(false);
                          setActiveSection('store');
                        }}
                        className="w-full flex items-center gap-2 px-3 py-2 rounded-lg bg-amber-500/10 text-amber-200 font-semibold cursor-pointer"
                      >
                        <Store className="w-4 h-4" />
                        <span>Store</span>
                      </button>
                    )}
                    {isOwner && linkEntryType === 'direct' && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setMenuOpen(false);
                            setPlayerPreviewMode(false);
                            setActiveSection('dashboard');
                          }}
                          className="w-full flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-white/5 text-slate-200 cursor-pointer"
                        >
                          <LayoutDashboard className="w-4 h-4 text-emerald-400" />
                          <span>Dashboard</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setMenuOpen(false);
                            setPlayerPreviewMode(false);
                            setActiveSection('owner');
                          }}
                          className="w-full flex items-center gap-2 px-3 py-2 rounded-lg bg-amber-500/10 text-amber-200 font-semibold cursor-pointer"
                        >
                          <Crown className="w-4 h-4" />
                          <span>Owner</span>
                        </button>
                      </>
                    )}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => void signOutUser()}
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-red-500/10 text-red-300 cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Sign Out</span>
                </button>
              </div>
            )}
          </header>

          {/* Live Active Players Strip (real round participants only, zero mock data) */}
          <div className="rounded-xl border border-white/10 bg-[#121C20]/90 px-3 py-2 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
              <div className="flex items-center gap-2">
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    activePlayersSummary.playerCount > 0
                      ? 'bg-[#00E676] animate-pulse shadow-[0_0_8px_rgba(0,230,118,0.8)]'
                      : 'bg-amber-400/80'
                  }`}
                />
                <Users className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span className="font-bold text-white">
                  {activePlayersSummary.playerCount} Playing Now
                </span>
              </div>
              <div className="flex items-center gap-2 text-slate-300">
                <span>
                  <strong className="text-emerald-300">{activePlayersSummary.ticketCount}</strong>{' '}
                  {activePlayersSummary.ticketCount === 1 ? 'Ticket' : 'Tickets'}
                </span>
                {activePlayersSummary.totalPotEtb > 0 && (
                  <>
                    <span className="text-slate-600">·</span>
                    <span className="text-[#FDE68A] font-bold">
                      {formatEtbDisplay(activePlayersSummary.totalPotEtb)} ETB
                    </span>
                  </>
                )}
              </div>
            </div>

            {activePlayersSummary.players.length === 0 ? (
              <p className="text-[11px] text-amber-200/85">
                Waiting for players — pick numbers 1–80 to start the countdown.
              </p>
            ) : (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                {activePlayersSummary.players.slice(0, 14).map((p, idx) => (
                  <span
                    key={`${p.label}-${idx}`}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border font-mono text-[10px] font-bold whitespace-nowrap shrink-0 tabular-nums ${
                      p.isMe
                        ? 'border-emerald-400/55 bg-emerald-500/20 text-emerald-100'
                        : 'border-white/10 bg-[#0C1317] text-slate-200'
                    }`}
                  >
                    <span>{p.label}</span>
                    <span className="text-slate-400">
                      {p.ticketsCount > 1 ? `×${p.ticketsCount}` : `${formatEtbDisplay(p.stakeCards / ratePerEtb)} ETB`}
                    </span>
                  </span>
                ))}
                {activePlayersSummary.players.length > 14 && (
                  <span className="text-[10px] font-mono text-slate-400 whitespace-nowrap shrink-0 px-1">
                    +{activePlayersSummary.players.length - 14} more
                  </span>
                )}
              </div>
            )}
          </div>

          {activePaymentAlert && (
            <div
              className={`rounded-xl border px-3.5 py-2.5 flex items-start justify-between gap-2.5 text-xs shadow-lg ${
                activePaymentAlert.title.includes('Rejected')
                  ? 'border-rose-500/45 bg-rose-500/15 text-rose-100'
                  : activePaymentAlert.title.startsWith('Admin Reply')
                    ? 'border-sky-500/45 bg-sky-500/15 text-sky-100'
                    : 'border-emerald-500/45 bg-emerald-500/15 text-emerald-100'
              }`}
            >
              <div className="min-w-0 space-y-0.5">
                <p className="font-extrabold">{activePaymentAlert.title}</p>
                <p className="text-[11px] opacity-90 break-words">{activePaymentAlert.message}</p>
              </div>
              <button
                type="button"
                onClick={() => handleMarkNotifRead(activePaymentAlert)}
                aria-label="Dismiss alert"
                className="p-1 rounded-lg hover:bg-white/10 shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Top Theater: Choose 10 numbers + 60s Countdown OR Live 20-Ball Theater */}
          {!isDrawStage ? (
            <section className="space-y-2">
              {rawDrawInProgress && liveDrawnNumbers.length > 0 && liveDrawnNumbers.length < 20 && (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-mono text-emerald-200">
                  <span className="inline-flex items-center gap-1.5 truncate">
                    <span className="w-2 h-2 rounded-full bg-[#00E676] animate-pulse shrink-0" />
                    <span className="truncate">Live draw: {liveDrawnNumbers.length}/20 balls</span>
                  </span>
                  <span className="text-amber-200 font-semibold whitespace-nowrap shrink-0">
                    Pick 1–80 below
                  </span>
                </div>
              )}
              {selectedNumbers.length === 0 ? (
                <div className="flex items-center justify-between gap-2.5 px-0.5 py-0.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      style={{
                        borderColor: '#00A859',
                        boxShadow: '0 0 18px rgba(0, 168, 89, 0.35)',
                      }}
                      className="w-10 h-10 sm:w-11 sm:h-11 rounded-full border-4 bg-[#101619] flex items-center justify-center shrink-0"
                    >
                      <span className="font-mono text-sm sm:text-base font-extrabold text-white tabular-nums">
                        10
                      </span>
                    </div>
                    <div className="min-w-0">
                      <h1 className="text-sm sm:text-base font-display font-bold text-white leading-tight truncate">
                        Choose 10 numbers
                      </h1>
                      <p className="text-[11px] sm:text-xs text-[#34D399] font-medium">
                        From 1 to 80
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <LivePlayCountdown
                      align="end"
                      targetDraw={pickableTargetDraw}
                      overrideTargetMs={
                        pickableTargetDraw
                          ? getEffectiveRoundTargetMs(
                              pickableTargetDraw,
                              (pickableTargetDraw.totalTickets ?? 0) > 0
                            )
                          : null
                      }
                      hasBets={Boolean(
                        pickableTargetDraw &&
                          ((pickableTargetDraw.totalTickets ?? 0) > 0 ||
                            hasUserTicketInDraw(pickableTargetDraw) ||
                            Boolean(optimisticTargetsByDrawId[pickableTargetDraw.id]) ||
                            publicBetFeed.some(
                              (f) =>
                                (f.drawId === pickableTargetDraw.id ||
                                  f.drawCode === pickableTargetDraw.drawCode) &&
                                f.status !== 'Voided'
                            ))
                      )}
                    />
                    <button
                      type="button"
                      onClick={handleQuickPickFour}
                      title="Quick Pick 4"
                      aria-label="Quick Pick 4"
                      className="w-9 h-9 rounded-full border border-white/25 bg-[#1B2226] hover:bg-[#242D32] flex items-center justify-center cursor-pointer shrink-0"
                    >
                      <span className="grid grid-cols-2 gap-1">
                        <span className="w-1.5 h-1.5 rounded-full border border-white/80" />
                        <span className="w-1.5 h-1.5 rounded-full border border-white/80" />
                        <span className="w-1.5 h-1.5 rounded-full border border-white/80" />
                        <span className="w-1.5 h-1.5 rounded-full border border-white/80" />
                      </span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 px-0.5">
                    <span className="text-xs font-semibold text-slate-300">
                      Selected <span className="font-mono text-white font-bold">{selectedNumbers.length}/10</span>
                    </span>
                    <LivePlayCountdown
                      align="end"
                      targetDraw={pickableTargetDraw}
                      overrideTargetMs={
                        pickableTargetDraw
                          ? getEffectiveRoundTargetMs(
                              pickableTargetDraw,
                              (pickableTargetDraw.totalTickets ?? 0) > 0
                            )
                          : null
                      }
                      hasBets={Boolean(
                        pickableTargetDraw &&
                          ((pickableTargetDraw.totalTickets ?? 0) > 0 ||
                            hasUserTicketInDraw(pickableTargetDraw) ||
                            Boolean(optimisticTargetsByDrawId[pickableTargetDraw.id]) ||
                            publicBetFeed.some(
                              (f) =>
                                (f.drawId === pickableTargetDraw.id ||
                                  f.drawCode === pickableTargetDraw.drawCode) &&
                                f.status !== 'Voided'
                            ))
                      )}
                    />
                  </div>
                  <div className="rounded-lg bg-[#1A2125] border border-white/10 px-2.5 py-2 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1 min-w-0">
                        {selectedNumbers.map((n) => (
                          <button
                            key={n}
                            type="button"
                            onClick={() => toggleNumber(n)}
                            className="h-7 min-w-[28px] px-1.5 rounded bg-[#2B353B] hover:bg-[#354148] text-white font-mono text-xs font-extrabold tabular-nums cursor-pointer"
                          >
                            {n}
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedNumbers([])}
                        aria-label="Clear selection"
                        className="p-1 rounded bg-white/5 hover:bg-white/15 text-slate-400 hover:text-white cursor-pointer shrink-0"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    {selectedNumbers.length > 0 && (
                      <div className="pt-1 border-t border-white/10">
                        <CardPayoutTable
                          selectedNumbers={selectedNumbers}
                          stakeCards={Math.max(1, Math.round(stakeEtb * ratePerEtb))}
                          ratePerEtb={ratePerEtb}
                        />
                      </div>
                    )}
                  </div>
                </div>
              )}
            </section>
          ) : (
            <section
              style={{
                background:
                  'radial-gradient(circle at 50% 45%, rgba(0, 168, 89, 0.34) 0%, rgba(14, 22, 24, 0.98) 65%, #11171A 100%)',
              }}
              className="rounded-2xl px-3.5 py-4 space-y-3.5 relative overflow-hidden border border-[#D4AF37]/30 shadow-2xl"
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                style={{
                  background:
                    'radial-gradient(circle at 50% 44%, rgba(0, 168, 89, 0.24) 0%, rgba(9, 16, 18, 0.65) 64%, rgba(7, 11, 13, 0.9) 100%)',
                }}
              />

              {/* Clean Top Status Line + Precision 20-Ball Progress Track */}
              <div className="relative z-10 space-y-2 pb-1">
                <div className="flex items-center justify-between gap-2 text-xs font-mono tabular-nums">
                  <div className="flex items-center gap-2">
                    {isOperatorSession && (
                      <button
                        type="button"
                        onClick={() => setHelpOpen(true)}
                        aria-label="Rules and Fairness"
                        className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 text-slate-200 flex items-center justify-center cursor-pointer"
                      >
                        <HelpCircle className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <span className="font-bold text-white">
                      {showCompletionSummary
                        ? '20 / 20 Result'
                        : activeBallIndex >= 0
                          ? `Ball ${String(activeBallIndex + 1).padStart(2, '0')} / 20`
                          : effectiveSettledCount > 0
                            ? `Ball ${String(effectiveSettledCount).padStart(2, '0')} / 20`
                            : 'Starting Draw'}
                    </span>
                  </div>
                  <span className="font-bold text-[#FDE68A]">
                    {showCompletionSummary
                      ? '40s / 40s · Settled'
                      : activeBallIndex >= 0 && activeBallIndex + 1 < 20
                        ? `${String(drawElapsedSeconds).padStart(2, '0')}s / 40s · Next #${String(activeBallIndex + 2).padStart(2, '0')}`
                        : activeBallIndex === 19
                          ? `${String(drawElapsedSeconds).padStart(2, '0')}s / 40s · #20`
                          : effectiveSettledCount < 20
                            ? `${String(drawElapsedSeconds).padStart(2, '0')}s / 40s · Next #${String(effectiveSettledCount + 1).padStart(2, '0')}`
                            : '40s / 40s · Finalizing'}
                  </span>
                </div>
                <div className="h-1 w-full rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-500 ease-out"
                    style={{
                      width: `${Math.min(100, ((activeBallIndex >= 0 ? activeBallIndex + 1 : effectiveSettledCount) / 20) * 100)}%`,
                      background: 'linear-gradient(90deg, #00A859 0%, #34D399 65%, #D4AF37 100%)',
                    }}
                  />
                </div>
              </div>

              {/* 10-Column Ordered 2x10 Rack (Strictly Empty Dark Pockets Before Balls Land) */}
              <div className="relative z-10 grid grid-cols-10 gap-1 sm:gap-1.5 justify-items-center pt-0.5 min-h-[72px] sm:min-h-[82px]">
                {Array.from({ length: 20 }, (_, idx) => {
                  const ball = rackBalls[idx];
                  if (ball === undefined) {
                    const isGlidingTarget = idx === activeBallIndex && activeRevealPhase === 'gliding';
                    const isActiveNext =
                      idx === (activeBallIndex >= 0 ? activeBallIndex : effectiveSettledCount) &&
                      idx < 20;
                    return (
                      <span
                        key={`rack-empty-${idx}`}
                        ref={(el) => {
                          rackSlotRefs.current[idx] = el;
                        }}
                        aria-label={`Empty slot ${idx + 1}`}
                        className={`w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center border transition-all duration-300 ${
                          isGlidingTarget
                            ? 'border-[#34D399] bg-emerald-500/20 shadow-[inset_0_2px_6px_rgba(0,0,0,0.6),0_0_14px_rgba(52,211,153,0.65)] scale-105'
                            : isActiveNext
                              ? 'border-[#D4AF37]/80 border-dashed bg-[#D4AF37]/10 shadow-[inset_0_2px_6px_rgba(0,0,0,0.7)]'
                              : 'border-white/12 bg-[#070D0F]/92 shadow-[inset_0_2px_6px_rgba(0,0,0,0.88)]'
                        }`}
                      />
                    );
                  }
                  const isUserHit = myRoundSelectedSet.has(ball);
                  const isFirstBall = idx === 0;
                  const isNewest = idx === rackBalls.length - 1;
                  return (
                    <span
                      key={`rack-${displayDraw?.id || 'live'}-${idx}-${ball}`}
                      ref={(el) => {
                        rackSlotRefs.current[idx] = el;
                      }}
                      style={
                        isUserHit
                          ? {
                              background:
                                'radial-gradient(circle at 30% 24%, #D1FAE5 0%, #00A859 46%, #064E3B 100%)',
                              borderColor: '#A7F3D0',
                              boxShadow:
                                '0 3px 12px rgba(0, 168, 89, 0.58), inset 0 2px 3px rgba(255,255,255,0.48), inset 0 -3px 5px rgba(0,0,0,0.4)',
                            }
                          : isFirstBall
                            ? {
                                background:
                                  'radial-gradient(circle at 30% 24%, #FEF9C3 0%, #D4AF37 52%, #78350F 100%)',
                                borderColor: '#FEF3C7',
                                boxShadow:
                                  '0 3px 10px rgba(212, 175, 55, 0.52), inset 0 2px 3px rgba(255,255,255,0.58), inset 0 -3px 5px rgba(0,0,0,0.35)',
                              }
                            : {
                                background:
                                  'radial-gradient(circle at 30% 24%, #647D8C 0%, #213038 56%, #0A1014 100%)',
                                boxShadow: isNewest
                                  ? '0 0 12px rgba(0, 168, 89, 0.65), inset 0 2px 2.5px rgba(255,255,255,0.35), inset 0 -3px 5px rgba(0,0,0,0.55)'
                                  : '0 2px 6px rgba(0,0,0,0.55), inset 0 1.5px 2px rgba(255,255,255,0.24), inset 0 -2px 4px rgba(0,0,0,0.5)',
                              }
                      }
                      className={`keno-pocket-settle relative w-8 h-8 sm:w-9 sm:h-9 rounded-full text-xs sm:text-sm font-mono font-extrabold flex items-center justify-center tabular-nums border ${
                        isFirstBall && !isUserHit
                          ? 'text-slate-950'
                          : isNewest
                            ? 'border-[#34D399] text-white'
                            : 'border-white/50 text-white'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute top-[2px] left-[5px] w-2.5 h-1 rounded-full bg-white/30 -rotate-25"
                      />
                      <span className="relative">{ball}</span>
                    </span>
                  );
                })}
              </div>

              {/* Center Live Studio Air-Mix Chamber OR 5-Second 20/20 Results Summary */}
              {!showCompletionSummary ? (
                <div className="relative z-20 flex flex-col items-center justify-center py-1.5 gap-2 min-h-[186px]">
                  {(() => {
                    const isFirstDraw = activeBallIndex === 0;
                    const isHeroHit =
                      activeBallNumber !== null && myRoundSelectedSet.has(activeBallNumber);
                    const ordNum =
                      activeBallIndex >= 0 ? activeBallIndex + 1 : effectiveSettledCount;
                    const nextOrd =
                      activeBallIndex >= 0 ? activeBallIndex + 2 : effectiveSettledCount + 1;
                    const isGliding =
                      activeRevealPhase === 'gliding' && glideFlightDelta !== null;

                    return (
                      <>
                        <div className="relative flex items-center justify-center w-36 h-36 sm:w-40 sm:h-40">
                          {/* Glass Studio Air-Chamber Outer Bezel & Precision Progress Arc */}
                          <div
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-1.5 rounded-full border border-white/15 bg-gradient-to-b from-white/[0.06] via-transparent to-black/45 shadow-[inset_0_0_24px_rgba(0,168,89,0.18),0_10px_28px_rgba(0,0,0,0.45)]"
                          />
                          <div
                            aria-hidden="true"
                            className="keno-chamber-spin pointer-events-none absolute inset-3 rounded-full border border-dashed border-[#D4AF37]/25"
                          />
                          {activeBallNumber !== null && (
                            <svg
                              key={`ring-${currentDrawId}-${activeBallIndex}`}
                              viewBox="0 0 120 120"
                              className="absolute inset-0 w-full h-full -rotate-90 pointer-events-none"
                              aria-hidden="true"
                            >
                              <circle
                                cx="60"
                                cy="60"
                                r="55"
                                fill="none"
                                stroke="rgba(255,255,255,0.1)"
                                strokeWidth="3.5"
                              />
                              <circle
                                cx="60"
                                cy="60"
                                r="55"
                                fill="none"
                                stroke={isHeroHit || isFirstDraw ? '#D4AF37' : '#00A859'}
                                strokeWidth="3.5"
                                strokeLinecap="round"
                                strokeDasharray="346"
                                className="keno-ring-fill"
                              />
                            </svg>
                          )}

                          {activeBallNumber === null ? (
                            /* Atmospheric Live Chamber Waiting State (Zero Fake Numbers) */
                            <div className="relative w-28 h-28 sm:w-32 sm:h-32 rounded-full border-2 border-[#00A859]/55 bg-[#081216]/90 flex items-center justify-center overflow-hidden shadow-[inset_0_4px_18px_rgba(0,0,0,0.85)]">
                              <span
                                aria-hidden="true"
                                className="keno-ambient-float-a absolute w-8 h-8 rounded-full border border-white/20 bg-gradient-to-br from-emerald-400/25 to-slate-900/70"
                              />
                              <span
                                aria-hidden="true"
                                className="keno-ambient-float-b absolute w-6 h-6 rounded-full border border-[#D4AF37]/25 bg-gradient-to-br from-amber-300/25 to-slate-900/70"
                              />
                              <span className="relative font-mono text-2xl font-extrabold tracking-widest text-emerald-200/80">
                                ••
                              </span>
                            </div>
                          ) : (
                            /* Single Continuous 3D Sphere: Emerges Big in Center -> Glides Smoothly Into Ordered Slot */
                            <div
                              ref={stageHeroRef}
                              key={`hero-${currentDrawId}-${activeBallIndex}-${activeBallNumber}`}
                              style={{
                                ...(isFirstDraw
                                  ? {
                                      background:
                                        'radial-gradient(circle at 30% 22%, #FEF9C3 0%, #F59E0B 38%, #00A859 78%, #064E3B 100%)',
                                      borderColor: '#FDE68A',
                                      boxShadow:
                                        '0 12px 34px rgba(245, 158, 11, 0.55), inset 0 4px 10px rgba(255,255,255,0.52), inset 0 -10px 18px rgba(0,0,0,0.45)',
                                    }
                                  : isHeroHit
                                    ? {
                                        background:
                                          'radial-gradient(circle at 30% 22%, #D1FAE5 0%, #00A859 50%, #064E3B 100%)',
                                        borderColor: '#A7F3D0',
                                        boxShadow:
                                          '0 12px 32px rgba(0, 168, 89, 0.62), inset 0 4px 10px rgba(255,255,255,0.52), inset 0 -10px 18px rgba(0,0,0,0.48)',
                                      }
                                    : {
                                        background:
                                          'radial-gradient(circle at 30% 22%, #7491A1 0%, #1F2E36 52%, #070C0E 100%)',
                                        borderColor: '#00A859',
                                        boxShadow:
                                          '0 12px 28px rgba(0, 168, 89, 0.42), inset 0 4px 9px rgba(255,255,255,0.34), inset 0 -10px 18px rgba(0,0,0,0.62)',
                                      }),
                                ...(isGliding && glideFlightDelta
                                  ? {
                                      transform: glideArmed
                                        ? `translate3d(${glideFlightDelta.dx}px, ${glideFlightDelta.dy}px, 0) scale(${glideFlightDelta.scale})`
                                        : 'translate3d(0px, 0px, 0) scale(1)',
                                      transition:
                                        'transform 1450ms cubic-bezier(0.25, 0.78, 0.3, 1), box-shadow 1450ms ease',
                                      willChange: 'transform',
                                      zIndex: 40,
                                    }
                                  : { zIndex: 30 }),
                              }}
                              className={`relative rounded-full border-4 flex items-center justify-center overflow-hidden ${
                                isFirstDraw
                                  ? 'w-32 h-32 sm:w-36 sm:h-36'
                                  : 'w-28 h-28 sm:w-32 sm:h-32'
                              } ${
                                activeRevealPhase === 'spotlight'
                                  ? isFirstDraw
                                    ? 'keno-first-ball-burst'
                                    : 'keno-ball-emerge'
                                  : ''
                              }`}
                            >
                              <span
                                aria-hidden="true"
                                className="pointer-events-none absolute top-2.5 left-4 w-9 h-4 rounded-full bg-white/30 blur-[1px] -rotate-25"
                              />
                              <span
                                aria-hidden="true"
                                className="pointer-events-none absolute inset-2.5 rounded-full border border-white/15"
                              />
                              <span
                                className={`relative font-mono font-extrabold tabular-nums drop-shadow-[0_2px_6px_rgba(0,0,0,0.65)] ${
                                  isFirstDraw
                                    ? 'text-6xl sm:text-7xl text-white'
                                    : 'text-5xl sm:text-6xl text-white'
                                }`}
                              >
                                {activeBallNumber}
                              </span>
                            </div>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs font-mono tabular-nums">
                          {isHeroHit && activeBallNumber !== null ? (
                            <span className="font-extrabold text-[#FDE68A]">
                              MATCH! #{activeBallNumber}
                            </span>
                          ) : activeBallNumber !== null ? (
                            <span className="text-slate-200 font-semibold">
                              Ball #{ordNum}: <strong className="text-white">{activeBallNumber}</strong>
                            </span>
                          ) : (
                            <span className="text-emerald-300 font-semibold">
                              {effectiveSettledCount === 0
                                ? 'Drawing Ball #1...'
                                : `Ready for #${Math.min(20, effectiveSettledCount + 1)}...`}
                            </span>
                          )}
                          {activeBallNumber !== null && nextOrd <= 20 && (
                            <>
                              <span className="text-slate-500" aria-hidden="true">·</span>
                              <span className="text-emerald-300 font-semibold">
                                Coming Next: #{nextOrd}
                              </span>
                            </>
                          )}
                          {activeBallNumber !== null && ordNum === 20 && (
                            <>
                              <span className="text-slate-500" aria-hidden="true">·</span>
                              <span className="text-[#FDE68A] font-semibold">
                                Placing Ball #20...
                              </span>
                            </>
                          )}
                        </div>
                      </>
                    );
                  })()}
                </div>
              ) : (
                <div className="relative z-10 flex flex-col items-center justify-center py-2.5 gap-2 keno-suuraa-reveal">
                  {myRoundWinSummary.totalWonCards > 0 ? (
                    <>
                      <button
                        type="button"
                        onClick={() => myRoundWinSummary.topTicket && setModalTicket(myRoundWinSummary.topTicket)}
                        className="flex flex-col items-center gap-1.5 text-center cursor-pointer group px-4 py-3 rounded-2xl border border-[#D4AF37]/55 bg-[#0E241A] shadow-xl w-full max-w-xs"
                      >
                        <svg viewBox="0 0 96 76" className="w-16 h-14" aria-hidden="true">
                          <defs>
                            <linearGradient id="kenoTrophyGold" x1="0" y1="0" x2="1" y2="1">
                              <stop offset="0%" stopColor="#FEF08A" />
                              <stop offset="55%" stopColor="#D4AF37" />
                              <stop offset="100%" stopColor="#92400E" />
                            </linearGradient>
                          </defs>
                          <circle cx="48" cy="36" r="32" fill="rgba(0, 168, 89, 0.22)" stroke="#34D399" strokeWidth="1.5" strokeDasharray="3 3" />
                          <path d="M32 16h32v14c0 10-7 18-16 18s-16-8-16-18V16z" fill="url(#kenoTrophyGold)" />
                          <path d="M32 20h-9c0 9 4 14 9 14M64 20h9c0 9-4 14-9 14" fill="none" stroke="#FDE68A" strokeWidth="3" strokeLinecap="round" />
                          <rect x="44" y="48" width="8" height="10" rx="2" fill="#D4AF37" />
                          <rect x="35" y="58" width="26" height="6" rx="3" fill="#00A859" stroke="#A7F3D0" strokeWidth="1" />
                          <polygon points="48,22 50.5,28 57,28.5 52,32.5 53.5,39 48,35.5 42.5,39 44,32.5 39,28.5 45.5,28" fill="#064E3B" />
                        </svg>
                        <span className="font-display text-2xl sm:text-3xl font-extrabold tracking-wider text-[#34D399] group-hover:brightness-110 tabular-nums">
                          WON +{formatEtbDisplay(myRoundWinSummary.totalWonEtb)} ETB
                        </span>
                        <span className="text-[11px] font-mono font-bold text-[#FDE68A]">
                          20 / 20 · {myRoundWinSummary.bestHits}/{myRoundWinSummary.bestSpots} Hits ·{' '}
                          {isPlayerWalletMode || holderMode === 'wallet' || holderMode === 'self'
                            ? myRoundWinSummary.allWinningSettled
                              ? 'Added to Account'
                              : 'Crediting...'
                            : 'Tap for Ticket'}
                        </span>
                        <div className="flex flex-wrap items-center justify-center gap-2 pt-1 text-[11px] font-mono tabular-nums">
                          <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold">
                            Winners: {roundOutcomeSummary.winnersCount}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-white/10 text-slate-300 font-semibold">
                            No Match: {roundOutcomeSummary.nonWinnersCount}
                          </span>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => dismissCompletedRound(displayDraw?.id)}
                        className="px-3.5 py-1.5 rounded-lg bg-[#00A859] hover:brightness-110 text-xs font-bold text-white cursor-pointer"
                      >
                        New Game
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => dismissCompletedRound(displayDraw?.id)}
                      className="flex flex-col items-center gap-1.5 text-center px-4 py-3 rounded-2xl border border-emerald-500/35 bg-[#0C1915]/90 hover:border-emerald-400/60 shadow-xl cursor-pointer w-full max-w-xs"
                    >
                      <svg viewBox="0 0 96 68" className="w-[64px] h-12" aria-hidden="true">
                        <circle cx="48" cy="34" r="28" fill="rgba(0, 168, 89, 0.2)" stroke="#00A859" strokeWidth="2.5" />
                        <circle cx="48" cy="34" r="21" fill="none" stroke="#34D399" strokeWidth="1.2" strokeDasharray="4 3" />
                        <path d="M36 34l8 8 16-16" fill="none" stroke="#34D399" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                      <span className="font-display text-xl sm:text-2xl font-extrabold tracking-[0.14em] text-[#34D399]">
                        20 / 20 RESULT
                      </span>
                      <div className="flex flex-wrap items-center justify-center gap-2 text-[11px] font-mono tabular-nums">
                        <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold">
                          Winners: {roundOutcomeSummary.winnersCount}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-rose-500/15 text-rose-200 font-semibold">
                          No Match: {roundOutcomeSummary.nonWinnersCount}
                        </span>
                      </div>
                      {myRoundWinSummary.totalStakeEtb > 0 && (
                        <span className="text-[11px] font-mono font-bold text-rose-300 tabular-nums">
                          Stake -{formatEtbDisplay(myRoundWinSummary.totalStakeEtb)} ETB Deducted
                        </span>
                      )}
                      {roundOutcomeSummary.topWinEtb > 0 && (
                        <span className="text-[11px] font-mono font-bold text-[#FDE68A] tabular-nums">
                          Top Win: +{formatEtbDisplay(roundOutcomeSummary.topWinEtb)} ETB
                        </span>
                      )}
                      <span className="text-[10px] font-mono text-slate-300">
                        {myCurrentRoundTickets.length > 0 ? 'NEXT ROUND STARTING...' : 'NEXT GAME'}
                      </span>
                    </button>
                  )}
                </div>
              )}

            </section>
          )}

          {/* Rules & Fairness Modal Overlay (matches Video 00:30 - 00:35) */}
          {helpOpen && (
            <div className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4">
              <div className="w-full max-w-md rounded-2xl border border-white/15 bg-[#12181B] text-slate-100 overflow-hidden shadow-2xl">
                <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setHelpTab('rules')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                        helpTab === 'rules'
                          ? 'bg-[#00A859] text-white'
                          : 'bg-white/5 text-slate-300 hover:text-white'
                      }`}
                    >
                      RULES
                    </button>
                    <button
                      type="button"
                      onClick={() => setHelpTab('fairness')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                        helpTab === 'fairness'
                          ? 'bg-[#00A859] text-white'
                          : 'bg-white/5 text-slate-300 hover:text-white'
                      }`}
                    >
                      FAIRNESS
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setHelpOpen(false)}
                    aria-label="Close Rules"
                    className="p-1.5 rounded-lg hover:bg-white/10 text-slate-300 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {helpTab === 'rules' ? (
                  <div className="p-4 space-y-3 text-xs max-h-[75vh] overflow-y-auto">
                    <div className="space-y-0.5">
                      <p className="font-mono font-bold text-[#00A859]">RTP: 97%</p>
                      <p className="font-semibold text-white">
                        Max Win - {formatEtbDisplay(500000 / ratePerEtb)} ETB
                      </p>
                    </div>
                    <p className="text-slate-300 leading-relaxed">
                      Keno is a game where the player bets on balls numbered from 1 to 80. During each round, 20 balls are drawn. Red dots show HOT numbers and blue dots show COLD numbers.
                    </p>
                    <div className="space-y-1.5">
                      <p className="font-bold text-white">Payments</p>
                      <div className="overflow-x-auto rounded-lg border border-white/10 bg-black/35">
                        <table className="w-full text-center font-mono text-[10px] border-collapse">
                          <thead>
                            <tr className="border-b border-white/10 text-slate-400">
                              <th className="py-1.5 px-1 text-left pl-2">#</th>
                              {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((spot) => (
                                <th key={spot} className="py-1.5 px-1 font-bold text-white">
                                  {spot}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((hits) => (
                              <tr key={hits} className="border-b border-white/5 last:border-0">
                                <td className="py-1 px-1 text-left pl-2 font-bold text-slate-400">
                                  {hits}
                                </td>
                                {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((spot) => {
                                  const mult = KENO_PAYOUT_TABLE[spot]?.[hits];
                                  return (
                                    <td
                                      key={spot}
                                      className={`py-1 px-0.5 tabular-nums ${
                                        mult ? 'text-white font-semibold' : 'text-slate-600'
                                      }`}
                                    >
                                      {mult ?? ''}
                                    </td>
                                  );
                                })}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="p-4 space-y-3 text-xs">
                    <div className="flex items-center gap-2 text-[#00A859] font-bold">
                      <ShieldCheck className="w-4 h-4" />
                      <span>ABOUT FAIRNESS</span>
                    </div>
                    <p className="text-slate-300 leading-relaxed">
                      Every round outcome is generated with cryptographic randomness using Round ID, Outcome Numbers, and Salt, and validated after all 20 balls complete via SHA512 verification.
                    </p>
                    <div className="rounded-xl bg-black/40 border border-white/10 p-3 space-y-1.5 font-mono text-[11px]">
                      <p className="text-slate-400">
                        Round ID: <span className="text-white">{displayDraw?.drawCode || 'LIVE'}</span>
                      </p>
                      <p className="text-slate-400">
                        Drawn: <span className="text-emerald-300">{liveDrawnNumbers.length} / 20</span>
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Show 1-80 Grid + BET Bar ABOVE tabs when in Betting Countdown Stage (matches Video 00:00), while Live Feed sits below tabs */}
          {subPage === 'game' && !isDrawStage && (
            <>
              <section className="grid grid-cols-10 gap-1 sm:gap-1.5">
                {numbers1to80.map((num) => {
                  const isSelected = selectedSet.has(num);
                  const isAlreadyBet = !isSelected && myRoundSelectedSet.has(num);
                  const isDrawnNow = recentHotSet.has(num);
                  const isHot = !isDrawnNow && historicalHotSet.has(num);
                  const isWarm = !isDrawnNow && !isHot && historicalWarmSet.has(num);
                  return (
                    <button
                      key={num}
                      type="button"
                      onClick={() => toggleNumber(num)}
                      style={
                        isSelected
                          ? {
                              backgroundColor: '#00A859',
                              borderColor: '#34D399',
                            }
                          : isAlreadyBet
                            ? {
                                borderColor: '#00A859',
                                boxShadow: 'inset 0 0 0 1px rgba(0, 168, 89, 0.55)',
                              }
                            : { borderColor: 'rgba(255,255,255,0.16)' }
                      }
                      className={`relative h-11 sm:h-12 rounded-md font-mono text-base sm:text-lg font-extrabold tabular-nums border transition-colors cursor-pointer select-none ${
                        isSelected
                          ? 'text-white shadow-md'
                          : isAlreadyBet
                            ? 'bg-[#173A2B] text-white hover:bg-[#1E4A37]'
                            : 'bg-[#222B30] text-white hover:bg-[#2C383F]'
                      }`}
                    >
                      {!isSelected && (isHot || isWarm) && (
                        <span
                          className={`absolute top-1 right-1 w-1.5 h-1.5 rounded-full ${
                            isHot ? 'bg-rose-500' : 'bg-sky-400'
                          }`}
                        />
                      )}
                      {num}
                    </button>
                  );
                })}
              </section>

              {isOperatorSession && !playerPreviewMode && (
                <section className="rounded-lg border border-white/10 bg-[#141A1D] p-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-slate-200">
                      <UserCheck className="w-3.5 h-3.5 text-[#D4AF37]" />
                      <span>Holder</span>
                    </span>
                    <div className="inline-flex rounded-md border border-white/15 bg-[#0C1113] p-0.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() => {
                          holderTouchedRef.current = true;
                          setHolderMode('wallet');
                          setErrorMsg(null);
                        }}
                        className={`px-2 py-1 rounded font-semibold cursor-pointer ${
                          holderMode === 'wallet' ? 'bg-sky-600 text-white' : 'text-slate-300'
                        }`}
                      >
                        My Account
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          holderTouchedRef.current = true;
                          setHolderMode('self');
                          setErrorMsg(null);
                        }}
                        className={`px-2 py-1 rounded font-semibold cursor-pointer ${
                          holderMode === 'self' ? 'bg-emerald-600 text-white' : 'text-slate-300'
                        }`}
                      >
                        Branch
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          holderTouchedRef.current = true;
                          setHolderMode('customer');
                          setErrorMsg(null);
                        }}
                        className={`px-2 py-1 rounded font-semibold cursor-pointer ${
                          holderMode === 'customer' ? 'bg-[#D4AF37] text-slate-950' : 'text-slate-300'
                        }`}
                      >
                        Customer (Cash)
                      </button>
                    </div>
                  </div>
                  {holderMode === 'customer' && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
                      <select
                        value={selectedPlayerUid}
                        onChange={(e) => {
                          const uid = e.target.value;
                          setSelectedPlayerUid(uid);
                          const matched = selectablePlayers.find((u) => u.uid === uid);
                          if (matched) setCustomerName(matched.displayName);
                        }}
                        aria-label="Customer"
                        className="rounded-md bg-[#0C1113] border border-white/15 px-2.5 py-1.5 text-white"
                      >
                        <option value="">Walk-In Cash ({nextWalkInLabel})</option>
                        {selectablePlayers.map((u) => (
                          <option key={u.uid} value={u.uid}>
                            {u.displayName} ({u.userCode})
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        maxLength={80}
                        placeholder={`Customer Name (auto: ${nextWalkInLabel})`}
                        className="rounded-md bg-[#0C1113] border border-white/15 px-2.5 py-1.5 text-white placeholder:text-slate-500"
                      />
                    </div>
                  )}
                </section>
              )}

              <div className="space-y-2 pt-0.5">
                {isOperatorSession && !hasEnoughCards && (
                  <div className="rounded-lg border border-amber-400/40 bg-amber-500/10 px-2.5 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-amber-100">
                    <span>
                      {`Balance: ${(effectiveWalletMode ? personalRewardCards : cardBalance).toLocaleString()}`}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openAccountModal('deposit')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#D4AF37]/50 bg-[#D4AF37]/20 text-[#FDE68A] font-bold cursor-pointer"
                      >
                        <Wallet className="w-3 h-3" />
                        <span>Deposit</span>
                      </button>
                      {!effectiveWalletMode && isOwnerDirect && targetDraw && targetBranch && (
                        <button
                          type="button"
                          disabled={quickFixing !== null}
                          onClick={() => void handleQuickTopUp()}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#D4AF37] text-slate-950 font-bold cursor-pointer"
                        >
                          <Wallet className="w-3 h-3" />
                          <span>{quickFixing === 'wallet' ? '...' : '+10,000'}</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}

                <section className="grid grid-cols-12 gap-1.5">
                  <div className="col-span-6 flex items-center justify-between rounded-lg bg-[#242B2F] px-2 h-11">
                    <button
                      type="button"
                      onClick={() => handleStepStake(-1)}
                      aria-label="Decrease bet"
                      className="p-2 text-slate-200 hover:text-white cursor-pointer"
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                    <input
                      type="number"
                      min={1}
                      max={maxAllowedStakeEtb}
                      value={stakeInputText}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setStakeInputText(raw);
                        if (raw === '') return;
                        const parsed = Math.floor(Number(raw));
                        if (Number.isFinite(parsed) && parsed >= 1) {
                          const clamped = Math.min(maxAllowedStakeEtb, parsed);
                          setStakeEtb(clamped);
                          if (clamped !== parsed) {
                            setStakeInputText(String(clamped));
                          }
                        }
                      }}
                      onBlur={() => {
                        const parsed = Math.floor(Number(stakeInputText));
                        const next = Number.isFinite(parsed) && parsed >= 1
                          ? Math.min(maxAllowedStakeEtb, parsed)
                          : 1;
                        setStakeEtb(next);
                        setStakeInputText(String(next));
                      }}
                      aria-label="Bet Amount"
                      className="w-16 bg-transparent text-center font-mono text-base font-bold text-white focus:outline-none tabular-nums"
                    />
                    <button
                      type="button"
                      onClick={() => handleStepStake(1)}
                      aria-label="Increase bet"
                      className="p-2 text-slate-200 hover:text-white cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      const typed = Math.floor(Number(stakeInputText));
                      const base = Number.isFinite(typed) && typed >= 1 ? Math.min(maxAllowedStakeEtb, typed) : stakeEtb;
                      const next = Math.min(maxAllowedStakeEtb, Math.max(2, base * 2));
                      setStakeEtb(next);
                      setStakeInputText(String(next));
                    }}
                    className="col-span-3 h-11 rounded-lg bg-[#242B2F] hover:bg-[#2C353A] font-mono text-xs sm:text-sm font-bold text-emerald-400 cursor-pointer"
                  >
                    X2
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setStakeEtb(maxAllowedStakeEtb);
                      setStakeInputText(String(maxAllowedStakeEtb));
                    }}
                    className="col-span-3 h-11 rounded-lg bg-[#242B2F] hover:bg-[#2C353A] font-mono text-xs sm:text-sm font-bold text-emerald-400 cursor-pointer"
                  >
                    MAX
                  </button>
                </section>

                {selectedNumbers.length === 0 ? (
                  <SpotPayoutQuickGuide
                    stakeEtb={stakeEtb}
                    ratePerEtb={ratePerEtb}
                    activeSpotCount={selectedNumbers.length}
                    onSelectSpotCount={(spot) => {
                      const picks = drawRandomUniqueNumbers(spot).sort((a, b) => a - b);
                      setSelectedNumbers(picks);
                    }}
                  />
                ) : selectedSpotTiers.length > 0 ? (() => {
                  const minTier = selectedSpotTiers[0];
                  const maxTier = selectedSpotTiers[selectedSpotTiers.length - 1];
                  const minWinEtb = ratePerEtb > 0 ? minTier.payoutCards / ratePerEtb : minTier.payoutCards;
                  const maxWinEtb = ratePerEtb > 0 ? maxTier.payoutCards / ratePerEtb : maxTier.payoutCards;
                  return (
                    <div className="rounded-lg border border-emerald-500/35 bg-[#0E241A]/90 px-3 py-2 flex items-center justify-between gap-2 text-xs font-mono tabular-nums">
                      <span className="text-emerald-200 font-semibold truncate">
                        If You Win ({selectedNumbers.length} {selectedNumbers.length === 1 ? 'pick' : 'picks'} · {formatEtbDisplay(stakeEtb)} ETB)
                      </span>
                      <span className="text-[#FDE68A] font-extrabold whitespace-nowrap shrink-0">
                        {minTier.hits === maxTier.hits
                          ? `${formatEtbDisplay(maxWinEtb)} ETB`
                          : `${formatEtbDisplay(minWinEtb)} – ${formatEtbDisplay(maxWinEtb)} ETB`}
                      </span>
                    </div>
                  );
                })() : null}

                {(() => {
                  const isBetClosed = Boolean(
                    targetDraw &&
                      hasUserTicketInDraw(targetDraw) &&
                      (targetDraw.status === 'completed' ||
                        targetDraw.status === 'cancelled' ||
                        targetDraw.drawnNumbers.length > 0 ||
                        autoPlayDrawId === targetDraw.id ||
                        ((targetDraw.totalTickets ?? 0) > 0 &&
                          displayDraw?.id === targetDraw.id &&
                          countdownZeroReached &&
                          activeDisplayTargetMs !== null &&
                          getSyncedNowMs() >= activeDisplayTargetMs))
                  );
                  return (
                    <button
                      type="button"
                      onClick={() => {
                        void handlePlaceBet();
                      }}
                      disabled={submitting || isBetClosed}
                      style={{
                        backgroundColor: betAcceptedFlash
                          ? '#00A859'
                          : isBetClosed
                            ? '#3B4248'
                            : selectedNumbers.length > 0 && hasEnoughCards
                              ? '#00A859'
                              : '#365845',
                      }}
                      className="w-full h-12 rounded-lg font-display text-sm sm:text-base font-extrabold tracking-wide text-white/95 hover:brightness-110 disabled:opacity-60 disabled:cursor-not-allowed transition-all cursor-pointer inline-flex items-center justify-center gap-2"
                    >
                      {submitting ? (
                        <span>Placing bet...</span>
                      ) : betAcceptedFlash ? (
                        <>
                          <Check className="w-5 h-5 stroke-[3]" />
                          <span>BET ACCEPTED · PICK AGAIN</span>
                        </>
                      ) : isBetClosed ? (
                        <span>ROUND CLOSED · WAIT</span>
                      ) : selectedNumbers.length === 0 ? (
                        <span>PICK 1–10 NUMBERS</span>
                      ) : (
                        <span>
                          BET · {formatEtbDisplay(stakeEtb)} ETB ({selectedNumbers.length}{' '}
                          {selectedNumbers.length === 1 ? 'pick' : 'picks'})
                        </span>
                      )}
                    </button>
                  );
                })()}

                {errorMsg && (
                  <div className="p-2.5 rounded-lg border border-red-500/30 bg-red-500/10 text-xs text-red-200 text-center break-words overflow-hidden">
                    {errorMsg}
                  </div>
                )}
              </div>
            </>
          )}

          {/* Minimal 2-Tab Bar (GAME | HISTORY) for players; full 5-Tab Bar for Operator Console */}
          <nav
            className={`grid ${
              isOperatorSession ? 'grid-cols-5' : 'grid-cols-2'
            } border-b border-white/10 text-[10px] sm:text-[11px] font-bold tracking-tight`}
          >
            <button
              type="button"
              onClick={() => setSubPage('game')}
              className={`py-2.5 inline-flex items-center justify-center gap-1 border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                subPage === 'game'
                  ? 'border-emerald-400 text-white'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <Play className="w-3 h-3 text-emerald-400 fill-emerald-400 shrink-0" />
              <span>GAME</span>
            </button>
            <button
              type="button"
              onClick={() => setSubPage('history')}
              className={`py-2.5 inline-flex items-center justify-center gap-1 border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                subPage === 'history'
                  ? 'border-emerald-400 text-white'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <History className="w-3 h-3 text-emerald-400 shrink-0" />
              <span>HISTORY</span>
            </button>
            {isOperatorSession && (
              <>
                <button
                  type="button"
                  onClick={() => setSubPage('results')}
                  className={`py-2.5 inline-flex items-center justify-center gap-0.5 border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                    subPage === 'results'
                      ? 'border-emerald-400 text-white'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Check className="w-3 h-3 text-emerald-400 shrink-0" />
                  <span>RESULTS</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSubPage('stats')}
                  className={`py-2.5 inline-flex items-center justify-center gap-0.5 border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                    subPage === 'stats'
                      ? 'border-emerald-400 text-white'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <BarChart3 className="w-3 h-3 text-emerald-400 shrink-0" />
                  <span>STATS</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSubPage('leaders')}
                  className={`py-2.5 inline-flex items-center justify-center gap-0.5 border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                    subPage === 'leaders'
                      ? 'border-emerald-400 text-white'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Crown className="w-3 h-3 text-emerald-400 shrink-0" />
                  <span>LEADERS</span>
                </button>
              </>
            )}
          </nav>

          {subPage === 'history' && (
            <section className="space-y-3 pt-1">
              {sortedHistoryTickets.length === 0 ? (
                <p className="text-center text-xs text-slate-500 py-8">No bets yet</p>
              ) : (
                sortedHistoryTickets.map((t) => {
                  const ticketDraw = draws.find((d) => d.id === t.drawId || d.drawCode === t.drawCode);
                  const ticketDrawnSet = new Set(ticketDraw?.drawnNumbers || []);
                  const liveMatched =
                    t.matchedNumbers.length > 0
                      ? t.matchedNumbers
                      : t.selectedNumbers.filter((n) => ticketDrawnSet.has(n));
                  const liveMatchedSet = new Set(liveMatched);
                  const stakeCardsVal = t.stakeCards ?? 2;
                  const stakeEtbVal = stakeCardsVal / ratePerEtb;
                  const calc = calculateKenoPayout(t.spotCount || t.selectedNumbers.length, liveMatched.length, stakeCardsVal);
                  const payoutCardsVal = (t.payoutCards ?? 0) > 0 ? (t.payoutCards ?? 0) : calc.payoutCards;
                  const payoutEtb = payoutCardsVal / ratePerEtb;
                  const isRoundDone = ticketDraw?.status === 'completed' || (ticketDraw?.drawnNumbers?.length ?? 0) >= 20 || t.status === 'evaluated';
                  const isWin = isRoundDone && payoutCardsVal > 0 && t.status !== 'voided';
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setModalTicket(t)}
                      className={`w-full text-left rounded-xl border p-3 space-y-2 transition-colors cursor-pointer ${
                        isWin
                          ? 'bg-[#123022] border-[#00A859]/65'
                          : 'bg-[#1C2226] border-white/5'
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-mono font-bold text-[#00A859]">{maskedHeaderId}</span>
                        <div className="flex items-center gap-2">
                          {(ticketDraw?.drawnNumbers?.length ?? 0) > 0 && (
                            <span className="font-mono text-[11px] text-slate-300 tabular-nums">
                              {liveMatched.length}/{t.selectedNumbers.length} hits
                            </span>
                          )}
                          <span className="text-[11px] text-slate-400">{formatTimestamp(t.createdAt)}</span>
                        </div>
                      </div>
                      <div className="grid grid-cols-10 gap-1">
                        {Array.from({ length: 10 }, (_, sIdx) => {
                          const num = t.selectedNumbers[sIdx] ?? null;
                          if (num === null) {
                            return (
                              <div
                                key={`empty-${sIdx}`}
                                className="h-7 rounded bg-[#161C1F] border border-white/5"
                              />
                            );
                          }
                          const matched = liveMatchedSet.has(num);
                          return (
                            <div
                              key={num}
                              className={`h-7 rounded text-xs font-mono font-bold flex items-center justify-center tabular-nums ${
                                matched
                                  ? 'bg-[#00A859] text-white font-extrabold'
                                  : 'bg-[#354046] text-white'
                              }`}
                            >
                              {num}
                            </div>
                          );
                        })}
                      </div>
                      <div className="flex items-center justify-between text-xs pt-1.5 border-t border-white/10 font-mono tabular-nums">
                        <span className="text-slate-100 font-semibold">
                          Bet {formatEtbDisplay(stakeEtbVal)} ETB
                        </span>
                        <span className={`font-bold flex items-center gap-1.5 ${t.status === 'voided' ? 'text-red-400' : isWin ? 'text-[#00A859]' : isRoundDone ? 'text-rose-400' : 'text-amber-400'}`}>
                          {t.status === 'voided' ? (
                            'Voided'
                          ) : isWin ? (
                            t.autoCredited ? (
                              `+${formatEtbDisplay(payoutEtb)} ETB Added`
                            ) : (
                              <>
                                <span>+{formatEtbDisplay(payoutEtb)} ETB</span>
                                <span
                                  role="button"
                                  tabIndex={0}
                                  onClick={(ev) => {
                                    ev.stopPropagation();
                                    void handleClaimTicketWin(t);
                                  }}
                                  onKeyDown={(ev) => {
                                    if (ev.key === 'Enter' || ev.key === ' ') {
                                      ev.preventDefault();
                                      ev.stopPropagation();
                                      void handleClaimTicketWin(t);
                                    }
                                  }}
                                  className="px-2 py-0.5 rounded bg-[#00A859] text-white text-[10px] font-extrabold hover:brightness-110 cursor-pointer"
                                >
                                  {claimingTicketId === t.id ? 'Adding...' : 'Add Win'}
                                </span>
                              </>
                            )
                          ) : !isRoundDone ? (
                            (() => {
                              const spots = Math.max(1, Math.min(10, t.spotCount || t.selectedNumbers.length));
                              const maxCalc = calculateKenoPayout(spots, spots, stakeCardsVal);
                              const maxEtb = maxCalc.payoutCards / ratePerEtb;
                              const curEtb = calc.payoutCards / ratePerEtb;
                              return (
                                <span className="inline-flex flex-wrap items-center justify-end gap-1.5">
                                  {curEtb > 0 && (
                                    <span className="text-emerald-300 font-extrabold">
                                      Now +{formatEtbDisplay(curEtb)} ETB
                                    </span>
                                  )}
                                  <span className="text-[#FDE68A] font-extrabold">
                                    All {spots} → {formatEtbDisplay(maxEtb)} ETB
                                  </span>
                                  <span className="text-amber-300">Waiting draw</span>
                                </span>
                              );
                            })()
                          ) : (
                            `-${formatEtbDisplay(stakeEtbVal)} ETB`
                          )}
                        </span>
                      </div>
                      {claimFeedback?.ticketId === t.id && (
                        <p className={`text-[10px] font-mono ${claimFeedback.isError ? 'text-rose-300' : 'text-emerald-300'}`}>
                          {claimFeedback.msg}
                        </p>
                      )}
                    </button>
                  );
                })
              )}
            </section>
          )}

          {isOperatorSession && subPage === 'results' && (
            <section className="space-y-2.5 pt-1">
              {completedBranchDraws.length === 0 ? (
                <p className="text-center text-xs text-slate-500 py-8">No results yet</p>
              ) : (
                completedBranchDraws.map((d) => (
                  <div key={d.id} className="rounded-xl border border-white/10 bg-[#1C2226] p-3 space-y-2">
                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span className="font-semibold text-emerald-400">20 Balls</span>
                      <span>{formatTimestamp(d.completedAt || d.updatedAt)}</span>
                    </div>
                    <div className="grid grid-cols-10 gap-1">
                      {d.drawnNumbers.map((ball) => (
                        <span
                          key={ball}
                          className="h-7 rounded bg-[#273136] text-white font-mono text-xs font-bold flex items-center justify-center tabular-nums"
                        >
                          {ball}
                        </span>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </section>
          )}

          {isOperatorSession && subPage === 'stats' && (
            <section className="space-y-3 pt-1">
              <div className="rounded-xl border border-white/10 bg-[#1C2226] p-3.5 space-y-2.5">
                <p className="text-xs font-bold text-rose-400">Hot (1–80)</p>
                <div className="grid grid-cols-5 gap-1.5">
                  {hotStatsList.map(([num, cnt]) => (
                    <div
                      key={num}
                      className="rounded-lg bg-[#242B2F] border border-white/5 px-2 py-1.5 flex items-center justify-between text-xs font-mono"
                    >
                      <span className="font-bold text-white">{num}</span>
                      <span className="text-rose-400 font-semibold">{cnt}</span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="rounded-xl border border-white/10 bg-[#1C2226] p-3.5 space-y-2.5">
                <p className="text-xs font-bold text-sky-400">Cold (1–80)</p>
                <div className="grid grid-cols-5 gap-1.5">
                  {coldStatsList.map(([num, cnt]) => (
                    <div
                      key={num}
                      className="rounded-lg bg-[#242B2F] border border-white/5 px-2 py-1.5 flex items-center justify-between text-xs font-mono"
                    >
                      <span className="font-bold text-white">{num}</span>
                      <span className="text-sky-400 font-semibold">{cnt}</span>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          )}

          {isOperatorSession && subPage === 'leaders' && (
            <section className="space-y-2 pt-1">
              <div className="rounded-xl border border-white/10 bg-[#1C2226] overflow-hidden">
                <div className="grid grid-cols-12 px-3 py-2 border-b border-white/10 text-[11px] font-mono text-slate-400 bg-[#151B1E]">
                  <span className="col-span-2">#</span>
                  <span className="col-span-4">ID</span>
                  <span className="col-span-2 text-right">Bet</span>
                  <span className="col-span-4 text-right">Win</span>
                </div>
                {roundLeaderEntries.length === 0 ? (
                  <p className="text-center text-xs text-slate-400 py-8">
                    No winning payouts recorded for this round yet.
                  </p>
                ) : (
                  <div className="divide-y divide-white/5">
                    {roundLeaderEntries.map((entry, idx) => (
                      <div
                        key={entry.id}
                        className={`grid grid-cols-12 items-center px-3 py-2.5 text-xs font-mono tabular-nums ${
                          entry.isMe ? 'bg-[#123022]/80' : ''
                        }`}
                      >
                        <span className="col-span-2 font-bold text-slate-300">{idx + 1}</span>
                        <span className="col-span-4 font-bold text-[#00A859] truncate">{entry.maskedId}</span>
                        <span className="col-span-2 text-right text-slate-200">{formatEtbDisplay(entry.betEtb)}</span>
                        <span className="col-span-4 text-right font-extrabold text-[#00A859]">
                          {formatEtbDisplay(entry.winEtb)} ETB
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>
          )}

          {subPage === 'game' && (
            <>
          {/* Bottom Feed Tabs */}
          <section className="pt-2 space-y-2.5">
            <div className="grid grid-cols-3 text-center text-xs font-semibold border-b border-white/10 pb-2">
              <button
                type="button"
                onClick={() => setFeedTab('all')}
                className={`cursor-pointer transition-colors ${
                  feedTab === 'all' ? 'text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                All <span className="font-mono ml-1" style={{ color: ownerAccentHex }}>{visibleFeedItems.totalCount}</span>
              </button>
              <button
                type="button"
                onClick={() => setFeedTab('my_tickets')}
                className={`cursor-pointer transition-colors ${
                  feedTab === 'my_tickets' ? 'text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                My Tickets <span className="font-mono ml-1" style={{ color: ownerAccentHex }}>{myCurrentRoundTickets.length}</span>
              </button>
              <button
                type="button"
                onClick={() => setFeedTab('my_bets')}
                className={`cursor-pointer transition-colors ${
                  feedTab === 'my_bets' ? 'text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                My Bets <span className="font-mono ml-1" style={{ color: ownerAccentHex }}>{formatEtbDisplay(myRoundTotalBetEtb)}</span>
              </button>
            </div>

            {feedTab === 'all' && (
              <div className="space-y-2">
                {visibleFeedItems.totalCount === 0 ? (
                  <p className="text-center text-xs text-slate-500 py-6">
                    No bets yet
                  </p>
                ) : (
                  <>
                    <div className="flex items-center justify-between px-1 pb-0.5 text-[11px] font-mono text-slate-400">
                      <span>
                        Round Bets: <strong className="text-white">{visibleFeedItems.totalCount}</strong>
                      </span>
                      <span>
                        You: <strong className="text-[#34D399]">{myCurrentRoundTickets.length}</strong> · Others:{' '}
                        <strong className="text-slate-200">{visibleFeedItems.others.length}</strong>
                      </span>
                    </div>

                    {(() => {
                      const isWaitingRound =
                        !(displayDraw?.status === 'completed' || liveDrawnNumbers.length >= 20);
                      if (!isWaitingRound || visibleFeedItems.ownNewestFirst.length === 0) return null;
                      const waitStakeEtb = visibleFeedItems.ownNewestFirst.reduce(
                        (sum, item) => sum + (item.ticket.stakeCards ?? 2) / ratePerEtb,
                        0
                      );
                      const waitMaxEtb = visibleFeedItems.ownNewestFirst.reduce((sum, item) => {
                        const spots = Math.max(
                          1,
                          Math.min(10, item.ticket.spotCount || item.ticket.selectedNumbers.length)
                        );
                        const calc = calculateKenoPayout(spots, spots, item.ticket.stakeCards ?? 2);
                        return sum + calc.payoutCards / ratePerEtb;
                      }, 0);
                      const waitCurEtb = visibleFeedItems.ownNewestFirst.reduce((sum, item) => {
                        const spots = Math.max(
                          1,
                          Math.min(10, item.ticket.spotCount || item.ticket.selectedNumbers.length)
                        );
                        const hits = item.ticket.selectedNumbers.filter((n) => recentHotSet.has(n)).length;
                        const calc = calculateKenoPayout(spots, hits, item.ticket.stakeCards ?? 2);
                        return sum + calc.payoutCards / ratePerEtb;
                      }, 0);
                      return (
                        <div className="rounded-xl border border-amber-400/40 bg-amber-500/10 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
                          <div className="flex items-center gap-2 text-amber-200 font-bold">
                            <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse shrink-0" />
                            <span>Waiting draw</span>
                            <span className="text-slate-300 font-normal">
                              · Bet <strong className="text-white">{formatEtbDisplay(waitStakeEtb)} ETB</strong>
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            {waitCurEtb > 0 && (
                              <span className="text-emerald-300 font-extrabold">
                                Now: +{formatEtbDisplay(waitCurEtb)} ETB
                              </span>
                            )}
                            <span className="text-[#FDE68A] font-extrabold">
                              All Hits Win: +{formatEtbDisplay(waitMaxEtb)} ETB
                            </span>
                          </div>
                        </div>
                      );
                    })()}

                    {visibleFeedItems.ownNewestFirst.map(({ ticket: t, label }) => {
                      const matched = t.selectedNumbers.filter((n) => recentHotSet.has(n));
                      const matchedSet = new Set(matched);
                      const stakeCardsVal = t.stakeCards ?? 2;
                      const stakeEtbVal = stakeCardsVal / ratePerEtb;
                      const payout = calculateKenoPayout(
                        t.spotCount || t.selectedNumbers.length,
                        matched.length,
                        stakeCardsVal
                      );
                      const payoutCardsVal = (t.payoutCards ?? 0) > 0 ? (t.payoutCards ?? 0) : payout.payoutCards;
                      const payoutEtbVal = payoutCardsVal / ratePerEtb;
                      const isDrawDone = displayDraw?.status === 'completed' || liveDrawnNumbers.length >= 20;
                      const isWinner = isDrawDone && payoutCardsVal > 0;
                      const slots10 = Array.from({ length: 10 }, (_, idx) => t.selectedNumbers[idx] ?? null);
                      return (
                        <button
                          key={`own-${t.id}`}
                          type="button"
                          onClick={() => setModalTicket(t)}
                          className={`w-full text-left rounded-xl border p-3 space-y-2 transition-colors cursor-pointer ${
                            isWinner
                              ? 'bg-[#123022] border-[#00A859]/80'
                              : 'bg-[#12261E] border-[#00A859]/45'
                          }`}
                        >
                          <div className="flex items-center justify-between text-xs gap-2">
                            <span className="font-mono font-extrabold text-[#34D399]">
                              {label}
                            </span>
                            <div className="flex items-center gap-2">
                              {liveDrawnNumbers.length > 0 && (
                                <span className="font-mono text-[11px] text-slate-200 tabular-nums">
                                  {matched.length}/{t.selectedNumbers.length} hits
                                </span>
                              )}
                              <span className="text-[10px] font-mono text-slate-400">
                                {formatTimestamp(t.createdAt)}
                              </span>
                            </div>
                          </div>

                          <div className="grid grid-cols-10 gap-1">
                            {slots10.map((num, sIdx) => {
                              if (num === null) {
                                return (
                                  <div
                                    key={`empty-${sIdx}`}
                                    className="h-7 rounded bg-[#0E1C16] border border-white/5"
                                  />
                                );
                              }
                              const hit = matchedSet.has(num);
                              return (
                                <div
                                  key={num}
                                  className={`h-8 rounded text-sm font-mono font-extrabold flex items-center justify-center tabular-nums ${
                                    hit
                                      ? 'bg-[#00A859] text-white shadow-sm'
                                      : 'bg-[#2B4339] text-white border border-emerald-400/20'
                                  }`}
                                >
                                  {num}
                                </div>
                              );
                            })}
                          </div>

                          <CardPayoutTable
                            selectedNumbers={t.selectedNumbers}
                            stakeCards={stakeCardsVal}
                            ratePerEtb={ratePerEtb}
                            matchedCount={matched.length}
                            isDrawComplete={isDrawDone}
                            compact
                          />

                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-1.5 border-t border-white/10 font-mono tabular-nums">
                            <span className="text-slate-100 font-semibold">
                              Bet {formatEtbDisplay(stakeEtbVal)} ETB
                            </span>
                            <span
                              className={`font-bold flex flex-wrap items-center justify-end gap-1.5 ${
                                isWinner ? 'text-[#34D399]' : isDrawDone ? 'text-slate-400' : 'text-amber-300'
                              }`}
                            >
                              {isWinner
                                ? `+${formatEtbDisplay(payoutEtbVal)} ETB`
                                : !isDrawDone
                                  ? (() => {
                                      const spots = Math.max(1, Math.min(10, t.spotCount || t.selectedNumbers.length));
                                      const maxEtb = calculateKenoPayout(spots, spots, stakeCardsVal).payoutCards / ratePerEtb;
                                      const curEtb = payout.payoutCards / ratePerEtb;
                                      return (
                                        <>
                                          {curEtb > 0 && (
                                            <span className="text-emerald-300 font-extrabold">
                                              Now +{formatEtbDisplay(curEtb)} ETB
                                            </span>
                                          )}
                                          <span className="text-[#FDE68A] font-extrabold">
                                            All {spots} → {formatEtbDisplay(maxEtb)} ETB
                                          </span>
                                          <span className="text-amber-300">Waiting draw</span>
                                        </>
                                      );
                                    })()
                                  : '0 ETB'}
                            </span>
                          </div>
                        </button>
                      );
                    })}

                    {visibleFeedItems.others.length > 0 && (
                      <div className="space-y-2 pt-1">
                        {visibleFeedItems.others.slice(0, feedRenderCap).map((item) => {
                          const otherEtb = item.stakeCards / ratePerEtb;
                          const hasNumbers =
                            Array.isArray(item.selectedNumbers) && item.selectedNumbers.length > 0;
                          const otherMatched = hasNumbers
                            ? item.selectedNumbers.filter((n) => recentHotSet.has(n))
                            : [];
                          const otherMatchedSet = new Set(otherMatched);
                          const otherPayout = hasNumbers
                            ? calculateKenoPayout(
                                item.selectedNumbers.length,
                                otherMatched.length,
                                item.stakeCards
                              )
                            : { multiplier: 0, payoutCards: 0 };
                          const otherPayoutEtb = otherPayout.payoutCards / ratePerEtb;
                          const isDrawDone =
                            displayDraw?.status === 'completed' || liveDrawnNumbers.length >= 20;
                          const isOtherWinner = isDrawDone && otherPayout.payoutCards > 0;
                          const slots10 = Array.from(
                            { length: 10 },
                            (_, idx) => item.selectedNumbers[idx] ?? null
                          );
                          return (
                            <div
                              key={`other-${item.id}`}
                              className={`rounded-xl border p-3 space-y-2 transition-colors ${
                                isOtherWinner
                                  ? 'bg-[#123022] border-[#00A859]/75'
                                  : 'bg-[#182024] border-white/10'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2 text-xs">
                                <span className="font-mono font-extrabold text-slate-100 truncate">
                                  {item.maskedPlayer}
                                </span>
                                <div className="flex items-center gap-2 shrink-0">
                                  {hasNumbers && liveDrawnNumbers.length > 0 && (
                                    <span className="font-mono text-[11px] font-bold text-emerald-300 tabular-nums">
                                      {otherMatched.length}/{item.selectedNumbers.length} hits
                                    </span>
                                  )}
                                  <span className="text-[10px] font-mono text-slate-400">
                                    {formatTimestamp(item.createdAt)}
                                  </span>
                                </div>
                              </div>

                              {hasNumbers ? (
                                <div className="grid grid-cols-10 gap-1">
                                  {slots10.map((num, sIdx) => {
                                    if (num === null) {
                                      return (
                                        <div
                                          key={`other-empty-${item.id}-${sIdx}`}
                                          className="h-7 rounded bg-[#101619] border border-white/5"
                                        />
                                      );
                                    }
                                    const hit = otherMatchedSet.has(num);
                                    return (
                                      <div
                                        key={`other-num-${item.id}-${num}`}
                                        className={`h-8 rounded text-sm font-mono font-extrabold flex items-center justify-center tabular-nums transition-colors ${
                                          hit
                                            ? 'bg-[#00A859] text-white shadow-sm shadow-emerald-500/40'
                                            : 'bg-[#293338] text-white border border-white/15'
                                        }`}
                                      >
                                        {num}
                                      </div>
                                    );
                                  })}
                                </div>
                              ) : (
                                <p className="text-[11px] font-mono text-slate-400 py-0.5">
                                  Bet placed · Waiting next round
                                </p>
                              )}

                              <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-1.5 border-t border-white/10 font-mono tabular-nums">
                                <span className="text-slate-100 font-semibold">
                                  Bet {formatEtbDisplay(otherEtb)} ETB
                                </span>
                                <span
                                  className={`font-bold flex flex-wrap items-center justify-end gap-1.5 ${
                                    isOtherWinner
                                      ? 'text-[#34D399]'
                                      : isDrawDone
                                        ? 'text-slate-400'
                                        : 'text-amber-300'
                                  }`}
                                >
                                  {isOtherWinner
                                    ? `+${formatEtbDisplay(otherPayoutEtb)} ETB`
                                    : !isDrawDone
                                      ? (() => {
                                          if (!hasNumbers) return 'Waiting draw';
                                          const spots = Math.max(1, Math.min(10, item.selectedNumbers.length));
                                          const maxEtb = calculateKenoPayout(spots, spots, item.stakeCards).payoutCards / ratePerEtb;
                                          const curEtb = otherPayout.payoutCards / ratePerEtb;
                                          return (
                                            <>
                                              {curEtb > 0 && (
                                                <span className="text-emerald-300 font-extrabold">
                                                  Now +{formatEtbDisplay(curEtb)} ETB
                                                </span>
                                              )}
                                              <span className="text-[#FDE68A] font-extrabold">
                                                All {spots} → {formatEtbDisplay(maxEtb)} ETB
                                              </span>
                                              <span className="text-amber-300">Waiting draw</span>
                                            </>
                                          );
                                        })()
                                      : '0 ETB'}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                        {visibleFeedItems.others.length > feedRenderCap && (
                          <button
                            type="button"
                            onClick={() => setFeedRenderCap((n) => n + 30)}
                            className="w-full py-2 rounded-lg border border-white/10 bg-white/5 hover:bg-white/10 text-[11px] font-semibold text-slate-300 cursor-pointer"
                          >
                            Show more ({visibleFeedItems.others.length - feedRenderCap} left)
                          </button>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {(feedTab === 'my_tickets' || feedTab === 'my_bets') && (
              <div className="space-y-2">
                {myCurrentRoundTickets.length === 0 ? (
                  <p className="text-center text-xs text-slate-500 py-6">
                    No bets yet
                  </p>
                ) : (
                  [...myCurrentRoundTickets].reverse().slice(0, 25).map((t) => {
                    const ticketDraw = draws.find((d) => d.id === t.drawId || d.drawCode === t.drawCode);
                    const ticketDrawnSet = new Set(ticketDraw?.drawnNumbers || []);
                    const liveMatched =
                      t.matchedNumbers.length > 0
                        ? t.matchedNumbers
                        : t.selectedNumbers.filter((n) => ticketDrawnSet.has(n));
                    const liveMatchedSet = new Set(liveMatched);
                    const stakeCardsVal = t.stakeCards ?? 2;
                    const stakeEtbVal = stakeCardsVal / ratePerEtb;
                    const calc = calculateKenoPayout(t.spotCount || t.selectedNumbers.length, liveMatched.length, stakeCardsVal);
                    const payoutCardsVal = (t.payoutCards ?? 0) > 0 ? (t.payoutCards ?? 0) : calc.payoutCards;
                    const payoutEtbVal = payoutCardsVal / ratePerEtb;
                    const isRoundDone =
                      ticketDraw?.status === 'completed' ||
                      (ticketDraw?.drawnNumbers?.length ?? 0) >= 20 ||
                      t.status === 'evaluated';
                    const isTicketWinner = isRoundDone && payoutCardsVal > 0 && t.status !== 'voided';
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setModalTicket(t)}
                        className={`w-full text-left rounded-xl border hover:brightness-110 p-3 space-y-2 transition-colors cursor-pointer ${
                          isTicketWinner
                            ? 'bg-[#123022] border-[#00A859]/65'
                            : 'bg-[#1C2226] border-white/5'
                        }`}
                      >
                        <div className="flex items-center justify-between text-xs gap-2">
                          <span className="font-mono font-bold text-[#00A859]">
                            {maskedHeaderId}
                          </span>
                          {isTicketWinner ? (
                            <span className="font-mono text-[11px] font-extrabold text-[#00A859] tabular-nums">
                              +{formatEtbDisplay(payoutEtbVal)} ETB
                            </span>
                          ) : (
                            <QrCode className="w-3.5 h-3.5 text-slate-400" />
                          )}
                        </div>

                        <div className="grid grid-cols-10 gap-1">
                          {Array.from({ length: 10 }, (_, sIdx) => {
                            const num = t.selectedNumbers[sIdx] ?? null;
                            if (num === null) {
                              return (
                                <div
                                  key={`empty-${sIdx}`}
                                  className="h-7 rounded bg-[#161C1F] border border-white/5"
                                />
                              );
                            }
                            const matched = liveMatchedSet.has(num);
                            return (
                              <div
                                key={num}
                                className={`h-7 rounded text-xs font-mono font-bold flex items-center justify-center tabular-nums ${
                                  matched
                                    ? 'bg-[#00A859] text-white font-extrabold'
                                    : 'bg-[#354046] text-white'
                                }`}
                              >
                                {num}
                              </div>
                            );
                          })}
                        </div>

                        <CardPayoutTable
                          selectedNumbers={t.selectedNumbers}
                          stakeCards={stakeCardsVal}
                          ratePerEtb={ratePerEtb}
                          matchedCount={liveMatched.length}
                          isDrawComplete={isRoundDone}
                          compact
                        />

                        <div className="flex items-center justify-between gap-2 text-xs pt-1.5 border-t border-white/10 font-mono tabular-nums">
                          <span className="text-slate-100 font-semibold">
                            Bet {formatEtbDisplay(stakeEtbVal)} ETB
                          </span>
                          <span
                            className={`font-bold flex items-center gap-1.5 ${
                              t.status === 'voided'
                                ? 'text-red-400'
                                : isTicketWinner
                                  ? 'text-[#00A859]'
                                  : !isRoundDone
                                    ? 'text-amber-400'
                                    : 'text-rose-400'
                            }`}
                          >
                            {t.status === 'voided' ? (
                              'Voided'
                            ) : isTicketWinner ? (
                              t.autoCredited ? (
                                `+${formatEtbDisplay(payoutEtbVal)} ETB Added`
                              ) : (
                                <>
                                  <span>+{formatEtbDisplay(payoutEtbVal)} ETB</span>
                                  <span
                                    role="button"
                                    tabIndex={0}
                                    onClick={(ev) => {
                                      ev.stopPropagation();
                                      void handleClaimTicketWin(t);
                                    }}
                                    onKeyDown={(ev) => {
                                      if (ev.key === 'Enter' || ev.key === ' ') {
                                        ev.preventDefault();
                                        ev.stopPropagation();
                                        void handleClaimTicketWin(t);
                                      }
                                    }}
                                    className="px-2 py-0.5 rounded bg-[#00A859] text-white text-[10px] font-extrabold hover:brightness-110 cursor-pointer"
                                  >
                                    {claimingTicketId === t.id ? 'Adding...' : 'Add Win'}
                                  </span>
                                </>
                              )
                            ) : !isRoundDone ? (
                              (() => {
                                const spots = Math.max(1, Math.min(10, t.spotCount || t.selectedNumbers.length));
                                const maxEtb = calculateKenoPayout(spots, spots, stakeCardsVal).payoutCards / ratePerEtb;
                                const curEtb = calc.payoutCards / ratePerEtb;
                                return (
                                  <span className="inline-flex flex-wrap items-center justify-end gap-1.5">
                                    {curEtb > 0 && (
                                      <span className="text-emerald-300 font-extrabold">
                                        Now +{formatEtbDisplay(curEtb)} ETB
                                      </span>
                                    )}
                                    <span className="text-[#FDE68A] font-extrabold">
                                      All {spots} → {formatEtbDisplay(maxEtb)} ETB
                                    </span>
                                    <span className="text-amber-300">Waiting draw</span>
                                  </span>
                                );
                              })()
                            ) : (
                              `-${formatEtbDisplay(stakeEtbVal)} ETB`
                            )}
                          </span>
                        </div>
                        {claimFeedback?.ticketId === t.id && (
                          <p className={`text-[10px] font-mono ${claimFeedback.isError ? 'text-rose-300' : 'text-emerald-300'}`}>
                            {claimFeedback.msg}
                          </p>
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            )}
          </section>
            </>
          )}
        </div>

        {/* Full-Screen Branded Ticket Card Pass Overlay */}
        {modalTicket && (
          <div className="fixed inset-0 z-50 bg-black/92 flex flex-col justify-between p-4 sm:p-6 overflow-y-auto">
            <div className="max-w-lg w-full mx-auto flex items-center justify-between pb-3">
              <button
                type="button"
                onClick={() => setModalTicket(null)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-semibold text-white cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back</span>
              </button>
              <button
                type="button"
                onClick={() => setModalTicket(null)}
                aria-label="Close ticket pass"
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-red-400/35 bg-red-500/15 hover:bg-red-500/25 text-xs font-bold text-red-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
                <span>Close</span>
              </button>
            </div>

            <div className="max-w-md w-full mx-auto my-auto rounded-2xl border-2 bg-[#071316] overflow-hidden shadow-2xl" style={{ borderColor: activeTheme.cardBorder }}>
              <div
                style={{ background: activeTheme.headerGradient }}
                className="relative px-4 py-3.5 flex items-center justify-between overflow-hidden"
              >
                <TicketSecurityBannerSvg theme={activeTheme} ticketCode={modalTicket.ticketCode} />
                <div className="relative z-10 flex items-center justify-between w-full">
                  <NexaPlayLogo
                    brandName={activeClient?.brandName || settings.brandName || 'NexaPlayKeno'}
                    variant={settings.logoVariant}
                    accentColor={activeTheme.accentHex}
                    goldColor={ownerGoldHex}
                    size="sm"
                  />
                  <div className="flex items-center gap-2">
                    <TicketHoloSealSvg theme={activeTheme} size={28} />
                    <button
                      type="button"
                      onClick={() => setModalTicket(null)}
                      aria-label="Close modal"
                      className="p-1 rounded-lg bg-black/30 text-white hover:bg-black/50 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>

              <div className="relative p-5 space-y-4">
                <TicketWatermarkPatternSvg theme={activeTheme} />
                <div className="relative z-10 space-y-4">
                  <div className="flex items-center justify-between text-xs gap-2">
                    <div className="min-w-0">
                      <p className="text-slate-400">Ticket</p>
                      <p className="font-mono font-bold text-white text-xs sm:text-sm truncate">
                        {isOperatorSession ? modalTicket.ticketCode : maskedHeaderId}
                      </p>
                      <p className="text-[11px] font-semibold text-emerald-300 truncate">{modalTicket.username}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-slate-400">Bet</p>
                      <p className="font-mono font-bold text-[#D4AF37] text-sm">
                        {formatEtbDisplay((modalTicket.stakeCards ?? 2) / ratePerEtb)} ETB
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {modalTicket.selectedNumbers.map((num) => {
                      const matched = modalTicket.matchedNumbers.includes(num);
                      return (
                        <span
                          key={num}
                          style={matched ? undefined : { borderColor: activeTheme.accentHex }}
                          className={`w-9 h-9 rounded-lg border font-mono text-xs font-bold flex items-center justify-center ${
                            matched
                              ? 'bg-[#00A859] text-white border-[#34D399]'
                              : 'bg-white/5 text-white'
                          }`}
                        >
                          {String(num).padStart(2, '0')}
                        </span>
                      );
                    })}
                  </div>

                  <CardPayoutTable
                    selectedNumbers={modalTicket.selectedNumbers}
                    stakeCards={modalTicket.stakeCards ?? 2}
                    ratePerEtb={ratePerEtb}
                    matchedCount={modalTicket.matchedNumbers.length}
                    isDrawComplete={modalTicket.status === 'evaluated'}
                  />

                  <div className="flex items-center justify-between gap-3 pt-2 border-t border-white/10">
                    <div className="text-xs space-y-0.5">
                      {isOperatorSession && (
                        <p className="text-slate-400">{modalTicket.drawCode}</p>
                      )}
                      <p className="font-semibold text-white">{modalTicket.outcomeLabel}</p>
                      {(modalTicket.payoutCards ?? 0) > 0 && (
                        <div className="space-y-1">
                          <p className="font-mono font-bold text-[#00A859]">
                            Won +{formatEtbDisplay((modalTicket.payoutCards ?? 0) / ratePerEtb)} ETB{' '}
                            {modalTicket.autoCredited ? '(Added)' : ''}
                          </p>
                          {!modalTicket.autoCredited && modalTicket.status === 'evaluated' && (
                            <button
                              type="button"
                              disabled={claimingTicketId === modalTicket.id}
                              onClick={() => void handleClaimTicketWin(modalTicket)}
                              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#00A859] hover:brightness-110 disabled:opacity-60 text-white text-[11px] font-extrabold cursor-pointer"
                            >
                              {claimingTicketId === modalTicket.id
                                ? 'Adding to balance...'
                                : `Add +${formatEtbDisplay((modalTicket.payoutCards ?? 0) / ratePerEtb)} ETB Now`}
                            </button>
                          )}
                          {claimFeedback?.ticketId === modalTicket.id && (
                            <p className={`text-[10px] font-mono ${claimFeedback.isError ? 'text-rose-300' : 'text-emerald-300'}`}>
                              {claimFeedback.msg}
                            </p>
                          )}
                        </div>
                      )}
                      <p className="text-[11px] text-slate-500">{formatTimestamp(modalTicket.createdAt)}</p>
                    </div>
                    <div className="p-2 bg-white rounded-xl border-2 shrink-0" style={{ borderColor: activeTheme.qrFrameBorder }}>
                      <QRCodeSVG
                        value={modalTicket.qrPayload}
                        size={82}
                        level="M"
                        fgColor={activeTheme.qrFgColor}
                        bgColor="#FFFFFF"
                      />
                    </div>
                  </div>

                  {isOperatorSession && (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedTicketForPrint(modalTicket);
                          setModalTicket(null);
                          setActiveSection('print');
                        }}
                        style={{ backgroundColor: activeTheme.accentHex }}
                        className="flex-1 py-2.5 rounded-lg text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Printer className="w-4 h-4" />
                        <span>Print</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void copyCustomerPassLink(modalTicket)}
                        className="px-3 py-2.5 rounded-lg border border-[#D4AF37]/40 bg-[#D4AF37]/15 text-[#FDE68A] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        {copiedPassLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copiedPassLink ? 'Copied' : 'Share'}</span>
                      </button>
                      {modalTicket.status === 'active' && liveDrawnNumbers.length === 0 && profile && (
                        <button
                          type="button"
                          onClick={() => {
                            void voidDigitalTicket(profile, modalTicket)
                              .then(() => setModalTicket(null))
                              .catch((err) => {
                                setModalTicket(null);
                                setErrorMsg(err instanceof Error ? err.message : 'Unable to void ticket.');
                              });
                          }}
                          className="px-3.5 py-2.5 rounded-lg border border-white/15 text-xs text-slate-300 hover:bg-white/5 cursor-pointer"
                        >
                          Void
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
            <div />
          </div>
        )}

        {/* Instant QR ?verify= Deep-Link Modal */}
        {(verifyTicketParam || verifyLoading || verifiedTicket || verifyError) && (
          <div className="fixed inset-0 z-50 bg-black/92 flex items-center justify-center p-4">
            <div className="w-full max-w-sm rounded-2xl border-2 border-[#D4AF37]/60 bg-[#071316] p-5 space-y-4 shadow-2xl">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <QrCode className="w-5 h-5 text-[#D4AF37]" />
                  <h2 className="text-base font-display font-bold text-white">Ticket</h2>
                </div>
                <button
                  type="button"
                  onClick={closeVerifyModal}
                  aria-label="Close QR verification"
                  className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {verifyLoading ? (
                <p className="text-xs text-slate-400 py-6 text-center">Checking...</p>
              ) : verifyError && !verifiedTicket ? (
                <div className="p-3 rounded-lg border border-red-500/35 bg-red-500/10 text-xs text-red-200 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{verifyError}</span>
                </div>
              ) : verifiedTicket && verifiedEval ? (
                <div className="space-y-4 text-xs">
                  <div className="flex items-center justify-between border-b border-white/10 pb-3">
                    <div className="min-w-0">
                      <p className="font-mono font-bold text-white text-xs sm:text-sm truncate">
                        {isOperatorSession ? verifiedTicket.ticketCode : verifiedTicket.username}
                      </p>
                      <p className="font-semibold text-emerald-300 truncate">{verifiedTicket.username}</p>
                      {isOperatorSession && (
                        <p className="text-slate-400">{verifiedTicket.drawCode}</p>
                      )}
                    </div>
                    <span
                      className={`px-2.5 py-1 rounded-md font-semibold ${
                        verifiedTicket.redeemed
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : verifiedTicket.status === 'voided'
                            ? 'bg-red-500/20 text-red-300'
                            : 'bg-[#D4AF37]/20 text-[#D4AF37]'
                      }`}
                    >
                      {verifiedTicket.redeemed ? 'Paid' : verifiedTicket.status}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {verifiedTicket.selectedNumbers.map((n) => {
                      const hit = verifiedEval.matchedSet.has(n);
                      return (
                        <span
                          key={n}
                          className={`w-8 h-8 rounded-lg font-mono text-xs font-bold flex items-center justify-center border ${
                            hit
                              ? 'bg-[#D4AF37] text-slate-950 border-amber-200'
                              : 'bg-white/5 text-white border-white/15'
                          }`}
                        >
                          {String(n).padStart(2, '0')}
                        </span>
                      );
                    })}
                  </div>

                  <div className="rounded-lg bg-black/35 border border-white/10 p-3 space-y-1">
                    <p className="text-slate-400">
                      Hits:{' '}
                      <span className="font-mono font-bold text-white">
                        {verifiedEval.matchCount} / {verifiedTicket.spotCount}
                      </span>
                    </p>
                    <p className="text-slate-400">
                      Status: <span className="font-semibold text-white">{verifiedTicket.outcomeLabel}</span>
                    </p>
                    <p className="text-slate-400">
                      Won:{' '}
                      <span className="font-mono font-bold text-[#D4AF37]">
                        {(verifiedEval.payoutCards ?? 0).toLocaleString()} (+{((verifiedEval.payoutCards ?? 0) / ratePerEtb).toFixed(2)} ETB) ({verifiedEval.multiplier}x)
                      </span>
                    </p>
                  </div>

                  {verifyError && (
                    <p className="text-xs text-red-300">{verifyError}</p>
                  )}

                  {isOperatorSession &&
                    verifiedTicket.status === 'evaluated' &&
                    (verifiedEval.payoutCards ?? 0) > 0 &&
                    !verifiedTicket.redeemed && (
                      <button
                        type="button"
                        disabled={redeemingQr}
                        onClick={() => void handleRedeemVerified()}
                        className="w-full py-2.5 rounded-lg bg-[#D4AF37] hover:bg-[#E5C158] disabled:opacity-50 text-slate-950 font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Award className="w-4 h-4" />
                        <span>{redeemingQr ? '...' : 'Claim Prize'}</span>
                      </button>
                    )}

                  <button
                    type="button"
                    onClick={closeVerifyModal}
                    className="w-full py-2 rounded-lg border border-white/15 hover:bg-white/5 text-xs text-slate-200 cursor-pointer"
                  >
                    Back
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        )}

        {notifOpen && (
          <div
            className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Player Notifications"
          >
            <div className="w-full max-w-md rounded-2xl border border-white/15 bg-[#12181B] p-4 sm:p-5 space-y-3 shadow-2xl">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/10">
                <div className="flex items-center gap-2">
                  <Bell className="w-4 h-4 text-[#D4AF37]" />
                  <h2 className="text-sm font-display font-bold text-white">
                    Notifications ({unreadNotifCount} unread)
                  </h2>
                </div>
                <div className="flex items-center gap-2">
                  {unreadNotifCount > 0 && (
                    <button
                      type="button"
                      onClick={() => notifications.forEach((n) => handleMarkNotifRead(n))}
                      className="text-[11px] font-semibold text-emerald-300 hover:text-emerald-200 cursor-pointer"
                    >
                      Mark All Read
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setNotifOpen(false)}
                    aria-label="Close notifications"
                    className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="space-y-2 max-h-[60vh] overflow-y-auto pr-0.5">
                {notifications.length === 0 ? (
                  <p className="py-8 text-center text-xs text-slate-400">
                    No notifications yet.
                  </p>
                ) : (
                  notifications.map((n) => {
                    const isUnread =
                      !n.isRead && !(n.scope === 'broadcast' && readBroadcastIds.includes(n.id));
                    return (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => handleMarkNotifRead(n)}
                        className={`w-full text-left rounded-xl border p-3 space-y-1 transition-colors cursor-pointer ${
                          isUnread
                            ? 'border-emerald-500/40 bg-emerald-500/10'
                            : 'border-white/10 bg-[#0A1113]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-white">{n.title}</span>
                          {isUnread && (
                            <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
                          )}
                        </div>
                        <p className="text-[11px] text-slate-300 leading-relaxed break-words">
                          {n.message}
                        </p>
                        <p className="text-[10px] text-slate-500 font-mono">
                          {formatTimestamp(n.createdAt)}
                        </p>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        )}

        {isOperatorSession && (
          <button
            type="button"
            onClick={() => openAccountModal('deposit')}
            aria-label="Deposit or Withdraw"
            className="fixed bottom-4 right-4 z-30 w-11 h-11 rounded-full bg-[#00A859] hover:brightness-110 text-white shadow-xl flex items-center justify-center cursor-pointer border border-emerald-300/40"
          >
            <Wallet className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Auto-print output container */}
      {(pendingAutoPrintTicket || modalTicket) && (
        <div className="print-only-block">
          <div className="flex flex-col items-center py-4">
            <div className="print-card-cr80 w-full max-w-[400px]">
              <CompactPassCard
                ticket={(pendingAutoPrintTicket || modalTicket)!}
                theme={activeTheme}
                brandName={activeClient?.brandName || settings.brandName || 'NexaPlayKeno'}
                logoVariant={settings.logoVariant}
                ratePerEtb={ratePerEtb}
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
