import { Suspense, useState } from 'react';
import {
  LayoutDashboard,
  Tv,
  Radio,
  Ticket,
  Printer,
  History,
  Award,
  Users,
  Shield,
  Crown,
  Settings,
  LogOut,
  Menu,
  X,
  ArrowLeft,
  Wallet,
  Store,
  ShieldAlert,
  Clock,
  RefreshCw,
  Plus,
  Lock,
  ArrowDownToLine,
  ArrowUpFromLine,
  UserCheck,
} from 'lucide-react';
import { useNexaPlay } from '../context/NexaPlayContext';
import { lazyWithRetry } from '../lib/lazyRetry';
import { NavSection } from '../types/nexaplay';
import { NexaPlayLogo } from './NexaPlayLogo';
import { ErrorBoundary } from './ErrorBoundary';

import { AuthGate } from './AuthGate';

const PlayerBetView = lazyWithRetry(() => import('./PlayerBetView').then((m) => ({ default: m.PlayerBetView })));
const OutOfCardsAccountModal = lazyWithRetry(() => import('./OutOfCardsAccountModal').then((m) => ({ default: m.OutOfCardsAccountModal })));
const TVDisplay = lazyWithRetry(() => import('./TVDisplay').then((m) => ({ default: m.TVDisplay })));
const BroadcastView = lazyWithRetry(() => import('./BroadcastView').then((m) => ({ default: m.BroadcastView })));
const PrintableTicket = lazyWithRetry(() => import('./PrintableTicket').then((m) => ({ default: m.PrintableTicket })));
const StoreView = lazyWithRetry(() => import('./StoreView').then((m) => ({ default: m.StoreView })));
const ApproveDeskView = lazyWithRetry(() => import('./ApproveDeskView').then((m) => ({ default: m.ApproveDeskView })));
const FullScreenNewTicketModal = lazyWithRetry(() => import('./FullScreenNewTicketModal').then((m) => ({ default: m.FullScreenNewTicketModal })));
const Dashboard = lazyWithRetry(() => import('./Dashboard').then((m) => ({ default: m.Dashboard })));
const DrawAndResultsView = lazyWithRetry(() => import('./DrawAndResultsView').then((m) => ({ default: m.DrawAndResultsView })));
const UserManagementView = lazyWithRetry(() => import('./UserManagementView').then((m) => ({ default: m.UserManagementView })));
const AdminDashboardView = lazyWithRetry(() => import('./AdminDashboardView').then((m) => ({ default: m.AdminDashboardView })));
const SystemOwnerView = lazyWithRetry(() => import('./SystemOwnerView').then((m) => ({ default: m.SystemOwnerView })));
const SettingsView = lazyWithRetry(() => import('./SettingsView').then((m) => ({ default: m.SettingsView })));

if (typeof window !== 'undefined') {
  const params = new URLSearchParams(window.location.search);
  const viewParam = (params.get('view') || params.get('mode') || '').toLowerCase();
  const hash = window.location.hash.toLowerCase();
  if (viewParam === 'tv' || hash === '#tv') {
    void import('./TVDisplay');
  } else if (viewParam === 'broadcast' || hash === '#broadcast') {
    void import('./BroadcastView');
  } else if (viewParam === 'store') {
    void import('./StoreView');
  } else if (viewParam === 'approve' || hash === '#approve') {
    void import('./ApproveDeskView');
  }
}

function SectionFallback({ label = 'Loading...' }: { label?: string }) {
  return (
    <div className="min-h-[40vh] flex items-center justify-center p-8 text-slate-300">
      <div className="text-center space-y-2.5">
        <NexaPlayLogo brandName="NexaPlayKeno" size="md" />
        <p className="text-xs text-slate-400">{label}</p>
      </div>
    </div>
  );
}

const OWNER_NAV_ITEMS: {
  id: NavSection;
  label: string;
  icon: typeof LayoutDashboard;
}[] = [
  { id: 'approve', label: 'Approve', icon: UserCheck },
  { id: 'store', label: 'Store', icon: Store },
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'broadcast', label: 'Broadcast', icon: Radio },
  { id: 'tv', label: 'TV', icon: Tv },
  { id: 'ticket', label: 'Tickets', icon: Ticket },
  { id: 'print', label: 'Print', icon: Printer },
  { id: 'draws', label: 'Draws', icon: History },
  { id: 'results', label: 'Results', icon: Award },
  { id: 'users', label: 'Users', icon: Users },
  { id: 'admin', label: 'Admin', icon: Shield },
  { id: 'owner', label: 'Owner', icon: Crown },
  { id: 'settings', label: 'Settings', icon: Settings },
];

const BRANCH_NAV_ITEMS: {
  id: NavSection;
  label: string;
  icon: typeof LayoutDashboard;
}[] = [
  { id: 'approve', label: 'Approve', icon: UserCheck },
  { id: 'store', label: 'Store', icon: Store },
  { id: 'broadcast', label: 'Broadcast', icon: Radio },
  { id: 'tv', label: 'TV', icon: Tv },
  { id: 'ticket', label: 'Boards', icon: Ticket },
  { id: 'print', label: 'Print', icon: Printer },
];

export function AppShell() {
  const {
    firebaseUser,
    profile,
    role,
    authReady,
    activeSection,
    setActiveSection,
    goBack,
    canGoBack,
    settings,
    signInWithGoogle,
    signOutUser,
    retryAuthSync,
    authError,
    activeClient,
    clients,
    targetClientId,
    linkEntryType,
    explicitAdminRequested,
    playerPreviewMode,
    dataLoading,
    triggerRefresh,
    newTicketModalOpen,
    setNewTicketModalOpen,
    accountModalOpen,
    accountModalTab,
    openAccountModal,
    closeAccountModal,
    supportTickets,
    users,
  } = useNexaPlay();

  const scopedApprovalTenantId = activeClient?.id || profile?.clientId || '';
  const pendingApprovalsBadge =
    supportTickets.filter((st) => {
      if (profile?.role !== 'owner' && scopedApprovalTenantId && st.clientId !== scopedApprovalTenantId) {
        return false;
      }
      const isUncredited =
        (st.subject.startsWith('Player Deposit') || st.subject.startsWith('Card Wallet Refill')) &&
        !st.message.includes('Credited') &&
        !st.message.includes('Rejected');
      return st.status !== 'resolved' || isUncredited;
    }).length +
    users.filter(
      (u) =>
        u.status === 'pending' &&
        u.role !== 'owner' &&
        (profile?.role === 'owner' || !scopedApprovalTenantId || u.clientId === scopedApprovalTenantId)
    ).length;

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [refreshingGate, setRefreshingGate] = useState(false);
  const [retryingAuthSync, setRetryingAuthSync] = useState(false);

  const handleGateRefresh = () => {
    setRefreshingGate(true);
    triggerRefresh();
    window.setTimeout(() => setRefreshingGate(false), 750);
  };

  const handleRetryProfileSync = async () => {
    setRetryingAuthSync(true);
    try {
      await retryAuthSync();
    } finally {
      setRetryingAuthSync(false);
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen nexaplay-system-bg text-slate-200 flex items-center justify-center">
        <div className="space-y-3 text-center">
          <NexaPlayLogo brandName="NexaPlayKeno" size="lg" />
        </div>
      </div>
    );
  }

  if (!firebaseUser) {
    return (
      <ErrorBoundary>
        <AuthGate />
      </ErrorBoundary>
    );
  }

  if (!profile) {
    return (
      <div className="min-h-screen nexaplay-system-bg text-slate-100 flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-2xl border border-[#D4AF37]/40 bg-[#0D1512] p-8 text-center space-y-4 shadow-2xl">
          <NexaPlayLogo
            brandName={activeClient?.brandName || settings.brandName || 'NexaPlayKeno'}
            variant={settings.logoVariant}
            accentColor={settings.accentColor || '#10B981'}
            goldColor={settings.goldColor || '#D4AF37'}
            size="md"
          />
          <h1 className="text-xl font-display font-bold text-white">Account Sync</h1>
          <p className="text-xs text-slate-300">
            {authError || 'Could not synchronize your account profile yet. Please try again.'}
          </p>
          <div className="flex items-center gap-2 pt-2">
            <button
              type="button"
              onClick={() => void handleRetryProfileSync()}
              disabled={retryingAuthSync}
              className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-xs font-bold text-white cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${retryingAuthSync ? 'animate-spin' : ''}`} />
              <span>{retryingAuthSync ? 'Syncing...' : 'Retry'}</span>
            </button>
            <button
              type="button"
              onClick={() => void signOutUser()}
              className="flex-1 py-2.5 rounded-lg border border-white/15 hover:bg-white/5 text-xs font-semibold text-white cursor-pointer"
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  const isStoreEntry = linkEntryType === 'store';
  const isBuyerPortal = (role === 'admin' || isStoreEntry) && linkEntryType !== 'play';
  const isOwnerDirectConsole = role === 'owner' && !isBuyerPortal && linkEntryType === 'direct';
  const canAccessOperatorShell =
    (role === 'owner' || role === 'admin') &&
    linkEntryType !== 'play' &&
    linkEntryType !== 'tv' &&
    linkEntryType !== 'broadcast';
  const showWalletInGate =
    canAccessOperatorShell &&
    (isStoreEntry || (role === 'admin' && linkEntryType === 'direct' && activeSection === 'store'));

  // When someone explicitly opens the Admin / Owner link (?view=admin, ?view=owner, ?view=approve)
  // while still signed in as a regular Player account, show a clear Admin Sign-In Gate instead of trapping them on the player screen.
  if (explicitAdminRequested && role === 'user') {
    return (
      <div
        className="min-h-screen text-slate-100 flex items-center justify-center p-5 relative overflow-hidden"
        style={{
          background:
            'radial-gradient(circle at 50% 18%, rgba(16, 185, 129, 0.22) 0%, rgba(250, 204, 21, 0.08) 28%, #14191C 58%, #0C1013 100%)',
        }}
      >
        <div className="max-w-md w-full rounded-2xl border border-emerald-500/35 bg-[#0D1512]/95 p-6 sm:p-8 text-center space-y-5 shadow-2xl">
          <NexaPlayLogo
            brandName={activeClient?.brandName || settings.brandName || 'NexaPlayKeno'}
            variant={settings.logoVariant}
            accentColor={settings.accentColor || '#10B981'}
            goldColor={settings.goldColor || '#FACC15'}
            size="lg"
            layout="stacked"
          />
          <div className="space-y-1.5">
            <h1 className="text-xl font-display font-bold text-white">Admin / Owner Console</h1>
            <p className="text-xs text-slate-300 leading-relaxed">
              Currently signed in as player <strong className="text-white">{profile?.displayName}</strong>.
              Sign in with your Admin / Owner Google account to open the full system console.
            </p>
          </div>
          <div className="space-y-2.5 pt-1">
            {authError && (
              <p className="text-xs text-red-200 bg-red-500/10 border border-red-500/35 rounded-xl p-2.5">
                {authError}
              </p>
            )}
            <button
              type="button"
              onClick={() => void signInWithGoogle()}
              className="w-full h-12 rounded-xl bg-[#00A859] hover:brightness-110 text-white font-display font-extrabold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer shadow-lg"
            >
              <span>Sign In with Google (Admin)</span>
            </button>
            <button
              type="button"
              onClick={() => void signOutUser()}
              className="w-full h-11 rounded-xl border border-amber-400/45 bg-amber-500/15 hover:bg-amber-500/25 text-amber-100 font-semibold text-xs flex items-center justify-center gap-2 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>Sign Out & Switch Account</span>
            </button>
            <button
              type="button"
              onClick={() => {
                try {
                  const url = new URL(window.location.href);
                  url.searchParams.set('view', 'play');
                  url.searchParams.delete('admin');
                  url.hash = '';
                  window.location.replace(url.toString());
                } catch {
                  setActiveSection('ticket');
                }
              }}
              className="w-full h-10 rounded-xl border border-white/15 hover:bg-white/5 text-slate-300 hover:text-white text-xs font-semibold cursor-pointer"
            >
              Back to Player Game
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Enforce suspension & visitor approval gate
  if (role !== 'owner' && profile?.status === 'suspended') {
    return (
      <div className="min-h-screen nexaplay-system-bg text-slate-100 flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-2xl border border-red-500/35 bg-[#0D1512] p-8 text-center space-y-4 shadow-2xl">
          <ShieldAlert className="w-10 h-10 text-red-400 mx-auto" />
          <NexaPlayLogo
            brandName={activeClient?.brandName || settings.brandName || 'NexaPlayKeno'}
            variant={settings.logoVariant}
            accentColor={settings.accentColor}
            goldColor={settings.goldColor}
            size="md"
          />
          <h1 className="text-xl font-display font-bold text-white">Access Revoked</h1>
          <p className="text-xs text-slate-400">
            ID: <span className="font-mono text-white">{profile.userCode}</span>
          </p>
          <div className="flex items-center gap-2 pt-2">
            <button
              type="button"
              onClick={handleGateRefresh}
              className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 rounded-lg border border-white/15 hover:bg-white/5 text-xs font-semibold text-white cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshingGate ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={() => void signOutUser()}
              className="flex-1 py-2.5 rounded-lg border border-red-500/35 hover:bg-red-500/10 text-xs font-semibold text-red-200 cursor-pointer"
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (role !== 'owner' && profile?.status === 'pending') {
    return (
      <div className="min-h-screen nexaplay-system-bg text-slate-100 flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-2xl border border-[#D4AF37]/40 bg-[#0D1512] p-8 text-center space-y-4 shadow-2xl">
          <Clock className="w-10 h-10 text-[#D4AF37] mx-auto" />
          <NexaPlayLogo
            brandName={activeClient?.brandName || settings.brandName || 'NexaPlayKeno'}
            variant={settings.logoVariant}
            accentColor={settings.accentColor}
            goldColor={settings.goldColor}
            size="md"
          />
          <h1 className="text-xl font-display font-bold text-white">Pending</h1>
          <p className="text-xs text-slate-400">
            ID: <span className="font-mono font-bold text-[#D4AF37]">{profile.userCode}</span>
          </p>
          <div className="flex items-center gap-2 pt-2">
            <button
              type="button"
              onClick={handleGateRefresh}
              className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshingGate ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={() => void signOutUser()}
              className="flex-1 py-2.5 rounded-lg border border-white/15 hover:bg-white/5 text-xs font-semibold text-white cursor-pointer"
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (
    settings.maintenanceMode &&
    role !== 'owner' &&
    linkEntryType !== 'tv' &&
    linkEntryType !== 'broadcast'
  ) {
    return (
      <div className="min-h-screen nexaplay-system-bg text-slate-100 flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-2xl border border-[#D4AF37]/45 bg-[#0D1512] p-8 text-center space-y-4 shadow-2xl">
          <ShieldAlert className="w-10 h-10 text-[#D4AF37] mx-auto" />
          <NexaPlayLogo
            brandName={activeClient?.brandName || settings.brandName || 'NexaPlayKeno'}
            variant={settings.logoVariant}
            accentColor={settings.accentColor}
            goldColor={settings.goldColor}
            size="md"
          />
          <h1 className="text-xl font-display font-bold text-white">Scheduled Maintenance</h1>
          <p className="text-xs text-slate-300 leading-relaxed">
            The platform is temporarily paused for system maintenance. Please try again shortly.
          </p>
          <div className="flex items-center gap-2 pt-2">
            <button
              type="button"
              onClick={handleGateRefresh}
              className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshingGate ? 'animate-spin' : ''}`} />
              <span>{refreshingGate ? 'Checking...' : 'Refresh'}</span>
            </button>
            <button
              type="button"
              onClick={() => void signOutUser()}
              className="flex-1 py-2.5 rounded-lg border border-white/15 hover:bg-white/5 text-xs font-semibold text-white cursor-pointer"
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Lock gate applies only if the resolved branch is explicitly inactive or zero active branches exist.
  const tenantUnfunded =
    role !== 'owner' &&
    !dataLoading &&
    (
      (activeClient !== null && activeClient.status !== 'active') ||
      (clients.length > 0 && activeClient === null)
    );

  if (tenantUnfunded) {
    return (
      <div className="min-h-screen nexaplay-system-bg text-slate-100 flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-2xl border border-[#D4AF37]/45 bg-[#0D1512] p-7 sm:p-8 text-center space-y-5 shadow-2xl">
          <div className="w-12 h-12 rounded-2xl bg-[#D4AF37]/15 border border-[#D4AF37]/40 flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6 text-[#D4AF37]" />
          </div>
          <NexaPlayLogo
            brandName={activeClient?.brandName || settings.brandName || 'NexaPlayKeno'}
            variant={settings.logoVariant}
            accentColor={settings.accentColor || '#10B981'}
            goldColor={settings.goldColor || '#D4AF37'}
            size="md"
          />
          <div className="space-y-1.5">
            <h1 className="text-xl font-display font-bold text-white">
              {showWalletInGate && !activeClient ? 'Not Found' : 'Paused'}
            </h1>
            <p className="text-xs text-amber-200/90">
              {activeClient?.name || targetClientId || '—'}
            </p>
          </div>

          {showWalletInGate && (
            <div className="rounded-xl border border-white/10 bg-[#060A08] p-3.5 text-xs grid grid-cols-2 gap-3 text-left">
              <div>
                <p className="text-slate-500 text-[10px] uppercase">Branch</p>
                <p className="text-white font-semibold truncate">
                  {activeClient?.name || targetClientId || 'Unassigned'}
                </p>
              </div>
              <div>
                <p className="text-slate-500 text-[10px] uppercase">Card Wallet</p>
                <p className="font-mono font-bold text-red-400 tabular-nums">
                  {(activeClient?.cardBalance ?? 0).toLocaleString()} Cards
                </p>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            {canGoBack && (
              <button
                type="button"
                onClick={() => goBack()}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-lg border border-white/15 hover:bg-white/5 text-xs font-semibold text-white cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleGateRefresh}
              className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshingGate ? 'animate-spin' : ''}`} />
              <span>{refreshingGate ? 'Syncing...' : 'Refresh'}</span>
            </button>
            <button
              type="button"
              onClick={() => void signOutUser()}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-lg border border-white/15 hover:bg-white/5 text-xs font-semibold text-slate-300 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const globalWalletModal = accountModalOpen ? (
    <Suspense fallback={null}>
      <OutOfCardsAccountModal
        open={accountModalOpen}
        onClose={closeAccountModal}
        initialTab={accountModalTab}
        targetBranch={activeClient}
        stakeCards={2}
      />
    </Suspense>
  ) : null;

  // Dedicated full-screen Broadcast View (Screen Wake Lock API enabled)
  if (activeSection === 'broadcast') {
    return (
      <ErrorBoundary>
        {canAccessOperatorShell && newTicketModalOpen && (
          <Suspense fallback={null}>
            <FullScreenNewTicketModal />
          </Suspense>
        )}
        {globalWalletModal}
        <Suspense fallback={<SectionFallback label="Loading..." />}>
          <BroadcastView />
        </Suspense>
      </ErrorBoundary>
    );
  }

  // Separate full-screen TV Display mode isolated from dashboard/admin UI
  if (activeSection === 'tv') {
    return (
      <ErrorBoundary>
        {canAccessOperatorShell && newTicketModalOpen && (
          <Suspense fallback={null}>
            <FullScreenNewTicketModal />
          </Suspense>
        )}
        {globalWalletModal}
        <Suspense fallback={<SectionFallback label="Loading..." />}>
          <TVDisplay />
        </Suspense>
      </ErrorBoundary>
    );
  }

  const isPlayerOnly =
    !canAccessOperatorShell ||
    activeSection === 'ticket' ||
    (playerPreviewMode && activeSection !== 'store' && activeSection !== 'owner' && activeSection !== 'admin');

  if (linkEntryType === 'store' && role === 'user') {
    return (
      <div className="min-h-screen nexaplay-system-bg text-slate-100 flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-2xl border border-cyan-500/35 bg-[#0D1512] p-7 text-center space-y-4 shadow-2xl">
          <div className="w-12 h-12 rounded-2xl bg-cyan-500/15 border border-cyan-400/35 flex items-center justify-center mx-auto">
            <Store className="w-6 h-6 text-cyan-300" />
          </div>
          <NexaPlayLogo
            brandName={activeClient?.brandName || settings.brandName || 'NexaPlayKeno'}
            variant={settings.logoVariant}
            accentColor={settings.accentColor}
            goldColor={settings.goldColor}
            size="md"
          />
          <div className="space-y-1">
            <h1 className="text-xl font-display font-bold text-white">Pending</h1>
            <p className="text-xs text-slate-300">
              {profile?.displayName} · <span className="font-mono font-bold text-[#D4AF37]">{profile?.userCode}</span>
            </p>
          </div>
          <div className="flex items-center gap-2 pt-2">
            <button
              type="button"
              onClick={handleGateRefresh}
              className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshingGate ? 'animate-spin' : ''}`} />
              <span>{refreshingGate ? 'Syncing...' : 'Refresh'}</span>
            </button>
            <button
              type="button"
              onClick={() => void signOutUser()}
              className="flex-1 py-2.5 rounded-lg border border-white/15 hover:bg-white/5 text-xs font-semibold text-white cursor-pointer"
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (isPlayerOnly) {
    if (activeSection === 'print') {
      return (
        <div className="min-h-screen bg-[#14191C] text-slate-100 flex flex-col">
          {canAccessOperatorShell && newTicketModalOpen && (
            <Suspense fallback={null}>
              <FullScreenNewTicketModal />
            </Suspense>
          )}
          {globalWalletModal}
          <header className="no-print h-14 px-4 border-b border-white/10 bg-[#0E1316] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => goBack()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/15 hover:bg-white/5 text-xs font-semibold text-white cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back</span>
              </button>
              {role !== 'user' && linkEntryType !== 'play' && !playerPreviewMode && (
                <button
                  type="button"
                  onClick={() => setNewTicketModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>New</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => openAccountModal('deposit')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600/20 border border-emerald-500/40 text-xs font-bold text-emerald-200 cursor-pointer"
              >
                <ArrowDownToLine className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Deposit</span>
              </button>
              <button
                type="button"
                onClick={() => openAccountModal('withdraw')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#D4AF37]/15 border border-[#D4AF37]/40 text-xs font-bold text-[#FDE68A] cursor-pointer"
              >
                <ArrowUpFromLine className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Withdraw</span>
              </button>
            </div>
            <NexaPlayLogo
              brandName={activeClient?.brandName || settings.brandName || 'NexaPlayKeno'}
              variant={settings.logoVariant}
              accentColor={settings.accentColor || '#10B981'}
              goldColor={settings.goldColor || '#D4AF37'}
              size="sm"
            />
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleGateRefresh}
                aria-label="Refresh"
                title="Refresh"
                className="p-2 rounded-lg border border-white/15 hover:bg-white/5 text-slate-300 hover:text-white cursor-pointer"
              >
                <RefreshCw className={`w-4 h-4 ${refreshingGate ? 'animate-spin text-emerald-400' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => setActiveSection('ticket')}
                aria-label="Close print preview"
                className="p-2 rounded-lg border border-white/15 hover:bg-white/5 text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </header>
          <main className="flex-1 p-4 max-w-4xl w-full mx-auto">
            <ErrorBoundary>
              <Suspense fallback={<SectionFallback />}>
                <PrintableTicket />
              </Suspense>
            </ErrorBoundary>
          </main>
        </div>
      );
    }

    return (
      <ErrorBoundary>
        {canAccessOperatorShell && newTicketModalOpen && (
          <Suspense fallback={null}>
            <FullScreenNewTicketModal />
          </Suspense>
        )}
        {globalWalletModal}
        <Suspense
          fallback={
            <div className="min-h-screen bg-[#11171A] flex items-center justify-center text-xs text-slate-400">
              Loading NexaPlayKeno...
            </div>
          }
        >
          <PlayerBetView />
        </Suspense>
      </ErrorBoundary>
    );
  }

  // Strictly separate Branch/Buyer sidebar (zero Draws / Results / Users / Admin / System Owner / Settings) from Owner direct console
  const visibleNav = isOwnerDirectConsole ? OWNER_NAV_ITEMS : BRANCH_NAV_ITEMS;
  const branchBrandName = activeClient?.brandName || settings.brandName || 'NexaPlayKeno';

  const currentTitle =
    visibleNav.find((n) => n.id === activeSection)?.label ||
    (isOwnerDirectConsole ? 'Main Dashboard' : 'Store');

  const handleSelectNav = (id: NavSection) => {
    setActiveSection(id);
    setMobileMenuOpen(false);
  };

  return (
    <div className="min-h-screen nexaplay-system-bg text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden lg:flex lg:w-64 lg:flex-col border-r border-white/10 bg-[#0E1316]/95 shrink-0">
        {isBuyerPortal ? (
          <div className="px-5 py-4 border-b border-white/10 space-y-1">
            <NexaPlayLogo
              brandName={branchBrandName}
              variant={settings.logoVariant}
              accentColor={settings.accentColor || '#10B981'}
              goldColor={settings.goldColor || '#D4AF37'}
              size="sm"
            />
            <p className="text-sm font-display font-semibold text-white truncate pl-0.5">
              {profile?.displayName || activeClient?.name || 'Operator'}
            </p>
          </div>
        ) : (
          <div className="h-[72px] px-4 flex items-center border-b border-white/10 overflow-hidden">
            <NexaPlayLogo
              brandName={settings.brandName || 'NexaPlayKeno'}
              variant={settings.logoVariant}
              accentColor={settings.accentColor || '#10B981'}
              goldColor={settings.goldColor || '#FACC15'}
              size="sm"
            />
          </div>
        )}

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            const showBadge =
              (item.id === 'approve' || item.id === 'admin') && pendingApprovalsBadge > 0;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectNav(item.id)}
                className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-emerald-600/20 text-emerald-300 border border-emerald-500/35'
                    : 'text-slate-300 hover:bg-white/5 hover:text-white border border-transparent'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-emerald-400' : 'text-slate-400'}`} />
                  <span>{item.id === 'approve' ? 'Approve Payments' : item.id === 'admin' ? 'Admin Console' : item.label}</span>
                </span>
                {showBadge && (
                  <span className="px-1.5 py-0.5 rounded-full bg-amber-400 text-slate-950 font-mono text-[11px] font-extrabold tabular-nums">
                    {pendingApprovalsBadge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/10 space-y-2.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <div className="min-w-0 space-y-0.5">
              <p className="font-semibold text-white truncate">{profile?.displayName || 'Operator'}</p>
              <p className="text-slate-400 truncate">
                {isBuyerPortal ? activeClient?.name || 'Branch' : role} ·{' '}
                <span className="font-mono">{profile?.userCode || '—'}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void signOutUser()}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-white/15 hover:bg-white/5 text-xs text-slate-300 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Logout</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="no-print fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-72 max-w-[85vw] bg-[#0E1316] border-r border-white/10 flex flex-col z-10">
            <div className="h-16 px-5 flex items-center justify-between border-b border-white/10">
              <NexaPlayLogo
                brandName={isBuyerPortal ? branchBrandName : settings.brandName || 'NexaPlayKeno'}
                variant={settings.logoVariant}
                accentColor={settings.accentColor || '#10B981'}
                goldColor={settings.goldColor || '#D4AF37'}
                size="sm"
              />
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-2 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
              {visibleNav.map((item) => {
                const Icon = item.icon;
                const active = activeSection === item.id;
                const showBadge =
                  (item.id === 'approve' || item.id === 'admin') && pendingApprovalsBadge > 0;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectNav(item.id)}
                    className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg text-sm font-medium whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-emerald-600/20 text-emerald-300 border border-emerald-500/35'
                        : 'text-slate-300 hover:bg-white/5'
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{item.id === 'approve' ? 'Approve Payments' : item.id === 'admin' ? 'Admin Console' : item.label}</span>
                    </span>
                    {showBadge && (
                      <span className="px-1.5 py-0.5 rounded-full bg-amber-400 text-slate-950 font-mono text-[11px] font-extrabold tabular-nums">
                        {pendingApprovalsBadge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-white/10 space-y-2">
              <button
                type="button"
                onClick={() => void signOutUser()}
                className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-white/15 text-xs text-slate-300 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Logout</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      {newTicketModalOpen && (
        <Suspense fallback={null}>
          <FullScreenNewTicketModal />
        </Suspense>
      )}
      {globalWalletModal}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Clean 3-Zone Top Header */}
        <header className="no-print h-16 px-4 sm:px-8 border-b border-white/10 bg-[#0E1316]/95 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-white/15 text-slate-300 hover:text-white cursor-pointer"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            {canGoBack && (
              <button
                type="button"
                onClick={() => goBack()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-white/15 hover:bg-white/5 text-xs font-semibold text-white cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Back</span>
              </button>
            )}
            <div className="flex items-center gap-2 text-sm truncate">
              <span className="text-slate-400 hidden sm:inline">
                {(() => {
                  const raw = isBuyerPortal ? branchBrandName : settings.brandName || 'NexaPlayKeno';
                  return raw.toLowerCase().replace(/[^a-z0-9]/g, '') === 'nexaplay' ? 'NexaPlayKeno' : raw;
                })()}
              </span>
              <span className="text-slate-600 hidden sm:inline">/</span>
              <span className="font-semibold text-white truncate">{currentTitle}</span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Show Cards Wallet inside Store section */}
            {activeSection === 'store' && activeClient && (
              <div className="hidden md:inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10 text-xs">
                <Wallet className="w-3.5 h-3.5 text-emerald-400" />
                <span className="font-mono font-bold text-emerald-300 tabular-nums">
                  {(activeClient.cardBalance ?? 0).toLocaleString()}
                </span>
              </div>
            )}
            {(isOwnerDirectConsole || role === 'admin') && canAccessOperatorShell && (
              <button
                type="button"
                onClick={() => setActiveSection('approve')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-bold whitespace-nowrap cursor-pointer ${
                  activeSection === 'approve'
                    ? 'bg-[#00A859] text-white'
                    : pendingApprovalsBadge > 0
                      ? 'border border-amber-400/50 bg-amber-500/20 text-amber-200 hover:bg-amber-500/30'
                      : 'border border-emerald-500/40 bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-200'
                }`}
              >
                <UserCheck className="w-3.5 h-3.5" />
                <span>{pendingApprovalsBadge > 0 ? `Approve (${pendingApprovalsBadge})` : 'Approve'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => openAccountModal('deposit')}
              className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-emerald-500/40 bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-200 text-xs font-bold whitespace-nowrap cursor-pointer"
            >
              <ArrowDownToLine className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Deposit</span>
            </button>
            <button
              type="button"
              onClick={() => openAccountModal('withdraw')}
              className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-[#D4AF37]/45 bg-[#D4AF37]/15 hover:bg-[#D4AF37]/25 text-[#FDE68A] text-xs font-bold whitespace-nowrap cursor-pointer"
            >
              <ArrowUpFromLine className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Withdraw</span>
            </button>
            <button
              type="button"
              onClick={handleGateRefresh}
              title="Sync Live Data"
              aria-label="Sync Live Data"
              className="p-2 rounded-lg border border-white/15 hover:bg-white/5 text-slate-300 hover:text-white cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshingGate ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => setNewTicketModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Ticket</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSection('tv')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/15 bg-[#081626] hover:bg-white/10 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Tv className="w-3.5 h-3.5 text-[#D4AF37]" />
              <span className="hidden sm:inline">TV</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-8 max-w-7xl w-full mx-auto">
          <ErrorBoundary>
            <Suspense fallback={<SectionFallback />}>
              {activeSection === 'approve' && (isOwnerDirectConsole || role === 'admin') && canAccessOperatorShell && <ApproveDeskView />}
              {activeSection === 'store' && (isOwnerDirectConsole || role === 'admin') && canAccessOperatorShell && <StoreView />}
              {activeSection === 'dashboard' && isOwnerDirectConsole && <Dashboard />}
              {activeSection === 'print' && <PrintableTicket />}
              {activeSection === 'draws' && isOwnerDirectConsole && <DrawAndResultsView mode="draws" />}
              {activeSection === 'results' && isOwnerDirectConsole && <DrawAndResultsView mode="results" />}
              {activeSection === 'users' && isOwnerDirectConsole && <UserManagementView />}
              {activeSection === 'admin' && isOwnerDirectConsole && <AdminDashboardView />}
              {activeSection === 'owner' && isOwnerDirectConsole && <SystemOwnerView />}
              {activeSection === 'settings' && isOwnerDirectConsole && <SettingsView />}
            </Suspense>
          </ErrorBoundary>
        </main>
      </div>
    </div>
  );
}
