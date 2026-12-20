import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Minus,
  Plus,
  Printer,
  RefreshCw,
  Sparkles,
  Trash2,
  UserCheck,
  Wallet,
  X,
  Tv,
  ArrowDownToLine,
  ArrowUpFromLine,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useNexaPlay } from '../context/NexaPlayContext';
import { normalizePublicShareUrl } from '../lib/publicLinks';
import {
  calculateKenoPayout,
  formatTimestamp,
  getSpotPayoutTiers,
  playSoundCue,
  unlockAudioContext,
} from '../lib/sound';
import { TicketColorThemeId, getTicketTheme } from '../lib/ticketThemes';
import { publishTvCounterSync } from '../lib/tvLiveSync';
import {
  createNewDraw,
  drawRandomUniqueNumbers,
  getDrawById,
  issueDigitalTicket,
  topUpClientCardWallet,
} from '../services/nexaplayService';
import { DigitalTicket } from '../types/nexaplay';
import { NexaPlayLogo } from './NexaPlayLogo';
import { CompactPassCard } from './PrintableTicket';
import {
  TicketHoloSealSvg,
  TicketSecurityBannerSvg,
  TicketWatermarkPatternSvg,
} from './TicketArtwork';

function formatEtbDisplay(val: number): string {
  const rounded = Math.round(val * 100) / 100;
  return Number.isInteger(rounded) ? rounded.toLocaleString('en-US') : rounded.toFixed(2);
}

export function FullScreenNewTicketModal() {
  const {
    newTicketModalOpen,
    setNewTicketModalOpen,
    profile,
    role,
    draws,
    tickets,
    users,
    clients,
    activeClient,
    targetClientId,
    linkEntryType,
    settings,
    setSelectedTicketForPrint,
    setActiveSection,
    triggerRefresh,
    openAccountModal,
  } = useNexaPlay();

  const [selectedDrawId, setSelectedDrawId] = useState<string>('');
  const [selectedNumbers, setSelectedNumbers] = useState<number[]>([]);
  const [stakeEtb, setStakeEtb] = useState<number>(10);
  const [holderMode, setHolderMode] = useState<'wallet' | 'self' | 'customer'>('wallet');
  const [selectedPlayerUid, setSelectedPlayerUid] = useState<string>('');
  const [customerName, setCustomerName] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [quickFixing, setQuickFixing] = useState<'draw' | 'wallet' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [issuedTicket, setIssuedTicket] = useState<DigitalTicket | null>(null);
  const [pendingAutoPrintTicket, setPendingAutoPrintTicket] = useState<DigitalTicket | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [copiedPassLink, setCopiedPassLink] = useState(false);
  const holderTouchedRef = useRef(false);
  const justBookedTvAtRef = useRef(0);

  const isOperator = role === 'admin' || role === 'owner';
  const isOwnerDirect = role === 'owner' && linkEntryType === 'direct';
  const isOperatorSession = isOperator && linkEntryType !== 'play';
  const isPlayerWalletMode = role === 'user' || linkEntryType === 'play';

  const activeTheme = useMemo(
    () => getTicketTheme((settings.cardThemeId as TicketColorThemeId) || 'emerald'),
    [settings.cardThemeId]
  );
  const accentHex = settings.accentColor || activeTheme.accentHex;
  const goldHex = settings.goldColor || '#D4AF37';

  const openDraws = useMemo(() => {
    const eligible = draws.filter(
      (d) => (d.status === 'live' || d.status === 'scheduled') && (d.drawnNumbers?.length ?? 0) === 0
    );
    const scopedTenantId = targetClientId || (role !== 'owner' ? activeClient?.id || profile?.clientId : null);
    const filtered = scopedTenantId
      ? eligible.filter((d) => d.clientId === scopedTenantId)
      : activeClient && eligible.some((d) => d.clientId === activeClient.id)
        ? eligible.filter((d) => d.clientId === activeClient.id)
        : eligible;
    return [...filtered].sort((a, b) => {
      if (a.status === b.status) return 0;
      return a.status === 'live' ? -1 : 1;
    });
  }, [draws, activeClient, targetClientId, role, profile?.clientId]);

  const targetDraw = useMemo(() => {
    if (selectedDrawId) {
      const found = openDraws.find((d) => d.id === selectedDrawId);
      if (found) return found;
    }
    return openDraws[0] || null;
  }, [openDraws, selectedDrawId]);

  const targetBranch = useMemo(() => {
    if (targetDraw) {
      return clients.find((c) => c.id === targetDraw.clientId) || activeClient || clients[0] || null;
    }
    return activeClient || clients[0] || null;
  }, [clients, targetDraw, activeClient]);

  const ratePerEtb =
    targetBranch?.cardRatePerEtb && targetBranch.cardRatePerEtb > 0
      ? targetBranch.cardRatePerEtb
      : 10;
  const cardBalance = targetBranch?.cardBalance ?? 0;
  const personalRewardCards = profile?.rewardBalance ?? 0;
  const effectiveWalletMode = isPlayerWalletMode || (isOperatorSession && holderMode === 'wallet');
  const availablePlayCards = effectiveWalletMode ? personalRewardCards : cardBalance;
  const availablePlayEtb = availablePlayCards / ratePerEtb;
  const branchActive = Boolean(targetBranch && targetBranch.status === 'active');
  const stakeCards = Math.max(1, Math.round(stakeEtb * ratePerEtb));
  const hasPlayableBalance = branchActive && availablePlayEtb >= 1;
  const hasEnoughCards = hasPlayableBalance && availablePlayCards >= stakeCards;
  const maxAllowedStakeEtb =
    availablePlayEtb >= 1 ? Math.min(5000, Math.floor(availablePlayEtb)) : 1;

  useEffect(() => {
    if (hasPlayableBalance && stakeEtb > maxAllowedStakeEtb) {
      setStakeEtb(maxAllowedStakeEtb);
    }
  }, [hasPlayableBalance, stakeEtb, maxAllowedStakeEtb]);

  useEffect(() => {
    if (!hasPlayableBalance && selectedNumbers.length > 0) {
      setSelectedNumbers([]);
    }
  }, [hasPlayableBalance, selectedNumbers.length]);

  const numbers1to80 = useMemo(() => Array.from({ length: 80 }, (_, i) => i + 1), []);
  const selectedSet = useMemo(() => new Set(selectedNumbers), [selectedNumbers]);

  const selectablePlayers = useMemo(
    () => users.filter((u) => u.status !== 'suspended'),
    [users]
  );

  const selectedPlayerObj = useMemo(
    () => selectablePlayers.find((u) => u.uid === selectedPlayerUid) || null,
    [selectablePlayers, selectedPlayerUid]
  );

  const selectedSpotTiers = useMemo(
    () => (selectedNumbers.length > 0 ? getSpotPayoutTiers(selectedNumbers.length, stakeCards) : []),
    [selectedNumbers.length, stakeCards]
  );

  const previewMaxWin = useMemo(() => {
    const count = selectedNumbers.length;
    if (count === 0) return null;
    return calculateKenoPayout(count, count, stakeCards);
  }, [selectedNumbers.length, stakeCards]);

  useEffect(() => {
    if (!isOperatorSession || holderTouchedRef.current) return;
    if (role === 'admin' || (personalRewardCards <= 0 && cardBalance > 0)) {
      setHolderMode('customer');
    }
  }, [isOperatorSession, role, personalRewardCards, cardBalance]);

  const roundWalkInIndex = useMemo(() => {
    if (!targetDraw) return 1;
    const count = tickets.filter(
      (t) => (t.drawId === targetDraw.id || t.drawCode === targetDraw.drawCode) && t.status !== 'voided'
    ).length;
    return Math.max(1, count + 1);
  }, [tickets, targetDraw]);
  const nextWalkInLabel = `Walk-In #${roundWalkInIndex}`;

  useEffect(() => {
    if (!newTicketModalOpen || !isOperatorSession) return;
    const syncClientId = targetBranch?.id || activeClient?.id || profile?.clientId;
    if (!syncClientId) return;

    if (selectedNumbers.length === 0) {
      if (Date.now() - justBookedTvAtRef.current < 1500) {
        return;
      }
      publishTvCounterSync({
        clientId: syncClientId,
        drawId: targetDraw?.id || '',
        drawCode: targetDraw?.drawCode || 'LIVE',
        customerLabel: '',
        selectedNumbers: [],
        stakeEtb,
        cardsCount: stakeCards,
        phase: 'idle',
        updatedAt: Date.now(),
      });
      return;
    }

    const activeCustomerLabel =
      holderMode === 'customer'
        ? customerName.trim() || selectedPlayerObj?.displayName || nextWalkInLabel
        : holderMode === 'self'
          ? `${targetBranch?.brandName || 'Counter'} Desk`
          : profile?.displayName || 'Counter';

    publishTvCounterSync({
      clientId: syncClientId,
      drawId: targetDraw?.id || '',
      drawCode: targetDraw?.drawCode || 'LIVE',
      customerLabel: activeCustomerLabel,
      selectedNumbers,
      stakeEtb,
      cardsCount: stakeCards,
      phase: 'picking',
      updatedAt: Date.now(),
    });
  }, [
    newTicketModalOpen,
    isOperatorSession,
    selectedNumbers,
    stakeEtb,
    stakeCards,
    holderMode,
    customerName,
    selectedPlayerObj?.displayName,
    nextWalkInLabel,
    targetBranch?.id,
    targetBranch?.brandName,
    activeClient?.id,
    profile?.clientId,
    profile?.displayName,
    targetDraw?.id,
    targetDraw?.drawCode,
  ]);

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

  if (!newTicketModalOpen) return null;

  const closeModal = () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setNewTicketModalOpen(false);
  };

  const toggleNumber = (num: number) => {
    unlockAudioContext();
    setErrorMsg(null);
    setSuccessMsg(null);
    if (!selectedSet.has(num) && !hasEnoughCards) {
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

  const handleQuickPick = (count: number) => {
    unlockAudioContext();
    setErrorMsg(null);
    setSuccessMsg(null);
    if (!hasEnoughCards) {
      openAccountModal('deposit');
      return;
    }
    setSelectedNumbers(drawRandomUniqueNumbers(count).sort((a, b) => a - b));
  };

  const handleQuickStartDraw = async () => {
    if (!profile || !isOperatorSession) return;
    unlockAudioContext();
    setQuickFixing('draw');
    setErrorMsg(null);
    try {
      const dateTag = new Date().toISOString().slice(2, 10).replace(/-/g, '');
      const randSuffix = Math.floor(100 + Math.random() * 899);
      const drawCode = `NXP-${dateTag}-${randSuffix}`;
      const drawId = await createNewDraw(profile, {
        title: 'Live 1–80 Studio Round',
        drawCode,
        clientId: targetBranch?.id || 'client-nexaplay-hq',
        countdownSeconds: 60,
        status: 'live',
      });
      setSelectedDrawId(drawId);
      playSoundCue('draw_start', { dedupeKey: `fs-draw-start-${drawId}` });
      setSuccessMsg(`Live round ${drawCode} opened! Tap ISSUE TICKET now.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to start live round.');
    } finally {
      setQuickFixing(null);
    }
  };

  const handleQuickTopUp = async () => {
    if (!profile || !isOwnerDirect || !targetBranch) return;
    setQuickFixing('wallet');
    setErrorMsg(null);
    try {
      await topUpClientCardWallet(profile, targetBranch, 1000, 10000, 'Quick studio wallet load');
      setSuccessMsg(`Loaded +10,000 Cards into ${targetBranch.name}. Ready to issue tickets!`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load Cards.');
    } finally {
      setQuickFixing(null);
    }
  };

  const handleIssue = async () => {
    unlockAudioContext();
    if (!profile) {
      setErrorMsg('Sign in');
      return;
    }
    if (!hasEnoughCards) {
      openAccountModal('deposit');
      setErrorMsg(!branchActive ? 'Paused' : 'Deposit');
      return;
    }
    if (selectedNumbers.length === 0) {
      setErrorMsg('1–10');
      return;
    }

    const resolvedCustomerName =
      isOperatorSession && holderMode === 'customer'
        ? customerName.trim() || selectedPlayerObj?.displayName || nextWalkInLabel
        : '';

    setSubmitting(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      let drawForBet = targetDraw;
      if (drawForBet && drawForBet.drawnNumbers.length > 0) {
        setErrorMsg('Round already drawing. Wait for the next round.');
        setSubmitting(false);
        return;
      }
      if (!drawForBet) {
        const branchId =
          targetBranch?.id ||
          targetClientId ||
          activeClient?.id ||
          profile.clientId ||
          'client-nexaplay-hq';
        const dateTag = new Date().toISOString().slice(2, 10).replace(/-/g, '');
        const randSuffix = Math.floor(100 + Math.random() * 899);
        const drawCode = `NXP-${dateTag}-${randSuffix}`;
        const newDrawId = await createNewDraw(profile, {
          title: 'NexaPlay Keno 1–80',
          drawCode,
          clientId: branchId,
          countdownSeconds: 60,
          status: 'live',
          ifNoneOpen: true,
        });
        const fetchedDraw = await getDrawById(newDrawId);
        if (!fetchedDraw) {
          throw new Error('Unable to open round. Please try again.');
        }
        drawForBet = fetchedDraw;
        setSelectedDrawId(fetchedDraw.id);
      }

      const bookedNumbers = [...selectedNumbers].sort((a, b) => a - b);
      const created = await issueDigitalTicket(
        profile,
        drawForBet,
        bookedNumbers,
        stakeCards,
        effectiveWalletMode
          ? { fundingSource: 'user' }
          : isOperatorSession && holderMode === 'customer'
            ? {
                customerName: resolvedCustomerName,
                targetPlayer: selectedPlayerObj,
                fundingSource: 'client',
              }
            : { fundingSource: 'client' }
      );
      if (isOperatorSession) {
        justBookedTvAtRef.current = Date.now();
        publishTvCounterSync({
          clientId: drawForBet.clientId,
          drawId: drawForBet.id,
          drawCode: drawForBet.drawCode,
          customerLabel: created.username,
          selectedNumbers: bookedNumbers,
          stakeEtb,
          cardsCount: stakeCards,
          phase: 'booked',
          ticketCode: created.ticketCode,
          updatedAt: Date.now(),
        });
      }
      playSoundCue('ticket_generated', { dedupeKey: `fs-ticket-${created.id}` });
      setIssuedTicket(created);
      setSelectedTicketForPrint(created);
      setSelectedNumbers([]);
      setSuccessMsg(`${created.ticketCode} (${formatEtbDisplay(stakeEtb)} ETB)`);
      if (settings.autoPrintTicket) {
        setPendingAutoPrintTicket(created);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to issue ticket.');
    } finally {
      setSubmitting(false);
    }
  };

  const activePass = issuedTicket || tickets[0] || null;

  const copyCustomerPassLink = async (ticket: DigitalTicket) => {
    const link = normalizePublicShareUrl(ticket.qrPayload, ticket.ticketCode, ticket.clientId);
    try {
      await navigator.clipboard.writeText(link);
      setCopiedPassLink(true);
      window.setTimeout(() => setCopiedPassLink(false), 1800);
    } catch {
      // Clipboard blocked fallback
    }
  };

  return (
    <>
      <div
        className="no-print fixed inset-0 z-50 overflow-y-auto text-slate-100"
        style={{
          background: 'linear-gradient(180deg, #071216 0%, #050B0E 100%)',
        }}
      >
        {/* Top Full-Screen Header with Back & X */}
        <header
          className="sticky top-0 z-20 border-b px-4 sm:px-8 py-3 flex items-center justify-between gap-3"
          style={{
            borderColor: `${accentHex}44`,
            backgroundColor: '#060F12',
          }}
        >
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={closeModal}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-semibold text-white cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back</span>
            </button>

            <NexaPlayLogo
              brandName={activeClient?.brandName || settings.brandName || 'NexaPlayKeno'}
              variant={settings.logoVariant}
              accentColor={accentHex}
              goldColor={goldHex}
              size="md"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => openAccountModal('deposit')}
              className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl border border-emerald-500/40 bg-emerald-600/20 hover:bg-emerald-600/30 text-xs font-bold text-emerald-200 cursor-pointer"
            >
              <ArrowDownToLine className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Deposit</span>
            </button>

            <button
              type="button"
              onClick={() => openAccountModal('withdraw')}
              className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl border border-[#D4AF37]/45 bg-[#D4AF37]/15 hover:bg-[#D4AF37]/25 text-xs font-bold text-[#FDE68A] cursor-pointer"
            >
              <ArrowUpFromLine className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Withdraw</span>
            </button>

            <button
              type="button"
              onClick={() => {
                unlockAudioContext();
                setNewTicketModalOpen(false);
                setActiveSection('tv');
              }}
              className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-bold text-white cursor-pointer"
            >
              <Tv className="w-3.5 h-3.5 text-emerald-400" />
              <span className="hidden sm:inline">TV</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setRefreshing(true);
                triggerRefresh();
                window.setTimeout(() => setRefreshing(false), 600);
              }}
              aria-label="Refresh ticket studio"
              className="p-2 rounded-xl border border-white/15 hover:bg-white/10 text-slate-200 cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-[#D4AF37]' : ''}`} />
            </button>

            <button
              type="button"
              onClick={closeModal}
              aria-label="Close New Ticket screen"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-red-400/35 bg-red-500/15 hover:bg-red-500/25 text-xs font-bold text-red-100 cursor-pointer"
            >
              <X className="w-4 h-4" />
              <span className="hidden sm:inline">Close</span>
            </button>
          </div>
        </header>

        {/* Full-Screen Branded Studio Body */}
        <div className="max-w-7xl mx-auto px-4 sm:px-8 py-6 space-y-6">
          {/* Colorful Hero Strip */}
          <div
            style={{
              background: activeTheme.headerGradient,
              borderColor: goldHex,
            }}
            className="relative rounded-2xl border-2 px-5 py-4 overflow-hidden shadow-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-4"
          >
            <TicketSecurityBannerSvg theme={activeTheme} ticketCode={issuedTicket?.ticketCode || 'NEW-TICKET'} />
            <div className="relative z-10 space-y-1">
              <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-amber-200">
                <Sparkles className="w-4 h-4" />
                <span>New Ticket · 1–80</span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-display font-extrabold text-white">
                {activeClient?.brandName || settings.brandName || 'NexaPlayKeno'} Ticket
              </h1>
            </div>
            <div className="relative z-10 flex items-center gap-3 shrink-0">
              <TicketHoloSealSvg theme={activeTheme} size={44} />
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
            {/* Left 7 Cols: Full-Screen 1-80 Selector */}
            <div
              className="xl:col-span-7 rounded-2xl border-2 bg-[#081317]/95 p-5 sm:p-6 space-y-4 shadow-2xl"
              style={{ borderColor: `${accentHex}55` }}
            >
              {/* Draw Selection + Quick Pick Row */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <select
                  value={targetDraw?.id || ''}
                  onChange={(e) => setSelectedDrawId(e.target.value)}
                  disabled={openDraws.length === 0}
                  aria-label="Select Draw Session"
                  className="flex-1 rounded-xl bg-[#050C0F] border border-white/15 px-3.5 py-2.5 text-sm font-medium text-white"
                >
                  {openDraws.length === 0 ? (
                    <option value="">No active or scheduled draw</option>
                  ) : (
                    openDraws.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.drawCode} · {d.title} ({d.status.toUpperCase()})
                      </option>
                    ))
                  )}
                </select>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleQuickPick(3)}
                    className="px-3 py-2 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-bold text-[#D4AF37] cursor-pointer"
                  >
                    Quick 3
                  </button>
                  <button
                    type="button"
                    onClick={() => handleQuickPick(5)}
                    className="px-3 py-2 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-bold text-emerald-300 cursor-pointer"
                  >
                    Quick 5
                  </button>
                  <button
                    type="button"
                    onClick={() => handleQuickPick(8)}
                    className="px-3 py-2 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-bold text-cyan-300 cursor-pointer"
                  >
                    Quick 8
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedNumbers([])}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-xs text-slate-300 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Clear</span>
                  </button>
                </div>
              </div>

              {/* Operator Ticket Holder Mode: My Account vs Branch vs Customer */}
              {isOperatorSession && (
                <div className="rounded-xl border border-white/10 bg-[#050C0F]/90 p-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                      <UserCheck className="w-4 h-4 text-[#D4AF37]" />
                      <span>Ticket Holder</span>
                    </span>
                    <div className="inline-flex rounded-lg border border-white/15 bg-[#091418] p-0.5 text-xs">
                      <button
                        type="button"
                        onClick={() => {
                          holderTouchedRef.current = true;
                          setHolderMode('wallet');
                          setErrorMsg(null);
                        }}
                        className={`px-3 py-1 rounded-md font-semibold cursor-pointer ${
                          holderMode === 'wallet' ? 'bg-sky-600 text-white' : 'text-slate-300 hover:text-white'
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
                        className={`px-3 py-1 rounded-md font-semibold cursor-pointer ${
                          holderMode === 'self' ? 'bg-emerald-600 text-white' : 'text-slate-300 hover:text-white'
                        }`}
                      >
                        Branch ({profile?.displayName?.split(' ')[0] || 'Me'})
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          holderTouchedRef.current = true;
                          setHolderMode('customer');
                          setErrorMsg(null);
                        }}
                        className={`px-3 py-1 rounded-md font-semibold cursor-pointer ${
                          holderMode === 'customer' ? 'bg-[#D4AF37] text-slate-950' : 'text-slate-300 hover:text-white'
                        }`}
                      >
                        Customer (Cash)
                      </button>
                    </div>
                  </div>

                  {holderMode === 'customer' && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      <select
                        value={selectedPlayerUid}
                        onChange={(e) => {
                          const uid = e.target.value;
                          setSelectedPlayerUid(uid);
                          const matched = selectablePlayers.find((u) => u.uid === uid);
                          if (matched) {
                            setCustomerName(matched.displayName);
                          }
                        }}
                        aria-label="Assign to Registered Player"
                        className="rounded-lg bg-[#091418] border border-white/15 px-3 py-2 text-white"
                      >
                        <option value="">Walk-in Cash (Auto: {nextWalkInLabel})</option>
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
                        className="rounded-lg bg-[#091418] border border-white/15 px-3 py-2 text-white placeholder:text-slate-500"
                      />
                    </div>
                  )}
                </div>
              )}

              {/* Clear Blocker Readiness Helpers (never silently disable) */}
              {(!targetDraw || !hasEnoughCards) && (
                <div className="rounded-xl border border-amber-400/40 bg-amber-500/10 p-3 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-100">
                  <span>
                    {!targetDraw
                      ? 'Waiting for next round'
                      : isOperatorSession
                        ? `Balance: ${formatEtbDisplay(availablePlayEtb)} ETB`
                        : 'Deposit required'}
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    {!hasEnoughCards && (
                      <button
                        type="button"
                        onClick={() => openAccountModal('deposit')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D4AF37]/50 bg-[#D4AF37]/20 hover:bg-[#D4AF37]/30 text-[#FDE68A] font-bold cursor-pointer"
                      >
                        <Wallet className="w-3.5 h-3.5" />
                        <span>Deposit</span>
                      </button>
                    )}
                    {isOperatorSession && !targetDraw && (
                      <button
                        type="button"
                        disabled={quickFixing !== null}
                        onClick={() => void handleQuickStartDraw()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>{quickFixing === 'draw' ? 'Starting...' : 'Start Live Round'}</span>
                      </button>
                    )}
                    {!effectiveWalletMode && isOwnerDirect && targetDraw && !hasEnoughCards && targetBranch && (
                      <button
                        type="button"
                        disabled={quickFixing !== null}
                        onClick={() => void handleQuickTopUp()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#D4AF37] hover:bg-[#E5C158] text-slate-950 font-bold cursor-pointer"
                      >
                        <Wallet className="w-3.5 h-3.5" />
                        <span>{quickFixing === 'wallet' ? 'Loading...' : '+10,000 Cards Now'}</span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Giant Tactile 1–80 Number Grid */}
              <div className="grid grid-cols-5 sm:grid-cols-10 gap-1.5 sm:gap-2">
                {numbers1to80.map((num) => {
                  const isSel = selectedSet.has(num);
                  return (
                    <button
                      key={num}
                      type="button"
                      onClick={() => toggleNumber(num)}
                      style={
                        isSel
                          ? {
                              backgroundColor: accentHex,
                              borderColor: goldHex,
                            }
                          : undefined
                      }
                      className={`relative h-11 sm:h-12 rounded-xl font-mono text-base font-extrabold tabular-nums border transition-colors cursor-pointer select-none ${
                        isSel
                          ? 'text-white'
                          : 'bg-[#0C191F] text-slate-200 border-white/10 hover:border-white/30 hover:bg-[#13262F]'
                      }`}
                    >
                      {String(num).padStart(2, '0')}
                    </button>
                  );
                })}
              </div>

              {/* Sticky Bottom Controls & Always-Visible ISSUE TICKET Button */}
              <div className="sticky bottom-2 z-20 rounded-xl border border-white/15 bg-[#061014] p-3.5 space-y-3 shadow-2xl">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-semibold text-slate-300 mr-1">
                      Selected ({selectedNumbers.length}/10):
                    </span>
                    {selectedNumbers.length === 0 ? (
                      <span className="text-xs text-slate-400">Pick 1–10</span>
                    ) : (
                      selectedNumbers.map((n) => (
                        <span
                          key={n}
                          style={{ borderColor: goldHex, backgroundColor: `${accentHex}33` }}
                          className="w-7 h-7 rounded-lg border font-mono text-xs font-extrabold text-white flex items-center justify-center"
                        >
                          {String(n).padStart(2, '0')}
                        </span>
                      ))
                    )}
                  </div>
                  {previewMaxWin && (
                    <span className="text-xs font-mono font-bold text-[#D4AF37]">
                      Top Win: {formatEtbDisplay(previewMaxWin.payoutCards / ratePerEtb)} ETB ({previewMaxWin.multiplier}x)
                    </span>
                  )}
                </div>

                {selectedSpotTiers.length > 0 && (
                  <div className="text-[11px] font-mono text-slate-200 bg-[#050C0F] border border-white/10 rounded-lg px-2.5 py-1.5">
                    <span className="text-slate-400 mr-1.5">
                      {selectedNumbers.length}-Spot Payout (Bet {formatEtbDisplay(stakeEtb)} ETB):
                    </span>
                    {selectedSpotTiers.map((tier, idx) => (
                      <span key={tier.hits}>
                        {idx > 0 && <span className="text-slate-600 mx-1.5">·</span>}
                        <span className="text-emerald-300">{tier.hits} Hit</span>{' '}
                        <strong className="text-[#D4AF37]">
                          {formatEtbDisplay(tier.payoutCards / ratePerEtb)} ETB ({tier.multiplier}x)
                        </strong>
                      </span>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-12 gap-2">
                  <div className="col-span-6 sm:col-span-4 flex items-center justify-between rounded-xl bg-[#050C0F] border border-white/15 px-2.5 h-12">
                    <button
                      type="button"
                      onClick={() => setStakeEtb((p) => Math.max(1, p - 1))}
                      aria-label="Decrease Bet ETB"
                      className="p-2 text-slate-300 hover:text-white cursor-pointer"
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                    <div className="text-center">
                      <input
                        type="number"
                        min={1}
                        max={maxAllowedStakeEtb}
                        value={stakeEtb}
                        onChange={(e) =>
                          setStakeEtb(Math.max(1, Math.min(maxAllowedStakeEtb, Math.floor(Number(e.target.value) || 1))))
                        }
                        aria-label="Ticket Bet ETB"
                        className="w-14 bg-transparent text-center font-mono text-base font-extrabold text-white focus:outline-none"
                      />
                      <span className="text-[10px] text-slate-400 block -mt-1">ETB</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setStakeEtb((p) => Math.min(maxAllowedStakeEtb, p + 1))}
                      aria-label="Increase Bet ETB"
                      className="p-2 text-slate-300 hover:text-white cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setStakeEtb((p) => Math.min(maxAllowedStakeEtb, Math.max(2, p * 2)))}
                    className="col-span-3 sm:col-span-2 h-12 rounded-xl bg-[#050C0F] border border-white/15 hover:bg-white/5 font-mono text-xs font-bold cursor-pointer"
                    style={{ color: accentHex }}
                  >
                    X2
                  </button>

                  <button
                    type="button"
                    onClick={() => setStakeEtb(Math.min(maxAllowedStakeEtb, 500))}
                    className="col-span-3 sm:col-span-2 h-12 rounded-xl bg-[#050C0F] border border-white/15 hover:bg-white/5 font-mono text-xs font-bold cursor-pointer"
                    style={{ color: goldHex }}
                  >
                    MAX
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleIssue()}
                    disabled={submitting}
                    style={{
                      backgroundColor:
                        selectedNumbers.length > 0 && targetDraw && hasEnoughCards ? accentHex : '#1E3A32',
                      borderColor: goldHex,
                    }}
                    className="col-span-12 sm:col-span-4 h-12 rounded-xl border text-white font-display text-sm font-extrabold hover:brightness-110 disabled:opacity-55 cursor-pointer shadow-lg"
                  >
                    {submitting
                      ? 'ISSUING...'
                      : selectedNumbers.length === 0
                        ? 'PICK NUMBERS -> ISSUE'
                        : `ISSUE TICKET · ${formatEtbDisplay(stakeEtb)} ETB`}
                  </button>
                </div>

                {errorMsg && (
                  <div className="p-2.5 rounded-xl border border-red-500/35 bg-red-500/15 text-xs text-red-100">
                    {errorMsg}
                  </div>
                )}
                {successMsg && (
                  <div className="p-2.5 rounded-xl border border-emerald-500/35 bg-emerald-500/15 text-xs text-emerald-100 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{successMsg}</span>
                  </div>
                )}
              </div>
            </div>

            {/* Right 5 Cols: Vibrant Live Branded Ticket Pass Card */}
            <div className="xl:col-span-5 space-y-4">
              {activePass ? (
                <div
                  style={{ borderColor: activeTheme.cardBorder }}
                  className="rounded-2xl border-2 bg-[#071316]/95 overflow-hidden shadow-2xl"
                >
                  <div
                    style={{ background: activeTheme.headerGradient }}
                    className="relative px-5 py-4 flex items-center justify-between overflow-hidden"
                  >
                    <TicketSecurityBannerSvg theme={activeTheme} ticketCode={activePass.ticketCode} />
                    <div className="relative z-10 flex items-center justify-between w-full">
                      <NexaPlayLogo
                        brandName={activeClient?.brandName || settings.brandName || 'NexaPlayKeno'}
                        variant={settings.logoVariant}
                        accentColor={activeTheme.accentHex}
                        goldColor={goldHex}
                        size="sm"
                      />
                      <TicketHoloSealSvg theme={activeTheme} size={34} />
                    </div>
                  </div>

                  <div className="relative p-5 space-y-4">
                    <TicketWatermarkPatternSvg theme={activeTheme} />
                    <div className="relative z-10 space-y-4">
                      <div className="grid grid-cols-2 gap-3 text-xs">
                        <div>
                          <p className="text-slate-400">Ticket ID</p>
                          <p className="font-mono text-sm font-extrabold text-white break-all">
                            {activePass.ticketCode}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="text-slate-400">Stake</p>
                          <p className="font-mono text-base font-extrabold text-[#D4AF37]">
                            {formatEtbDisplay((activePass.stakeCards ?? 2) / ratePerEtb)} ETB
                          </p>
                        </div>
                        <div className="col-span-2">
                          <p className="text-slate-400">{isOperatorSession ? 'Holder / Customer' : 'Player'}</p>
                          <p className="text-sm font-bold text-emerald-300 truncate">
                            {activePass.username}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {activePass.selectedNumbers.map((num) => {
                          const matched = activePass.matchedNumbers.includes(num);
                          return (
                            <span
                              key={num}
                              style={matched ? undefined : { borderColor: activeTheme.accentHex }}
                              className={`w-9 h-9 rounded-lg border font-mono text-xs font-bold flex items-center justify-center ${
                                matched
                                  ? 'bg-[#D4AF37] text-slate-950 border-amber-200'
                                  : 'bg-white/5 text-white'
                              }`}
                            >
                              {String(num).padStart(2, '0')}
                            </span>
                          );
                        })}
                      </div>

                      <div className="flex items-center justify-between gap-4 pt-3 border-t border-white/10">
                        <div className="text-xs space-y-1">
                          <p className="font-mono text-slate-300">{activePass.drawCode}</p>
                          <p className="font-bold text-white">{activePass.outcomeLabel}</p>
                          <p className="text-[11px] text-slate-400">{formatTimestamp(activePass.createdAt)}</p>
                        </div>
                        <div
                          className="p-2.5 bg-white rounded-xl border-2 shrink-0"
                          style={{ borderColor: activeTheme.qrFrameBorder }}
                        >
                          <QRCodeSVG
                            value={activePass.qrPayload || activePass.ticketCode}
                            size={96}
                            level="M"
                            fgColor={activeTheme.qrFgColor}
                            bgColor="#FFFFFF"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedTicketForPrint(activePass);
                            setNewTicketModalOpen(false);
                            setActiveSection('print');
                          }}
                          style={{ backgroundColor: accentHex }}
                          className="flex-1 py-2.5 px-4 rounded-xl text-white text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
                        >
                          <Printer className="w-4 h-4" />
                          <span>Print QR Card</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void copyCustomerPassLink(activePass)}
                          className="px-3.5 py-2.5 rounded-xl border border-[#D4AF37]/45 bg-[#D4AF37]/15 hover:bg-[#D4AF37]/25 text-xs font-bold text-[#FDE68A] inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          {copiedPassLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          <span>{copiedPassLink ? 'Copied' : isOperatorSession ? 'Customer Link' : 'Share Link'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setIssuedTicket(null);
                            setSelectedNumbers(drawRandomUniqueNumbers(5).sort((a, b) => a - b));
                          }}
                          className="px-3.5 py-2.5 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-semibold text-white cursor-pointer"
                        >
                          Quick 5
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div
                  className="rounded-2xl border-2 border-dashed p-10 text-center space-y-3 bg-[#081317]/80"
                  style={{ borderColor: `${accentHex}55` }}
                >
                  <Sparkles className="w-8 h-8 mx-auto text-[#D4AF37]" />
                  <p className="text-sm font-display font-bold text-white">New Ticket</p>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Print-Only Output if Auto-Print triggers inside Full-Screen New Ticket */}
      {pendingAutoPrintTicket && (
        <div className="print-only-block">
          <div className="flex flex-col items-center py-4">
            <div className="print-card-cr80 w-full max-w-[400px]">
              <CompactPassCard
                ticket={pendingAutoPrintTicket}
                theme={activeTheme}
                brandName={activeClient?.brandName || settings.brandName || 'NexaPlayKeno'}
                logoVariant={settings.logoVariant}
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
