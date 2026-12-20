import { Suspense, useEffect, useMemo, useState } from 'react';
import {
  Tv,
  Ticket,
  Printer,
  History,
  Award,
  Bell,
  Users,
  Shield,
  Crown,
  Settings,
  Check,
  ArrowUpRight,
  Clock,
  ArrowLeft,
  Plus,
  RefreshCw,
  Store,
} from 'lucide-react';
import { useNexaPlay } from '../context/NexaPlayContext';
import { formatCountdown, formatTimestamp } from '../lib/sound';
import { markNotificationRead } from '../services/nexaplayService';
import { NexaPlayLogo } from './NexaPlayLogo';
import { NavSection } from '../types/nexaplay';
import { LiveDrawCountdown } from './LiveDrawCountdown';
import { TicketHistory } from './TicketHistory';
import { ErrorBoundary } from './ErrorBoundary';
import { lazyWithRetry } from '../lib/lazyRetry';

const WinningNumbersAnalytics = lazyWithRetry(() =>
  import('./WinningNumbersAnalytics').then((m) => ({ default: m.WinningNumbersAnalytics }))
);

function DashboardClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      setNow(new Date());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <span className="font-mono tabular-nums text-slate-300">
      {now.toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' })}{' '}
      {now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
    </span>
  );
}

export function Dashboard() {
  const {
    profile,
    role,
    draws,
    results,
    tickets,
    notifications,
    settings,
    setActiveSection,
    goBack,
    canGoBack,
    setNewTicketModalOpen,
    triggerRefresh,
    dataLoading,
  } = useNexaPlay();

  const liveOrNextDraw = useMemo(() => {
    return (
      draws.find((d) => d.status === 'live') ||
      draws.find((d) => d.status === 'scheduled') ||
      draws[0] ||
      null
    );
  }, [draws]);

  const latestCompleted = useMemo(() => {
    return results[0] || null;
  }, [results]);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.isRead).length,
    [notifications]
  );

  const quickNavItems: {
    id: NavSection;
    label: string;
    icon: typeof Tv;
    visible: boolean;
  }[] = [
    { id: 'tv', label: 'TV Display', icon: Tv, visible: true },
    { id: 'ticket', label: 'Tickets', icon: Ticket, visible: true },
    { id: 'print', label: 'Card Print', icon: Printer, visible: true },
    { id: 'draws', label: 'Draws', icon: History, visible: true },
    { id: 'results', label: 'Results', icon: Award, visible: true },
    { id: 'users', label: 'Users', icon: Users, visible: true },
    { id: 'admin', label: 'Admin', icon: Shield, visible: role === 'admin' || role === 'owner' },
    { id: 'owner', label: 'System Owner', icon: Crown, visible: role === 'owner' },
    { id: 'settings', label: 'Settings', icon: Settings, visible: true },
  ];

  return (
    <div className="space-y-6">
      {/* Compact Header */}
      <section className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-white/10">
        <div className="space-y-1.5">
          <NexaPlayLogo
            brandName={settings.brandName || 'NexaPlayKeno'}
            variant={settings.logoVariant}
            accentColor={settings.accentColor || '#10B981'}
            goldColor={settings.goldColor || '#D4AF37'}
            size="md"
          />
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400">
            <span className="text-white font-medium">{profile?.displayName || 'Member'}</span>
            <span aria-hidden="true">·</span>
            <span className="text-emerald-400">
              {settings.maintenanceMode ? 'Maintenance' : 'Online'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="capitalize">{role}</span>
            <span aria-hidden="true">·</span>
            <DashboardClock />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {canGoBack && (
            <button
              type="button"
              onClick={() => goBack()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/15 hover:bg-white/5 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => triggerRefresh()}
            title="Sync Live Data"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/15 hover:bg-white/5 text-slate-200 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={() => setNewTicketModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#D4AF37] hover:bg-[#E5C158] text-slate-950 text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>New Ticket</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveSection('tv')}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Tv className="w-4 h-4" />
            <span>TV Display</span>
          </button>
        </div>
      </section>

      {/* Primary KPI Summary Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-white/10 bg-[#0D1512] p-4 space-y-1">
          <p className="text-xs text-slate-400">Draw Status</p>
          <p className="text-xl font-display font-bold text-white capitalize">
            {liveOrNextDraw ? liveOrNextDraw.status : 'Standby'}
          </p>
          <p className="text-xs font-mono text-emerald-400 tabular-nums">
            {liveOrNextDraw ? liveOrNextDraw.drawCode : '—'}
          </p>
        </div>

        <div className="rounded-xl border border-white/10 bg-[#0D1512] p-4 space-y-1">
          <p className="text-xs text-slate-400">Total Draws</p>
          <p className="text-2xl font-display font-bold text-white tabular-nums">{draws.length}</p>
          <p className="text-xs text-slate-400 tabular-nums">
            {draws.filter((d) => d.status === 'completed').length} done ·{' '}
            {draws.filter((d) => d.status === 'scheduled' || d.status === 'live').length} active
          </p>
        </div>

        <div className="rounded-xl border border-white/10 bg-[#0D1512] p-4 space-y-1">
          <p className="text-xs text-slate-400">Digital Tickets</p>
          <p className="text-2xl font-display font-bold text-white tabular-nums">{tickets.length}</p>
          <p className="text-xs text-slate-400 tabular-nums">
            {tickets.filter((t) => t.matchCount > 0).length} matched
          </p>
        </div>

        <div className="rounded-xl border border-white/10 bg-[#0D1512] p-4 space-y-1">
          <p className="text-xs text-slate-400">Results</p>
          <p className="text-2xl font-display font-bold text-[#D4AF37] tabular-nums">{results.length}</p>
          <p className="text-xs text-slate-400 tabular-nums">{unreadCount} alerts</p>
        </div>
      </section>

      <div className="rounded-xl border border-emerald-500/30 bg-[#0D1512] px-4 py-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs text-slate-300">
          <Store className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>Draw Caller &amp; Booked Cards</span>
        </div>
        <button
          type="button"
          onClick={() => setActiveSection('store')}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer shrink-0"
        >
          <span>Open Store Caller</span>
          <ArrowUpRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Live Scheduled Draw Countdown */}
      <LiveDrawCountdown />

      {/* Featured Current Draw + Latest Verified Result Split */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 rounded-xl border border-white/10 bg-[#0D1512] p-5 flex flex-col justify-between gap-5">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-0.5">
              <p className="text-xs text-emerald-400 font-medium">Current Draw</p>
              <h2 className="text-lg font-display font-bold text-white">
                {liveOrNextDraw ? liveOrNextDraw.title : 'Ready'}
              </h2>
              <p className="text-xs text-slate-400 font-mono tabular-nums">
                {liveOrNextDraw
                  ? `${liveOrNextDraw.drawCode} · ${liveOrNextDraw.drawnNumbers.length}/20`
                  : 'No active draw'}
              </p>
            </div>
            {liveOrNextDraw && (
              <div className="text-right shrink-0">
                <p className="text-xs text-slate-400 flex items-center justify-end gap-1">
                  <Clock className="w-3.5 h-3.5" />
                  <span>Timer</span>
                </p>
                <p className="text-2xl font-mono font-bold text-[#D4AF37] tabular-nums">
                  {formatCountdown(liveOrNextDraw.countdownSeconds)}
                </p>
              </div>
            )}
          </div>

          {liveOrNextDraw && liveOrNextDraw.drawnNumbers.length > 0 ? (
            <div className="grid grid-cols-5 sm:grid-cols-10 gap-2">
              {liveOrNextDraw.drawnNumbers.map((num, idx) => {
                const isLatest = idx === liveOrNextDraw.drawnNumbers.length - 1;
                return (
                  <div
                    key={num}
                    className={`h-9 rounded-lg flex items-center justify-center font-mono text-sm font-bold tabular-nums border ${
                      isLatest
                        ? 'bg-[#D4AF37] text-slate-950 border-[#D4AF37]'
                        : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                    }`}
                  >
                    {String(num).padStart(2, '0')}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="py-5 text-center rounded-lg border border-dashed border-white/10 text-xs text-slate-400">
              {dataLoading ? 'Loading...' : 'Awaiting ball draw'}
            </div>
          )}

          <div className="flex items-center justify-between pt-2 border-t border-white/10 text-xs text-slate-400">
            <span>Tickets: {liveOrNextDraw?.totalTickets ?? 0}</span>
            <button
              type="button"
              onClick={() => setActiveSection('tv')}
              className="inline-flex items-center gap-1 text-emerald-400 hover:text-emerald-300 font-medium cursor-pointer"
            >
              <span>TV Screen</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Latest Verified Result */}
        <div className="lg:col-span-5 rounded-xl border border-white/10 bg-[#0D1512] p-5 flex flex-col justify-between gap-4">
          <div className="space-y-0.5">
            <p className="text-xs text-[#D4AF37] font-medium">Latest Result</p>
            <h2 className="text-lg font-display font-bold text-white">
              {latestCompleted ? latestCompleted.drawCode : 'No Results'}
            </h2>
            <p className="text-xs text-slate-400">
              {latestCompleted
                ? `${latestCompleted.topMatchTier} · ${formatTimestamp(latestCompleted.recordedAt)}`
                : 'Awaiting completed draw'}
            </p>
          </div>

          {latestCompleted ? (
            <div className="grid grid-cols-5 gap-2">
              {latestCompleted.drawnNumbers.slice(0, 10).map((num) => (
                <div
                  key={num}
                  className="h-9 rounded-md bg-white/5 border border-white/10 flex items-center justify-center font-mono text-xs font-semibold text-white tabular-nums"
                >
                  {String(num).padStart(2, '0')}
                </div>
              ))}
            </div>
          ) : (
            <div className="py-5 text-center rounded-lg border border-dashed border-white/10 text-xs text-slate-400">
              No archived results yet.
            </div>
          )}

          <div className="flex items-center justify-between pt-2 border-t border-white/10 text-xs text-slate-400">
            <span>{latestCompleted ? `${latestCompleted.matchedTicketsCount} matched` : '—'}</span>
            <button
              type="button"
              onClick={() => setActiveSection('results')}
              className="inline-flex items-center gap-1 text-emerald-400 hover:text-emerald-300 font-medium cursor-pointer"
            >
              <span>All Results</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </section>

      {/* 30-Day Winning Numbers Frequency Recharts Dashboard (Admin & Owner Only) */}
      {(role === 'admin' || role === 'owner') && (
        <ErrorBoundary>
          <Suspense
            fallback={
              <div className="rounded-xl border border-white/10 bg-[#0D1512] p-6 text-xs text-slate-400 text-center">
                Loading analytics...
              </div>
            }
          >
            <WinningNumbersAnalytics />
          </Suspense>
        </ErrorBoundary>
      )}

      {/* Clean Quick Actions */}
      <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
        {quickNavItems
          .filter((item) => item.visible)
          .map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveSection(item.id)}
                className="rounded-xl border border-white/10 bg-[#0D1512] hover:border-emerald-500/40 hover:bg-[#111C17] px-4 py-3 flex items-center gap-3 transition-colors cursor-pointer"
              >
                <Icon className="w-4 h-4 text-emerald-400 shrink-0" />
                <span className="text-xs font-semibold text-white truncate">{item.label}</span>
              </button>
            );
          })}
      </section>

      {/* Ticket History & Notifications */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7">
          <TicketHistory compact maxItems={8} />
        </div>

        <div className="lg:col-span-5 rounded-xl border border-white/10 bg-[#0D1512] overflow-hidden">
          <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-[#D4AF37]" />
              <h2 className="text-base font-display font-semibold text-white">Notifications</h2>
            </div>
            <span className="text-xs text-slate-400 tabular-nums">{unreadCount} unread</span>
          </div>
          {notifications.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">
              No active notifications.
            </div>
          ) : (
            <div className="divide-y divide-white/5 max-h-[320px] overflow-y-auto">
              {notifications.slice(0, 8).map((n) => (
                <div
                  key={n.id}
                  className={`p-4 flex items-start justify-between gap-3 ${
                    n.isRead ? 'opacity-65' : ''
                  }`}
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-semibold text-white">{n.title}</span>
                      <span className="text-slate-500">·</span>
                      <span className="text-slate-400 capitalize">{n.category}</span>
                    </div>
                    <p className="text-xs text-slate-300 leading-relaxed">{n.message}</p>
                    <p className="text-[11px] text-slate-500 tabular-nums">
                      {formatTimestamp(n.createdAt)}
                    </p>
                  </div>
                  {!n.isRead && (
                    <button
                      type="button"
                      onClick={() => void markNotificationRead(n.id)}
                      title="Mark as read"
                      className="p-1.5 rounded-md border border-white/10 hover:bg-white/5 text-emerald-400 shrink-0 cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

export default Dashboard;
