import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  RefreshCw,
  Search,
  ShieldAlert,
  UserCheck,
  UserX,
} from 'lucide-react';
import { useNexaPlay } from '../context/NexaPlayContext';
import { buildApproveLink, buildLiveApproveLink, copyTextReliable, isDevPreviewHost } from '../lib/publicLinks';
import { playSoundCue } from '../lib/sound';
import { adminUpdateUserAccount } from '../services/nexaplayService';
import { PaymentApprovalCard } from './PaymentApprovalCard';

export function ApproveDeskView() {
  const {
    profile,
    role,
    supportTickets,
    users,
    clients,
    activeClient,
    settings,
    setActiveSection,
    goBack,
    canGoBack,
    triggerRefresh,
    signOutUser,
  } = useNexaPlay();

  const [filter, setFilter] = useState<'open' | 'deposits' | 'withdraws' | 'refills' | 'history'>('open');
  const [searchQuery, setSearchQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const scopedTenantId = activeClient?.id || profile?.clientId || '';

  const scopedRequests = useMemo(() => {
    return supportTickets.filter(
      (st) => role === 'owner' || !scopedTenantId || st.clientId === scopedTenantId
    );
  }, [supportTickets, role, scopedTenantId]);

  const isUncreditedPayment = (st: (typeof supportTickets)[number]) =>
    (st.subject.startsWith('Player Deposit') || st.subject.startsWith('Card Wallet Refill')) &&
    !st.message.includes('Credited') &&
    !st.message.includes('Rejected');

  const openRequests = useMemo(
    () => scopedRequests.filter((st) => st.status !== 'resolved' || isUncreditedPayment(st)),
    [scopedRequests]
  );

  const resolvedRequests = useMemo(
    () => scopedRequests.filter((st) => st.status === 'resolved' && !isUncreditedPayment(st)),
    [scopedRequests]
  );

  const visibleRequests = useMemo(() => {
    let list = openRequests;
    if (filter === 'deposits') {
      list = openRequests.filter((st) => st.subject.startsWith('Player Deposit'));
    } else if (filter === 'withdraws') {
      list = openRequests.filter((st) => st.subject.startsWith('Player Withdraw'));
    } else if (filter === 'refills') {
      list = openRequests.filter((st) => st.subject.startsWith('Card Wallet Refill'));
    } else if (filter === 'history') {
      list = resolvedRequests.slice(0, 60);
    }
    const q = searchQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter((st) => {
      const player = users.find((u) => u.uid === st.submittedByUid);
      const haystack = [
        st.id,
        st.submittedByName,
        st.clientName,
        st.subject,
        st.message,
        player?.userCode || '',
        player?.username || '',
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [filter, openRequests, resolvedRequests, searchQuery, users]);

  const pendingUsers = useMemo(
    () =>
      users.filter(
        (u) =>
          u.role !== 'owner' &&
          u.status === 'pending' &&
          (role === 'owner' || !scopedTenantId || u.clientId === scopedTenantId)
      ),
    [users, role, scopedTenantId]
  );

  const prevOpenCountRef = useRef<number>(openRequests.length);
  useEffect(() => {
    if (openRequests.length > prevOpenCountRef.current && settings.soundEnabled) {
      playSoundCue('ball', {
        dedupeKey: `approve-desk-${openRequests[0]?.id || openRequests.length}`,
      });
    }
    prevOpenCountRef.current = openRequests.length;
  }, [openRequests, settings.soundEnabled]);

  const approveDeskUrl = isDevPreviewHost() ? buildLiveApproveLink() : buildApproveLink();

  const handleCopyApproveUrl = async () => {
    const ok = await copyTextReliable(approveDeskUrl);
    if (ok) {
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    }
  };

  const handleSync = () => {
    setSyncing(true);
    triggerRefresh();
    window.setTimeout(() => setSyncing(false), 650);
  };

  if (role !== 'admin' && role !== 'owner') {
    return (
      <div className="min-h-[60vh] flex items-center justify-center p-4">
        <div className="max-w-md w-full rounded-2xl border border-amber-400/35 bg-[#0D1512] p-7 text-center space-y-4 shadow-2xl">
          <ShieldAlert className="w-10 h-10 text-amber-400 mx-auto" />
          <div className="space-y-1.5">
            <h1 className="text-xl font-display font-bold text-white">
              Admin Approve Access Required
            </h1>
            <p className="text-xs text-slate-300">
              Sign in as Owner or Store Admin ({profile?.userCode || '—'}).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => setActiveSection('ticket')}
              className="flex-1 py-2.5 px-3 rounded-lg bg-[#00A859] hover:brightness-110 text-xs font-bold text-white cursor-pointer"
            >
              Open Game 1–80
            </button>
            <button
              type="button"
              onClick={() => void signOutUser()}
              className="flex-1 py-2.5 px-3 rounded-lg border border-white/15 hover:bg-white/5 text-xs font-semibold text-slate-200 cursor-pointer"
            >
              Switch Google Account
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-white/10">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-400/40 flex items-center justify-center shrink-0">
              <UserCheck className="w-5 h-5 text-emerald-400" />
            </div>
            <div>
              <h1 className="text-2xl font-display font-bold text-white">
                Payment Approve &amp; Reject Desk
              </h1>
              <p className="text-xs text-slate-300">
                {openRequests.length} pending payment{openRequests.length === 1 ? '' : 's'} ·{' '}
                {pendingUsers.length} pending account{pendingUsers.length === 1 ? '' : 's'}
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
            onClick={() => void handleCopyApproveUrl()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#D4AF37]/45 bg-[#D4AF37]/15 hover:bg-[#D4AF37]/25 text-xs font-bold text-[#FDE68A] cursor-pointer"
          >
            {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedLink ? 'Copied Approve Link' : 'Copy Approve Link'}</span>
          </button>
          <button
            type="button"
            onClick={handleSync}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/15 hover:bg-white/5 text-xs font-semibold text-slate-200 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          {role === 'owner' && (
            <button
              type="button"
              onClick={() => setActiveSection('admin')}
              className="px-3 py-2 rounded-lg bg-emerald-600/20 border border-emerald-500/40 hover:bg-emerald-600/30 text-xs font-bold text-emerald-200 cursor-pointer"
            >
              Full Admin Console
            </button>
          )}
        </div>
      </div>

      {/* Shareable Direct Approve Link Banner */}
      <div className="rounded-xl border border-emerald-500/30 bg-[#0A1713] px-4 py-3 flex items-center justify-between gap-2 text-xs">
        <div className="min-w-0">
          <span className="font-semibold text-emerald-300">Approve Link: </span>
          <span className="font-mono text-slate-200 break-all">{approveDeskUrl}</span>
        </div>
      </div>

      {feedback && (
        <div className="p-3 rounded-lg border border-emerald-500/40 bg-emerald-500/15 text-xs font-semibold text-emerald-200">
          {feedback}
        </div>
      )}
      {errorMsg && (
        <div className="p-3 rounded-lg border border-red-500/40 bg-red-500/15 text-xs font-semibold text-red-200">
          {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Main Payment Queue */}
        <section className="lg:col-span-8 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xl font-display font-extrabold text-white">
              Deposits &amp; Withdrawals ({openRequests.length})
            </h2>

            <div className="flex flex-wrap items-center gap-1 text-xs">
              {(
                [
                  { id: 'open', label: `Open (${openRequests.length})` },
                  {
                    id: 'deposits',
                    label: `Deposits (${openRequests.filter((s) => s.subject.startsWith('Player Deposit')).length})`,
                  },
                  {
                    id: 'withdraws',
                    label: `Withdraws (${openRequests.filter((s) => s.subject.startsWith('Player Withdraw')).length})`,
                  },
                  {
                    id: 'refills',
                    label: `Refills (${openRequests.filter((s) => s.subject.startsWith('Card Wallet Refill')).length})`,
                  },
                  { id: 'history', label: `History (${resolvedRequests.length})` },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setFilter(item.id)}
                  className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer transition-colors ${
                    filter === item.id
                      ? 'bg-emerald-600 text-white'
                      : 'bg-white/5 text-slate-300 hover:bg-white/10'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search name, phone, user code, Tx/Ref, ID, or ETB amount..."
              className="w-full rounded-xl bg-[#081222] border border-white/15 pl-9 pr-3 py-2.5 text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-emerald-400"
            />
          </div>

          {visibleRequests.length === 0 ? (
            <div className="py-10 text-center space-y-2 rounded-2xl border border-dashed border-white/10 bg-[#081222]">
              <CheckCircle2 className="w-8 h-8 text-emerald-400/70 mx-auto" />
              <p className="text-sm font-semibold text-white">
                {searchQuery.trim()
                  ? 'No matching payment proofs'
                  : filter === 'history'
                    ? 'No processed payments'
                    : 'No pending payments'}
              </p>
              {filter === 'open' && !searchQuery.trim() && resolvedRequests.length > 0 && (
                <button
                  type="button"
                  onClick={() => setFilter('history')}
                  className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-xs font-semibold text-emerald-300 cursor-pointer"
                >
                  View {resolvedRequests.length} Processed
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {visibleRequests.map((st) => (
                <PaymentApprovalCard
                  key={st.id}
                  ticket={st}
                  allTickets={scopedRequests}
                  users={users}
                  clients={clients}
                  actor={profile}
                  role={role}
                  onSuccess={(msg) => {
                    setErrorMsg(null);
                    setFeedback(msg);
                  }}
                  onError={(msg) => {
                    setFeedback(null);
                    setErrorMsg(msg);
                  }}
                />
              ))}
            </div>
          )}
        </section>

        {/* Pending Accounts Column */}
        <section className="lg:col-span-4 rounded-xl border border-white/10 bg-[#0D1512] p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-[#D4AF37]" />
            <h2 className="text-base font-display font-semibold text-white">
              Pending Accounts ({pendingUsers.length})
            </h2>
          </div>

          {pendingUsers.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-400">
              No pending user accounts waiting for approval.
            </p>
          ) : (
            <div className="divide-y divide-white/10">
              {pendingUsers.map((u) => {
                const branchName = clients.find((c) => c.id === u.clientId)?.name || u.clientId;
                const isBusy = busyId === `user-${u.uid}`;
                return (
                  <div key={u.uid} className="py-3 space-y-2 text-xs">
                    <div>
                      <p className="font-bold text-white truncate">{u.displayName}</p>
                      <p className="font-mono text-[11px] text-slate-400 truncate">
                        {u.userCode} · {branchName}
                      </p>
                    </div>
                    {profile && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {u.entryLinkType === 'store' && u.role === 'user' && role === 'owner' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={async () => {
                              setBusyId(`user-${u.uid}`);
                              setErrorMsg(null);
                              try {
                                await adminUpdateUserAccount(profile, u.uid, {
                                  role: 'admin',
                                  status: 'active',
                                  clientId: u.entryLinkClientId || u.clientId,
                                });
                                setFeedback(`Approved ${u.displayName} as Store Admin.`);
                              } catch (err) {
                                setErrorMsg(
                                  err instanceof Error ? err.message : 'Unable to approve Store Admin.'
                                );
                              } finally {
                                setBusyId(null);
                              }
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-cyan-500/20 border border-cyan-400/40 text-cyan-200 hover:bg-cyan-500/30 font-semibold cursor-pointer"
                          >
                            <UserCheck className="w-3.5 h-3.5" />
                            <span>Approve Store</span>
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={async () => {
                            setBusyId(`user-${u.uid}`);
                            setErrorMsg(null);
                            try {
                              await adminUpdateUserAccount(profile, u.uid, { status: 'active' });
                              setFeedback(`Approved account ${u.displayName} (${u.userCode}).`);
                            } catch (err) {
                              setErrorMsg(
                                err instanceof Error ? err.message : 'Unable to approve account.'
                              );
                            } finally {
                              setBusyId(null);
                            }
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
                        >
                          <UserCheck className="w-3.5 h-3.5" />
                          <span>Approve</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={async () => {
                            setBusyId(`user-${u.uid}`);
                            setErrorMsg(null);
                            try {
                              await adminUpdateUserAccount(profile, u.uid, { status: 'suspended' });
                              setFeedback(`Rejected account ${u.displayName}.`);
                            } catch (err) {
                              setErrorMsg(
                                err instanceof Error ? err.message : 'Unable to reject account.'
                              );
                            } finally {
                              setBusyId(null);
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-rose-600 hover:bg-rose-500 text-white font-semibold cursor-pointer"
                        >
                          <UserX className="w-3.5 h-3.5" />
                          <span>Reject</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
