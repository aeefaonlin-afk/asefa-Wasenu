import { useEffect, useMemo, useState } from 'react';
import { Search, ShieldCheck, UserCheck, Ban, Eye, Save, ArrowLeft, X, Wallet } from 'lucide-react';
import { useNexaPlay } from '../context/NexaPlayContext';
import { formatTimestamp } from '../lib/sound';
import {
  adminAdjustUserBalance,
  adminUpdateUserAccount,
  fetchUserPrivateInfo,
  updateOwnUserProfile,
} from '../services/nexaplayService';
import { AccountStatus, UserPrivateInfo, UserProfile, UserRole } from '../types/nexaplay';

export function UserManagementView() {
  const { profile, role, users, clients, activeClient, activityLogs, notifications, goBack, canGoBack, homeSection, setActiveSection } = useNexaPlay();
  const isAdminOrOwner = role === 'admin' || role === 'owner';
  const scopedBranchId = activeClient?.id || profile?.clientId || '';

  const [displayName, setDisplayName] = useState(profile?.displayName || '');
  const [username, setUsername] = useState(profile?.username || '');
  const [phone, setPhone] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileNotice, setProfileNotice] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | AccountStatus>('all');
  const [inspectedUser, setInspectedUser] = useState<UserProfile | null>(null);
  const [inspectedPii, setInspectedPii] = useState<UserPrivateInfo | null>(null);
  const [loadingPii, setLoadingPii] = useState(false);
  const [creditTargetUid, setCreditTargetUid] = useState<string | null>(null);
  const [creditDelta, setCreditDelta] = useState<string>('100');
  const [creditBusy, setCreditBusy] = useState(false);
  const [creditMsg, setCreditMsg] = useState<string | null>(null);

  useEffect(() => {
    if (profile) {
      setDisplayName(profile.displayName);
      setUsername(profile.username);
      void fetchUserPrivateInfo(profile.uid)
        .then((priv) => {
          if (priv?.phone) setPhone(priv.phone);
        })
        .catch(() => undefined);
    }
  }, [profile]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (role === 'admin' && scopedBranchId && u.clientId !== scopedBranchId) return false;
      if (statusFilter !== 'all' && u.status !== statusFilter) return false;
      if (!q) return true;
      return (
        u.displayName.toLowerCase().includes(q) ||
        u.username.toLowerCase().includes(q) ||
        u.userCode.toLowerCase().includes(q)
      );
    });
  }, [users, search, statusFilter, role, scopedBranchId]);

  const myActivity = useMemo(
    () => activityLogs.filter((l) => l.actorUid === profile?.uid).slice(0, 10),
    [activityLogs, profile?.uid]
  );

  const handleSaveOwnProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setSavingProfile(true);
    setProfileNotice(null);
    try {
      await updateOwnUserProfile(profile.uid, displayName, username, phone);
      setProfileNotice('Profile and private contact record updated.');
    } catch (err) {
      setProfileNotice(err instanceof Error ? err.message : 'Unable to save profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleInspectUser = async (u: UserProfile) => {
    setInspectedUser(u);
    setInspectedPii(null);
    setLoadingPii(true);
    try {
      const priv = await fetchUserPrivateInfo(u.uid);
      setInspectedPii(priv);
    } catch (err) {
      setCreditMsg(err instanceof Error ? err.message : 'Unable to load private account info.');
    } finally {
      setLoadingPii(false);
    }
  };

  const handleApplyBalanceCredit = async (target: UserProfile) => {
    if (!profile) return;
    const parsed = Math.round(Number(creditDelta));
    if (!Number.isFinite(parsed) || parsed === 0) {
      setCreditMsg('Enter a valid positive or negative number of Cards.');
      return;
    }
    setCreditBusy(true);
    setCreditMsg(null);
    try {
      const nextBal = await adminAdjustUserBalance(profile, target.uid, parsed, 'Directory balance update');
      setCreditMsg(`Saved ${target.displayName} balance: ${nextBal.toLocaleString()} Cards.`);
      setCreditTargetUid(null);
    } catch (err) {
      setCreditMsg(err instanceof Error ? err.message : 'Unable to adjust balance.');
    } finally {
      setCreditBusy(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-white/10">
        <div>
          <h1 className="text-2xl font-display font-bold text-white">Users &amp; Profile</h1>
        </div>
        <div className="flex items-center gap-2">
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
            onClick={() => setActiveSection(homeSection)}
            aria-label="Close User Management"
            className="p-2 rounded-lg border border-white/15 hover:bg-white/5 text-slate-300 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Personal Profile & Activity */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={(e) => void handleSaveOwnProfile(e)}
          className="lg:col-span-6 rounded-xl border border-white/10 bg-[#0D1512] p-6 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-base font-display font-semibold text-white">Your Account Profile</h2>
            <span className="font-mono text-xs text-emerald-400">{profile?.userCode || '—'}</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <label className="space-y-1.5">
              <span className="text-slate-400 block">Display Name</span>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                required
                className="w-full rounded-lg bg-[#060A08] border border-white/15 px-3 py-2 text-white"
              />
            </label>
            <label className="space-y-1.5">
              <span className="text-slate-400 block">Username</span>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
                className="w-full rounded-lg bg-[#060A08] border border-white/15 px-3 py-2 text-white font-mono"
              />
            </label>
            <label className="space-y-1.5">
              <span className="text-slate-400 block">Phone (Optional)</span>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+44 ..."
                className="w-full rounded-lg bg-[#060A08] border border-white/15 px-3 py-2 text-white font-mono"
              />
            </label>
            <div className="space-y-1.5">
              <span className="text-slate-400 block">Account Status &amp; Saved Balance</span>
              <p className="px-3 py-2 rounded-lg bg-[#060A08] border border-white/10 text-slate-200 capitalize flex items-center justify-between gap-2">
                <span>{profile?.status || 'active'} · {role}</span>
                <span className="font-mono text-emerald-300 font-bold">
                  {(profile?.rewardBalance ?? 0).toLocaleString()} Cards
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center justify-between pt-2 text-xs text-slate-400">
            <span>Registered: {formatTimestamp(profile?.registeredAt)}</span>
            <button
              type="submit"
              disabled={savingProfile}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-medium cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{savingProfile ? 'Saving...' : 'Save Profile'}</span>
            </button>
          </div>

          {profileNotice && (
            <p className="text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/20 rounded-lg p-2.5">
              {profileNotice}
            </p>
          )}
        </form>

        {/* Personal Activity & Notifications */}
        <div className="lg:col-span-6 rounded-xl border border-white/10 bg-[#0D1512] p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-display font-semibold text-white">Your Activity History</h2>
            <span className="text-xs text-slate-400 tabular-nums">
              {notifications.length} notification(s)
            </span>
          </div>
          {myActivity.length === 0 ? (
            <p className="text-xs text-slate-400 py-6 text-center">
              No personal activity recorded yet.
            </p>
          ) : (
            <div className="divide-y divide-white/5 max-h-[240px] overflow-y-auto">
              {myActivity.map((log) => (
                <div key={log.id} className="py-2.5 flex items-start justify-between gap-3 text-xs">
                  <div className="space-y-0.5 min-w-0">
                    <p className="font-medium text-white">{log.action}</p>
                    <p className="text-slate-400 truncate">{log.details}</p>
                  </div>
                  <span className="text-[11px] text-slate-500 whitespace-nowrap tabular-nums">
                    {formatTimestamp(log.createdAt)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Admin / Owner Directory */}
      {isAdminOrOwner ? (
        <section className="rounded-xl border border-white/10 bg-[#0D1512] overflow-hidden">
          <div className="px-5 py-4 border-b border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <h2 className="text-base font-display font-semibold text-white">
                Directory & Permissions ({filteredUsers.length})
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search username or ID..."
                  className="pl-9 pr-3 py-1.5 rounded-lg bg-[#060A08] border border-white/15 text-xs text-white placeholder:text-slate-500"
                />
              </div>
              <div className="flex items-center gap-1 p-1 bg-[#060A08] rounded-lg border border-white/10">
                {(['all', 'active', 'suspended', 'pending'] as const).map((st) => (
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
                    {st}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/10 text-slate-400">
                <tr>
                  <th className="py-3 px-4 font-medium">User ID</th>
                  <th className="py-3 px-4 font-medium">Username</th>
                  <th className="py-3 px-4 font-medium">Role</th>
                  <th className="py-3 px-4 font-medium">Branch</th>
                  <th className="py-3 px-4 font-medium text-right">Rewards (Cards)</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium">Registered</th>
                  <th className="py-3 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {filteredUsers.map((u) => {
                  const tenantName = clients.find((c) => c.id === u.clientId)?.name || u.clientId;
                  return (
                  <tr key={u.uid} className="hover:bg-white/[0.02]">
                    <td className="py-3 px-4 font-mono text-emerald-300 tabular-nums">
                      {u.userCode}
                    </td>
                    <td className="py-3 px-4 text-white font-medium">
                      {u.displayName}{' '}
                      <span className="text-slate-400 font-mono font-normal">@{u.username}</span>
                    </td>
                    <td className="py-3 px-4 capitalize text-slate-200">{u.role}</td>
                    <td className="py-3 px-4 text-slate-300">
                      {role === 'owner' && profile && u.role !== 'owner' && clients.length > 0 ? (
                        <select
                          aria-label={`Branch for ${u.username}`}
                          value={u.clientId}
                          onChange={(e) =>
                            void adminUpdateUserAccount(profile, u.uid, {
                              clientId: e.target.value,
                            })
                              .then(() => setCreditMsg(`Updated ${u.displayName} branch.`))
                              .catch((err) =>
                                setCreditMsg(err instanceof Error ? err.message : 'Unable to update branch.')
                              )
                          }
                          className="rounded bg-[#060A08] border border-white/15 px-2 py-1 text-xs text-white max-w-[160px]"
                        >
                          {clients.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name} ({(c.cardBalance ?? 0).toLocaleString()} Cards)
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="text-xs text-slate-400 truncate max-w-[160px] inline-block">
                          {tenantName}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-[#D4AF37] tabular-nums">
                      {(u.rewardBalance ?? 0).toLocaleString()}
                    </td>
                    <td className="py-3 px-4 capitalize text-slate-300">{u.status}</td>
                    <td className="py-3 px-4 text-slate-400 tabular-nums">
                      {formatTimestamp(u.registeredAt)}
                    </td>
                    <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                      {profile && (u.role !== 'owner' || role === 'owner') && (
                        creditTargetUid === u.uid ? (
                          <span className="inline-flex items-center gap-1 mr-1">
                            <input
                              type="number"
                              value={creditDelta}
                              onChange={(e) => setCreditDelta(e.target.value)}
                              className="w-20 rounded bg-[#060A08] border border-emerald-500/40 px-2 py-1 text-xs font-mono text-white"
                              aria-label={`Balance delta for ${u.username}`}
                            />
                            <button
                              type="button"
                              disabled={creditBusy}
                              onClick={() => void handleApplyBalanceCredit(u)}
                              className="px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-bold cursor-pointer"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setCreditTargetUid(null)}
                              className="px-1.5 py-1 rounded border border-white/15 text-slate-300 cursor-pointer"
                            >
                              ×
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setCreditTargetUid(u.uid);
                              setCreditDelta('100');
                              setCreditMsg(null);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-200 cursor-pointer"
                          >
                            <Wallet className="w-3 h-3" />
                            <span>+ Balance</span>
                          </button>
                        )
                      )}
                      <button
                        type="button"
                        onClick={() => void handleInspectUser(u)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-white/15 hover:bg-white/5 text-slate-200 cursor-pointer"
                      >
                        <Eye className="w-3 h-3" />
                        <span>Inspect</span>
                      </button>
                      {profile && u.uid !== profile.uid && u.role !== 'owner' && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              void adminUpdateUserAccount(profile, u.uid, {
                                status: u.status === 'active' ? 'suspended' : 'active',
                              })
                                .then(() =>
                                  setCreditMsg(
                                    `${u.displayName} is now ${u.status === 'active' ? 'suspended' : 'active'}.`
                                  )
                                )
                                .catch((err) =>
                                  setCreditMsg(err instanceof Error ? err.message : 'Unable to update status.')
                                )
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-white/15 hover:bg-white/5 text-slate-200 cursor-pointer"
                          >
                            {u.status === 'active' ? (
                              <>
                                <Ban className="w-3 h-3 text-amber-400" />
                                <span>Suspend</span>
                              </>
                            ) : (
                              <>
                                <UserCheck className="w-3 h-3 text-emerald-400" />
                                <span>Activate</span>
                              </>
                            )}
                          </button>
                          {role === 'owner' && (
                            <select
                              value={u.role}
                              onChange={(e) =>
                                void adminUpdateUserAccount(profile, u.uid, {
                                  role: e.target.value as UserRole,
                                })
                                  .then(() => setCreditMsg(`Updated ${u.displayName} role.`))
                                  .catch((err) =>
                                    setCreditMsg(err instanceof Error ? err.message : 'Unable to update role.')
                                  )
                              }
                              className="rounded bg-[#060A08] border border-white/15 px-2 py-1 text-xs text-white"
                            >
                              <option value="user">user</option>
                              <option value="admin">admin</option>
                            </select>
                          )}
                        </>
                      )}
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {creditMsg && (
            <div className="px-5 py-3 border-t border-emerald-500/25 bg-emerald-500/10 text-xs text-emerald-200">
              {creditMsg}
            </div>
          )}

          {inspectedUser && (
            <div className="p-5 border-t border-white/10 bg-[#080E0B] flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs">
              <div className="space-y-1">
                <p className="text-white font-semibold">
                  Account: {inspectedUser.displayName} ({inspectedUser.userCode})
                </p>
                <p className="text-slate-400 font-mono">
                  {loadingPii
                    ? 'Loading...'
                    : `Email: ${inspectedPii?.email || 'Not stored'} · Phone: ${inspectedPii?.phone || '—'} · Balance: ${(inspectedUser.rewardBalance ?? 0).toLocaleString()} Cards`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectedUser(null)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-white/15 text-slate-300 hover:bg-white/5 cursor-pointer self-start"
              >
                <X className="w-3.5 h-3.5" />
                <span>Close Record</span>
              </button>
            </div>
          )}
        </section>
      ) : (
        <div className="rounded-xl border border-white/10 bg-[#0D1512] p-6 text-xs text-slate-400">
          Admin access required.
        </div>
      )}
    </div>
  );
}
