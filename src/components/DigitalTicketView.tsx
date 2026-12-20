import { useEffect, useMemo, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  Printer,
  Sparkles,
  Trash2,
  CheckCircle2,
  Ban,
  QrCode,
  ScanLine,
  Award,
  ArrowLeft,
  Plus,
  X,
  UserCheck,
  Play,
  Wallet,
  Copy,
  Check,
  Radio,
} from 'lucide-react';
import { useNexaPlay } from '../context/NexaPlayContext';
import { normalizePublicShareUrl } from '../lib/publicLinks';
import { calculateKenoPayout, evaluateMatchTier, formatTimestamp, playSoundCue } from '../lib/sound';
import {
  TICKET_COLOR_THEMES,
  TicketColorThemeId,
  getTicketTheme,
} from '../lib/ticketThemes';
import {
  createNewDraw,
  drawRandomUniqueNumbers,
  issueDigitalTicket,
  lookupTicketByQrOrCode,
  redeemDigitalTicket,
  topUpClientCardWallet,
  updatePlatformSettings,
  voidDigitalTicket,
} from '../services/nexaplayService';
import { NexaPlayLogo } from './NexaPlayLogo';
import { OutOfCardsAccountModal } from './OutOfCardsAccountModal';
import { CompactPassCard } from './PrintableTicket';
import { TicketHistory } from './TicketHistory';
import {
  TicketHoloSealSvg,
  TicketSecurityBannerSvg,
  TicketWatermarkPatternSvg,
} from './TicketArtwork';
import { DigitalTicket } from '../types/nexaplay';

interface DigitalTicketViewProps {
  playerOnly?: boolean;
}

export function DigitalTicketView({ playerOnly = false }: DigitalTicketViewProps = {}) {
  const {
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
    setActiveSection,
    goBack,
    canGoBack,
    setNewTicketModalOpen,
    setSelectedTicketForPrint,
  } = useNexaPlay();

  const isOperator = role === 'admin' || role === 'owner';
  const isOwnerDirect = role === 'owner' && linkEntryType === 'direct';

  const openDraws = useMemo(() => {
    const eligible = draws.filter((d) => d.status === 'scheduled' || d.status === 'live');
    const scopedTenantId = targetClientId || (role !== 'owner' ? activeClient?.id || profile?.clientId : null);
    if (scopedTenantId) {
      return eligible.filter((d) => d.clientId === scopedTenantId);
    }
    if (activeClient) {
      const tenantSpecific = eligible.filter((d) => d.clientId === activeClient.id);
      if (tenantSpecific.length > 0) return tenantSpecific;
    }
    return eligible;
  }, [draws, activeClient, targetClientId, role, profile?.clientId]);

  const [selectedDrawId, setSelectedDrawId] = useState<string>('');
  const [selectedNumbers, setSelectedNumbers] = useState<number[]>([]);
  const [stakeCards, setStakeCards] = useState<number>(2);
  const [holderMode, setHolderMode] = useState<'wallet' | 'self' | 'customer'>('wallet');
  const [selectedPlayerUid, setSelectedPlayerUid] = useState<string>('');
  const [customerName, setCustomerName] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [quickFixing, setQuickFixing] = useState<'draw' | 'wallet' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [activePreviewTicketId, setActivePreviewTicketId] = useState<string>('');
  const [lastIssuedTicket, setLastIssuedTicket] = useState<DigitalTicket | null>(null);
  const [pendingAutoPrintId, setPendingAutoPrintId] = useState<string | null>(null);
  const [verifyInput, setVerifyInput] = useState('');
  const [remoteVerifiedTicket, setRemoteVerifiedTicket] = useState<DigitalTicket | null>(null);
  const [redeemingQr, setRedeemingQr] = useState(false);
  const [copiedPassLink, setCopiedPassLink] = useState(false);
  const [accountModalOpen, setAccountModalOpen] = useState(false);

  const themeId = (settings.cardThemeId as TicketColorThemeId) || 'emerald';
  const activeTheme = useMemo(() => getTicketTheme(themeId), [themeId]);

  const handleSelectTheme = (id: TicketColorThemeId) => {
    if (role !== 'owner' || !profile) return;
    void updatePlatformSettings(profile, { cardThemeId: id });
  };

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

  const isOperatorSession = isOperator && linkEntryType !== 'play';
  const isPlayerWalletMode = role === 'user' || linkEntryType === 'play';
  const effectiveWalletMode = isPlayerWalletMode || (isOperatorSession && holderMode === 'wallet');
  const cardBalance = targetBranch?.cardBalance ?? 0;
  const personalRewardCards = profile?.rewardBalance ?? 0;
  const availablePlayCards = effectiveWalletMode ? personalRewardCards : cardBalance;
  const branchActive = Boolean(targetBranch && targetBranch.status === 'active');
  const hasEnoughCards = branchActive && availablePlayCards >= 1 && availablePlayCards >= stakeCards;
  const maxAllowedStake = availablePlayCards > 0 ? Math.min(5000, availablePlayCards) : 1;

  useEffect(() => {
    if (availablePlayCards > 0 && stakeCards > maxAllowedStake) {
      setStakeCards(maxAllowedStake);
    }
  }, [availablePlayCards, stakeCards, maxAllowedStake]);

  const selectablePlayers = useMemo(
    () => users.filter((u) => u.status !== 'suspended'),
    [users]
  );

  const selectedPlayerObj = useMemo(
    () => selectablePlayers.find((u) => u.uid === selectedPlayerUid) || null,
    [selectablePlayers, selectedPlayerUid]
  );

  const previewTicket = useMemo(() => {
    if (activePreviewTicketId) {
      const found = tickets.find((t) => t.id === activePreviewTicketId);
      if (found) return found;
      if (lastIssuedTicket && lastIssuedTicket.id === activePreviewTicketId) {
        return lastIssuedTicket;
      }
    }
    return lastIssuedTicket || tickets[0] || null;
  }, [tickets, activePreviewTicketId, lastIssuedTicket]);

  const qrVerification = useMemo(() => {
    const raw = verifyInput.trim();
    if (!raw) return null;

    let code = raw;
    let parsedNumbers: number[] | null = null;
    let parsedDrawCode: string | null = null;

    if (raw.includes('verify=')) {
      const m = raw.match(/verify=([a-zA-Z0-9_-]+)/i);
      if (m?.[1]) code = m[1];
    } else if (raw.startsWith('{')) {
      try {
        const parsed = JSON.parse(raw) as {
          ticketCode?: string;
          drawCode?: string;
          numbers?: number[];
        };
        if (parsed.ticketCode) code = parsed.ticketCode;
        if (parsed.drawCode) parsedDrawCode = parsed.drawCode;
        if (Array.isArray(parsed.numbers)) parsedNumbers = parsed.numbers;
      } catch {
        return { valid: false, message: 'Invalid QR code format.' };
      }
    }

    const matchedTicket =
      tickets.find(
        (t) =>
          t.ticketCode.toLowerCase() === code.toLowerCase() ||
          t.id.toLowerCase() === code.toLowerCase()
      ) ||
      (remoteVerifiedTicket &&
      (remoteVerifiedTicket.ticketCode.toLowerCase() === code.toLowerCase() ||
        remoteVerifiedTicket.id.toLowerCase() === code.toLowerCase())
        ? remoteVerifiedTicket
        : undefined);
    const drawLookupCode = matchedTicket?.drawCode || parsedDrawCode;
    const linkedDraw = drawLookupCode
      ? draws.find((d) => d.drawCode.toLowerCase() === drawLookupCode.toLowerCase())
      : undefined;

    if (matchedTicket) {
      const drawNums = new Set(linkedDraw?.drawnNumbers || []);
      const liveMatched = matchedTicket.selectedNumbers.filter((n) => drawNums.has(n));
      const payout = calculateKenoPayout(
        matchedTicket.spotCount,
        liveMatched.length,
        matchedTicket.stakeCards ?? 2
      );
      return {
        valid: matchedTicket.status !== 'voided',
        ticket: matchedTicket,
        draw: linkedDraw,
        matchedCount: liveMatched.length,
        payoutCards: matchedTicket.payoutCards ?? payout.payoutCards,
        multiplier: matchedTicket.payoutMultiplier ?? payout.multiplier,
        liveTier: linkedDraw
          ? evaluateMatchTier(matchedTicket.spotCount, liveMatched.length)
          : matchedTicket.outcomeLabel,
        message:
          matchedTicket.status === 'voided'
            ? `${matchedTicket.ticketCode} · VOIDED`
            : matchedTicket.redeemed
              ? `${matchedTicket.ticketCode} · Redeemed`
              : `${matchedTicket.ticketCode} · Verified (${matchedTicket.status})`,
      };
    }

    if (parsedNumbers && parsedDrawCode && linkedDraw) {
      const drawNums = new Set(linkedDraw.drawnNumbers);
      const hits = parsedNumbers.filter((n) => drawNums.has(n));
      return {
        valid: true,
        draw: linkedDraw,
        matchedCount: hits.length,
        liveTier: evaluateMatchTier(parsedNumbers.length, hits.length),
        message: `${linkedDraw.drawCode} · ${hits.length} matched`,
      };
    }

    return {
      valid: false,
      message: 'Ticket not in current list — press Lookup.',
    };
  }, [verifyInput, tickets, draws, remoteVerifiedTicket]);

  const handleRemoteLookup = async () => {
    if (!verifyInput.trim()) return;
    const found = await lookupTicketByQrOrCode(verifyInput);
    setRemoteVerifiedTicket(found);
  };

  const handleRedeemVerifiedTicket = async (ticket: DigitalTicket) => {
    if (!profile) return;
    setRedeemingQr(true);
    setErrorMsg(null);
    try {
      const updated = await redeemDigitalTicket(profile, ticket);
      setRemoteVerifiedTicket(updated);
      playSoundCue('winner', { dedupeKey: `dt-redeem-${updated.id}` });
      setSuccessMsg(`Redeemed ${updated.ticketCode} (${updated.payoutCards ?? 0} Cards prize).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to redeem ticket.');
    } finally {
      setRedeemingQr(false);
    }
  };

  const toggleNumber = (num: number) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    if (!selectedSet.has(num) && !hasEnoughCards) {
      setAccountModalOpen(true);
      return;
    }
    setSelectedNumbers((prev) => {
      if (prev.includes(num)) {
        return prev.filter((n) => n !== num);
      }
      if (prev.length >= 10) {
        setErrorMsg('Max 10 numbers.');
        return prev;
      }
      return [...prev, num].sort((a, b) => a - b);
    });
  };

  const handleQuickPick = (count: number) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    if (!hasEnoughCards) {
      setAccountModalOpen(true);
      return;
    }
    setSelectedNumbers(drawRandomUniqueNumbers(count).sort((a, b) => a - b));
  };

  const handleQuickStartDraw = async () => {
    if (!profile || !isOwnerDirect) return;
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
      playSoundCue('draw_start', { dedupeKey: `dt-draw-start-${drawId}` });
      setSuccessMsg(`Live round ${drawCode} opened! Tap Issue Ticket now.`);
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
      setSuccessMsg(`Loaded +10,000 Cards into ${targetBranch.name}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load Cards.');
    } finally {
      setQuickFixing(null);
    }
  };

  const handleIssueTicket = async () => {
    if (!profile) {
      setErrorMsg('Please sign in first.');
      return;
    }
    if (!targetDraw) {
      setErrorMsg(
        isOwnerDirect
          ? 'No active or scheduled draw round. Click "Start Live Round" first.'
          : 'No open draw round right now.'
      );
      return;
    }
    if (selectedNumbers.length < 1) {
      setErrorMsg('Pick 1–10 numbers above (or tap Quick 5) first.');
      return;
    }
    if (!branchActive || availablePlayCards < stakeCards) {
      setAccountModalOpen(true);
      setErrorMsg(
        !branchActive
          ? 'Round is temporarily paused for this terminal.'
          : effectiveWalletMode
            ? 'Insufficient balance. Deposit ETB to continue.'
            : isOwnerDirect
              ? `Insufficient Cards (${cardBalance.toLocaleString()} left). Top up Cards first.`
              : 'Cards finished. View Account & deposit details to refill.'
      );
      return;
    }
    if (isOperatorSession && holderMode === 'customer' && !customerName.trim() && !selectedPlayerObj) {
      setErrorMsg('Enter a Customer Name or select a Registered Player.');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const created = await issueDigitalTicket(
        profile,
        targetDraw,
        selectedNumbers,
        stakeCards,
        effectiveWalletMode
          ? { fundingSource: 'user' }
          : isOperator && holderMode === 'customer'
            ? {
                customerName: customerName.trim() || selectedPlayerObj?.displayName,
                targetPlayer: selectedPlayerObj,
                fundingSource: 'client',
              }
            : { fundingSource: 'client' }
      );
      playSoundCue('ticket_generated', { dedupeKey: `ticket-${created.id}` });
      setLastIssuedTicket(created);
      setActivePreviewTicketId(created.id);
      setSelectedTicketForPrint(created);
      setSelectedNumbers([]);
      setSuccessMsg(
        settings.autoPrintTicket
          ? `Issued ${created.ticketCode} for ${created.username} (${stakeCards} Cards) · Opening print...`
          : `Issued ${created.ticketCode} for ${created.username} (${stakeCards} Cards)`
      );
      if (settings.autoPrintTicket) {
        setPendingAutoPrintId(created.id);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to issue ticket.');
    } finally {
      setSubmitting(false);
    }
  };

  useEffect(() => {
    if (!pendingAutoPrintId || !previewTicket || previewTicket.id !== pendingAutoPrintId) {
      return;
    }
    let cancelled = false;
    let timerId: number | undefined;
    const rafId = window.requestAnimationFrame(() => {
      timerId = window.setTimeout(() => {
        if (cancelled) return;
        setPendingAutoPrintId(null);
        window.print();
      }, 80);
    });
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      if (timerId !== undefined) window.clearTimeout(timerId);
    };
  }, [pendingAutoPrintId, previewTicket]);

  const handlePrintTicket = (ticket: DigitalTicket) => {
    setSelectedTicketForPrint(ticket);
    setActiveSection('print');
  };

  const copyCustomerPassLink = async (ticket: DigitalTicket) => {
    const link = normalizePublicShareUrl(ticket.qrPayload, ticket.ticketCode, ticket.clientId);
    try {
      await navigator.clipboard.writeText(link);
      setCopiedPassLink(true);
      window.setTimeout(() => setCopiedPassLink(false), 1800);
    } catch {
      // Ignore clipboard restriction
    }
  };

  const numbers1to80 = useMemo(() => Array.from({ length: 80 }, (_, i) => i + 1), []);
  const selectedSet = useMemo(() => new Set(selectedNumbers), [selectedNumbers]);
  const previewSelectedSet = useMemo(
    () => new Set(previewTicket?.selectedNumbers || []),
    [previewTicket]
  );
  const previewMatchedSet = useMemo(
    () => new Set(previewTicket?.matchedNumbers || []),
    [previewTicket]
  );

  return (
    <>
    <div className="no-print space-y-6">
      {/* Compact Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-white/10">
        <div>
          <h1 className="text-2xl font-display font-bold text-white">Digital Tickets</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Pick 1–10{settings.autoPrintTicket ? ' · Auto-Print ON' : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {canGoBack && (
            <button
              type="button"
              onClick={() => goBack()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/15 hover:bg-white/5 text-xs font-semibold text-white cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setNewTicketModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Ticket</span>
          </button>
          {/* Card & QR Color Theme Selector (System Owner Only) */}
          {role === 'owner' && (
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#0D1512] border border-white/10">
              <span className="text-xs text-slate-400">Owner Color:</span>
              <div className="flex items-center gap-1.5 flex-wrap">
                {TICKET_COLOR_THEMES.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => handleSelectTheme(t.id)}
                    title={t.name}
                    aria-label={t.name}
                    style={{ background: t.swatchHex }}
                    className={`w-5 h-5 rounded-full transition-transform cursor-pointer ${
                      themeId === t.id ? 'ring-2 ring-white scale-110' : 'opacity-70 hover:opacity-100'
                    }`}
                  />
                ))}
              </div>
            </div>
          )}

          {previewTicket && (
            <button
              type="button"
              onClick={() => handlePrintTicket(previewTicket)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#D4AF37] hover:bg-[#E5C158] text-slate-950 text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>Print Card</span>
            </button>
          )}

          {canGoBack && (
            <button
              type="button"
              onClick={() => goBack()}
              aria-label="Close Digital Tickets"
              className="p-2 rounded-lg border border-white/15 hover:bg-white/5 text-slate-300 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Main Split: 1–80 Picker + Color Pass Card */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Number Picker */}
        <div className="xl:col-span-7 rounded-xl border border-white/10 bg-[#0D1512] p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <select
              value={targetDraw?.id || ''}
              onChange={(e) => setSelectedDrawId(e.target.value)}
              disabled={openDraws.length === 0}
              aria-label="Target Draw Session"
              className="flex-1 rounded-lg bg-[#060A08] border border-white/15 px-3 py-2 text-sm text-white"
            >
              {openDraws.length === 0 ? (
                <option value="">No open draws</option>
              ) : (
                openDraws.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.drawCode} · {d.title}
                  </option>
                ))
              )}
            </select>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => handleQuickPick(5)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-medium text-white cursor-pointer whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>Quick 5</span>
              </button>
              <button
                type="button"
                onClick={() => handleQuickPick(8)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-medium text-white cursor-pointer whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
                <span>Quick 8</span>
              </button>
              <button
                type="button"
                onClick={() => setSelectedNumbers([])}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-300 cursor-pointer whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear</span>
              </button>
            </div>
          </div>

          {/* Operator Holder Selection: My Account vs Branch vs For Customer */}
          {isOperatorSession && (
            <div className="rounded-lg border border-white/10 bg-[#060A08] p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                  <UserCheck className="w-3.5 h-3.5 text-[#D4AF37]" />
                  <span>Ticket Holder</span>
                </span>
                <div className="inline-flex rounded-lg border border-white/15 bg-[#0D1512] p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setHolderMode('wallet');
                      setErrorMsg(null);
                    }}
                    className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                      holderMode === 'wallet' ? 'bg-sky-600 text-white' : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    My Account
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setHolderMode('self');
                      setErrorMsg(null);
                    }}
                    className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                      holderMode === 'self' ? 'bg-emerald-600 text-white' : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    Branch
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setHolderMode('customer');
                      setErrorMsg(null);
                    }}
                    className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                      holderMode === 'customer' ? 'bg-[#D4AF37] text-slate-950' : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    For Customer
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
                    aria-label="Select Registered Customer"
                    className="rounded-lg bg-[#0D1512] border border-white/15 px-2.5 py-2 text-white"
                  >
                    <option value="">Walk-in Customer (Name Only)</option>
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
                    placeholder="Customer Name (e.g. Caalaa B.)"
                    className="rounded-lg bg-[#0D1512] border border-white/15 px-3 py-2 text-white placeholder:text-slate-500"
                  />
                </div>
              )}
            </div>
          )}

          {/* Blocker Status + 1-click Owner Fix / View Account */}
          {(!targetDraw || !hasEnoughCards) && (
            <div className="rounded-lg border border-amber-400/40 bg-amber-500/10 p-3 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-100">
              <span>
                {!targetDraw
                  ? 'No open round.'
                  : isOperator
                    ? `Balance: ${availablePlayCards.toLocaleString()} Cards (need ${stakeCards}).`
                    : 'Deposit required.'}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {!hasEnoughCards && (
                  <button
                    type="button"
                    onClick={() => setAccountModalOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D4AF37]/50 bg-[#D4AF37]/20 hover:bg-[#D4AF37]/30 text-[#FDE68A] font-bold cursor-pointer"
                  >
                    <Wallet className="w-3.5 h-3.5" />
                    <span>View Account</span>
                  </button>
                )}
                {isOwnerDirect && !targetDraw && (
                  <button
                    type="button"
                    disabled={quickFixing !== null}
                    onClick={() => void handleQuickStartDraw()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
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

          {/* 1-80 Selection Grid */}
          <div className="grid grid-cols-5 sm:grid-cols-10 gap-1.5">
            {numbers1to80.map((num) => {
              const active = selectedSet.has(num);
              return (
                <button
                  key={num}
                  type="button"
                  onClick={() => toggleNumber(num)}
                  style={
                    active
                      ? {
                          backgroundColor: activeTheme.accentHex,
                          borderColor: activeTheme.secondaryHex,
                        }
                      : undefined
                  }
                  className={`h-10 rounded-lg font-mono text-sm font-bold tabular-nums border transition-colors cursor-pointer ${
                    active
                      ? 'text-white'
                      : 'bg-[#060A08] text-slate-300 border-white/10 hover:border-white/30 hover:text-white'
                  }`}
                >
                  {String(num).padStart(2, '0')}
                </button>
              );
            })}
          </div>

          {/* Sticky Bottom Action Bar (Always visible & clickable while picking 1-80) */}
          <div className="sticky bottom-2 z-20 rounded-xl border border-white/15 bg-[#060B09] p-3 space-y-2.5 shadow-xl">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5 min-h-[28px]">
                <span className="text-xs text-slate-400 mr-1 tabular-nums">
                  {selectedNumbers.length}/10:
                </span>
                {selectedNumbers.length === 0 ? (
                  <span className="text-xs text-slate-400">Pick 1–10</span>
                ) : (
                  selectedNumbers.map((num) => (
                    <span
                      key={num}
                      className="w-7 h-7 rounded bg-white/10 border border-white/20 text-white font-mono text-xs font-bold flex items-center justify-center tabular-nums"
                    >
                      {String(num).padStart(2, '0')}
                    </span>
                  ))
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <label className="inline-flex items-center gap-1.5 rounded-lg bg-[#060A08] border border-white/15 px-2.5 py-1.5 text-xs">
                  <span className="text-slate-400">Cards</span>
                  <input
                    type="number"
                    min={1}
                    max={maxAllowedStake}
                    value={stakeCards}
                    onChange={(e) =>
                      setStakeCards(Math.max(1, Math.min(maxAllowedStake, Number(e.target.value) || 1)))
                    }
                    aria-label="Ticket Cards Stake"
                    className="w-14 bg-transparent text-right font-mono font-bold text-[#D4AF37] focus:outline-none tabular-nums"
                  />
                </label>

                <button
                  type="button"
                  onClick={() => void handleIssueTicket()}
                  disabled={submitting}
                  style={{
                    backgroundColor:
                      selectedNumbers.length > 0 && targetDraw && hasEnoughCards
                        ? activeTheme.accentHex
                        : '#1E3A32',
                  }}
                  className="px-5 py-2.5 rounded-lg border border-[#D4AF37]/50 hover:brightness-110 disabled:opacity-55 text-white text-xs font-bold transition-all whitespace-nowrap shrink-0 cursor-pointer shadow-lg"
                >
                  {submitting
                    ? 'Issuing...'
                    : selectedNumbers.length === 0
                      ? 'Pick Numbers -> Issue'
                      : `Issue Ticket (${stakeCards} Cards)`}
                </button>
              </div>
            </div>

            {errorMsg && (
              <div className="p-2.5 rounded-lg border border-red-500/30 bg-red-500/10 text-xs text-red-200">
                {errorMsg}
              </div>
            )}
            {successMsg && (
              <div className="p-2.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-xs text-emerald-200 flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{successMsg}</span>
                </span>
                {isOwnerDirect && (
                  <button
                    type="button"
                    onClick={() => setActiveSection('broadcast')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#D4AF37] text-slate-950 font-bold cursor-pointer"
                  >
                    <Radio className="w-3.5 h-3.5" />
                    <span>Draw Numbers (Broadcast)</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Right: Signature Multi-Color Digital Card + Colored QR Scan */}
        <div className="xl:col-span-5 space-y-4">
          <div
            style={{ borderColor: activeTheme.cardBorder }}
            className="rounded-2xl border-2 bg-[#071316]/95 overflow-hidden shadow-2xl"
          >
            {/* Card Gradient Top Band with Branded SVG Security Artwork */}
            <div
              style={{ background: activeTheme.headerGradient }}
              className="relative px-5 py-4 flex items-center justify-between gap-4 overflow-hidden"
            >
              <TicketSecurityBannerSvg theme={activeTheme} ticketCode={previewTicket?.ticketCode} />
              <div className="relative z-10 flex items-center justify-between gap-4 w-full">
                <NexaPlayLogo
                  brandName={settings.brandName || 'NexaPlayKeno'}
                  variant={settings.logoVariant}
                  accentColor={activeTheme.accentHex}
                  goldColor={activeTheme.secondaryHex}
                  size="sm"
                />
                <div className="flex items-center gap-2.5">
                  <span className="text-xs font-mono font-bold text-white/95 uppercase">
                    {previewTicket ? previewTicket.status : 'PASS'}
                  </span>
                  <TicketHoloSealSvg theme={activeTheme} size={32} />
                </div>
              </div>
            </div>

            {previewTicket ? (
              <div className="relative p-5 space-y-5">
                <TicketWatermarkPatternSvg theme={activeTheme} />
                <div className="relative z-10 space-y-5">
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <p className="text-slate-400">Ticket ID</p>
                    <p className="font-mono text-xs sm:text-sm font-bold text-white tabular-nums mt-0.5 break-all">
                      {previewTicket.ticketCode}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-400">Draw ID</p>
                    <p className="font-mono text-sm font-bold text-[#D4AF37] tabular-nums mt-0.5">
                      {previewTicket.drawCode}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-400">Holder / Customer</p>
                    <p className="text-emerald-300 font-semibold truncate mt-0.5">
                      {previewTicket.username}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-400">Date</p>
                    <p className="text-slate-200 tabular-nums mt-0.5">
                      {formatTimestamp(previewTicket.createdAt)}
                    </p>
                  </div>
                </div>

                {/* Selected Numbers */}
                <div className="flex flex-wrap gap-1.5">
                  {previewTicket.selectedNumbers.map((num) => {
                    const matched = previewTicket.matchedNumbers.includes(num);
                    return (
                      <div
                        key={num}
                        style={
                          matched
                            ? undefined
                            : {
                                borderColor: activeTheme.accentHex,
                                backgroundColor: 'rgba(255,255,255,0.05)',
                              }
                        }
                        className={`w-9 h-9 rounded-lg font-mono text-xs font-bold flex items-center justify-center tabular-nums border ${
                          matched
                            ? 'bg-[#D4AF37] text-slate-950 border-[#FDE68A]'
                            : 'text-white'
                        }`}
                      >
                        {String(num).padStart(2, '0')}
                      </div>
                    );
                  })}
                </div>

                {/* Color QR Scan Block */}
                <div className="pt-4 border-t border-white/10 flex items-center justify-between gap-4">
                  <div className="space-y-1">
                    <p className="text-xs text-slate-400">Outcome</p>
                    <p className="text-base font-display font-bold text-white">
                      {previewTicket.outcomeLabel}
                    </p>
                    <p className="text-[11px] font-mono" style={{ color: activeTheme.secondaryHex }}>
                      {activeTheme.name} Scan
                    </p>
                  </div>

                  {/* Viewfinder Framed Colored QR */}
                  <div
                    style={{ borderColor: activeTheme.qrFrameBorder }}
                    className="relative p-2.5 bg-white rounded-xl border-2 shrink-0"
                  >
                    <QRCodeSVG
                      value={previewTicket.qrPayload}
                      size={84}
                      level="M"
                      fgColor={activeTheme.qrFgColor}
                      bgColor="#FFFFFF"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => handlePrintTicket(previewTicket)}
                    style={{ backgroundColor: activeTheme.accentHex }}
                    className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg hover:opacity-90 text-white text-xs font-bold transition-opacity cursor-pointer"
                  >
                    <Printer className="w-4 h-4" />
                    <span>Print Card</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void copyCustomerPassLink(previewTicket)}
                    className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-lg border border-[#D4AF37]/40 bg-[#D4AF37]/15 hover:bg-[#D4AF37]/25 text-xs font-bold text-[#FDE68A] cursor-pointer"
                  >
                    {copiedPassLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedPassLink ? 'Copied' : 'Customer Link'}</span>
                  </button>
                  {isOperator &&
                    previewTicket.status === 'active' &&
                    profile &&
                    (() => {
                      const d = draws.find(
                        (item) => item.id === previewTicket.drawId || item.drawCode === previewTicket.drawCode
                      );
                      return Boolean(d && (d.status === 'scheduled' || d.status === 'live') && d.drawnNumbers.length === 0);
                    })() && (
                    <button
                      type="button"
                      onClick={() =>
                        void voidDigitalTicket(profile, previewTicket)
                          .then(() => setSuccessMsg(`Voided & refunded ${previewTicket.ticketCode}.`))
                          .catch((err) => setErrorMsg(err instanceof Error ? err.message : 'Unable to void ticket.'))
                      }
                      className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg border border-white/15 hover:bg-white/5 text-xs text-slate-300 cursor-pointer"
                    >
                      <Ban className="w-3.5 h-3.5" />
                      <span>Void</span>
                    </button>
                  )}
                </div>
                </div>
              </div>
            ) : (
              <div className="p-10 text-center text-xs text-slate-400">
                Pick 1–10 numbers.
              </div>
            )}
          </div>

          {/* Compact QR Scan / Verify Box (Hidden in Minimal 1-80 Player Mode) */}
          {!playerOnly && (
          <div className="rounded-xl border border-white/10 bg-[#0D1512] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-white">
                <ScanLine className="w-4 h-4" style={{ color: activeTheme.secondaryHex }} />
                <span>QR Verify</span>
              </div>
              {previewTicket && (
                <button
                  type="button"
                  onClick={() => setVerifyInput(previewTicket.ticketCode)}
                  className="inline-flex items-center gap-1 text-xs text-emerald-400 hover:text-emerald-300 cursor-pointer"
                >
                  <QrCode className="w-3.5 h-3.5" />
                  <span>Scan Active</span>
                </button>
              )}
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={verifyInput}
                onChange={(e) => setVerifyInput(e.target.value)}
                placeholder="Ticket ID or QR URL (?verify=...)..."
                className="flex-1 rounded-lg bg-[#060A08] border border-white/15 px-3 py-2 text-xs text-white font-mono placeholder:text-slate-500"
              />
              <button
                type="button"
                onClick={() => void handleRemoteLookup()}
                className="px-3 py-2 rounded-lg bg-emerald-600/25 border border-emerald-500/40 text-xs text-emerald-200 hover:bg-emerald-600/35 cursor-pointer"
              >
                Lookup
              </button>
              {verifyInput && (
                <button
                  type="button"
                  onClick={() => {
                    setVerifyInput('');
                    setRemoteVerifiedTicket(null);
                  }}
                  className="px-3 py-2 rounded-lg border border-white/15 text-xs text-slate-300 hover:bg-white/5 cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>

            {qrVerification && (
              <div
                className={`p-3 rounded-lg border text-xs flex flex-col gap-2 ${
                  qrVerification.valid
                    ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-100'
                    : 'border-red-500/35 bg-red-500/10 text-red-200'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold truncate">{qrVerification.message}</p>
                    {qrVerification.draw && (
                      <p className="text-[11px] font-mono text-slate-300 truncate">
                        {qrVerification.draw.drawCode} · {qrVerification.matchedCount ?? 0} match · {qrVerification.liveTier}
                      </p>
                    )}
                    {(qrVerification.payoutCards ?? 0) > 0 && (
                      <p className="text-[11px] font-mono font-bold text-[#D4AF37]">
                        Prize: {(qrVerification.payoutCards ?? 0).toLocaleString()} Cards ({qrVerification.multiplier}x)
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {qrVerification.ticket &&
                      (role === 'admin' || role === 'owner') &&
                      qrVerification.ticket.status === 'evaluated' &&
                      (qrVerification.payoutCards ?? 0) > 0 &&
                      !qrVerification.ticket.redeemed && (
                        <button
                          type="button"
                          disabled={redeemingQr}
                          onClick={() => void handleRedeemVerifiedTicket(qrVerification.ticket!)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#D4AF37] text-slate-950 font-bold cursor-pointer"
                        >
                          <Award className="w-3.5 h-3.5" />
                          <span>{redeemingQr ? '...' : 'Redeem'}</span>
                        </button>
                      )}
                    {qrVerification.ticket && (
                      <button
                        type="button"
                        onClick={() => setActivePreviewTicketId(qrVerification.ticket!.id)}
                        className="px-2.5 py-1 rounded bg-white/10 hover:bg-white/20 text-white font-medium cursor-pointer"
                      >
                        Open
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
          )}
        </div>
      </section>

      {/* Firestore-backed Current User Ticket History */}
      <TicketHistory compact={playerOnly} onSelectTicket={(t) => setActivePreviewTicketId(t.id)} />
    </div>

    {/* Dedicated Print-Only Output for Instant Auto-Print & Browser Print */}
    {previewTicket && (
      <div className="print-only-block">
        <div className="flex flex-col items-center gap-5 py-2">
          <div className="print-card-cr80 w-full max-w-[400px]">
            <CompactPassCard
              ticket={previewTicket}
              theme={activeTheme}
              brandName={settings.brandName || 'NexaPlayKeno'}
              logoVariant={settings.logoVariant}
            />
          </div>
          <div className="print-card-cr80 w-full max-w-[400px] bg-white text-slate-950 rounded-xl border border-slate-300 p-3.5 space-y-2">
            <div className="flex items-center justify-between text-[10px] text-slate-600">
              <span className="font-mono font-bold text-slate-900">{previewTicket.ticketCode}</span>
              <span>1–80 Matrix</span>
            </div>
            <div className="grid grid-cols-10 gap-0.5">
              {numbers1to80.map((num) => {
                const isSel = previewSelectedSet.has(num);
                const isMatch = previewMatchedSet.has(num);
                return (
                  <div
                    key={num}
                    style={
                      isSel && !isMatch
                        ? { backgroundColor: activeTheme.accentHex, color: '#FFFFFF' }
                        : undefined
                    }
                    className={`h-4 rounded-[3px] text-[8px] font-mono flex items-center justify-center tabular-nums ${
                      isMatch
                        ? 'bg-[#D4AF37] text-slate-950 font-extrabold'
                        : isSel
                          ? 'font-bold'
                          : 'bg-slate-100 text-slate-400'
                    }`}
                  >
                    {String(num).padStart(2, '0')}
                  </div>
                );
              })}
            </div>
            <p className="text-[9px] text-slate-500 text-center">
              Issued {formatTimestamp(previewTicket.createdAt)}
            </p>
          </div>
        </div>
      </div>
    )}
      <OutOfCardsAccountModal
        open={accountModalOpen}
        onClose={() => setAccountModalOpen(false)}
        targetBranch={targetBranch}
        stakeCards={stakeCards}
        onQuickTopUpDone={() =>
          setSuccessMsg(`Loaded Cards into ${targetBranch?.name || 'branch'}. Pick your numbers!`)
        }
      />
    </>
  );
}
