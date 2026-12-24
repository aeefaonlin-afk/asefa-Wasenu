import { useEffect, useMemo, useState } from 'react';
import {
  ShieldCheck,
  TrendingUp,
  Download,
  RefreshCw,
  AlertTriangle,
  Wallet,
  Banknote,
  Clock,
} from 'lucide-react';
import { auth } from '../lib/firebase';
import { STRICT_HOUSE_PAYOUT_RATIO } from '../lib/kenoPoolGuard';
import { ClientPlatform, DigitalTicket, DrawRecord, DrawResult } from '../types/nexaplay';

interface HouseProfitControlPanelProps {
  draws: DrawRecord[];
  results: DrawResult[];
  tickets: DigitalTicket[];
  clients: ClientPlatform[];
  scopedTenantId?: string;
}

interface ServerLedgerStatus {
  payoutCapPercent: number;
  effectiveCapPercent: number;
  roundsSettled: number;
  totalStakeCards: number;
  totalPayoutCards: number;
  netReserveCards: number;
  paymentWebhookConfigured: boolean;
  cronConfigured: boolean;
}

interface RoundLedgerRow {
  drawId: string;
  drawCode: string;
  clientId: string;
  branchName: string;
  ratePerEtb: number;
  completedAtMs: number;
  ticketsCount: number;
  poolStakeCards: number;
  poolStakeEtb: number;
  maxBudgetEtb: number;
  payoutCards: number;
  payoutEtb: number;
  payoutPercent: number;
  houseProfitCards: number;
  houseProfitEtb: number;
  housePercent: number;
  isProtected: boolean;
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

function formatEtb(value: number): string {
  return value.toLocaleString(undefined, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

function downloadLedgerCsv(rows: RoundLedgerRow[]) {
  const headers = [
    'Draw Code',
    'Branch',
    'Date',
    'Tickets',
    'Pool Stake (100% ETB)',
    'Pool Stake (Cards)',
    'Max 50% Cap (ETB)',
    'Winner Payout (ETB)',
    'Payout (%)',
    'House Net Profit (ETB)',
    'House Kept (%)',
    'Status',
  ];
  const escape = (val: string | number) => `"${String(val).replace(/"/g, '""')}"`;
  const csvRows = rows.map((r) => [
    r.drawCode,
    r.branchName,
    r.completedAtMs ? new Date(r.completedAtMs).toISOString() : '',
    r.ticketsCount,
    r.poolStakeEtb.toFixed(2),
    r.poolStakeCards,
    r.maxBudgetEtb.toFixed(2),
    r.payoutEtb.toFixed(2),
    `${r.payoutPercent.toFixed(1)}%`,
    r.houseProfitEtb.toFixed(2),
    `${r.housePercent.toFixed(1)}%`,
    r.isProtected ? 'PROTECTED <=50%' : 'OVER 50%',
  ]);
  const csv = [headers.map(escape).join(','), ...csvRows.map((r) => r.map(escape).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `nexaplay-house-ledger-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function HouseProfitControlPanel({
  draws,
  results,
  tickets,
  clients,
  scopedTenantId,
}: HouseProfitControlPanelProps) {
  const [rangeFilter, setRangeFilter] = useState<'today' | 'all'>('all');
  const [serverStatus, setServerStatus] = useState<ServerLedgerStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(false);

  const loadServerLedger = async () => {
    setLoadingStatus(true);
    try {
      const user = auth.currentUser;
      if (!user) return;
      const token = await user.getIdToken();
      const res = await fetch('/api/admin/pool-ledger', {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      if (res.ok) {
        const data = (await res.json()) as ServerLedgerStatus;
        setServerStatus(data);
      }
    } catch {
      // Firestore ledger below remains fully live and authoritative
    } finally {
      setLoadingStatus(false);
    }
  };

  useEffect(() => {
    void loadServerLedger();
  }, []);

  const rows = useMemo<RoundLedgerRow[]>(() => {
    const startOfTodayMs = new Date();
    startOfTodayMs.setHours(0, 0, 0, 0);
    const todayCutoff = startOfTodayMs.getTime();

    const ticketsByDraw = new Map<string, { count: number; stakeCards: number; payoutCards: number }>();
    for (const t of tickets) {
      if (t.status === 'voided') continue;
      if (scopedTenantId && t.clientId !== scopedTenantId) continue;
      const entry = ticketsByDraw.get(t.drawId) || { count: 0, stakeCards: 0, payoutCards: 0 };
      entry.count += 1;
      entry.stakeCards += Math.max(0, Math.round(t.stakeCards ?? 0));
      entry.payoutCards += Math.max(0, Math.round(t.payoutCards ?? 0));
      ticketsByDraw.set(t.drawId, entry);
    }

    const resultByDraw = new Map<string, DrawResult>();
    for (const r of results) {
      if (scopedTenantId && r.clientId !== scopedTenantId) continue;
      if (!resultByDraw.has(r.drawId)) {
        resultByDraw.set(r.drawId, r);
      }
    }

    const built: RoundLedgerRow[] = [];
    for (const d of draws) {
      if (d.status !== 'completed') continue;
      if (scopedTenantId && d.clientId !== scopedTenantId) continue;
      const completedAtMs = toMs(d.completedAt) || toMs(d.updatedAt) || toMs(d.createdAt);
      if (rangeFilter === 'today' && completedAtMs > 0 && completedAtMs < todayCutoff) {
        continue;
      }

      const agg = ticketsByDraw.get(d.id);
      const resDoc = resultByDraw.get(d.id);
      const ticketsCount = Math.max(agg?.count ?? 0, d.totalTickets ?? 0);
      if (ticketsCount <= 0 && (resDoc?.totalPayoutCards ?? 0) <= 0) continue;

      const branch = clients.find((c) => c.id === d.clientId);
      const ratePerEtb = branch?.cardRatePerEtb && branch.cardRatePerEtb > 0 ? branch.cardRatePerEtb : 1;
      const poolStakeCards = agg?.stakeCards ?? 0;
      const payoutCards = Math.max(resDoc?.totalPayoutCards ?? 0, agg?.payoutCards ?? 0);
      const poolStakeEtb = poolStakeCards / ratePerEtb;
      const payoutEtb = payoutCards / ratePerEtb;
      const maxBudgetCards = Math.floor(poolStakeCards * STRICT_HOUSE_PAYOUT_RATIO);
      const maxBudgetEtb = maxBudgetCards / ratePerEtb;
      const houseProfitCards = poolStakeCards - payoutCards;
      const houseProfitEtb = houseProfitCards / ratePerEtb;
      const payoutPercent = poolStakeCards > 0 ? (payoutCards / poolStakeCards) * 100 : payoutCards > 0 ? 100 : 0;
      const housePercent = poolStakeCards > 0 ? (houseProfitCards / poolStakeCards) * 100 : 0;
      const isProtected = payoutCards <= maxBudgetCards || (poolStakeCards === 0 && payoutCards === 0);

      built.push({
        drawId: d.id,
        drawCode: d.drawCode,
        clientId: d.clientId,
        branchName: branch?.name || d.clientId,
        ratePerEtb,
        completedAtMs,
        ticketsCount,
        poolStakeCards,
        poolStakeEtb,
        maxBudgetEtb,
        payoutCards,
        payoutEtb,
        payoutPercent,
        houseProfitCards,
        houseProfitEtb,
        housePercent,
        isProtected,
      });
    }

    return built.sort((a, b) => b.completedAtMs - a.completedAtMs);
  }, [draws, results, tickets, clients, scopedTenantId, rangeFilter]);

  const totals = useMemo(() => {
    let poolStakeEtb = 0;
    let poolStakeCards = 0;
    let payoutEtb = 0;
    let payoutCards = 0;
    let protectedCount = 0;
    for (const r of rows) {
      poolStakeEtb += r.poolStakeEtb;
      poolStakeCards += r.poolStakeCards;
      payoutEtb += r.payoutEtb;
      payoutCards += r.payoutCards;
      if (r.isProtected) protectedCount += 1;
    }
    const houseProfitEtb = poolStakeEtb - payoutEtb;
    const houseProfitCards = poolStakeCards - payoutCards;
    const payoutPercent = poolStakeCards > 0 ? (payoutCards / poolStakeCards) * 100 : 0;
    const housePercent = poolStakeCards > 0 ? (houseProfitCards / poolStakeCards) * 100 : 100;
    return {
      poolStakeEtb,
      poolStakeCards,
      payoutEtb,
      payoutCards,
      houseProfitEtb,
      houseProfitCards,
      payoutPercent,
      housePercent,
      protectedCount,
      totalRounds: rows.length,
    };
  }, [rows]);

  return (
    <div className="space-y-4">
      {/* Header Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/25 bg-[#0D1512] p-4">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-lg bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center">
            <ShieldCheck className="w-5 h-5 text-emerald-300" />
          </div>
          <div>
            <h2 className="text-base font-display font-bold text-white">
              House Profit &amp; 50% Pool Control
            </h2>
            <p className="text-xs text-slate-400">
              Live persistent ledger from settled rounds — payout cap strictly locked at{' '}
              <span className="text-[#FDE68A] font-semibold">
                {serverStatus ? `${serverStatus.effectiveCapPercent}%` : '50%'}
              </span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-white/10 bg-black/30 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setRangeFilter('today')}
              className={`px-3 py-1.5 rounded-md font-semibold cursor-pointer ${
                rangeFilter === 'today' ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Today
            </button>
            <button
              type="button"
              onClick={() => setRangeFilter('all')}
              className={`px-3 py-1.5 rounded-md font-semibold cursor-pointer ${
                rangeFilter === 'all' ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              All Time
            </button>
          </div>

          <button
            type="button"
            onClick={() => void loadServerLedger()}
            disabled={loadingStatus}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/15 hover:bg-white/5 text-xs text-slate-200 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingStatus ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            onClick={() => downloadLedgerCsv(rows)}
            disabled={rows.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-xs font-semibold text-white cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* 4-Card Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-white/10 bg-[#0D1512] p-4 space-y-1">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Total Pool (100%)</span>
            <Wallet className="w-4 h-4 text-slate-300" />
          </div>
          <div className="text-xl font-mono font-extrabold text-white tabular-nums">
            {formatEtb(totals.poolStakeEtb)} ETB
          </div>
          <div className="text-[11px] font-mono text-slate-400 tabular-nums">
            {totals.poolStakeCards.toLocaleString()} Cards · {totals.totalRounds} Rounds
          </div>
        </div>

        <div className="rounded-xl border border-white/10 bg-[#0D1512] p-4 space-y-1">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Winner Payouts</span>
            <Banknote className="w-4 h-4 text-[#FDE68A]" />
          </div>
          <div className="text-xl font-mono font-extrabold text-[#FDE68A] tabular-nums">
            {formatEtb(totals.payoutEtb)} ETB
          </div>
          <div className="text-[11px] font-mono text-slate-400 tabular-nums">
            {totals.payoutPercent.toFixed(1)}% of pool (Max 50%)
          </div>
        </div>

        <div className="rounded-xl border border-emerald-500/30 bg-[#0B1C16] p-4 space-y-1">
          <div className="flex items-center justify-between text-xs text-emerald-300">
            <span>House Net Profit</span>
            <TrendingUp className="w-4 h-4 text-emerald-400" />
          </div>
          <div
            className={`text-xl font-mono font-extrabold tabular-nums ${
              totals.houseProfitEtb >= 0 ? 'text-emerald-300' : 'text-rose-400'
            }`}
          >
            {totals.houseProfitEtb >= 0 ? '+' : ''}
            {formatEtb(totals.houseProfitEtb)} ETB
          </div>
          <div className="text-[11px] font-mono text-emerald-200/80 tabular-nums">
            {totals.housePercent.toFixed(1)}% kept by house
          </div>
        </div>

        <div className="rounded-xl border border-white/10 bg-[#0D1512] p-4 space-y-1">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Protected Rounds</span>
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-xl font-mono font-extrabold text-white tabular-nums">
            {totals.protectedCount} / {totals.totalRounds}
          </div>
          <div className="text-[11px] font-mono text-slate-400">
            Rounds strictly ≤ 50% cap
          </div>
        </div>
      </div>

      {/* Automation & Gateway Readiness Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
        <div className="rounded-xl border border-white/10 bg-[#0D1512] px-4 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Banknote className="w-4 h-4 text-cyan-300 shrink-0" />
            <span className="text-slate-200 truncate">Telebirr / CBE Webhook</span>
          </div>
          <span
            className={`px-2 py-0.5 rounded font-semibold text-[11px] shrink-0 ${
              serverStatus?.paymentWebhookConfigured
                ? 'bg-emerald-500/20 text-emerald-300'
                : 'bg-amber-500/15 text-amber-300'
            }`}
          >
            {serverStatus?.paymentWebhookConfigured ? 'Auto Active' : 'Manual Approval'}
          </span>
        </div>

        <div className="rounded-xl border border-white/10 bg-[#0D1512] px-4 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Clock className="w-4 h-4 text-emerald-300 shrink-0" />
            <span className="text-slate-200 truncate">Server Cron Scheduler</span>
          </div>
          <span
            className={`px-2 py-0.5 rounded font-semibold text-[11px] shrink-0 ${
              serverStatus?.cronConfigured
                ? 'bg-emerald-500/20 text-emerald-300'
                : 'bg-slate-700/60 text-slate-300'
            }`}
          >
            {serverStatus?.cronConfigured ? 'Scheduled' : 'Ready (CRON_SECRET)'}
          </span>
        </div>
      </div>

      {/* Per-Round Persistent Ledger Table */}
      <div className="rounded-xl border border-white/10 bg-[#0D1512] overflow-hidden">
        <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
          <h3 className="text-sm font-display font-semibold text-white">
            Settled Rounds Ledger ({rows.length})
          </h3>
          <span className="text-[11px] font-mono text-slate-400">
            Pool 100% · Max Payout 50%
          </span>
        </div>
        {rows.length === 0 ? (
          <p className="py-10 text-center text-xs text-slate-400">
            No completed rounds found for this range yet.
          </p>
        ) : (
          <div className="overflow-x-auto max-h-[460px] overflow-y-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead className="sticky top-0 bg-[#101C18] text-slate-300 border-b border-white/10">
                <tr>
                  <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Draw Code</th>
                  <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Branch</th>
                  <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">Tickets</th>
                  <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">Pool (100%)</th>
                  <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">50% Cap</th>
                  <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">Paid Out</th>
                  <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">House Profit</th>
                  <th className="py-2.5 px-3 font-semibold text-center whitespace-nowrap">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {rows.map((r) => (
                  <tr key={r.drawId} className="hover:bg-white/[0.025]">
                    <td className="py-2.5 px-3 font-mono font-semibold text-white whitespace-nowrap">
                      <div>{r.drawCode}</div>
                      {r.completedAtMs > 0 && (
                        <div className="text-[10px] text-slate-400 font-normal">
                          {new Date(r.completedAtMs).toLocaleString()}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-slate-300 whitespace-nowrap">{r.branchName}</td>
                    <td className="py-2.5 px-3 text-right font-mono text-slate-200 tabular-nums">
                      {r.ticketsCount}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-semibold text-white tabular-nums whitespace-nowrap">
                      {formatEtb(r.poolStakeEtb)} ETB
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-slate-300 tabular-nums whitespace-nowrap">
                      {formatEtb(r.maxBudgetEtb)} ETB
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                      <div className="font-semibold text-[#FDE68A]">{formatEtb(r.payoutEtb)} ETB</div>
                      <div className="text-[10px] text-slate-400">{r.payoutPercent.toFixed(1)}%</div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                      <div className={`font-bold ${r.houseProfitEtb >= 0 ? 'text-emerald-300' : 'text-rose-400'}`}>
                        {r.houseProfitEtb >= 0 ? '+' : ''}
                        {formatEtb(r.houseProfitEtb)} ETB
                      </div>
                      <div className="text-[10px] text-slate-400">{r.housePercent.toFixed(1)}%</div>
                    </td>
                    <td className="py-2.5 px-3 text-center whitespace-nowrap">
                      {r.isProtected ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[10px] font-bold">
                          <ShieldCheck className="w-3 h-3" />
                          <span>≤ 50%</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px] font-bold">
                          <AlertTriangle className="w-3 h-3" />
                          <span>Legacy</span>
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
