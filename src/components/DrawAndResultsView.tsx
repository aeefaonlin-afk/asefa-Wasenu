import { useMemo, useState } from 'react';
import { Award, History, Search, CheckCircle2, Clock, ArrowLeft, X } from 'lucide-react';
import { useNexaPlay } from '../context/NexaPlayContext';
import { formatCountdown, formatTimestamp } from '../lib/sound';
import { DrawRecord, DrawResult } from '../types/nexaplay';
import { LiveDrawCountdown } from './LiveDrawCountdown';

interface DrawAndResultsViewProps {
  mode: 'draws' | 'results';
}

export function DrawAndResultsView({ mode }: DrawAndResultsViewProps) {
  const { draws, results, tickets, goBack, canGoBack, homeSection, setActiveSection } = useNexaPlay();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | DrawRecord['status']>('all');
  const [selectedResult, setSelectedResult] = useState<DrawResult | null>(null);

  const currentDraws = useMemo(
    () => draws.filter((d) => d.status === 'live' || d.status === 'scheduled'),
    [draws]
  );

  const historicalDraws = useMemo(
    () => draws.filter((d) => d.status === 'completed' || d.status === 'cancelled'),
    [draws]
  );

  const filteredDraws = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = statusFilter === 'all' ? historicalDraws : draws.filter((d) => d.status === statusFilter);
    return list.filter((d) => {
      if (!q) return true;
      return (
        d.drawCode.toLowerCase().includes(q) ||
        d.title.toLowerCase().includes(q)
      );
    });
  }, [draws, historicalDraws, search, statusFilter]);

  const filteredResults = useMemo(() => {
    const q = search.trim().toLowerCase();
    return results.filter((r) => {
      if (!q) return true;
      return (
        r.drawCode.toLowerCase().includes(q) ||
        r.topMatchTier.toLowerCase().includes(q) ||
        r.outcomeSummary.toLowerCase().includes(q)
      );
    });
  }, [results, search]);

  const activeInspectResult = selectedResult || filteredResults[0] || null;

  if (mode === 'results') {
    return (
      <div className="space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-white/10">
          <div>
            <h1 className="text-2xl font-display font-bold text-white">Results</h1>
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
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search draw code or tier..."
                className="pl-9 pr-3 py-2 rounded-lg bg-[#0D1512] border border-white/15 text-xs text-white placeholder:text-slate-500"
              />
            </div>
            <button
              type="button"
              onClick={() => setActiveSection(homeSection)}
              aria-label="Close Results"
              className="p-2 rounded-lg border border-white/15 hover:bg-white/5 text-slate-300 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Result Review Spotlight */}
        {activeInspectResult ? (
          <section className="rounded-xl border border-[#D4AF37]/30 bg-[#0D1512] p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs text-[#D4AF37] font-medium">
                  <Award className="w-4 h-4" />
                  <span>Verified Official Record</span>
                </div>
                <h2 className="text-xl font-display font-bold text-white font-mono">
                  {activeInspectResult.drawCode}
                </h2>
                <p className="text-xs text-slate-400">
                  Verified by {activeInspectResult.verifiedByName} ·{' '}
                  {formatTimestamp(activeInspectResult.recordedAt)}
                </p>
              </div>
              <div className="text-left sm:text-right">
                <p className="text-xs text-slate-400">Top Tier</p>
                <p className="text-base font-display font-bold text-emerald-400">
                  {activeInspectResult.topMatchTier}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-5 sm:grid-cols-10 gap-2">
              {activeInspectResult.drawnNumbers.map((num) => (
                <div
                  key={num}
                  className={`h-11 rounded-lg font-mono text-sm font-bold flex items-center justify-center tabular-nums border ${
                    num === activeInspectResult.bonusNumber
                      ? 'bg-[#D4AF37] text-slate-950 border-[#FDE68A]'
                      : 'bg-emerald-600/20 text-emerald-200 border-emerald-500/35'
                  }`}
                >
                  {String(num).padStart(2, '0')}
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-white/10 text-xs text-slate-300">
              <span>{activeInspectResult.outcomeSummary}</span>
              <span className="font-mono text-slate-400">
                Matched Tickets: {activeInspectResult.matchedTicketsCount}
              </span>
            </div>
          </section>
        ) : (
          <div className="rounded-xl border border-white/10 bg-[#0D1512] p-10 text-center text-sm text-slate-400">
            No official draw results have been finalized yet.
          </div>
        )}

        {/* Official Results Ledger */}
        <section className="rounded-xl border border-white/10 bg-[#0D1512] overflow-hidden">
          <div className="px-5 py-4 border-b border-white/10">
            <h2 className="text-base font-display font-semibold text-white">All Verified Results</h2>
          </div>
          {filteredResults.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">No matching results found.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-white/10 text-slate-400">
                  <tr>
                    <th className="py-3 px-4 font-medium">Draw Code</th>
                    <th className="py-3 px-4 font-medium">Winning Numbers (20)</th>
                    <th className="py-3 px-4 font-medium">Matched</th>
                    <th className="py-3 px-4 font-medium">Top Tier</th>
                    <th className="py-3 px-4 font-medium text-right">Recorded</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {filteredResults.map((res) => (
                    <tr
                      key={res.id}
                      onClick={() => setSelectedResult(res)}
                      className={`hover:bg-white/[0.03] cursor-pointer ${
                        activeInspectResult?.id === res.id ? 'bg-emerald-500/5' : ''
                      }`}
                    >
                      <td className="py-3 px-4 font-mono text-[#D4AF37] font-semibold tabular-nums">
                        {res.drawCode}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-200 tabular-nums">
                        {res.drawnNumbers.map((n) => String(n).padStart(2, '0')).join(' ')}
                      </td>
                      <td className="py-3 px-4 text-slate-300 tabular-nums">
                        {res.matchedTicketsCount}
                      </td>
                      <td className="py-3 px-4 text-emerald-400 font-medium">{res.topMatchTier}</td>
                      <td className="py-3 px-4 text-right text-slate-400 tabular-nums">
                        {formatTimestamp(res.recordedAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-white/10">
        <div>
          <h1 className="text-2xl font-display font-bold text-white">Draws</h1>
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
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search draw ID or title..."
              className="pl-9 pr-3 py-2 rounded-lg bg-[#0D1512] border border-white/15 text-xs text-white placeholder:text-slate-500"
            />
          </div>
          <button
            type="button"
            onClick={() => setActiveSection(homeSection)}
            aria-label="Close Draws"
            className="p-2 rounded-lg border border-white/15 hover:bg-white/5 text-slate-300 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Live Scheduled Draw Countdown */}
      <LiveDrawCountdown compact />

      {/* Section A: Current & Scheduled Draws */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <Clock className="w-4 h-4 text-emerald-400" />
          <h2 className="text-base font-display font-semibold text-white">
            Current & Scheduled Draws ({currentDraws.length})
          </h2>
        </div>

        {currentDraws.length === 0 ? (
          <div className="rounded-xl border border-white/10 bg-[#0D1512] p-6 text-xs text-slate-400">
            No live or scheduled draws at the moment.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {currentDraws.map((d) => {
              const myTicketsCount = tickets.filter((t) => t.drawId === d.id).length;
              return (
                <div
                  key={d.id}
                  className="rounded-xl border border-white/10 bg-[#0D1512] p-5 space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-mono text-xs text-emerald-400 font-semibold">
                        {d.drawCode} · <span className="uppercase">{d.status}</span>
                      </p>
                      <h3 className="text-base font-display font-bold text-white mt-0.5">
                        {d.title}
                      </h3>
                    </div>
                    <span className="font-mono text-sm font-bold text-[#D4AF37] tabular-nums">
                      {formatCountdown(d.countdownSeconds)}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5 min-h-[28px]">
                    {d.drawnNumbers.length === 0 ? (
                      <span className="text-xs text-slate-500">Awaiting draw sequence</span>
                    ) : (
                      d.drawnNumbers.map((num) => (
                        <span
                          key={num}
                          className="w-7 h-7 rounded bg-emerald-600/20 border border-emerald-500/35 font-mono text-xs font-bold text-emerald-200 flex items-center justify-center tabular-nums"
                        >
                          {String(num).padStart(2, '0')}
                        </span>
                      ))
                    )}
                  </div>
                  <div className="pt-2 border-t border-white/10 flex items-center justify-between text-xs text-slate-400">
                    <span>Total Tickets: {d.totalTickets}</span>
                    <span>Your Tickets: {myTicketsCount}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Section B: Historical Draw Records */}
      <section className="rounded-xl border border-white/10 bg-[#0D1512] overflow-hidden">
        <div className="px-5 py-4 border-b border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-[#D4AF37]" />
            <h2 className="text-base font-display font-semibold text-white">Historical Draw Ledger</h2>
          </div>
          <div className="flex items-center gap-1 p-1 bg-[#060A08] rounded-lg border border-white/10">
            {(['all', 'completed', 'cancelled', 'live', 'scheduled'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-2.5 py-1 text-xs rounded-md capitalize cursor-pointer ${
                  statusFilter === st
                    ? 'bg-emerald-600 text-white font-medium'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {st === 'all' ? 'Historical' : st}
              </button>
            ))}
          </div>
        </div>

        {filteredDraws.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">
            No historical draws match your filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/10 text-slate-400">
                <tr>
                  <th className="py-3 px-4 font-medium">Draw ID</th>
                  <th className="py-3 px-4 font-medium">Session Title</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium">Unique Numbers</th>
                  <th className="py-3 px-4 font-medium">Tickets / Matches</th>
                  <th className="py-3 px-4 font-medium text-right">Updated</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {filteredDraws.map((d) => (
                  <tr key={d.id} className="hover:bg-white/[0.02]">
                    <td className="py-3 px-4 font-mono text-emerald-300 tabular-nums">
                      {d.drawCode}
                    </td>
                    <td className="py-3 px-4 text-white font-medium">{d.title}</td>
                    <td className="py-3 px-4 capitalize text-slate-300 inline-flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                      <span>{d.status}</span>
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-300 tabular-nums">
                      {d.drawnNumbers.length > 0
                        ? d.drawnNumbers.slice(0, 10).map((n) => String(n).padStart(2, '0')).join(' ') +
                          (d.drawnNumbers.length > 10 ? ' ...' : '')
                        : '—'}
                    </td>
                    <td className="py-3 px-4 text-slate-300 tabular-nums">
                      {d.totalTickets} / {d.matchedOutcomes}
                    </td>
                    <td className="py-3 px-4 text-right text-slate-400 tabular-nums">
                      {formatTimestamp(d.updatedAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
