import { useMemo, useState } from 'react';
import {
  Wallet,
  ScanLine,
  QrCode,
  CheckCircle2,
  AlertTriangle,
  Copy,
  Check,
  Tv,
  Radio,
  Grid3X3,
  Ticket,
  Award,
  Search,
  RefreshCw,
  ArrowLeft,
  Plus,
  X,
  Gamepad2,
  LifeBuoy,
  UserCheck,
  ArrowDownToLine,
  ArrowUpFromLine,
  Printer,
  ExternalLink,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useNexaPlay } from '../context/NexaPlayContext';
import { calculateKenoPayout, formatTimestamp, playSoundCue } from '../lib/sound';
import {
  buildApproveLink,
  buildBroadcastLink,
  buildPlayerLink,
  buildTvLink,
  copyTextReliable,
} from '../lib/publicLinks';
import { getTicketTheme, TicketColorThemeId } from '../lib/ticketThemes';
import {
  adminAdjustUserBalance,
  lookupTicketByQrOrCode,
  redeemDigitalTicket,
} from '../services/nexaplayService';
import { DigitalTicket, DrawRecord, UserProfile } from '../types/nexaplay';
import { OwnerLiveControlHub } from './OwnerLiveControlHub';
import { PaymentApprovalCard } from './PaymentApprovalCard';
import { SubTenantCommissionDashboard } from './SubTenantCommissionDashboard';
import { PcHallCashierDesk } from './PcHallCashierDesk';

interface RecentGameRow {
  draw: DrawRecord;
  ticketsCount: number;
  avgStake: number;
  totalBet: number;
  totalPayout: number;
  netProfit: number;
}

export function StoreView() {
  const {
    profile,
    role,
    activeClient,
    tickets,
    draws,
    users,
    supportTickets,
    settings,
    linkEntryType,
    setActiveSection,
    goBack,
    canGoBack,
    setPlayerPreviewMode,
    setSelectedTicketForPrint,
    setNewTicketModalOpen,
    triggerRefresh,
    openAccountModal,
  } = useNexaPlay();

  const [scanInput, setScanInput] = useState('');
  const [lookingUp, setLookingUp] = useState(false);
  const [redeeming, setRedeeming] = useState(false);
  const [scannedTicket, setScannedTicket] = useState<DigitalTicket | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanSuccess, setScanSuccess] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [showPlayerQr, setShowPlayerQr] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [gameSearch, setGameSearch] = useState('');
  const [gameStatusFilter, setGameStatusFilter] = useState<'all' | 'live' | 'scheduled' | 'completed'>('all');
  const [gamePage, setGamePage] = useState(1);
  const [playerSearch, setPlayerSearch] = useState('');
  const [creditTargetUid, setCreditTargetUid] = useState<string | null>(null);
  const [creditEtb, setCreditEtb] = useState<string>('50');
  const [creditBusy, setCreditBusy] = useState(false);
  const [walletMsg, setWalletMsg] = useState<string | null>(null);

  const isOwnerDirect = role === 'owner' && linkEntryType === 'direct';

  const handleSync = () => {
    setSyncing(true);
    triggerRefresh();
    window.setTimeout(() => setSyncing(false), 700);
  };

  const ownerTheme = useMemo(
    () => getTicketTheme((settings.cardThemeId as TicketColorThemeId) || 'emerald'),
    [settings.cardThemeId]
  );

  const storeTickets = useMemo(() => {
    if (isOwnerDirect) return tickets;
    const tenantId = activeClient?.id || profile?.clientId;
    if (!tenantId) return [];
    return tickets.filter((t) => t.clientId === tenantId);
  }, [tickets, activeClient?.id, profile?.clientId, isOwnerDirect]);

  const branchDraws = useMemo(() => {
    if (isOwnerDirect) return draws;
    const tenantId = activeClient?.id || profile?.clientId;
    if (!tenantId) return draws;
    return draws.filter((d) => d.clientId === tenantId);
  }, [draws, activeClient?.id, profile?.clientId, isOwnerDirect]);

  const recentGameRows: RecentGameRow[] = useMemo(() => {
    return branchDraws
      .filter((d) => {
        if (gameStatusFilter !== 'all' && d.status !== gameStatusFilter) return false;
        if (!gameSearch.trim()) return true;
        const q = gameSearch.trim().toLowerCase();
        return (
          d.drawCode.toLowerCase().includes(q) ||
          d.title.toLowerCase().includes(q)
        );
      })
      .map((draw) => {
        const linked = storeTickets.filter(
          (t) => (t.drawId === draw.id || t.drawCode === draw.drawCode) && t.status !== 'voided'
        );
        const totalBet = linked.reduce((sum, t) => sum + (t.stakeCards ?? 2), 0);
        const totalPayout = linked.reduce((sum, t) => sum + (t.payoutCards ?? 0), 0);
        const avgStake = linked.length > 0 ? Math.round(totalBet / linked.length) : 0;
        return {
          draw,
          ticketsCount: Math.max(linked.length, draw.totalTickets),
          avgStake,
          totalBet,
          totalPayout,
          netProfit: totalBet - totalPayout,
        };
      });
  }, [branchDraws, storeTickets, gameSearch, gameStatusFilter]);

  const pageSize = 10;
  const totalPages = Math.max(1, Math.ceil(recentGameRows.length / pageSize));
  const currentPage = Math.min(gamePage, totalPages);
  const pagedGames = recentGameRows.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const cardBalance = activeClient?.cardBalance ?? 0;

  const targetBranchId = activeClient?.id || profile?.clientId || 'client-nexaplay-hq';
  const ratePerEtb = activeClient?.cardRatePerEtb ?? 10;
  const approveLink = buildApproveLink();
  const playerLink = buildPlayerLink(targetBranchId);
  const broadcastLink = buildBroadcastLink(targetBranchId);
  const tvLink = buildTvLink(targetBranchId);

  const branchPlayers = useMemo(() => {
    const q = playerSearch.trim().toLowerCase();
    return users
      .filter((u) => {
        if (u.role !== 'user') return false;
        if (!isOwnerDirect && u.clientId !== targetBranchId) return false;
        if (!q) return true;
        return (
          u.displayName.toLowerCase().includes(q) ||
          u.userCode.toLowerCase().includes(q) ||
          u.username.toLowerCase().includes(q)
        );
      })
      .slice(0, 30);
  }, [users, playerSearch, isOwnerDirect, targetBranchId]);

  const allBranchSupportRequests = useMemo(() => {
    const isUncredited = (st: (typeof supportTickets)[number]) =>
      (st.subject.startsWith('Player Deposit') || st.subject.startsWith('Card Wallet Refill')) &&
      !st.message.includes('Credited') &&
      !st.message.includes('Rejected');
    return supportTickets
      .filter((st) => isOwnerDirect || st.clientId === targetBranchId)
      .sort((a, b) => {
        const aOpen = a.status !== 'resolved' || isUncredited(a) ? 0 : 1;
        const bOpen = b.status !== 'resolved' || isUncredited(b) ? 0 : 1;
        return aOpen - bOpen;
      });
  }, [supportTickets, isOwnerDirect, targetBranchId]);

  const openBranchSupportCount = useMemo(
    () =>
      allBranchSupportRequests.filter((st) => {
        const isUncredited =
          (st.subject.startsWith('Player Deposit') || st.subject.startsWith('Card Wallet Refill')) &&
          !st.message.includes('Credited') &&
          !st.message.includes('Rejected');
        return st.status !== 'resolved' || isUncredited;
      }).length,
    [allBranchSupportRequests]
  );

  const pendingBranchUsersCount = useMemo(
    () =>
      users.filter(
        (u) =>
          u.role !== 'owner' &&
          u.status === 'pending' &&
          (isOwnerDirect || !targetBranchId || u.clientId === targetBranchId)
      ).length,
    [users, isOwnerDirect, targetBranchId]
  );

  const branchSupportRequests = useMemo(
    () => allBranchSupportRequests.slice(0, 20),
    [allBranchSupportRequests]
  );

  const handleBranchPlayerBalance = async (target: UserProfile, etbOverride?: number) => {
    if (!profile) return;
    const parsedEtb = etbOverride ?? Number(creditEtb);
    if (!Number.isFinite(parsedEtb) || parsedEtb === 0) {
      setWalletMsg('Enter a valid positive or negative ETB amount.');
      return;
    }
    const cardsDelta = Math.round(parsedEtb * ratePerEtb);
    if (cardsDelta === 0) {
      setWalletMsg('Amount too small to adjust.');
      return;
    }
    setCreditBusy(true);
    setWalletMsg(null);
    try {
      const nextBal = await adminAdjustUserBalance(
        profile,
        target.uid,
        cardsDelta,
        `Store counter cash (${parsedEtb > 0 ? '+' : ''}${parsedEtb} ETB · ${activeClient?.name || targetBranchId})`
      );
      const nextEtb = ratePerEtb > 0 ? nextBal / ratePerEtb : nextBal;
      setWalletMsg(
        `${target.displayName} account updated (${parsedEtb > 0 ? '+' : ''}${parsedEtb} ETB): ${nextEtb.toFixed(2)} ETB (${nextBal.toLocaleString()} Cards).`
      );
      setCreditTargetUid(null);
    } catch (err) {
      setWalletMsg(err instanceof Error ? err.message : 'Unable to update balance.');
    } finally {
      setCreditBusy(false);
    }
  };

  const copyLink = async (key: string, url: string) => {
    const ok = await copyTextReliable(url);
    if (ok) {
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    }
  };

  const handleLookup = async (rawValue?: string) => {
    const queryStr = (rawValue ?? scanInput).trim();
    if (!queryStr) return;
    setLookingUp(true);
    setScanError(null);
    setScanSuccess(null);
    try {
      const found = await lookupTicketByQrOrCode(queryStr);
      if (!found) {
        setScannedTicket(null);
        setScanError('Ticket not found. Check the Ticket ID or scan QR again.');
      } else {
        setScannedTicket(found);
      }
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Unable to verify QR ticket.');
    } finally {
      setLookingUp(false);
    }
  };

  const linkedDraw = useMemo(() => {
    if (!scannedTicket) return null;
    return (
      draws.find(
        (d) => d.id === scannedTicket.drawId || d.drawCode === scannedTicket.drawCode
      ) || null
    );
  }, [scannedTicket, draws]);

  const scannedEval = useMemo(() => {
    if (!scannedTicket) return null;
    const drawnNums = new Set(linkedDraw?.drawnNumbers || []);
    const liveMatched =
      scannedTicket.matchedNumbers.length > 0
        ? scannedTicket.matchedNumbers
        : scannedTicket.selectedNumbers.filter((n) => drawnNums.has(n));
    const livePayout = calculateKenoPayout(
      scannedTicket.spotCount,
      liveMatched.length,
      scannedTicket.stakeCards ?? 2
    );
    return {
      matchedSet: new Set(liveMatched),
      matchCount: liveMatched.length,
      multiplier: scannedTicket.payoutMultiplier ?? livePayout.multiplier,
      payoutCards: scannedTicket.payoutCards ?? livePayout.payoutCards,
    };
  }, [scannedTicket, linkedDraw]);

  const handleRedeem = async () => {
    if (!profile || !scannedTicket) return;
    setRedeeming(true);
    setScanError(null);
    setScanSuccess(null);
    try {
      const updated = await redeemDigitalTicket(profile, scannedTicket);
      setScannedTicket(updated);
      playSoundCue('winner', { dedupeKey: `redeem-${updated.id}` });
      setScanSuccess(
        `Redeemed ${updated.ticketCode} · Paid ${(updated.payoutCards ?? 0).toLocaleString()} Cards prize.`
      );
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Redemption failed.');
    } finally {
      setRedeeming(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Branch Dashboard Top Header + Quick Launch Controls */}
      <section className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold text-white">
            {(() => {
              const b = activeClient?.brandName || settings.brandName || 'NexaPlayKeno';
              return b.toLowerCase().replace(/[^a-z0-9]/g, '') === 'nexaplay' ? 'NexaPlayKeno' : b;
            })()} Dashboard
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            {activeClient?.name || 'Branch'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canGoBack && (
            <button
              type="button"
              onClick={() => goBack()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/15 bg-[#081626] hover:bg-white/5 text-white text-xs font-semibold cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setActiveSection('approve')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#00A859] hover:brightness-110 text-white text-xs font-bold cursor-pointer"
          >
            <UserCheck className="w-3.5 h-3.5" />
            <span>
              Approve ({openBranchSupportCount + pendingBranchUsersCount})
            </span>
          </button>
          <button
            type="button"
            onClick={() => openAccountModal('deposit')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-emerald-500/40 bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-200 text-xs font-bold cursor-pointer"
          >
            <ArrowDownToLine className="w-3.5 h-3.5" />
            <span>Deposit</span>
          </button>
          <button
            type="button"
            onClick={() => openAccountModal('withdraw')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#D4AF37]/45 bg-[#D4AF37]/15 hover:bg-[#D4AF37]/25 text-[#FDE68A] text-xs font-bold cursor-pointer"
          >
            <ArrowUpFromLine className="w-3.5 h-3.5" />
            <span>Withdraw</span>
          </button>
          <button
            type="button"
            onClick={() => setNewTicketModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>New Ticket</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setPlayerPreviewMode(true);
              setActiveSection('ticket');
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-white/15 bg-[#081626] hover:bg-white/5 text-white text-xs font-bold cursor-pointer"
          >
            <Grid3X3 className="w-4 h-4 text-emerald-400" />
            <span>1–80</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveSection('broadcast')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-cyan-400/40 bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-100 text-xs font-bold cursor-pointer"
          >
            <Radio className="w-4 h-4 text-cyan-300" />
            <span>Broadcast</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setSelectedTicketForPrint(null);
              setActiveSection('print');
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/15 bg-[#081626] hover:bg-white/5 text-white text-xs font-semibold cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5 text-[#D4AF37]" />
            <span>1–80 Slips</span>
          </button>
          <a
            href={tvLink}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#D4AF37]/45 bg-[#D4AF37]/15 hover:bg-[#D4AF37]/25 text-[#FDE68A] text-xs font-bold whitespace-nowrap"
          >
            <Tv className="w-4 h-4" />
            <span>Wall TV</span>
            <ExternalLink className="w-3 h-3" />
          </a>
          <button
            type="button"
            onClick={handleSync}
            title="Sync Branch Data"
            aria-label="Sync Branch Data"
            className="p-2 rounded-lg border border-white/15 bg-[#081626] hover:bg-white/5 text-slate-300 cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </section>

      {/* Clean Dual KPI Cards (Total Games & Store Wallet Cards) matching Branch Dashboard layout */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-xl border border-cyan-500/25 bg-gradient-to-br from-[#0A1B2E] via-[#081525] to-[#06101D] px-6 py-5 flex items-center justify-between shadow-lg">
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Total Games
            </p>
            <p className="text-3xl font-mono font-extrabold text-white tabular-nums">
              {branchDraws.length.toLocaleString()}
            </p>
          </div>
          <div className="w-11 h-11 rounded-xl bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center">
            <Gamepad2 className="w-5 h-5 text-cyan-300" />
          </div>
        </div>

        <div className="rounded-xl border border-emerald-500/30 bg-gradient-to-br from-[#0B2027] via-[#081624] to-[#06101D] px-6 py-5 flex items-center justify-between shadow-lg">
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Wallet
            </p>
            <p className="text-3xl font-mono font-extrabold text-[#D4AF37] tabular-nums">
              {cardBalance.toLocaleString()}{' '}
              <span className="text-sm font-display font-semibold text-emerald-300">Cards</span>
            </p>
          </div>
          <div className="w-11 h-11 rounded-xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center">
            <Wallet className="w-5 h-5 text-emerald-300" />
          </div>
        </div>
      </section>

      {/* PC Hall Cashier Desk: Paper 1–80 Cash Booking + Instant Winner Check & Cash Payout */}
      <PcHallCashierDesk
        storeTickets={storeTickets}
        branchDraws={branchDraws}
        ratePerEtb={ratePerEtb}
        cardBalance={cardBalance}
        targetBranchId={targetBranchId}
      />

      {/* Store Live Game & Number Caller (Start Game + Draw +1 / +5 / Auto / Complete & Verify 20/20) */}
      <OwnerLiveControlHub />

      {/* Recent Games Ledger Table (No, Game Start, Game End, Type, Bet Amount, Tickets, Calls, Status, Total Bet, Profit) */}
      <section className="rounded-xl border border-white/15 bg-[#081626]/95 overflow-hidden shadow-xl">
        <div className="px-5 py-4 border-b border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-display font-semibold text-white">Recent Games</h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={gameSearch}
                onChange={(e) => {
                  setGameSearch(e.target.value);
                  setGamePage(1);
                }}
                placeholder="Search draw code..."
                className="rounded-lg bg-[#050E19] border border-white/15 pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-slate-500"
              />
            </div>
            <select
              value={gameStatusFilter}
              onChange={(e) => {
                setGameStatusFilter(e.target.value as 'all' | 'live' | 'scheduled' | 'completed');
                setGamePage(1);
              }}
              aria-label="Filter games by status"
              className="rounded-lg bg-[#050E19] border border-white/15 px-2.5 py-1.5 text-xs text-white"
            >
              <option value="all">All Status</option>
              <option value="live">Live</option>
              <option value="scheduled">Scheduled</option>
              <option value="completed">Ended</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-white/15 bg-[#0B2036] text-slate-300">
              <tr>
                <th className="py-3 px-3.5 font-semibold">No</th>
                <th className="py-3 px-3.5 font-semibold">Game Start</th>
                <th className="py-3 px-3.5 font-semibold">Game End</th>
                <th className="py-3 px-3.5 font-semibold">Type</th>
                <th className="py-3 px-3.5 font-semibold text-right">Bet amount</th>
                <th className="py-3 px-3.5 font-semibold text-right">Total Tickets</th>
                <th className="py-3 px-3.5 font-semibold text-right">Total Calls</th>
                <th className="py-3 px-3.5 font-semibold">Status</th>
                <th className="py-3 px-3.5 font-semibold text-right">Total Bet</th>
                <th className="py-3 px-3.5 font-semibold text-right">Profit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {pagedGames.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-8 text-center text-slate-400">
                    No rounds yet.
                  </td>
                </tr>
              ) : (
                pagedGames.map((row, idx) => (
                  <tr key={row.draw.id} className="hover:bg-white/[0.04] transition-colors">
                    <td className="py-3 px-3.5 font-mono text-slate-300 tabular-nums">
                      {(currentPage - 1) * pageSize + idx + 1}
                    </td>
                    <td className="py-3 px-3.5 text-slate-200 whitespace-nowrap tabular-nums">
                      {formatTimestamp(row.draw.createdAt)}
                    </td>
                    <td className="py-3 px-3.5 text-slate-300 whitespace-nowrap tabular-nums">
                      {row.draw.completedAt
                        ? formatTimestamp(row.draw.completedAt)
                        : row.draw.status === 'completed'
                          ? formatTimestamp(row.draw.updatedAt)
                          : 'Active'}
                    </td>
                    <td className="py-3 px-3.5 text-white font-medium whitespace-nowrap">
                      {row.draw.drawCode} · 80
                    </td>
                    <td className="py-3 px-3.5 font-mono text-right text-slate-200 tabular-nums">
                      {row.avgStake.toLocaleString()}
                    </td>
                    <td className="py-3 px-3.5 font-mono text-right text-slate-200 tabular-nums">
                      {row.ticketsCount.toLocaleString()}
                    </td>
                    <td className="py-3 px-3.5 font-mono text-right text-slate-200 tabular-nums">
                      {row.draw.drawnNumbers.length}
                    </td>
                    <td className="py-3 px-3.5">
                      <span
                        className={`inline-block px-2 py-0.5 rounded text-[11px] font-semibold capitalize ${
                          row.draw.status === 'live'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : row.draw.status === 'completed'
                              ? 'bg-slate-700/60 text-slate-300'
                              : 'bg-amber-500/20 text-amber-300'
                        }`}
                      >
                        {row.draw.status === 'completed' ? 'end' : row.draw.status}
                      </span>
                    </td>
                    <td className="py-3 px-3.5 font-mono text-right text-white tabular-nums">
                      {row.totalBet.toLocaleString()}
                    </td>
                    <td
                      className={`py-3 px-3.5 font-mono text-right font-bold tabular-nums ${
                        row.netProfit >= 0 ? 'text-emerald-300' : 'text-rose-400'
                      }`}
                    >
                      {row.netProfit.toLocaleString()}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {recentGameRows.length > pageSize && (
          <div className="px-5 py-3 border-t border-white/10 flex items-center justify-between text-xs text-slate-400">
            <span>
              Showing {(currentPage - 1) * pageSize + 1} to{' '}
              {Math.min(currentPage * pageSize, recentGameRows.length)} of {recentGameRows.length} results
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={currentPage <= 1}
                onClick={() => setGamePage((p) => Math.max(1, p - 1))}
                className="px-2.5 py-1 rounded border border-white/15 disabled:opacity-40 hover:bg-white/5 text-white cursor-pointer"
              >
                Prev
              </button>
              <span className="px-2 font-mono text-white">
                {currentPage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={currentPage >= totalPages}
                onClick={() => setGamePage((p) => Math.min(totalPages, p + 1))}
                className="px-2.5 py-1 rounded border border-white/15 disabled:opacity-40 hover:bg-white/5 text-white cursor-pointer"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Instant QR Ticket Verification & Prize Redemption + Shareable Branch Links */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-7 rounded-xl border border-white/10 bg-[#0D1512] p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ScanLine className="w-4 h-4 text-[#D4AF37]" />
              <h2 className="text-base font-display font-semibold text-white">
                QR Verify
              </h2>
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleLookup();
            }}
            className="flex flex-col sm:flex-row gap-2"
          >
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={scanInput}
                onChange={(e) => setScanInput(e.target.value)}
                placeholder="Paste QR URL (?verify=TCK-...) or Ticket ID..."
                className="w-full rounded-lg bg-[#060A08] border border-white/15 pl-9 pr-3 py-2.5 text-xs text-white font-mono placeholder:text-slate-500"
              />
            </div>
            <button
              type="submit"
              disabled={lookingUp || !scanInput.trim()}
              className="px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
            >
              {lookingUp ? 'Checking...' : 'Verify QR'}
            </button>
          </form>

          {scanError && (
            <div className="p-3 rounded-lg border border-red-500/35 bg-red-500/10 text-xs text-red-200 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{scanError}</span>
            </div>
          )}

          {scanSuccess && (
            <div className="p-3 rounded-lg border border-emerald-500/35 bg-emerald-500/15 text-xs text-emerald-200 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{scanSuccess}</span>
            </div>
          )}

          {scannedTicket && scannedEval ? (
            <div
              style={{ borderColor: ownerTheme.cardBorder }}
              className="rounded-xl border-2 bg-[#071316] p-4 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
                <div>
                  <p className="text-[11px] text-slate-400">Verified Ticket</p>
                  <p className="font-mono text-base font-bold text-white">{scannedTicket.ticketCode}</p>
                  <p className="text-xs text-slate-400">
                    {scannedTicket.username} · {scannedTicket.drawCode} ·{' '}
                    {formatTimestamp(scannedTicket.createdAt)}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <div className="p-1.5 rounded-lg bg-white border" style={{ borderColor: ownerTheme.qrFrameBorder }}>
                    <QRCodeSVG
                      value={scannedTicket.qrPayload || scannedTicket.ticketCode}
                      size={58}
                      level="M"
                      fgColor={ownerTheme.qrFgColor}
                      bgColor="#FFFFFF"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setScannedTicket(null)}
                    aria-label="Close scanned ticket"
                    className="p-1.5 rounded-lg border border-white/15 hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer self-start"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {scannedTicket.selectedNumbers.map((n) => {
                  const hit = scannedEval.matchedSet.has(n);
                  return (
                    <span
                      key={n}
                      className={`w-8 h-8 rounded-lg font-mono text-xs font-bold flex items-center justify-center border tabular-nums ${
                        hit
                          ? 'bg-[#D4AF37] text-slate-950 border-amber-200 shadow-sm'
                          : 'bg-white/5 text-white border-white/15'
                      }`}
                    >
                      {String(n).padStart(2, '0')}
                    </span>
                  );
                })}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs pt-1">
                <div className="rounded-lg bg-black/30 p-2.5 border border-white/5">
                  <p className="text-slate-400 text-[11px]">Stake</p>
                  <p className="font-mono font-bold text-white mt-0.5">
                    {(scannedTicket.stakeCards ?? 2).toLocaleString()} Cards
                  </p>
                </div>
                <div className="rounded-lg bg-black/30 p-2.5 border border-white/5">
                  <p className="text-slate-400 text-[11px]">Matches</p>
                  <p className="font-mono font-bold text-emerald-300 mt-0.5">
                    {scannedEval.matchCount} / {scannedTicket.spotCount}
                  </p>
                </div>
                <div className="rounded-lg bg-black/30 p-2.5 border border-white/5">
                  <p className="text-slate-400 text-[11px]">Prize Payout</p>
                  <p className="font-mono font-bold text-[#D4AF37] mt-0.5">
                    {(scannedEval.payoutCards ?? 0).toLocaleString()} Cards ({scannedEval.multiplier}x)
                  </p>
                </div>
                <div className="rounded-lg bg-black/30 p-2.5 border border-white/5">
                  <p className="text-slate-400 text-[11px]">Redeem Status</p>
                  <p
                    className={`font-semibold mt-0.5 ${
                      scannedTicket.redeemed
                        ? 'text-emerald-300'
                        : scannedTicket.status === 'voided'
                          ? 'text-red-300'
                          : 'text-amber-300'
                    }`}
                  >
                    {scannedTicket.redeemed
                      ? 'Redeemed'
                      : scannedTicket.status === 'evaluated'
                        ? (scannedEval.payoutCards ?? 0) > 0
                          ? 'Ready to Pay'
                          : 'Evaluated (0x)'
                        : scannedTicket.status}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10">
                <span className="text-xs text-slate-300 font-medium">{scannedTicket.outcomeLabel}</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedTicketForPrint(scannedTicket);
                      setActiveSection('print');
                    }}
                    className="px-3 py-2 rounded-lg border border-white/15 hover:bg-white/5 text-xs text-slate-200 cursor-pointer"
                  >
                    Print Card
                  </button>
                  {scannedTicket.status === 'evaluated' &&
                    (scannedTicket.payoutCards ?? 0) > 0 &&
                    !scannedTicket.redeemed && (
                      <button
                        type="button"
                        disabled={redeeming}
                        onClick={() => void handleRedeem()}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#D4AF37] hover:bg-[#E5C158] disabled:opacity-50 text-slate-950 text-xs font-extrabold cursor-pointer"
                      >
                        <Award className="w-4 h-4" />
                        <span>{redeeming ? '...' : 'Redeem'}</span>
                      </button>
                    )}
                </div>
              </div>
            </div>
          ) : (
            <div className="rounded-lg border border-dashed border-white/10 bg-[#060A08] p-5 text-center space-y-2">
              <QrCode className="w-6 h-6 text-slate-500 mx-auto" />
              <p className="text-xs text-slate-400">
                Scan or select ticket.
              </p>
            </div>
          )}
        </div>

        {/* Shareable Clean Player & Broadcast TV Links */}
        <div className="xl:col-span-5 rounded-xl border border-white/10 bg-[#0D1512] p-5 space-y-4">
          <div>
            <h2 className="text-base font-display font-semibold text-white">Links</h2>
          </div>

          <div className="space-y-3 text-xs">
            <div className="rounded-lg border border-white/10 bg-[#060A08] p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-emerald-300">Player 1–80 Link</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setShowPlayerQr((v) => !v)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded border border-white/15 hover:bg-white/10 text-slate-200 cursor-pointer"
                  >
                    <QrCode className="w-3.5 h-3.5 text-[#D4AF37]" />
                    <span>{showPlayerQr ? 'Hide QR' : 'QR'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void copyLink('play', playerLink)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600/20 border border-emerald-500/35 text-emerald-200 hover:bg-emerald-600/30 cursor-pointer"
                  >
                    {copiedKey === 'play' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedKey === 'play' ? 'Copied' : 'Copy Link'}</span>
                  </button>
                </div>
              </div>
              <p className="font-mono text-[11px] text-slate-400 break-all">{playerLink}</p>
              {showPlayerQr && (
                <div className="pt-2 flex justify-center">
                  <div className="p-2.5 bg-white rounded-xl border-2" style={{ borderColor: ownerTheme.qrFrameBorder }}>
                    <QRCodeSVG
                      value={playerLink}
                      size={136}
                      level="M"
                      fgColor={ownerTheme.qrFgColor}
                      bgColor="#FFFFFF"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="rounded-lg border border-cyan-500/25 bg-[#060A08] p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-cyan-300">Broadcast TV Link</span>
                <button
                  type="button"
                  onClick={() => void copyLink('broadcast', broadcastLink)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-cyan-500/20 border border-cyan-400/35 text-cyan-200 hover:bg-cyan-500/30 cursor-pointer"
                >
                  {copiedKey === 'broadcast' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedKey === 'broadcast' ? 'Copied' : 'Copy Link'}</span>
                </button>
              </div>
              <p className="font-mono text-[11px] text-slate-400 break-all">{broadcastLink}</p>
            </div>

            <div className="rounded-lg border border-emerald-500/30 bg-[#060A08] p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-emerald-300">Payment Approve &amp; Reject Link</span>
                <button
                  type="button"
                  onClick={() => void copyLink('approve', approveLink)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600/25 border border-emerald-500/40 text-emerald-200 hover:bg-emerald-600/35 cursor-pointer"
                >
                  {copiedKey === 'approve' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedKey === 'approve' ? 'Copied' : 'Copy Link'}</span>
                </button>
              </div>
              <p className="font-mono text-[11px] text-slate-400 break-all">{approveLink}</p>
            </div>

            <div className="rounded-lg border border-white/10 bg-[#060A08] p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#D4AF37]">Hall TV Link</span>
                <button
                  type="button"
                  onClick={() => void copyLink('tv', tvLink)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#D4AF37]/15 border border-[#D4AF37]/35 text-[#D4AF37] hover:bg-[#D4AF37]/25 cursor-pointer"
                >
                  {copiedKey === 'tv' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedKey === 'tv' ? 'Copied' : 'Copy Link'}</span>
                </button>
              </div>
              <p className="font-mono text-[11px] text-slate-400 break-all">{tvLink}</p>
            </div>
          </div>
        </div>
      </section>

      {/* Store Wallet & Commission Summary */}
      <SubTenantCommissionDashboard />

      {/* Recent Store Tickets Table with 1-click Inspect */}
      <section className="rounded-xl border border-white/10 bg-[#0D1512] overflow-hidden">
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Ticket className="w-4 h-4 text-emerald-400" />
            <h2 className="text-sm font-display font-semibold text-white">Tickets</h2>
          </div>
          <span className="text-xs text-slate-400 tabular-nums">{storeTickets.length}</span>
        </div>
        <div className="overflow-x-auto max-h-[340px] overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-white/10 text-slate-400 bg-[#080E0B] sticky top-0">
              <tr>
                <th className="py-3 px-4 font-medium">ID</th>
                <th className="py-3 px-4 font-medium">Player</th>
                <th className="py-3 px-4 font-medium">Numbers</th>
                <th className="py-3 px-4 font-medium">Stake</th>
                <th className="py-3 px-4 font-medium">Outcome</th>
                <th className="py-3 px-4 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {storeTickets.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    No tickets.
                  </td>
                </tr>
              ) : (
                storeTickets.slice(0, 40).map((t) => (
                  <tr key={t.id} className="hover:bg-white/[0.02]">
                    <td className="py-3 px-4 font-mono font-bold text-emerald-300">{t.ticketCode}</td>
                    <td className="py-3 px-4 text-white">{t.username}</td>
                    <td className="py-3 px-4 font-mono text-slate-300">
                      {t.selectedNumbers.map((n) => String(n).padStart(2, '0')).join(' ')}
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-200 tabular-nums">
                      {(t.stakeCards ?? 2).toLocaleString()}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={
                          t.redeemed
                            ? 'text-emerald-300 font-semibold'
                            : (t.payoutCards ?? 0) > 0
                              ? 'text-[#D4AF37] font-bold'
                              : 'text-slate-300'
                        }
                      >
                        {t.redeemed
                          ? `Paid (${t.payoutCards})`
                          : (t.payoutCards ?? 0) > 0
                            ? `Win ${(t.payoutCards ?? 0).toLocaleString()}`
                            : t.outcomeLabel}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          setScanInput(t.ticketCode);
                          setScannedTicket(t);
                          setScanError(null);
                          setScanSuccess(null);
                        }}
                        className="px-2.5 py-1 rounded border border-white/15 hover:bg-white/5 text-white cursor-pointer"
                      >
                        Verify
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Customer Wallets & Deposit Requests */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-6 rounded-xl border border-white/10 bg-[#0D1512] p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-emerald-400" />
              <h2 className="text-sm font-display font-semibold text-white">
                Customers ({branchPlayers.length})
              </h2>
            </div>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={playerSearch}
                onChange={(e) => setPlayerSearch(e.target.value)}
                placeholder="Search player ID or name..."
                className="rounded-lg bg-[#060A08] border border-white/15 pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-slate-500"
              />
            </div>
          </div>

          {walletMsg && (
            <div className="p-2.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10 text-xs text-emerald-200">
              {walletMsg}
            </div>
          )}

          <div className="divide-y divide-white/5 max-h-[280px] overflow-y-auto">
            {branchPlayers.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">
                No players.
              </p>
            ) : (
              branchPlayers.map((u) => {
                const cards = u.rewardBalance ?? 0;
                const etb = ratePerEtb > 0 ? cards / ratePerEtb : cards;
                return (
                  <div key={u.uid} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-semibold text-white truncate">
                        {u.displayName}{' '}
                        <span className="font-mono text-emerald-300 font-normal">({u.userCode})</span>
                      </p>
                      <p className="font-mono text-[11px] text-[#D4AF37]">
                        {etb.toFixed(2)} ETB · {cards.toLocaleString()} Cards
                      </p>
                    </div>
                    {creditTargetUid === u.uid ? (
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <div className="flex items-center rounded bg-[#060A08] border border-emerald-500/40 px-2 py-1">
                          <input
                            type="number"
                            value={creditEtb}
                            onChange={(e) => setCreditEtb(e.target.value)}
                            aria-label={`ETB cash adjustment for ${u.displayName}`}
                            className="w-16 bg-transparent font-mono text-white focus:outline-none tabular-nums"
                          />
                          <span className="text-[10px] font-mono text-emerald-300 ml-1">ETB</span>
                        </div>
                        <button
                          type="button"
                          disabled={creditBusy}
                          onClick={() => void handleBranchPlayerBalance(u, 50)}
                          className="px-2 py-1 rounded border border-white/15 hover:bg-white/10 font-mono text-[11px] text-emerald-300 cursor-pointer"
                        >
                          +50
                        </button>
                        <button
                          type="button"
                          disabled={creditBusy}
                          onClick={() => void handleBranchPlayerBalance(u, 100)}
                          className="px-2 py-1 rounded border border-white/15 hover:bg-white/10 font-mono text-[11px] text-[#FDE68A] cursor-pointer"
                        >
                          +100
                        </button>
                        <button
                          type="button"
                          disabled={creditBusy}
                          onClick={() => void handleBranchPlayerBalance(u)}
                          className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-bold cursor-pointer"
                        >
                          {creditBusy ? '...' : 'Credit'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setCreditTargetUid(null)}
                          className="px-2 py-1 rounded border border-white/15 text-slate-300 cursor-pointer"
                        >
                          ×
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setCreditTargetUid(u.uid);
                          setCreditEtb('50');
                          setWalletMsg(null);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-200 cursor-pointer shrink-0 self-start sm:self-auto"
                      >
                        <Wallet className="w-3 h-3" />
                        <span>Top Up ETB</span>
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>

        <div className="xl:col-span-6 rounded-xl border border-white/10 bg-[#0D1512] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <LifeBuoy className="w-4 h-4 text-[#D4AF37]" />
              <h2 className="text-sm font-display font-semibold text-white">
                Notices
              </h2>
            </div>
            <span className="text-[11px] font-mono text-slate-400">
              {openBranchSupportCount} open
            </span>
          </div>

          <div className="space-y-3.5">
            {branchSupportRequests.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">
                No notices.
              </p>
            ) : (
              branchSupportRequests.map((st) => (
                <PaymentApprovalCard
                  key={st.id}
                  ticket={st}
                  allTickets={branchSupportRequests}
                  actor={profile}
                  role={role}
                  onSuccess={(msg) => setWalletMsg(msg)}
                  onError={(err) => setWalletMsg(err)}
                />
              ))
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
