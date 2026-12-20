import { useCallback, useMemo, useState } from 'react';
import { History, Plus, Printer, RefreshCw, Search, Ticket } from 'lucide-react';
import { useNexaPlay } from '../context/NexaPlayContext';
import { formatTimestamp } from '../lib/sound';
import { listTicketsByUser } from '../services/db';
import { DigitalTicket } from '../types/nexaplay';

interface TicketHistoryProps {
  maxItems?: number;
  compact?: boolean;
  onSelectTicket?: (ticket: DigitalTicket) => void;
}

export function TicketHistory({
  maxItems = 30,
  compact = false,
  onSelectTicket,
}: TicketHistoryProps) {
  const {
    firebaseUser,
    tickets,
    dataLoading,
    setSelectedTicketForPrint,
    setActiveSection,
    setNewTicketModalOpen,
  } = useNexaPlay();

  const [manualOverrideTickets, setManualOverrideTickets] = useState<DigitalTicket[] | null>(null);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | DigitalTicket['status']>('all');

  const userTickets = useMemo(() => {
    if (!firebaseUser?.uid) return [];
    if (manualOverrideTickets) return manualOverrideTickets.slice(0, maxItems);
    return tickets.filter((t) => t.userId === firebaseUser.uid).slice(0, maxItems);
  }, [firebaseUser?.uid, manualOverrideTickets, tickets, maxItems]);

  const loading = dataLoading && userTickets.length === 0;

  const handleRefresh = useCallback(async () => {
    if (!firebaseUser?.uid) return;
    setRefreshing(true);
    setErrorMsg(null);
    try {
      const fresh = await listTicketsByUser(firebaseUser.uid, maxItems);
      setManualOverrideTickets(fresh);
    } catch {
      setErrorMsg('Refresh failed.');
    } finally {
      setRefreshing(false);
    }
  }, [firebaseUser?.uid, maxItems]);

  const filteredTickets = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return userTickets.filter((t) => {
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      if (!q) return true;
      return (
        t.ticketCode.toLowerCase().includes(q) ||
        t.drawCode.toLowerCase().includes(q) ||
        t.outcomeLabel.toLowerCase().includes(q)
      );
    });
  }, [userTickets, searchTerm, statusFilter]);

  const handlePrint = (ticket: DigitalTicket) => {
    setSelectedTicketForPrint(ticket);
    setActiveSection('print');
  };

  return (
    <section className="rounded-xl border border-white/10 bg-[#071316] overflow-hidden">
      <div className="px-5 py-4 border-b border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <History className="w-4 h-4 text-emerald-400 shrink-0" />
          <div>
            <h2 className="text-base font-display font-semibold text-white">
              Ticket History
            </h2>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search ticket or draw..."
              className="pl-8 pr-3 py-1.5 rounded-lg bg-[#040D10] border border-white/15 text-xs text-white placeholder:text-slate-500"
            />
          </div>

          {!compact && (
            <div className="flex items-center gap-1 p-1 bg-[#040D10] rounded-lg border border-white/10">
              {(['all', 'active', 'evaluated', 'voided'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-2 py-1 text-xs rounded-md capitalize cursor-pointer ${
                    statusFilter === st
                      ? 'bg-emerald-600 text-white font-medium'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          )}

          <button
            type="button"
            onClick={() => void handleRefresh()}
            disabled={refreshing || !firebaseUser}
            title="Refresh Ticket History"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-white/15 hover:bg-white/5 text-xs text-slate-200 cursor-pointer disabled:opacity-45"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>

          <button
            type="button"
            onClick={() => setNewTicketModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Ticket</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="m-4 p-3 rounded-lg border border-red-500/30 bg-red-500/10 text-xs text-red-200">
          {errorMsg}
        </div>
      )}

      {loading ? (
        <div className="p-5 space-y-2.5">
          {[0, 1, 2].map((idx) => (
            <div
              key={idx}
              className="h-10 rounded-lg bg-white/[0.04]"
            />
          ))}
        </div>
      ) : filteredTickets.length === 0 ? (
        <div className="p-8 text-center space-y-3">
          <Ticket className="w-7 h-7 text-slate-500 mx-auto" />
          <div className="space-y-1">
            <p className="text-sm font-medium text-white">
              {userTickets.length === 0 ? 'No tickets' : 'No matching tickets'}
            </p>
          </div>
          {userTickets.length === 0 && (
            <button
              type="button"
              onClick={() => setNewTicketModalOpen(true)}
              className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
            >
              Create Ticket
            </button>
          )}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-white/10 text-slate-400">
              <tr>
                <th className="py-2.5 px-4 font-medium">Ticket ID</th>
                <th className="py-2.5 px-4 font-medium">Draw</th>
                <th className="py-2.5 px-4 font-medium">Numbers</th>
                <th className="py-2.5 px-4 font-medium">Outcome</th>
                <th className="py-2.5 px-4 font-medium text-right">Created</th>
                <th className="py-2.5 px-4 font-medium text-right">Card</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {(compact ? filteredTickets.slice(0, 8) : filteredTickets).map((t) => {
                const matchedSet = new Set(t.matchedNumbers || []);
                return (
                  <tr
                    key={t.id}
                    onClick={() => onSelectTicket?.(t)}
                    className={`hover:bg-white/[0.03] ${onSelectTicket ? 'cursor-pointer' : ''}`}
                  >
                    <td className="py-2.5 px-4 font-mono text-emerald-300 font-semibold tabular-nums whitespace-nowrap">
                      {t.ticketCode}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-300 tabular-nums whitespace-nowrap">
                      {t.drawCode}
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="flex flex-wrap gap-1 max-w-[260px]">
                        {t.selectedNumbers.map((num) => {
                          const isMatch = matchedSet.has(num);
                          return (
                            <span
                              key={num}
                              className={`w-6 h-6 rounded font-mono text-[11px] font-bold flex items-center justify-center tabular-nums ${
                                isMatch
                                  ? 'bg-[#D4AF37] text-slate-950'
                                  : 'bg-white/10 text-slate-200'
                              }`}
                            >
                              {String(num).padStart(2, '0')}
                            </span>
                          );
                        })}
                      </div>
                    </td>
                    <td className="py-2.5 px-4 text-white whitespace-nowrap">
                      <span>{t.outcomeLabel}</span>
                      <span className="text-slate-500 mx-1.5">·</span>
                      <span className="capitalize text-slate-400">{t.status}</span>
                    </td>
                    <td className="py-2.5 px-4 text-right text-slate-400 tabular-nums whitespace-nowrap">
                      {formatTimestamp(t.createdAt)}
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handlePrint(t);
                        }}
                        className="inline-flex items-center gap-1 text-[#D4AF37] hover:underline font-medium cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>Print</span>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export default TicketHistory;
