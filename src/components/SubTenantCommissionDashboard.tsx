import { useMemo, useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from 'recharts';
import {
  Wallet,
  TrendingUp,
  Coins,
  Ticket,
  PlusCircle,
  CheckCircle2,
  Percent,
} from 'lucide-react';
import { useNexaPlay } from '../context/NexaPlayContext';
import { formatTimestamp } from '../lib/sound';
import {
  topUpClientCardWallet,
  updateClientQuickFields,
} from '../services/nexaplayService';
import { ClientPlatform } from '../types/nexaplay';

interface TenantMetrics {
  client: ClientPlatform;
  cardBalance: number;
  totalCardsLoaded: number;
  totalCardsUsed: number;
  totalCashPaid: number;
  ratePerEtb: number;
  commissionPercent: number;
  ticketsSold: number;
  ticketCardsVolume: number;
  potentialRevenueEtb: number;
  commissionEtb: number;
  netTenantRevenueEtb: number;
}

export function SubTenantCommissionDashboard() {
  const { profile, role, clients, tickets, walletTopups } = useNexaPlay();

  const isOwner = role === 'owner';
  const visibleClients = useMemo(() => {
    if (isOwner) return clients;
    const targetId = profile?.clientId;
    return targetId ? clients.filter((c) => c.id === targetId) : [];
  }, [isOwner, clients, profile?.clientId]);

  const [selectedTopupClientId, setSelectedTopupClientId] = useState<string>('');
  const [cashPaidInput, setCashPaidInput] = useState<number>(0);
  const [cardsInput, setCardsInput] = useState<number>(0);
  const [topupNote, setTopupNote] = useState<string>('');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const metricsList: TenantMetrics[] = useMemo(() => {
    return visibleClients.map((client) => {
      const ratePerEtb = client.cardRatePerEtb && client.cardRatePerEtb > 0 ? client.cardRatePerEtb : 10;
      const commissionPercent =
        typeof client.commissionRatePercent === 'number' ? client.commissionRatePercent : 15;
      const cardBalance = typeof client.cardBalance === 'number' ? client.cardBalance : 0;
      const totalCardsLoaded =
        typeof client.totalCardsLoaded === 'number' ? client.totalCardsLoaded : cardBalance;
      const totalCardsUsed = typeof client.totalCardsUsed === 'number' ? client.totalCardsUsed : 0;
      const totalCashPaid = typeof client.totalCashPaid === 'number' ? client.totalCashPaid : 0;

      const tenantTickets = tickets.filter(
        (t) => t.clientId === client.id && t.status !== 'voided'
      );
      const ticketsSold = tenantTickets.length;
      const ticketCardsVolume = tenantTickets.reduce((sum, t) => sum + (t.stakeCards ?? 2), 0);
      const effectiveCardVolume = Math.max(ticketCardsVolume, totalCardsUsed);
      const potentialRevenueEtb = Math.round((effectiveCardVolume / ratePerEtb) * 100) / 100;
      const commissionEtb =
        Math.round(potentialRevenueEtb * (commissionPercent / 100) * 100) / 100;
      const netTenantRevenueEtb = Math.max(
        0,
        Math.round((potentialRevenueEtb - commissionEtb) * 100) / 100
      );

      return {
        client,
        cardBalance,
        totalCardsLoaded,
        totalCardsUsed,
        totalCashPaid,
        ratePerEtb,
        commissionPercent,
        ticketsSold,
        ticketCardsVolume,
        potentialRevenueEtb,
        commissionEtb,
        netTenantRevenueEtb,
      };
    });
  }, [visibleClients, tickets]);

  const totals = useMemo(() => {
    return metricsList.reduce(
      (acc, m) => ({
        cardsRemaining: acc.cardsRemaining + m.cardBalance,
        cardsUsed: acc.cardsUsed + m.totalCardsUsed,
        cashCollected: acc.cashCollected + m.totalCashPaid,
        ticketsSold: acc.ticketsSold + m.ticketsSold,
        potentialRevenueEtb: acc.potentialRevenueEtb + m.potentialRevenueEtb,
        commissionEtb: acc.commissionEtb + m.commissionEtb,
      }),
      {
        cardsRemaining: 0,
        cardsUsed: 0,
        cashCollected: 0,
        ticketsSold: 0,
        potentialRevenueEtb: 0,
        commissionEtb: 0,
      }
    );
  }, [metricsList]);

  const chartData = useMemo(
    () =>
      metricsList.map((m) => ({
        name: m.client.brandName || m.client.name.slice(0, 14),
        GrossETB: m.potentialRevenueEtb,
        CommissionETB: m.commissionEtb,
        NetETB: m.netTenantRevenueEtb,
      })),
    [metricsList]
  );

  const topupTargetClient = useMemo(() => {
    if (selectedTopupClientId) {
      const found = clients.find((c) => c.id === selectedTopupClientId);
      if (found) return found;
    }
    return clients[0] || null;
  }, [clients, selectedTopupClientId]);

  const handleCashChange = (nextCash: number) => {
    const clean = Math.max(0, Math.round(nextCash || 0));
    setCashPaidInput(clean);
    const rate = topupTargetClient?.cardRatePerEtb || 10;
    setCardsInput(clean * rate);
  };

  const handleTopUpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !isOwner || !topupTargetClient) return;
    if (cardsInput < 1) {
      setErrorMsg('Enter the real Cash (ETB) paid or Cards amount to load.');
      return;
    }
    setBusyKey('topup');
    setNotice(null);
    setErrorMsg(null);
    try {
      await topUpClientCardWallet(
        profile,
        topupTargetClient,
        cashPaidInput,
        cardsInput,
        topupNote || 'Verified cash top-up'
      );
      setNotice(
        `Loaded +${cardsInput.toLocaleString()} Cards (${cashPaidInput.toLocaleString()} ETB) to ${topupTargetClient.name}.`
      );
      setCashPaidInput(0);
      setCardsInput(0);
      setTopupNote('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to top up Cards.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleQuickCommissionChange = async (client: ClientPlatform, nextPercent: number) => {
    if (!profile || !isOwner) return;
    setBusyKey(`comm-${client.id}`);
    setNotice(null);
    setErrorMsg(null);
    try {
      await updateClientQuickFields(profile, client, { commissionRatePercent: nextPercent });
      setNotice(`Updated ${client.name} commission rate to ${nextPercent}%.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update commission rate.');
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Buyer Card-Only Wallet Highlight (Focused for Sub-Tenant Admin & Visible to Owner) */}
      {!isOwner && metricsList[0] && (
        <section className="rounded-2xl border border-emerald-400/35 bg-gradient-to-br from-[#0A221D] via-[#071619] to-[#0B1418] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xl">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-300 uppercase tracking-wider">
              <Wallet className="w-4 h-4" />
              <span>Wallet</span>
            </div>
            <h2 className="text-3xl font-mono font-extrabold text-white tabular-nums">
              {metricsList[0].cardBalance.toLocaleString()}{' '}
              <span className="text-lg font-display font-semibold text-emerald-300">Cards</span>
            </h2>
            <p className="text-xs text-slate-400">
              {metricsList[0].client.name} · Used: {metricsList[0].totalCardsUsed.toLocaleString()}
            </p>
          </div>
          <div className="rounded-xl border border-white/10 bg-[#050C0F]/80 px-4 py-3 text-right space-y-1 shrink-0">
            <p className="text-[11px] text-slate-400">Rate</p>
            <p className="text-sm font-mono font-bold text-[#D4AF37] tabular-nums">
              {metricsList[0].ratePerEtb} / ETB · {metricsList[0].commissionPercent}%
            </p>
          </div>
        </section>
      )}

      {/* Top KPI Grid */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-emerald-500/25 bg-[#0D1512] p-4 space-y-1">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Wallet Cards</span>
            <Wallet className="w-4 h-4 text-emerald-400" />
          </div>
          <p className="text-xl font-mono font-bold text-emerald-300 tabular-nums">
            {totals.cardsRemaining.toLocaleString()}
          </p>
          <p className="text-[11px] text-slate-500 tabular-nums">
            {totals.cardsUsed.toLocaleString()} used
          </p>
        </div>

        <div className="rounded-xl border border-white/10 bg-[#0D1512] p-4 space-y-1">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Tickets</span>
            <Ticket className="w-4 h-4 text-cyan-400" />
          </div>
          <p className="text-xl font-mono font-bold text-white tabular-nums">
            {totals.ticketsSold.toLocaleString()}
          </p>
        </div>

        <div className="rounded-xl border border-white/10 bg-[#0D1512] p-4 space-y-1">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Gross ETB</span>
            <TrendingUp className="w-4 h-4 text-[#D4AF37]" />
          </div>
          <p className="text-xl font-mono font-bold text-white tabular-nums">
            {totals.potentialRevenueEtb.toLocaleString()} <span className="text-xs text-slate-400">ETB</span>
          </p>
          <p className="text-[11px] text-slate-500 tabular-nums">
            Paid: {totals.cashCollected.toLocaleString()} ETB
          </p>
        </div>

        <div className="rounded-xl border border-amber-400/25 bg-[#0D1512] p-4 space-y-1">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Commission</span>
            <Coins className="w-4 h-4 text-[#D4AF37]" />
          </div>
          <p className="text-xl font-mono font-bold text-[#D4AF37] tabular-nums">
            {totals.commissionEtb.toLocaleString()} <span className="text-xs text-amber-200/70">ETB</span>
          </p>
        </div>
      </section>

      {notice && (
        <div className="p-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-xs text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}
      {errorMsg && (
        <div className="p-3 rounded-lg border border-red-500/30 bg-red-500/10 text-xs text-red-200">
          {errorMsg}
        </div>
      )}

      {/* Owner Card Top-Up Console (10,000 ETB -> 100,000 Cards) */}
      {isOwner && clients.length > 0 && (
        <form
          onSubmit={(e) => void handleTopUpSubmit(e)}
          className="rounded-xl border border-emerald-500/25 bg-gradient-to-br from-[#0A1A18] via-[#091416] to-[#0D1512] p-5 space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-emerald-500/15 border border-emerald-400/35 flex items-center justify-center shrink-0">
                <PlusCircle className="w-4 h-4 text-emerald-300" />
              </div>
              <div>
                <h3 className="text-sm font-display font-semibold text-white">
                  Top Up Wallet
                </h3>
              </div>
            </div>
            <span className="inline-flex items-center px-3 py-1.5 rounded-lg border border-[#D4AF37]/30 bg-[#D4AF37]/10 text-xs font-mono font-semibold text-[#D4AF37] shrink-0">
              Rate: {topupTargetClient?.cardRatePerEtb || 10} Cards / 1 ETB
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-slate-400 block">Branch</span>
              <select
                value={topupTargetClient?.id || ''}
                onChange={(e) => setSelectedTopupClientId(e.target.value)}
                className="w-full rounded-lg bg-[#050C0F] border border-white/15 px-3 py-2 text-white"
              >
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({(c.cardBalance ?? 0).toLocaleString()} Cards)
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-slate-400 block">Cash Paid (ETB)</span>
              <input
                type="number"
                min={0}
                step={100}
                value={cashPaidInput}
                onChange={(e) => handleCashChange(Number(e.target.value))}
                required
                className="w-full rounded-lg bg-[#050C0F] border border-white/15 px-3 py-2 text-white font-mono"
              />
            </label>

            <label className="space-y-1">
              <span className="text-slate-400 block">Cards to Load</span>
              <input
                type="number"
                min={1}
                step={100}
                value={cardsInput}
                onChange={(e) => setCardsInput(Math.max(1, Number(e.target.value)))}
                required
                className="w-full rounded-lg bg-[#050C0F] border border-emerald-500/35 px-3 py-2 text-emerald-300 font-mono font-bold"
              />
            </label>

            <label className="space-y-1">
              <span className="text-slate-400 block">Payment Reference</span>
              <input
                type="text"
                value={topupNote}
                onChange={(e) => setTopupNote(e.target.value)}
                placeholder="Telebirr / CBE / Cash"
                className="w-full rounded-lg bg-[#050C0F] border border-white/15 px-3 py-2 text-white"
              />
            </label>

            <div className="flex items-end">
              <button
                type="submit"
                disabled={busyKey === 'topup'}
                className="w-full px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold cursor-pointer"
              >
                {busyKey === 'topup' ? '...' : 'Add Cards'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Commission Revenue Chart + Sub-Tenant Table */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-5 rounded-xl border border-white/10 bg-[#0D1512] p-5 space-y-4">
          <div className="flex items-center justify-between">
              <h3 className="text-sm font-display font-semibold text-white">
                Revenue
              </h3>
            <Percent className="w-4 h-4 text-[#D4AF37]" />
          </div>

          <div className="h-60 w-full">
            {chartData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-500">
                No data yet.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.08)" />
                  <XAxis dataKey="name" tick={{ fill: '#94a3b8', fontSize: 11 }} />
                  <YAxis tick={{ fill: '#94a3b8', fontSize: 11 }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#071316',
                      borderColor: 'rgba(255,255,255,0.15)',
                      borderRadius: 8,
                      fontSize: 12,
                      color: '#fff',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="NetETB" name="Tenant Net (ETB)" fill="#10B981" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="CommissionETB" name="Commission (ETB)" fill="#D4AF37" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="xl:col-span-7 rounded-xl border border-white/10 bg-[#0D1512] overflow-hidden">
          <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
            <h3 className="text-sm font-display font-semibold text-white">
              {isOwner ? 'Wallet Ledger' : 'Branch Summary'}
            </h3>
            <span className="text-xs text-slate-400 tabular-nums">
              {metricsList.length} Account(s)
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/10 text-slate-400">
                <tr>
                  <th className="py-3 px-4 font-medium">Branch</th>
                  <th className="py-3 px-4 font-medium">Card Wallet</th>
                  <th className="py-3 px-4 font-medium">Tickets</th>
                  <th className="py-3 px-4 font-medium">Gross ETB</th>
                  <th className="py-3 px-4 font-medium">Comm %</th>
                  <th className="py-3 px-4 font-medium text-right">Fee / Commission</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {metricsList.map((m) => (
                  <tr key={m.client.id} className="hover:bg-white/[0.02]">
                    <td className="py-3 px-4">
                      <p className="font-semibold text-white">{m.client.name}</p>
                      <p className="text-[11px] text-slate-400">
                        {m.client.region} · Paid {m.totalCashPaid.toLocaleString()} ETB
                      </p>
                    </td>
                    <td className="py-3 px-4 font-mono font-bold text-emerald-300 tabular-nums">
                      {m.cardBalance.toLocaleString()}
                      <span className="block text-[10px] font-normal text-slate-400">
                        Used {m.totalCardsUsed.toLocaleString()}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-200 tabular-nums">
                      {m.ticketsSold}
                    </td>
                    <td className="py-3 px-4 font-mono text-white tabular-nums">
                      {m.potentialRevenueEtb.toLocaleString()}
                    </td>
                    <td className="py-3 px-4">
                      {isOwner ? (
                        <select
                          value={m.commissionPercent}
                          disabled={busyKey === `comm-${m.client.id}`}
                          onChange={(e) =>
                            void handleQuickCommissionChange(m.client, Number(e.target.value))
                          }
                          aria-label={`Commission rate for ${m.client.name}`}
                          className="rounded bg-[#050C0F] border border-white/15 px-2 py-1 text-xs font-mono text-[#D4AF37]"
                        >
                          {[5, 10, 12, 15, 20, 25, 30].map((pct) => (
                            <option key={pct} value={pct}>
                              {pct}%
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="font-mono text-[#D4AF37]">{m.commissionPercent}%</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-bold text-[#D4AF37] tabular-nums">
                      {m.commissionEtb.toLocaleString()} ETB
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Recent Card Top-Up History */}
      {walletTopups.length > 0 && (
        <section className="rounded-xl border border-white/10 bg-[#0D1512] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between">
            <h3 className="text-sm font-display font-semibold text-white">Top-Ups</h3>
            <span className="text-xs text-slate-400 tabular-nums">{walletTopups.length}</span>
          </div>
          <div className="overflow-x-auto max-h-[220px] overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/10 text-slate-400">
                <tr>
                  <th className="py-2.5 px-4 font-medium">Branch</th>
                  <th className="py-2.5 px-4 font-medium">Cash Paid</th>
                  <th className="py-2.5 px-4 font-medium">Cards Loaded</th>
                  <th className="py-2.5 px-4 font-medium">New Balance</th>
                  <th className="py-2.5 px-4 font-medium">Note</th>
                  <th className="py-2.5 px-4 font-medium text-right">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {walletTopups.slice(0, 15).map((top) => (
                  <tr key={top.id} className="hover:bg-white/[0.02]">
                    <td className="py-2.5 px-4 text-white font-medium">{top.clientName}</td>
                    <td className="py-2.5 px-4 font-mono text-slate-200 tabular-nums">
                      {top.cashPaidEtb.toLocaleString()} ETB
                    </td>
                    <td className="py-2.5 px-4 font-mono font-bold text-emerald-300 tabular-nums">
                      +{top.cardsAdded.toLocaleString()} Cards
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-200 tabular-nums">
                      {top.newBalance.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-4 text-slate-400 truncate max-w-[180px]">
                      {top.note || '—'}
                    </td>
                    <td className="py-2.5 px-4 text-right text-slate-400 tabular-nums">
                      {formatTimestamp(top.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
