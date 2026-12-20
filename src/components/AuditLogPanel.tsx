import { useMemo, useState } from 'react';
import {
  Activity,
  ChevronDown,
  ChevronUp,
  Download,
  Lock,
  Search,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { useNexaPlay } from '../context/NexaPlayContext';
import { formatTimestamp } from '../lib/sound';
import { ActivityLog, UserRole } from '../types/nexaplay';

type CategoryFilter = 'all' | 'wallet_sales' | ActivityLog['category'];
type RoleFilter = 'all' | UserRole;

function downloadAuditCsv(logs: ActivityLog[]) {
  const escape = (val: string | number) => `"${String(val).replace(/"/g, '""')}"`;
  const headers = ['Log ID', 'Action', 'Category', 'Actor', 'Role', 'Actor UID', 'Target ID', 'Details', 'Timestamp'];
  const rows = logs.map((l) => [
    l.id,
    l.action,
    l.category,
    l.actorName,
    l.actorRole,
    l.actorUid,
    l.targetId,
    l.details,
    formatTimestamp(l.createdAt),
  ]);
  const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `nexaplay-audit-log-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

const CATEGORY_LABELS: { id: CategoryFilter; label: string }[] = [
  { id: 'all', label: 'All Events' },
  { id: 'wallet_sales', label: 'Card & Sales Ledger' },
  { id: 'wallet', label: 'Card Balance' },
  { id: 'ticket', label: 'Ticket Sales' },
  { id: 'draw', label: 'Draw Changes' },
  { id: 'auth', label: 'User Logins' },
  { id: 'settings', label: 'Settings Updates' },
  { id: 'user', label: 'Account Admin' },
  { id: 'owner', label: 'System Owner' },
  { id: 'backup', label: 'Backups' },
];

export function AuditLogPanel() {
  const { activityLogs, role } = useNexaPlay();

  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('wallet_sales');
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('all');
  const [expandedLogId, setExpandedLogId] = useState<string | null>(null);

  const metrics = useMemo(() => {
    const walletAndSalesCount = activityLogs.filter(
      (l) => l.category === 'wallet' || l.category === 'ticket'
    ).length;
    const drawCount = activityLogs.filter((l) => l.category === 'draw').length;
    const authAndGovCount = activityLogs.filter(
      (l) =>
        l.category === 'auth' ||
        l.category === 'settings' ||
        l.category === 'owner' ||
        l.category === 'user'
    ).length;
    return {
      total: activityLogs.length,
      walletAndSalesCount,
      drawCount,
      authAndGovCount,
    };
  }, [activityLogs]);

  const filteredLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activityLogs.filter((log) => {
      if (categoryFilter === 'wallet_sales') {
        if (log.category !== 'wallet' && log.category !== 'ticket') return false;
      } else if (categoryFilter !== 'all' && log.category !== categoryFilter) {
        return false;
      }
      if (roleFilter !== 'all' && log.actorRole !== roleFilter) return false;
      if (!q) return true;
      return (
        log.action.toLowerCase().includes(q) ||
        log.actorName.toLowerCase().includes(q) ||
        log.actorUid.toLowerCase().includes(q) ||
        log.targetId.toLowerCase().includes(q) ||
        log.details.toLowerCase().includes(q)
      );
    });
  }, [activityLogs, categoryFilter, roleFilter, searchQuery]);

  if (role !== 'admin' && role !== 'owner') {
    return (
      <section className="rounded-xl border border-amber-500/30 bg-[#0D1512] p-8 text-center space-y-2">
        <ShieldAlert className="w-7 h-7 text-[#D4AF37] mx-auto" />
        <h2 className="text-base font-display font-bold text-white">Admin Access Required</h2>
      </section>
    );
  }

  return (
    <section className="rounded-xl border border-white/10 bg-[#0D1512] overflow-hidden">
      {/* Header */}
      <div className="px-6 py-5 border-b border-white/10 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            <h2 className="text-base font-display font-semibold text-white">
              Audit Log
            </h2>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5 text-xs text-slate-400 whitespace-nowrap shrink-0">
            <Lock className="w-3.5 h-3.5 text-[#D4AF37]" />
            <span>Admin-only · Append-only</span>
          </span>
          <button
            type="button"
            onClick={() => downloadAuditCsv(filteredLogs)}
            disabled={filteredLogs.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-white/15 hover:bg-white/5 disabled:opacity-45 text-xs text-slate-200 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5 text-[#D4AF37]" />
            <span>Export Audit CSV</span>
          </button>
        </div>
      </div>

      {/* Category Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 border-b border-white/10 divide-y sm:divide-y-0 sm:divide-x divide-white/10 bg-[#080E0B]">
        <div className="px-5 py-3.5">
          <p className="text-[11px] text-slate-400">Total Tracked Events</p>
          <p className="text-lg font-mono font-bold text-white tabular-nums mt-0.5">{metrics.total}</p>
        </div>
        <div className="px-5 py-3.5">
          <p className="text-[11px] text-slate-400">Card Adjustments & Sales</p>
          <p className="text-lg font-mono font-bold text-emerald-400 tabular-nums mt-0.5">
            {metrics.walletAndSalesCount}
          </p>
        </div>
        <div className="px-5 py-3.5">
          <p className="text-[11px] text-slate-400">Draw Status & Ops</p>
          <p className="text-lg font-mono font-bold text-[#D4AF37] tabular-nums mt-0.5">{metrics.drawCount}</p>
        </div>
        <div className="px-5 py-3.5">
          <p className="text-[11px] text-slate-400">Auth & Governance</p>
          <p className="text-lg font-mono font-bold text-slate-200 tabular-nums mt-0.5">
            {metrics.authAndGovCount}
          </p>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="px-6 py-4 border-b border-white/10 space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search action, actor, UID, target ID, or card adjustment..."
              className="w-full rounded-lg bg-[#060A08] border border-white/15 pl-9 pr-3 py-2 text-xs text-white placeholder:text-slate-500"
            />
          </div>

          <div className="flex items-center gap-2 text-xs">
            <span className="text-slate-400 whitespace-nowrap">Actor Role:</span>
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value as RoleFilter)}
              className="rounded-lg bg-[#060A08] border border-white/15 px-3 py-2 text-white"
            >
              <option value="all">All Roles</option>
              <option value="owner">System Owner</option>
              <option value="admin">Store / Admin</option>
              <option value="user">Player</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {CATEGORY_LABELS.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setCategoryFilter(cat.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                categoryFilter === cat.id
                  ? 'bg-emerald-600 text-white'
                  : 'bg-[#060A08] border border-white/10 text-slate-400 hover:text-white'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>
      </div>

      {/* Audit Events Table */}
      {filteredLogs.length === 0 ? (
        <div className="p-10 text-center space-y-2">
          <Activity className="w-6 h-6 text-slate-500 mx-auto" />
          <p className="text-sm font-medium text-white">No audit logs</p>
        </div>
      ) : (
        <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-white/10 text-slate-400 bg-[#080E0B] sticky top-0">
              <tr>
                <th className="py-3 px-5 font-medium">Event Action</th>
                <th className="py-3 px-4 font-medium">Category</th>
                <th className="py-3 px-4 font-medium">Actor</th>
                <th className="py-3 px-4 font-medium">Details</th>
                <th className="py-3 px-4 font-medium text-right">Timestamp</th>
                <th className="py-3 px-4 font-medium text-right">Inspect</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {filteredLogs.map((log) => {
                const isExpanded = expandedLogId === log.id;
                return (
                  <tr
                    key={log.id}
                    className="hover:bg-white/[0.02] align-top"
                  >
                    <td className="py-3 px-5 font-mono text-emerald-300 whitespace-nowrap">
                      {log.action}
                    </td>
                    <td className="py-3 px-4 capitalize text-slate-300 whitespace-nowrap">
                      <span
                        className={
                          log.category === 'wallet'
                            ? 'text-[#D4AF37] font-semibold'
                            : log.category === 'ticket' || log.category === 'auth'
                              ? 'text-emerald-400'
                              : log.category === 'settings' || log.category === 'owner'
                                ? 'text-cyan-300'
                                : 'text-slate-300'
                        }
                      >
                        {log.category}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-white whitespace-nowrap">
                      {log.actorName}{' '}
                      <span className="text-slate-500">· {log.actorRole}</span>
                    </td>
                    <td className="py-3 px-4 text-slate-300 max-w-md">
                      <p>{log.details}</p>
                      {isExpanded && (
                        <div className="mt-2 pt-2 border-t border-white/10 text-[11px] font-mono text-slate-400 space-y-1">
                          <p>Log ID: {log.id}</p>
                          <p>Actor UID: {log.actorUid}</p>
                          <p>Target Ref: {log.targetId || '—'}</p>
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right text-slate-400 tabular-nums whitespace-nowrap">
                      {formatTimestamp(log.createdAt)}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => setExpandedLogId(isExpanded ? null : log.id)}
                        aria-label={isExpanded ? 'Collapse log details' : 'Inspect log details'}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-white/10 hover:bg-white/5 text-slate-300 cursor-pointer"
                      >
                        {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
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
