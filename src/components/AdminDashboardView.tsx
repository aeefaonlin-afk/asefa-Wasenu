import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Play,
  Plus,
  CheckCircle2,
  ShieldAlert,
  Bell,
  XCircle,
  Zap,
  Download,
  Ticket,
  Ban,
  Hash,
  Printer,
  Lock,
  Unlock,
  Eye,
  EyeOff,
  KeyRound,
  Link2,
  Copy,
  Check,
  ExternalLink,
  ArrowLeft,
  X,
  UserCheck,
  UserX,
  Clock,
  FileDown,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useNexaPlay } from '../context/NexaPlayContext';
import { hashAdminPin, verifyAdminPin } from '../lib/adminLock';
import { downloadHall1to80Pdf } from '../lib/hallSlipPdf';
import {
  buildAdminConsoleLink,
  buildAllBranchLinksText,
  buildApproveLink,
  buildBroadcastLink,
  buildPlayerLink,
  buildStoreLink,
  buildTvLink,
  copyTextReliable,
  downloadTextFile,
  validateShareUrl,
} from '../lib/publicLinks';
import { formatTimestamp, playSoundCue } from '../lib/sound';
import {
  addManualBallToDraw,
  adminUpdateUserAccount,
  completeAndVerifyDraw,
  createNewDraw,
  createNotification,
  drawBatchNumbersForLiveDraw,
  drawNextBallForLiveDraw,
  logActivity,
  updateDrawStatus,
  updatePlatformSettings,
  voidDigitalTicket,
} from '../services/nexaplayService';
import { AuditLogPanel } from './AuditLogPanel';
import { DrawFrequencyWidget } from './DrawFrequencyWidget';
import { DrawSchedulingPanel } from './DrawSchedulingPanel';
import { PaymentApprovalCard } from './PaymentApprovalCard';
import { WinningNumbersAnalytics } from './WinningNumbersAnalytics';
import { SubTenantCommissionDashboard } from './SubTenantCommissionDashboard';
import { HouseProfitControlPanel } from './HouseProfitControlPanel';

function downloadCsv(filename: string, headers: string[], rows: (string | number)[][]) {
  const escape = (val: string | number) => `"${String(val).replace(/"/g, '""')}"`;
  const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function AdminDashboardView() {
  const {
    profile,
    role,
    draws,
    drawSchedules,
    results,
    tickets,
    users,
    clients,
    supportTickets,
    activityLogs,
    settings,
    setActiveSection,
    goBack,
    canGoBack,
    homeSection,
    adminUnlocked,
    setAdminUnlocked,
    setPlayerPreviewMode,
    activeClient,
  } = useNexaPlay();

  const [adminTab, setAdminTab] = useState<'operations' | 'approvals' | 'ledger' | 'links' | 'commission' | 'scheduling' | 'trends' | 'tickets' | 'audit'>('approvals');
  const [approvalFilter, setApprovalFilter] = useState<'open' | 'deposits' | 'withdraws' | 'history'>('open');
  const [drawTitle, setDrawTitle] = useState('Evening Emerald Feature');
  const [drawCode, setDrawCode] = useState(() => `NXP-${new Date().toISOString().slice(2, 10).replace(/-/g, '')}-${Math.floor(100 + Math.random() * 899)}`);
  const [countdownSeconds] = useState(60);
  const [clientId, setClientId] = useState(
    activeClient?.id || profile?.clientId || clients[0]?.id || 'client-nexaplay-hq'
  );
  const [shareBranchId, setShareBranchId] = useState(
    clients[0]?.id || activeClient?.id || profile?.clientId || 'client-nexaplay-hq'
  );
  const [pdfPages, setPdfPages] = useState<number>(1);
  const [generatingPdf, setGeneratingPdf] = useState<boolean>(false);
  const [initialStatus, setInitialStatus] = useState<'scheduled' | 'live'>('live');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [manualDrawId, setManualDrawId] = useState<string>('');
  const [manualBallInput, setManualBallInput] = useState<string>('');
  const [ticketQuery, setTicketQuery] = useState('');
  const [approvalSearch, setApprovalSearch] = useState('');

  const [notifTitle, setNotifTitle] = useState('');
  const [notifMsg, setNotifMsg] = useState('');

  const [pinInput, setPinInput] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [pinFieldEditable, setPinFieldEditable] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);
  const [verifyingPin, setVerifyingPin] = useState(false);
  const [failedAttempts, setFailedAttempts] = useState<number>(() => {
    try {
      const raw = sessionStorage.getItem('nexaplay_pin_lockout');
      if (!raw) return 0;
      const parsed = JSON.parse(raw) as { attempts?: number; untilMs?: number };
      return typeof parsed.attempts === 'number' ? parsed.attempts : 0;
    } catch {
      return 0;
    }
  });
  const [lockoutUntil, setLockoutUntil] = useState<number>(() => {
    try {
      const raw = sessionStorage.getItem('nexaplay_pin_lockout');
      if (!raw) return 0;
      const parsed = JSON.parse(raw) as { untilMs?: number };
      return typeof parsed.untilMs === 'number' && parsed.untilMs > Date.now() ? parsed.untilMs : 0;
    } catch {
      return 0;
    }
  });

  const [showPinUpdater, setShowPinUpdater] = useState(false);
  const [newPinInput, setNewPinInput] = useState('');
  const [confirmPinInput, setConfirmPinInput] = useState('');
  const [newPinEditable, setNewPinEditable] = useState(false);
  const [confirmPinEditable, setConfirmPinEditable] = useState(false);
  const [copiedLinkKey, setCopiedLinkKey] = useState<'all' | 'approve' | 'play' | 'tv' | 'store' | 'broadcast' | 'admin' | null>(null);

  const activeDraws = useMemo(
    () => draws.filter((d) => d.status === 'live' || d.status === 'scheduled'),
    [draws]
  );

  const targetManualDraw = useMemo(() => {
    if (manualDrawId) {
      const found = activeDraws.find((d) => d.id === manualDrawId);
      if (found) return found;
    }
    return activeDraws[0] || null;
  }, [activeDraws, manualDrawId]);

  const filteredTickets = useMemo(() => {
    const q = ticketQuery.trim().toLowerCase();
    if (!q) return tickets.slice(0, 25);
    return tickets
      .filter(
        (t) =>
          t.ticketCode.toLowerCase().includes(q) ||
          t.drawCode.toLowerCase().includes(q) ||
          t.username.toLowerCase().includes(q)
      )
      .slice(0, 25);
  }, [tickets, ticketQuery]);

  const scopedTenantId = activeClient?.id || profile?.clientId || '';

  const scopedUsers = useMemo(() => {
    return users.filter(
      (u) =>
        u.role !== 'owner' &&
        (role === 'owner' || !scopedTenantId || u.clientId === scopedTenantId)
    );
  }, [users, role, scopedTenantId]);

  const pendingUsers = useMemo(
    () =>
      scopedUsers.filter(
        (u) => u.status === 'pending' || (u.entryLinkType === 'store' && u.role === 'user')
      ),
    [scopedUsers]
  );

  const resolvedShareBranchId = useMemo(() => {
    if (clients.some((c) => c.id === shareBranchId)) return shareBranchId;
    return activeClient?.id || clients[0]?.id || profile?.clientId || 'client-nexaplay-hq';
  }, [clients, shareBranchId, activeClient?.id, profile?.clientId]);

  const selectedShareBranch = useMemo(
    () => clients.find((c) => c.id === resolvedShareBranchId) || activeClient || null,
    [clients, resolvedShareBranchId, activeClient]
  );

  const scopedSupportTickets = useMemo(() => {
    return supportTickets.filter(
      (st) => role === 'owner' || !scopedTenantId || st.clientId === scopedTenantId
    );
  }, [supportTickets, role, scopedTenantId]);

  const isUncreditedPayment = (st: (typeof supportTickets)[number]) =>
    (st.subject.startsWith('Player Deposit') || st.subject.startsWith('Card Wallet Refill')) &&
    !st.message.includes('Credited') &&
    !st.message.includes('Rejected');

  const openApprovalRequests = useMemo(
    () => scopedSupportTickets.filter((st) => st.status !== 'resolved' || isUncreditedPayment(st)),
    [scopedSupportTickets]
  );

  const filteredApprovalRequests = useMemo(() => {
    if (approvalFilter === 'deposits') {
      return openApprovalRequests.filter((st) => st.subject.startsWith('Player Deposit'));
    }
    if (approvalFilter === 'withdraws') {
      return openApprovalRequests.filter((st) => st.subject.startsWith('Player Withdraw'));
    }
    if (approvalFilter === 'history') {
      return scopedSupportTickets
        .filter((st) => st.status === 'resolved' && !isUncreditedPayment(st))
        .slice(0, 30);
    }
    return openApprovalRequests;
  }, [openApprovalRequests, scopedSupportTickets, approvalFilter]);

  const totalPendingApprovals = pendingUsers.length + openApprovalRequests.length;

  const prevOpenPaymentsRef = useRef<number>(openApprovalRequests.length);
  useEffect(() => {
    if (openApprovalRequests.length > prevOpenPaymentsRef.current && settings.soundEnabled) {
      playSoundCue('ball', {
        dedupeKey: `payment-alert-${openApprovalRequests[0]?.id || openApprovalRequests.length}`,
      });
    }
    prevOpenPaymentsRef.current = openApprovalRequests.length;
  }, [openApprovalRequests, settings.soundEnabled]);

  const adminRatePerEtb =
    activeClient?.cardRatePerEtb && activeClient.cardRatePerEtb > 0
      ? activeClient.cardRatePerEtb
      : 10;

  const accountBalanceSummary = useMemo(() => {
    let totalCards = 0;
    let totalWinningsCards = 0;
    let fundedCount = 0;
    for (const u of scopedUsers) {
      const bal = typeof u.rewardBalance === 'number' && Number.isFinite(u.rewardBalance) ? u.rewardBalance : 0;
      const won = typeof u.totalWinningsCards === 'number' && Number.isFinite(u.totalWinningsCards) ? u.totalWinningsCards : 0;
      totalCards += bal;
      totalWinningsCards += won;
      if (bal > 0) fundedCount += 1;
    }
    return {
      totalAccounts: scopedUsers.length,
      fundedCount,
      totalCards,
      totalEtb: totalCards / adminRatePerEtb,
      totalWinningsCards,
      totalWinningsEtb: totalWinningsCards / adminRatePerEtb,
    };
  }, [scopedUsers, adminRatePerEtb]);

  const filteredManagedAccounts = useMemo(() => {
    const q = approvalSearch.trim().toLowerCase();
    const sorted = [...scopedUsers].sort((a, b) => {
      const rank = (s: string) => (s === 'pending' ? 0 : s === 'suspended' ? 1 : 2);
      const statusDiff = rank(a.status) - rank(b.status);
      if (statusDiff !== 0) return statusDiff;
      return (b.rewardBalance ?? 0) - (a.rewardBalance ?? 0);
    });
    if (!q) return sorted;
    return sorted.filter(
      (u) =>
        u.displayName.toLowerCase().includes(q) ||
        u.username.toLowerCase().includes(q) ||
        u.userCode.toLowerCase().includes(q)
    );
  }, [scopedUsers, approvalSearch]);

  if (role !== 'admin' && role !== 'owner') {
    return (
      <div className="rounded-xl border border-red-500/30 bg-[#071316] p-10 text-center space-y-4 max-w-xl mx-auto mt-10">
        <ShieldAlert className="w-8 h-8 text-red-400 mx-auto" />
        <h1 className="text-xl font-display font-bold text-white">Administrator Access Required</h1>
        <p className="text-sm text-slate-400">Restricted.</p>
        <button
          type="button"
          onClick={() => goBack()}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-white/15 hover:bg-white/5 text-xs font-semibold text-white cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back</span>
        </button>
      </div>
    );
  }

  const handleVerifyAdminPin = async (e: React.FormEvent) => {
    e.preventDefault();
    const nowMs = Date.now();
    if (lockoutUntil > nowMs) {
      const waitSec = Math.ceil((lockoutUntil - nowMs) / 1000);
      setPinError(`Too many attempts. Wait ${waitSec}s.`);
      return;
    }
    if (!pinInput.trim()) {
      setPinError('Enter admin passcode.');
      return;
    }
    setVerifyingPin(true);
    setPinError(null);
    try {
      const valid = await verifyAdminPin(pinInput, settings.adminPinHash);
      if (valid) {
        setPinInput('');
        setPinFieldEditable(false);
        setShowPin(false);
        setFailedAttempts(0);
        setLockoutUntil(0);
        try {
          sessionStorage.removeItem('nexaplay_pin_lockout');
        } catch {
          // Ignore storage unavailability
        }
        setAdminUnlocked(true);
        if (profile) {
          void logActivity(
            profile.uid,
            profile.displayName,
            profile.role,
            'UNLOCK_ADMIN_CONSOLE',
            'auth',
            'admin',
            'Unlocked Admin Console with operator passcode.'
          ).catch(() => undefined);
        }
      } else {
        const nextAttempts = failedAttempts + 1;
        setFailedAttempts(nextAttempts);
        setPinInput('');
        setPinFieldEditable(false);
        let nextLockUntil = 0;
        if (nextAttempts >= 5) {
          nextLockUntil = Date.now() + 60_000;
          setPinError('Incorrect passcode. Locked for 60 seconds.');
        } else if (nextAttempts >= 3) {
          nextLockUntil = Date.now() + 15_000;
          setPinError('Incorrect passcode. Locked for 15 seconds.');
        } else {
          setPinError('Incorrect passcode.');
        }
        setLockoutUntil(nextLockUntil);
        try {
          sessionStorage.setItem(
            'nexaplay_pin_lockout',
            JSON.stringify({ attempts: nextAttempts, untilMs: nextLockUntil })
          );
        } catch {
          // Ignore storage unavailability
        }
      }
    } finally {
      setVerifyingPin(false);
    }
  };

  if (!adminUnlocked) {
    return (
      <div className="max-w-md mx-auto mt-8 rounded-2xl border border-cyan-400/20 bg-[#071316] p-6 sm:p-8 space-y-6 shadow-2xl">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => goBack()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/15 hover:bg-white/5 text-xs font-semibold text-white cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveSection(homeSection)}
            aria-label="Close PIN prompt"
            className="p-1.5 rounded-lg border border-white/15 hover:bg-white/5 text-slate-300 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-col items-center text-center space-y-2">
          <div className="w-12 h-12 rounded-xl bg-cyan-500/15 border border-cyan-400/35 flex items-center justify-center">
            <Lock className="w-6 h-6 text-cyan-300" />
          </div>
          <h1 className="text-xl font-display font-bold text-white">Admin Console Locked</h1>
        </div>

        <form onSubmit={(e) => void handleVerifyAdminPin(e)} autoComplete="off" className="space-y-4">
          <div className="relative">
            <input
              type={showPin ? 'text' : 'password'}
              name="nxp_operator_gate_code"
              inputMode="numeric"
              autoComplete="new-password"
              data-lpignore="true"
              data-1p-ignore="true"
              data-form-type="other"
              spellCheck={false}
              readOnly={!pinFieldEditable}
              onFocus={() => setPinFieldEditable(true)}
              onPointerDown={() => setPinFieldEditable(true)}
              maxLength={12}
              value={pinInput}
              onChange={(e) => {
                setPinError(null);
                setPinInput(e.target.value);
              }}
              placeholder="Enter passcode"
              aria-label="Admin Passcode"
              className="w-full rounded-xl bg-[#040D10] border border-white/15 px-4 py-3 pr-11 text-center font-mono text-lg tracking-[0.35em] text-white placeholder:text-slate-500 placeholder:tracking-normal placeholder:text-xs focus:outline-none focus:border-cyan-400"
            />
            <button
              type="button"
              onClick={() => setShowPin((prev) => !prev)}
              aria-label={showPin ? 'Hide passcode' : 'Show passcode'}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
            >
              {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>

          {/* Touch-friendly Numeric Keypad */}
          <div className="grid grid-cols-3 gap-2">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'Clear', '0', 'Del'].map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setPinError(null);
                  if (key === 'Clear') {
                    setPinInput('');
                  } else if (key === 'Del') {
                    setPinInput((prev) => prev.slice(0, -1));
                  } else {
                    setPinInput((prev) => (prev.length < 12 ? `${prev}${key}` : prev));
                  }
                }}
                className="h-11 rounded-lg border border-white/10 bg-white/[0.04] hover:bg-white/10 text-sm font-mono font-semibold text-white transition-colors cursor-pointer"
              >
                {key}
              </button>
            ))}
          </div>

          {pinError && (
            <div className="p-2.5 rounded-lg border border-red-500/30 bg-red-500/10 text-xs text-red-200 text-center">
              {pinError}
            </div>
          )}

          <button
            type="submit"
            disabled={verifyingPin || !pinInput.trim()}
            className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-white text-sm font-semibold transition-colors cursor-pointer"
          >
            <Unlock className="w-4 h-4" />
            <span>{verifyingPin ? 'Verifying...' : 'Unlock Admin'}</span>
          </button>
        </form>
      </div>
    );
  }

  const handleCreateDraw = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setBusyId('create');
    setStatusMessage(null);
    setErrorMsg(null);
    try {
      const resolvedClientId =
        role === 'owner'
          ? clientId || clients[0]?.id || 'client-nexaplay-hq'
          : activeClient?.id || profile.clientId || clientId;
      const createdId = await createNewDraw(profile, {
        title: drawTitle,
        drawCode,
        clientId: resolvedClientId,
        countdownSeconds: 60,
        status: initialStatus,
      });
      if (initialStatus === 'live') {
        playSoundCue('draw_start', { dedupeKey: `draw-start-${createdId}` });
      }
      setStatusMessage(`Created draw ${drawCode}.`);
      setDrawCode(`NXP-${new Date().toISOString().slice(2, 10).replace(/-/g, '')}-${Math.floor(100 + Math.random() * 899)}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create draw.');
    } finally {
      setBusyId(null);
    }
  };

  const handleManualBallSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !targetManualDraw) return;
    setErrorMsg(null);
    setStatusMessage(null);
    const parsed = Number(manualBallInput);
    setBusyId('manual');
    try {
      const updated = await addManualBallToDraw(profile, targetManualDraw, parsed);
      setStatusMessage(
        updated.length >= 20
          ? `Ball #${String(parsed).padStart(2, '0')} completed 20/20 on ${targetManualDraw.drawCode}. Server validated tickets & auto-credited winning balances.`
          : `Verified number #${String(parsed).padStart(2, '0')} added to ${targetManualDraw.drawCode} (${updated.length}/20).`
      );
      setManualBallInput('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to record number.');
    } finally {
      setBusyId(null);
    }
  };

  const handleSendBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !notifTitle.trim() || !notifMsg.trim()) return;
    setBusyId('notif');
    setErrorMsg(null);
    try {
      await createNotification(profile.uid, 'broadcast', 'system', notifTitle, notifMsg);
      setNotifTitle('');
      setNotifMsg('');
      setStatusMessage('Broadcast notification published.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to send broadcast notification.');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleAutoPrint = async () => {
    if (!profile) return;
    const nextValue = !Boolean(settings.autoPrintTicket);
    setBusyId('auto-print');
    setErrorMsg(null);
    setStatusMessage(null);
    try {
      await updatePlatformSettings(profile, { autoPrintTicket: nextValue });
      setStatusMessage(
        nextValue
          ? 'Auto-print enabled: print dialog will open automatically after ticket generation.'
          : 'Auto-print disabled.'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update auto-print setting.');
    } finally {
      setBusyId(null);
    }
  };

  const handleUpdateAdminPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    const trimmed = newPinInput.trim();
    if (trimmed.length < 4 || trimmed.length > 12) {
      setErrorMsg('Passcode must be 4–12 characters.');
      return;
    }
    if (trimmed !== confirmPinInput.trim()) {
      setErrorMsg('Passcodes do not match.');
      return;
    }
    setBusyId('pin-update');
    setErrorMsg(null);
    setStatusMessage(null);
    try {
      const nextHash = await hashAdminPin(trimmed);
      await updatePlatformSettings(profile, { adminPinHash: nextHash });
      setNewPinInput('');
      setConfirmPinInput('');
      setNewPinEditable(false);
      setConfirmPinEditable(false);
      setShowPinUpdater(false);
      setStatusMessage('Admin passcode updated.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update passcode.');
    } finally {
      setBusyId(null);
    }
  };

  const handleExportDrawsCsv = () => {
    downloadCsv(
      `nexaplay-draws-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Draw Code', 'Title', 'Status', 'Numbers Drawn', 'Total Tickets', 'Matched Outcomes'],
      draws.map((d) => [
        d.drawCode,
        d.title,
        d.status,
        d.drawnNumbers.join(' '),
        d.totalTickets,
        d.matchedOutcomes,
      ])
    );
    setStatusMessage('Exported draws report to CSV.');
  };

  const handleExportTicketsCsv = () => {
    downloadCsv(
      `nexaplay-tickets-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Ticket Code', 'Draw Code', 'Holder', 'Selected Numbers', 'Status', 'Matches', 'Outcome'],
      tickets.map((t) => [
        t.ticketCode,
        t.drawCode,
        t.username,
        t.selectedNumbers.join(' '),
        t.status,
        t.matchCount,
        t.outcomeLabel,
      ])
    );
    setStatusMessage('Exported tickets report to CSV.');
  };

  const handleExportLogsCsv = () => {
    downloadCsv(
      `nexaplay-audit-logs-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Action', 'Actor', 'Role', 'Category', 'Details', 'Timestamp'],
      activityLogs.map((l) => [
        l.action,
        l.actorName,
        l.actorRole,
        l.category,
        l.details,
        formatTimestamp(l.createdAt),
      ])
    );
    setStatusMessage('Exported activity audit logs to CSV.');
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-white/10">
        <div>
          <h1 className="text-2xl font-display font-bold text-white">Admin Console</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Draws · Schedules · Trends · Audit Log
          </p>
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
          <button
            type="button"
            onClick={handleExportDrawsCsv}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/15 hover:bg-white/5 text-xs text-slate-200 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-[#D4AF37]" />
            <span>Draws CSV</span>
          </button>
          <button
            type="button"
            onClick={handleExportTicketsCsv}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/15 hover:bg-white/5 text-xs text-slate-200 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-emerald-400" />
            <span>Tickets CSV</span>
          </button>
          <button
            type="button"
            onClick={handleExportLogsCsv}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/15 hover:bg-white/5 text-xs text-slate-200 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-slate-300" />
            <span>Logs CSV</span>
          </button>
          <button
            type="button"
            onClick={() => setAdminTab('links')}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
              adminTab === 'links'
                ? 'bg-cyan-600 text-white'
                : 'border border-cyan-400/35 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-200'
            }`}
          >
            <FileDown className="w-3.5 h-3.5" />
            <span>Links &amp; 1–80 PDF</span>
          </button>
          <button
            type="button"
            onClick={() => setAdminTab('approvals')}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
              adminTab === 'approvals'
                ? 'bg-emerald-600 text-white'
                : totalPendingApprovals > 0
                  ? 'border border-[#D4AF37]/50 bg-[#D4AF37]/15 text-[#F3E5AB] hover:bg-[#D4AF37]/25'
                  : 'border border-white/15 hover:bg-white/5 text-emerald-300'
            }`}
          >
            <UserCheck className="w-3.5 h-3.5" />
            <span>
              {totalPendingApprovals > 0 ? `Approve (${totalPendingApprovals})` : 'Approve'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setActiveSection('users')}
            className="px-3 py-2 rounded-lg border border-white/15 hover:bg-white/5 text-xs text-white cursor-pointer"
          >
            Users ({users.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setPinInput('');
              setPinFieldEditable(false);
              setShowPin(false);
              setShowPinUpdater(false);
              setNewPinInput('');
              setConfirmPinInput('');
              setNewPinEditable(false);
              setConfirmPinEditable(false);
              setAdminUnlocked(false);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-cyan-400/30 bg-cyan-500/10 hover:bg-cyan-500/20 text-xs text-cyan-200 font-medium cursor-pointer"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Lock</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveSection(homeSection)}
            aria-label="Close Admin Console"
            className="p-2 rounded-lg border border-white/15 hover:bg-white/5 text-slate-300 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Workspace Section Filter */}
      <div className="overflow-x-auto max-w-full pb-1">
        <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#0D1512] border border-white/10 min-w-max">
          {(
            [
              { id: 'approvals', label: totalPendingApprovals > 0 ? `Approve (${totalPendingApprovals})` : 'Approve' },
              { id: 'ledger', label: 'House Profit 50%' },
              { id: 'links', label: 'Links & 1–80 PDF' },
              { id: 'operations', label: 'Live Draws' },
              { id: 'commission', label: 'Commission & Wallet' },
              { id: 'scheduling', label: 'Draw Scheduling' },
              { id: 'trends', label: 'Frequency Trends' },
              { id: 'tickets', label: 'Tickets' },
              { id: 'audit', label: 'Audit Log' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setAdminTab(tab.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                adminTab === tab.id
                  ? 'bg-emerald-600 text-white'
                  : tab.id === 'approvals' && totalPendingApprovals > 0
                    ? 'text-[#F3E5AB] bg-[#D4AF37]/15 hover:bg-[#D4AF37]/25'
                    : 'text-slate-400 hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {showPinUpdater && (
        <form
          onSubmit={(e) => void handleUpdateAdminPin(e)}
          autoComplete="off"
          className="rounded-xl border border-cyan-400/25 bg-[#071316]/90 p-4 flex flex-wrap items-center gap-3 text-xs"
        >
          <span className="font-semibold text-white">Change Admin PIN:</span>
          <input
            type="password"
            name="nxp_new_gate_1"
            inputMode="numeric"
            autoComplete="new-password"
            data-lpignore="true"
            data-1p-ignore="true"
            data-form-type="other"
            spellCheck={false}
            readOnly={!newPinEditable}
            onFocus={() => setNewPinEditable(true)}
            onPointerDown={() => setNewPinEditable(true)}
            maxLength={12}
            value={newPinInput}
            onChange={(e) => setNewPinInput(e.target.value)}
            placeholder="New PIN (4-12 digits)"
            required
            className="rounded-lg bg-[#040D10] border border-white/15 px-3 py-2 text-white font-mono"
          />
          <input
            type="password"
            name="nxp_new_gate_2"
            inputMode="numeric"
            autoComplete="new-password"
            data-lpignore="true"
            data-1p-ignore="true"
            data-form-type="other"
            spellCheck={false}
            readOnly={!confirmPinEditable}
            onFocus={() => setConfirmPinEditable(true)}
            onPointerDown={() => setConfirmPinEditable(true)}
            maxLength={12}
            value={confirmPinInput}
            onChange={(e) => setConfirmPinInput(e.target.value)}
            placeholder="Confirm PIN"
            required
            className="rounded-lg bg-[#040D10] border border-white/15 px-3 py-2 text-white font-mono"
          />
          <button
            type="submit"
            disabled={busyId === 'pin-update'}
            className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
          >
            Save PIN
          </button>
          <button
            type="button"
            onClick={() => {
              setShowPinUpdater(false);
              setNewPinInput('');
              setConfirmPinInput('');
              setNewPinEditable(false);
              setConfirmPinEditable(false);
            }}
            className="px-3 py-2 rounded-lg border border-white/15 text-slate-300 hover:bg-white/5 cursor-pointer"
          >
            Cancel
          </button>
        </form>
      )}

      {statusMessage && (
        <div className="p-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-xs text-emerald-200">
          {statusMessage}
        </div>
      )}
      {errorMsg && (
        <div className="p-3 rounded-lg border border-red-500/30 bg-red-500/10 text-xs text-red-200">
          {errorMsg}
        </div>
      )}

      {/* Unified Approve Workspace (Deposit / Withdraw Requests + Pending Accounts) */}
      {adminTab === 'approvals' && (
        <div className="space-y-6">
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Deposit & Withdraw Requests — Direct Priority Top Section */}
            <div className="lg:col-span-7 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-xl font-display font-extrabold text-white">
                  Deposits &amp; Withdrawals ({openApprovalRequests.length})
                </h2>
                <div className="flex flex-wrap items-center gap-1 text-[11px]">
                  {(
                    [
                      { id: 'open', label: `Open (${openApprovalRequests.length})` },
                      {
                        id: 'deposits',
                        label: `Deposits (${openApprovalRequests.filter((s) => s.subject.startsWith('Player Deposit')).length})`,
                      },
                      {
                        id: 'withdraws',
                        label: `Withdraws (${openApprovalRequests.filter((s) => s.subject.startsWith('Player Withdraw')).length})`,
                      },
                      { id: 'history', label: 'History' },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setApprovalFilter(f.id)}
                      className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                        approvalFilter === f.id
                          ? 'bg-emerald-600 text-white'
                          : 'bg-white/5 text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {filteredApprovalRequests.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-400 rounded-2xl border border-white/10 bg-[#081222]">
                  {approvalFilter === 'history'
                    ? 'No resolved Deposit or Withdraw history yet.'
                    : 'No pending Deposit or Withdraw requests.'}
                </p>
              ) : (
                <div className="space-y-4">
                  {filteredApprovalRequests.map((st) => (
                    <PaymentApprovalCard
                      key={st.id}
                      ticket={st}
                      allTickets={scopedSupportTickets}
                      users={users}
                      clients={clients}
                      actor={profile}
                      role={role}
                      onSuccess={(msg) => {
                        setErrorMsg(null);
                        setStatusMessage(msg);
                      }}
                      onError={(msg) => {
                        setStatusMessage(null);
                        setErrorMsg(msg);
                      }}
                    />
                  ))}
                </div>
              )}
            </div>

            {/* Pending User Accounts */}
            <div className="lg:col-span-5 rounded-xl border border-white/10 bg-[#0D1512] p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-[#D4AF37]" />
                  <h2 className="text-base font-display font-semibold text-white">
                    Pending Accounts ({pendingUsers.length})
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveSection('users')}
                  className="text-xs text-emerald-300 hover:underline cursor-pointer"
                >
                  All Users
                </button>
              </div>

              {pendingUsers.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-400">
                  No pending user accounts waiting for approval.
                </p>
              ) : (
                <div className="divide-y divide-white/5 max-h-[360px] overflow-y-auto">
                  {pendingUsers.map((u) => {
                    const branchName = clients.find((c) => c.id === u.clientId)?.name || u.clientId;
                    return (
                      <div key={u.uid} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-2">
                            <p className="font-semibold text-white truncate">{u.displayName}</p>
                            <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px] font-semibold uppercase">
                              Pending
                            </span>
                          </div>
                          <p className="text-slate-400 font-mono truncate">
                            {u.userCode} · @{u.username} · {branchName}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {profile && u.entryLinkType === 'store' && u.role === 'user' && role === 'owner' && (
                            <button
                              type="button"
                              disabled={busyId === `app-${u.uid}`}
                              onClick={async () => {
                                setBusyId(`app-${u.uid}`);
                                setErrorMsg(null);
                                try {
                                  await adminUpdateUserAccount(profile, u.uid, {
                                    role: 'admin',
                                    status: 'active',
                                    clientId: u.entryLinkClientId || u.clientId,
                                  });
                                  setStatusMessage(`Approved ${u.displayName} as Store Buyer.`);
                                } catch (err) {
                                  setErrorMsg(err instanceof Error ? err.message : 'Unable to approve store.');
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
                          {profile && (
                            <>
                              <button
                                type="button"
                                disabled={busyId === `app-${u.uid}`}
                                onClick={async () => {
                                  setBusyId(`app-${u.uid}`);
                                  setErrorMsg(null);
                                  try {
                                    await adminUpdateUserAccount(profile, u.uid, { status: 'active' });
                                    setStatusMessage(`Approved ${u.displayName} (${u.userCode}).`);
                                  } catch (err) {
                                    setErrorMsg(err instanceof Error ? err.message : 'Unable to approve account.');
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
                                  disabled={busyId === `app-${u.uid}`}
                                  onClick={async () => {
                                    setBusyId(`app-${u.uid}`);
                                    setErrorMsg(null);
                                    try {
                                      await adminUpdateUserAccount(profile, u.uid, { status: 'suspended' });
                                      setStatusMessage(`Rejected ${u.displayName}.`);
                                    } catch (err) {
                                      setErrorMsg(err instanceof Error ? err.message : 'Unable to reject account.');
                                    } finally {
                                      setBusyId(null);
                                    }
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-rose-600/85 hover:bg-rose-500 text-white font-semibold cursor-pointer"
                                >
                                  <UserX className="w-3.5 h-3.5" />
                                  <span>Reject</span>
                                </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>

          {/* All Branch / System Accounts Quick Approve & Access Control */}
          <section className="rounded-xl border border-white/10 bg-[#0D1512] overflow-hidden">
            <div className="px-5 py-4 border-b border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-emerald-400" />
                <h2 className="text-base font-display font-semibold text-white">
                  Account Status Control ({filteredManagedAccounts.length})
                </h2>
              </div>
              <input
                type="text"
                value={approvalSearch}
                onChange={(e) => setApprovalSearch(e.target.value)}
                placeholder="Search name, @username, or ID..."
                className="rounded-lg bg-[#060A08] border border-white/15 px-3 py-1.5 text-xs text-white placeholder:text-slate-500"
              />
            </div>

            {/* Instant All-Accounts Balance Summary */}
            <div className="px-5 py-3 border-b border-white/10 bg-[#08100E] grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono tabular-nums">
              <div className="rounded-lg border border-white/10 bg-[#0D1512] px-3 py-2">
                <p className="text-[10px] font-sans uppercase tracking-wider text-slate-400">Total Accounts</p>
                <p className="text-sm font-bold text-white mt-0.5">{accountBalanceSummary.totalAccounts.toLocaleString()}</p>
              </div>
              <div className="rounded-lg border border-emerald-500/25 bg-[#0D1A15] px-3 py-2">
                <p className="text-[10px] font-sans uppercase tracking-wider text-emerald-300">Funded Accounts</p>
                <p className="text-sm font-bold text-emerald-300 mt-0.5">{accountBalanceSummary.fundedCount.toLocaleString()}</p>
              </div>
              <div className="rounded-lg border border-[#D4AF37]/30 bg-[#181509] px-3 py-2">
                <p className="text-[10px] font-sans uppercase tracking-wider text-[#FDE68A]">Total Balance</p>
                <p className="text-sm font-bold text-[#FDE68A] mt-0.5">
                  {accountBalanceSummary.totalEtb.toLocaleString(undefined, { maximumFractionDigits: 2 })} ETB
                </p>
                <p className="text-[10px] text-slate-400">{accountBalanceSummary.totalCards.toLocaleString()} Cards</p>
              </div>
              <div className="rounded-lg border border-cyan-500/25 bg-[#0A161A] px-3 py-2">
                <p className="text-[10px] font-sans uppercase tracking-wider text-cyan-300">Total Won</p>
                <p className="text-sm font-bold text-cyan-200 mt-0.5">
                  {accountBalanceSummary.totalWinningsEtb.toLocaleString(undefined, { maximumFractionDigits: 2 })} ETB
                </p>
                <p className="text-[10px] text-slate-400">{accountBalanceSummary.totalWinningsCards.toLocaleString()} Cards</p>
              </div>
            </div>

            {filteredManagedAccounts.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">No matching accounts.</div>
            ) : (
              <div className="overflow-x-auto max-h-[600px] overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-white/10 text-slate-400 sticky top-0 bg-[#0D1512] z-10">
                    <tr>
                      <th className="py-3 px-4 font-medium">User</th>
                      <th className="py-3 px-4 font-medium">ID</th>
                      <th className="py-3 px-4 font-medium">Role</th>
                      <th className="py-3 px-4 font-medium">Status</th>
                      <th className="py-3 px-4 font-medium text-right">Balance (ETB / Cards)</th>
                      <th className="py-3 px-4 font-medium text-right">Total Won</th>
                      <th className="py-3 px-4 font-medium text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {filteredManagedAccounts.map((u) => {
                      const uRate = clients.find((c) => c.id === u.clientId)?.cardRatePerEtb || adminRatePerEtb;
                      const uCards = u.rewardBalance ?? 0;
                      const uEtb = uRate > 0 ? uCards / uRate : uCards;
                      const uWonCards = u.totalWinningsCards ?? 0;
                      const uWonEtb = uRate > 0 ? uWonCards / uRate : uWonCards;
                      return (
                      <tr key={u.uid} className="hover:bg-white/[0.02]">
                        <td className="py-2.5 px-4 text-white font-medium">
                          {u.displayName}{' '}
                          <span className="text-slate-400 font-mono font-normal">@{u.username}</span>
                        </td>
                        <td className="py-2.5 px-4 font-mono text-emerald-300 tabular-nums">{u.userCode}</td>
                        <td className="py-2.5 px-4 capitalize text-slate-300">{u.role}</td>
                        <td className="py-2.5 px-4">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${
                              u.status === 'active'
                                ? 'bg-emerald-500/15 text-emerald-300'
                                : u.status === 'pending'
                                  ? 'bg-amber-500/20 text-amber-300'
                                  : 'bg-red-500/20 text-red-300'
                            }`}
                          >
                            {u.status}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                          <div className="font-bold text-[#FDE68A]">
                            {uEtb.toLocaleString(undefined, { maximumFractionDigits: 2 })} ETB
                          </div>
                          <div className="text-[10px] text-slate-400">
                            {uCards.toLocaleString()} Cards
                          </div>
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                          <div className="font-semibold text-emerald-300">
                            {uWonEtb.toLocaleString(undefined, { maximumFractionDigits: 2 })} ETB
                          </div>
                          <div className="text-[10px] text-slate-400">
                            {uWonCards.toLocaleString()} Cards
                          </div>
                        </td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          {profile && u.uid !== profile.uid && (
                            u.entryLinkType === 'store' && u.role === 'user' && role === 'owner' ? (
                              <button
                                type="button"
                                disabled={busyId === `acc-${u.uid}`}
                                onClick={async () => {
                                  setBusyId(`acc-${u.uid}`);
                                  setErrorMsg(null);
                                  try {
                                    await adminUpdateUserAccount(profile, u.uid, {
                                      role: 'admin',
                                      status: 'active',
                                      clientId: u.entryLinkClientId || u.clientId,
                                    });
                                    setStatusMessage(`Approved ${u.displayName} as Store Buyer.`);
                                  } catch (err) {
                                    setErrorMsg(err instanceof Error ? err.message : 'Unable to approve store.');
                                  } finally {
                                    setBusyId(null);
                                  }
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-cyan-500/20 border border-cyan-400/40 text-cyan-200 hover:bg-cyan-500/30 font-semibold cursor-pointer mr-1.5"
                              >
                                <UserCheck className="w-3.5 h-3.5" />
                                <span>Approve Store</span>
                              </button>
                            ) : null
                          )}
                          {profile && u.uid !== profile.uid && (
                            u.status !== 'active' ? (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={busyId === `acc-${u.uid}`}
                                  onClick={async () => {
                                    setBusyId(`acc-${u.uid}`);
                                    setErrorMsg(null);
                                    try {
                                      await adminUpdateUserAccount(profile, u.uid, { status: 'active' });
                                      setStatusMessage(`Approved ${u.displayName}.`);
                                    } catch (err) {
                                      setErrorMsg(err instanceof Error ? err.message : 'Unable to approve account.');
                                    } finally {
                                      setBusyId(null);
                                    }
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
                                >
                                  <UserCheck className="w-3.5 h-3.5" />
                                  <span>Approve</span>
                                </button>
                                {u.status === 'pending' && (
                                  <button
                                    type="button"
                                    disabled={busyId === `acc-${u.uid}`}
                                    onClick={async () => {
                                      setBusyId(`acc-${u.uid}`);
                                      setErrorMsg(null);
                                      try {
                                        await adminUpdateUserAccount(profile, u.uid, { status: 'suspended' });
                                        setStatusMessage(`Rejected ${u.displayName}.`);
                                      } catch (err) {
                                        setErrorMsg(err instanceof Error ? err.message : 'Unable to reject account.');
                                      } finally {
                                        setBusyId(null);
                                      }
                                    }}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-red-400/35 text-red-300 hover:bg-red-500/15 font-semibold cursor-pointer"
                                  >
                                    <Ban className="w-3 h-3" />
                                    <span>Reject</span>
                                  </button>
                                )}
                              </div>
                            ) : (
                              <button
                                type="button"
                                disabled={busyId === `acc-${u.uid}`}
                                onClick={async () => {
                                  setBusyId(`acc-${u.uid}`);
                                  setErrorMsg(null);
                                  try {
                                    await adminUpdateUserAccount(profile, u.uid, { status: 'suspended' });
                                    setStatusMessage(`Suspended ${u.displayName}.`);
                                  } catch (err) {
                                    setErrorMsg(err instanceof Error ? err.message : 'Unable to suspend account.');
                                  } finally {
                                    setBusyId(null);
                                  }
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-amber-400/35 text-amber-300 hover:bg-amber-500/10 cursor-pointer"
                              >
                                <Ban className="w-3 h-3" />
                                <span>Suspend</span>
                              </button>
                            )
                          )}
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* Sub-Tenant Commission & Card Wallet Tracking */}
      {adminTab === 'commission' && <SubTenantCommissionDashboard />}

      {/* Draw Scheduling Interface (System Owner Managed) */}
      {adminTab === 'scheduling' && (
        <DrawSchedulingPanel
          onNotice={(msg) => setStatusMessage(msg)}
          onError={(err) => setErrorMsg(err || null)}
        />
      )}

      {/* Draw Frequency Trends Widget (Admin-only, behind operator PIN) */}
      {adminTab === 'trends' && (
        <div className="space-y-6">
          <WinningNumbersAnalytics showDeniedNotice />
          <DrawFrequencyWidget />
        </div>
      )}

      {/* Shareable Buyer Links & Admin-Only 1–80 Ticket Slip PDF Export */}
      {adminTab === 'links' && (() => {
        const targetTenantId = resolvedShareBranchId;
        const playerUrl = buildPlayerLink(targetTenantId);
        const tvUrl = buildTvLink(targetTenantId);
        const storeUrl = buildStoreLink(targetTenantId);
        const broadcastUrl = buildBroadcastLink(targetTenantId);
        const approveUrl = buildApproveLink();
        const adminUrl = buildAdminConsoleLink();
        const rawPdfBrand = selectedShareBranch?.brandName || settings.brandName || 'NexaPlayKeno';
        const pdfBrandName =
          rawPdfBrand.toLowerCase().replace(/[^a-z0-9]/g, '') === 'nexaplay'
            ? 'NexaPlayKeno'
            : rawPdfBrand;
        const pdfBranchName = selectedShareBranch?.name || 'Main Hall';
        const allLinksBundle = buildAllBranchLinksText({
          brandName: pdfBrandName,
          branchName: pdfBranchName,
          clientId: targetTenantId,
        });

        const copyDirectLink = async (
          key: 'all' | 'approve' | 'play' | 'tv' | 'store' | 'broadcast' | 'admin',
          value: string,
          label: string
        ) => {
          if (key !== 'all' && !validateShareUrl(value)) {
            setErrorMsg(`Invalid link detected for ${label}. Refresh and try again.`);
            return;
          }
          const ok = await copyTextReliable(value);
          if (ok) {
            setCopiedLinkKey(key);
            setErrorMsg(null);
            setStatusMessage(`${label} copied.`);
            window.setTimeout(() => setCopiedLinkKey(null), 2200);
          } else {
            setErrorMsg('Clipboard blocked by browser. Please select and copy the URL manually.');
          }
        };

        const handleDownload1to80Pdf = async () => {
          setGeneratingPdf(true);
          setErrorMsg(null);
          setStatusMessage(null);
          try {
            const filename = await downloadHall1to80Pdf({
              brandName: pdfBrandName,
              branchName: pdfBranchName,
              playerUrl,
              pages: pdfPages,
              accentHex: selectedShareBranch?.accentHex || settings.accentColor,
            });
            setStatusMessage(
              `Downloaded ${filename} (${pdfPages * 4} slips · 1–80 + QR + ${pdfBrandName}).`
            );
          } catch (err) {
            setErrorMsg(err instanceof Error ? err.message : 'Unable to generate 1–80 PDF.');
          } finally {
            setGeneratingPdf(false);
          }
        };

        return (
          <section className="rounded-xl border border-emerald-500/25 bg-[#0A1413] p-5 sm:p-6 space-y-6">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-white/10">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center shrink-0">
                  <Link2 className="w-4 h-4 text-emerald-300" />
                </div>
                <div>
                  <h2 className="text-base font-display font-bold text-white">
                    Share Links &amp; 1–80 Ticket PDF
                  </h2>
                  <p className="text-xs text-slate-400">
                    {pdfBrandName} · {pdfBranchName} · Official live website URLs
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {clients.length > 0 && (
                  <label className="text-xs flex items-center gap-2">
                    <span className="text-slate-400">Branch:</span>
                    <select
                      value={targetTenantId}
                      onChange={(e) => setShareBranchId(e.target.value)}
                      className="rounded-lg bg-[#050C0F] border border-white/15 px-3 py-2 text-white text-xs"
                    >
                      {clients.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.brandName})
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <button
                  type="button"
                  onClick={() => void copyDirectLink('all', allLinksBundle, 'All branch links')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-emerald-400/40 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200 text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
                >
                  {copiedLinkKey === 'all' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedLinkKey === 'all' ? 'Copied All' : 'Copy All Links'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const slug = pdfBranchName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
                    const ok = downloadTextFile(
                      `${pdfBrandName}-${slug}-links.txt`,
                      `${allLinksBundle}\n\nGenerated: ${new Date().toISOString()}\n`
                    );
                    if (ok) {
                      setErrorMsg(null);
                      setStatusMessage(`Downloaded all links (including Admin Link) for ${pdfBranchName}.`);
                    } else {
                      setErrorMsg('Download blocked by browser. Use Copy All Links instead.');
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#D4AF37]/45 bg-[#D4AF37]/15 hover:bg-[#D4AF37]/25 text-[#FDE68A] text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download Links</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPlayerPreviewMode(true);
                    setActiveSection('ticket');
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Preview 1–80</span>
                </button>
              </div>
            </div>

            {/* Admin-Only Printable 1–80 PDF Generator + Live Scannable QR */}
            <div className="rounded-xl border border-[#D4AF37]/30 bg-[#060F12] p-5 flex flex-col md:flex-row md:items-center justify-between gap-5">
              <div className="flex items-start gap-4 min-w-0">
                <div className="p-2 rounded-lg bg-white shrink-0 border border-white/20">
                  <QRCodeSVG
                    id="nxp-admin-player-qr"
                    value={playerUrl}
                    size={76}
                    level="M"
                    fgColor="#06281F"
                    bgColor="#FFFFFF"
                  />
                </div>
                <div className="space-y-1.5 min-w-0">
                  <div className="flex items-center gap-2">
                    <Printer className="w-4 h-4 text-[#D4AF37] shrink-0" />
                    <h3 className="text-sm font-display font-bold text-[#F3E5AB]">
                      1–80 Ticket Slip PDF &amp; Player QR
                    </h3>
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    Print A4 slips with <span className="font-semibold text-white">{pdfBrandName}</span>, numbers{' '}
                    <span className="font-mono text-emerald-300">01–80</span>, and QR code for{' '}
                    <span className="text-cyan-300">{pdfBranchName}</span> — or let players scan right here.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      try {
                        const svgEl = document.getElementById('nxp-admin-player-qr');
                        if (!svgEl) return;
                        const svgData = new XMLSerializer().serializeToString(svgEl);
                        const canvas = document.createElement('canvas');
                        canvas.width = 512;
                        canvas.height = 512;
                        const ctx = canvas.getContext('2d');
                        const img = new Image();
                        img.onload = () => {
                          if (!ctx) return;
                          ctx.fillStyle = '#FFFFFF';
                          ctx.fillRect(0, 0, 512, 512);
                          ctx.drawImage(img, 32, 32, 448, 448);
                          const a = document.createElement('a');
                          a.href = canvas.toDataURL('image/png');
                          a.download = `${pdfBrandName}-${pdfBranchName}-player-qr.png`.replace(/[^a-zA-Z0-9._-]/g, '-');
                          document.body.appendChild(a);
                          a.click();
                          document.body.removeChild(a);
                          setStatusMessage('Player QR image downloaded.');
                        };
                        img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgData)}`;
                      } catch {
                        setErrorMsg('Could not export QR image.');
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-emerald-400/35 bg-emerald-500/10 hover:bg-emerald-500/20 text-[11px] font-semibold text-emerald-200 cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    <span>Download QR PNG</span>
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <select
                  value={pdfPages}
                  onChange={(e) => setPdfPages(Number(e.target.value) || 1)}
                  aria-label="Select 1-80 PDF slip count"
                  className="rounded-lg bg-[#040A0C] border border-white/15 px-3 py-2 text-xs text-white font-medium"
                >
                  <option value={1}>4 Slips (1 Page A4)</option>
                  <option value={5}>20 Slips (5 Pages A4)</option>
                  <option value={10}>40 Slips (10 Pages A4)</option>
                </select>
                <button
                  type="button"
                  disabled={generatingPdf}
                  onClick={() => void handleDownload1to80Pdf()}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#D4AF37] hover:bg-[#E5C158] disabled:opacity-50 text-slate-950 text-xs font-bold cursor-pointer whitespace-nowrap shrink-0"
                >
                  <FileDown className="w-4 h-4" />
                  <span>{generatingPdf ? 'Building PDF...' : 'Download 1–80 PDF'}</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 text-xs">
              {[
                {
                  key: 'play' as const,
                  label: 'Player Phone Link (1–80 & QR)',
                  desc: 'Direct mobile play screen for player accounts',
                  url: playerUrl,
                  tone: 'text-emerald-300',
                  highlight: true,
                },
                { key: 'store' as const, label: 'Store / Buyer Counter', desc: 'Cash desk PC for picking numbers & accepting ETB cash', url: storeUrl, tone: 'text-cyan-300', highlight: false },
                { key: 'tv' as const, label: 'Hall Wall TV (1–80)', desc: 'Full-screen wall display connected to the counter PC', url: tvUrl, tone: 'text-amber-300', highlight: false },
                { key: 'broadcast' as const, label: 'Broadcast Studio TV', desc: 'Alternate wide live draw & winners display screen', url: broadcastUrl, tone: 'text-slate-200', highlight: false },
                { key: 'approve' as const, label: 'Payment Approvals Desk', desc: 'Approve or reject player deposits and withdrawals', url: approveUrl, tone: 'text-emerald-300', highlight: false },
                { key: 'admin' as const, label: 'Admin Console Link', desc: 'Private management, links, PDF slips & audit logs', url: adminUrl, tone: 'text-[#F3E5AB]', highlight: false, goldHighlight: true },
              ].map((linkItem) => {
                const isValid = validateShareUrl(linkItem.url);
                const isGold = 'goldHighlight' in linkItem && linkItem.goldHighlight;
                return (
                  <div
                    key={linkItem.key}
                    className={`rounded-lg border p-4 flex items-center justify-between gap-3 ${
                      linkItem.highlight
                        ? 'border-emerald-400/50 bg-emerald-500/10 lg:col-span-2'
                        : isGold
                          ? 'border-[#D4AF37]/50 bg-[#D4AF37]/10'
                          : 'border-white/10 bg-[#050C0F]'
                    }`}
                  >
                    <div className="min-w-0 space-y-1">
                      <p className={`text-xs font-semibold ${linkItem.tone}`}>
                        {linkItem.label}
                        <span className="text-slate-500 font-normal"> · {linkItem.desc}</span>
                      </p>
                      <p className="font-mono text-[11px] text-slate-300 truncate select-all">
                        {linkItem.url}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={!isValid}
                        onClick={() => void copyDirectLink(linkItem.key, linkItem.url, linkItem.label)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 disabled:opacity-40 text-emerald-200 font-semibold cursor-pointer whitespace-nowrap"
                      >
                        {copiedLinkKey === linkItem.key ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copiedLinkKey === linkItem.key ? 'Copied' : 'Copy'}</span>
                      </button>
                      <a
                        href={linkItem.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={`Open ${linkItem.label}`}
                        aria-label={`Open ${linkItem.label}`}
                        className="inline-flex items-center justify-center p-2 rounded-lg border border-white/15 hover:bg-white/10 text-slate-200"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        );
      })()}

      {/* Draw Creation + Broadcast Composer */}
      {adminTab === 'operations' && (
      <>
      {/* Summary Operational Metrics */}
      <section className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="rounded-xl border border-white/10 bg-[#0D1512] p-4 space-y-1">
          <p className="text-xs text-slate-400">Live / Scheduled Draws</p>
          <p className="text-xl font-mono font-bold text-emerald-400 tabular-nums">
            {activeDraws.length}
          </p>
        </div>
        <div className="rounded-xl border border-white/10 bg-[#0D1512] p-4 space-y-1">
          <p className="text-xs text-slate-400">Configured Schedules</p>
          <p className="text-xl font-mono font-bold text-[#D4AF37] tabular-nums">
            {drawSchedules.filter((s) => s.isEnabled).length} / {drawSchedules.length}
          </p>
        </div>
        <div className="rounded-xl border border-white/10 bg-[#0D1512] p-4 space-y-1">
          <p className="text-xs text-slate-400">Active Tickets</p>
          <p className="text-xl font-mono font-bold text-white tabular-nums">
            {tickets.filter((t) => t.status === 'active').length}
          </p>
        </div>
        <div className="rounded-xl border border-white/10 bg-[#0D1512] p-4 space-y-1">
          <p className="text-xs text-slate-400">Verified Results</p>
          <p className="text-xl font-mono font-bold text-white tabular-nums">
            {results.length}
          </p>
        </div>
      </section>

      {/* Ticket Auto-Print Terminal Setting */}
      <section className="rounded-xl border border-white/10 bg-[#0D1512] px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start sm:items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#D4AF37]/10 border border-[#D4AF37]/30 flex items-center justify-center shrink-0">
            <Printer className="w-4 h-4 text-[#D4AF37]" />
          </div>
          <div>
            <h2 className="text-sm font-display font-semibold text-white">
              Auto-Print Tickets
            </h2>
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <span
            className={`text-xs font-mono font-semibold ${
              settings.autoPrintTicket ? 'text-emerald-400' : 'text-slate-400'
            }`}
          >
            {settings.autoPrintTicket ? 'ON' : 'OFF'}
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={Boolean(settings.autoPrintTicket)}
            aria-label="Auto-Print Generated Tickets"
            disabled={busyId === 'auto-print'}
            onClick={() => void handleToggleAutoPrint()}
            className={`relative inline-flex h-6 w-11 items-center rounded-lg border transition-colors cursor-pointer disabled:opacity-50 ${
              settings.autoPrintTicket
                ? 'bg-emerald-600 border-emerald-400/50'
                : 'bg-[#060A08] border-white/20'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded bg-white transition-transform ${
                settings.autoPrintTicket ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
          <button
            type="button"
            onClick={() => setShowPinUpdater((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/15 hover:bg-white/5 text-xs text-slate-200 cursor-pointer"
          >
            <KeyRound className="w-3.5 h-3.5 text-cyan-300" />
            <span>PIN</span>
          </button>
        </div>
      </section>

      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={(e) => void handleCreateDraw(e)}
          className="lg:col-span-7 rounded-xl border border-white/10 bg-[#0D1512] p-6 space-y-4"
        >
          <div className="flex items-center gap-2">
            <Plus className="w-4 h-4 text-emerald-400" />
            <h2 className="text-base font-display font-semibold text-white">Schedule or Launch Draw</h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <label className="space-y-1.5">
              <span className="text-slate-400 block">Session Title</span>
              <input
                type="text"
                value={drawTitle}
                onChange={(e) => setDrawTitle(e.target.value)}
                required
                className="w-full rounded-lg bg-[#060A08] border border-white/15 px-3 py-2 text-white"
              />
            </label>
            <label className="space-y-1.5">
              <span className="text-slate-400 block">Draw Identifier</span>
              <input
                type="text"
                value={drawCode}
                onChange={(e) => setDrawCode(e.target.value)}
                required
                className="w-full rounded-lg bg-[#060A08] border border-white/15 px-3 py-2 text-white font-mono"
              />
            </label>
            <label className="space-y-1.5">
              <span className="text-slate-400 block">Countdown (Fixed)</span>
              <input
                type="number"
                value={60}
                readOnly
                className="w-full rounded-lg bg-[#060A08] border border-white/15 px-3 py-2 text-white font-mono opacity-80"
              />
            </label>
            <label className="space-y-1.5">
              <span className="text-slate-400 block">Initial Status & Client</span>
              <div className="flex gap-2">
                <select
                  value={initialStatus}
                  onChange={(e) => setInitialStatus(e.target.value as 'scheduled' | 'live')}
                  className="rounded-lg bg-[#060A08] border border-white/15 px-2.5 py-2 text-white flex-1"
                >
                  <option value="live">Live</option>
                  <option value="scheduled">Scheduled</option>
                </select>
                <select
                  value={clientId}
                  onChange={(e) => setClientId(e.target.value)}
                  className="rounded-lg bg-[#060A08] border border-white/15 px-2.5 py-2 text-white flex-1"
                >
                  {clients.length === 0 ? (
                    <option value="client-nexaplay-hq">Main Studio</option>
                  ) : (
                    clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))
                  )}
                </select>
              </div>
            </label>
          </div>

          <button
            type="submit"
            disabled={busyId === 'create'}
            className="px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
          >
            {busyId === 'create' ? 'Creating Draw...' : 'Create Draw Session'}
          </button>
        </form>

        <form
          onSubmit={(e) => void handleSendBroadcast(e)}
          className="lg:col-span-5 rounded-xl border border-white/10 bg-[#0D1512] p-6 space-y-4"
        >
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-[#D4AF37]" />
            <h2 className="text-base font-display font-semibold text-white">Broadcast Notification</h2>
          </div>
          <div className="space-y-3 text-xs">
            <input
              type="text"
              value={notifTitle}
              onChange={(e) => setNotifTitle(e.target.value)}
              placeholder="Announcement title"
              required
              className="w-full rounded-lg bg-[#060A08] border border-white/15 px-3 py-2 text-white"
            />
            <textarea
              rows={3}
              value={notifMsg}
              onChange={(e) => setNotifMsg(e.target.value)}
              placeholder="Broadcast message to platform terminals..."
              required
              className="w-full rounded-lg bg-[#060A08] border border-white/15 px-3 py-2 text-white"
            />
            <button
              type="submit"
              disabled={busyId === 'notif'}
              className="px-4 py-2 rounded-lg bg-[#D4AF37] hover:bg-[#E5C158] text-slate-950 font-bold cursor-pointer"
            >
              Publish Broadcast
            </button>
          </div>
        </form>
      </section>

      {/* Verified Manual Ball Entry with Duplicate-Number Guard */}
      {activeDraws.length > 0 && (
        <section className="rounded-xl border border-white/10 bg-[#0D1512] p-5 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Hash className="w-4 h-4 text-emerald-400" />
              <h2 className="text-sm font-display font-semibold text-white">
                Manual Ball
              </h2>
            </div>
          </div>

          <form
            onSubmit={(e) => void handleManualBallSubmit(e)}
            className="flex flex-wrap items-center gap-2.5 text-xs"
          >
            <select
              value={targetManualDraw?.id || ''}
              onChange={(e) => setManualDrawId(e.target.value)}
              className="rounded-lg bg-[#060A08] border border-white/15 px-3 py-2 text-white"
            >
              {activeDraws.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.drawCode} ({d.drawnNumbers.length}/20)
                </option>
              ))}
            </select>
            <input
              type="number"
              min={1}
              max={80}
              value={manualBallInput}
              onChange={(e) => setManualBallInput(e.target.value)}
              placeholder="1–80"
              required
              className="w-24 rounded-lg bg-[#060A08] border border-white/15 px-3 py-2 text-white font-mono"
            />
            <button
              type="submit"
              disabled={busyId === 'manual'}
              className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
            >
              Record Ball
            </button>
          </form>
        </section>
      )}

      {/* Active Draw Operations Table */}
      <section className="rounded-xl border border-white/10 bg-[#0D1512] overflow-hidden">
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
          <h2 className="text-base font-display font-semibold text-white">Live Draw Operations</h2>
          <span className="text-xs text-slate-400 tabular-nums">
            {tickets.length} Total Tickets Across Sessions
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-white/10 text-slate-400">
              <tr>
                <th className="py-3 px-4 font-medium">Draw ID</th>
                <th className="py-3 px-4 font-medium">Title</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-4 font-medium">Numbers</th>
                <th className="py-3 px-4 font-medium text-right">Operator Controls</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {draws.map((d) => (
                <tr key={d.id} className="hover:bg-white/[0.02]">
                  <td className="py-3 px-4 font-mono text-emerald-300 tabular-nums">{d.drawCode}</td>
                  <td className="py-3 px-4 text-white font-medium">{d.title}</td>
                  <td className="py-3 px-4 capitalize text-slate-300">{d.status}</td>
                  <td className="py-3 px-4 font-mono text-slate-300 tabular-nums">
                    {d.drawnNumbers.length} / 20
                  </td>
                  <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                    {(d.status === 'scheduled' || d.status === 'live') && profile && (
                      <>
                        {d.status === 'scheduled' && (
                          <button
                            type="button"
                            onClick={() => {
                              playSoundCue('draw_start', { dedupeKey: `draw-start-${d.id}` });
                              setErrorMsg(null);
                              void updateDrawStatus(profile, d.id, d.drawCode, 'live').catch((err) => {
                                setErrorMsg(err instanceof Error ? err.message : 'Unable to start draw.');
                              });
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600/20 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-600/30 cursor-pointer"
                          >
                            <Play className="w-3 h-3" />
                            <span>Go Live</span>
                          </button>
                        )}
                        {d.drawnNumbers.length < 20 && (
                          <>
                            <button
                              type="button"
                              disabled={busyId === d.id}
                              onClick={async () => {
                                setBusyId(d.id);
                                setErrorMsg(null);
                                try {
                                  const res = await drawNextBallForLiveDraw(profile, d, { allowEarlyManual: true });
                                  setStatusMessage(
                                    res.completed
                                      ? `Drew #${res.numberDrawn} (20/20) for ${d.drawCode} · Server validated & credited ${(res.totalPayoutCards ?? 0).toLocaleString()} Cards across ${res.creditedUsersCount ?? 0} account(s).`
                                      : `Drew #${res.numberDrawn} for ${d.drawCode}.`
                                  );
                                } catch (err) {
                                  setErrorMsg(err instanceof Error ? err.message : 'Unable to draw next number.');
                                } finally {
                                  setBusyId(null);
                                }
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 text-white hover:bg-emerald-500 cursor-pointer"
                            >
                              <Zap className="w-3 h-3" />
                              <span>Draw +1</span>
                            </button>
                            <button
                              type="button"
                              disabled={busyId === d.id}
                              onClick={async () => {
                                setBusyId(d.id);
                                setErrorMsg(null);
                                try {
                                  const res = await drawBatchNumbersForLiveDraw(profile, d, 5);
                                  setStatusMessage(
                                    res.completed
                                      ? `Drew ${res.numbersDrawn.join(', ')} (20/20) for ${d.drawCode} · Server validated & credited ${(res.totalPayoutCards ?? 0).toLocaleString()} Cards across ${res.creditedUsersCount ?? 0} account(s).`
                                      : `Drew ${res.numbersDrawn.length} balls (${res.numbersDrawn.join(', ')}) for ${d.drawCode}.`
                                  );
                                } catch (err) {
                                  setErrorMsg(err instanceof Error ? err.message : 'Unable to draw batch numbers.');
                                } finally {
                                  setBusyId(null);
                                }
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-900/60 border border-emerald-500/40 text-emerald-200 hover:bg-emerald-800/70 cursor-pointer"
                            >
                              <span>Draw +5</span>
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          disabled={busyId === d.id}
                          onClick={async () => {
                            setBusyId(d.id);
                            setErrorMsg(null);
                            try {
                              const summary = await completeAndVerifyDraw(profile, d);
                              setStatusMessage(
                                `Server-validated ${d.drawCode}: ${summary.matchedTicketsCount} matched, ${summary.totalPayoutCards.toLocaleString()} Cards credited to ${summary.creditedUsersCount} account(s).`
                              );
                            } catch (err) {
                              setErrorMsg(err instanceof Error ? err.message : 'Failed to validate and settle draw.');
                            } finally {
                              setBusyId(null);
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#D4AF37] text-slate-950 font-semibold hover:bg-[#E5C158] cursor-pointer"
                        >
                          <CheckCircle2 className="w-3 h-3" />
                          <span>Complete & Verify</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setErrorMsg(null);
                            void updateDrawStatus(profile, d.id, d.drawCode, 'cancelled').catch((err) => {
                              setErrorMsg(err instanceof Error ? err.message : 'Unable to cancel draw.');
                            });
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-white/15 text-slate-300 hover:bg-white/5 cursor-pointer"
                        >
                          <XCircle className="w-3 h-3" />
                          <span>Cancel</span>
                        </button>
                      </>
                    )}
                    {d.status === 'completed' && (
                      <span className="text-slate-500">Verified · {d.matchedOutcomes} matches</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      </>
      )}

      {/* Ticket Records Oversight */}
      {adminTab === 'tickets' && (
      <section className="rounded-xl border border-white/10 bg-[#0D1512] overflow-hidden">
        <div className="px-5 py-4 border-b border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Ticket className="w-4 h-4 text-[#D4AF37]" />
            <h2 className="text-base font-display font-semibold text-white">Ticket Records Oversight</h2>
          </div>
          <input
            type="text"
            value={ticketQuery}
            onChange={(e) => setTicketQuery(e.target.value)}
            placeholder="Filter ticket, draw, or holder..."
            className="rounded-lg bg-[#060A08] border border-white/15 px-3 py-1.5 text-xs text-white placeholder:text-slate-500"
          />
        </div>
        {filteredTickets.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-400">No ticket records match your search.</div>
        ) : (
          <div className="overflow-x-auto max-h-[300px] overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/10 text-slate-400">
                <tr>
                  <th className="py-3 px-4 font-medium">Ticket ID</th>
                  <th className="py-3 px-4 font-medium">Holder</th>
                  <th className="py-3 px-4 font-medium">Draw ID</th>
                  <th className="py-3 px-4 font-medium">Spots</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium">Outcome</th>
                  <th className="py-3 px-4 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {filteredTickets.map((t) => (
                  <tr key={t.id} className="hover:bg-white/[0.02]">
                    <td className="py-2.5 px-4 font-mono text-emerald-300 tabular-nums">{t.ticketCode}</td>
                    <td className="py-2.5 px-4 text-white">{t.username}</td>
                    <td className="py-2.5 px-4 font-mono text-slate-300 tabular-nums">{t.drawCode}</td>
                    <td className="py-2.5 px-4 text-slate-300 tabular-nums">{t.spotCount}</td>
                    <td className="py-2.5 px-4 capitalize text-slate-300">{t.status}</td>
                    <td className="py-2.5 px-4 text-slate-200">{t.outcomeLabel}</td>
                    <td className="py-2.5 px-4 text-right">
                      {t.status === 'active' &&
                      profile &&
                      (() => {
                        const linked = draws.find((d) => d.id === t.drawId || d.drawCode === t.drawCode);
                        return Boolean(
                          linked &&
                            (linked.status === 'scheduled' || linked.status === 'live') &&
                            linked.drawnNumbers.length === 0
                        );
                      })() ? (
                        <button
                          type="button"
                          disabled={busyId === t.id}
                          onClick={async () => {
                            setBusyId(t.id);
                            setErrorMsg(null);
                            try {
                              await voidDigitalTicket(profile, t);
                              setStatusMessage(`Voided & refunded ticket ${t.ticketCode}.`);
                            } catch (err) {
                              setErrorMsg(err instanceof Error ? err.message : 'Unable to void ticket.');
                            } finally {
                              setBusyId(null);
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-white/15 hover:bg-white/5 text-slate-300 cursor-pointer disabled:opacity-45"
                        >
                          <Ban className="w-3 h-3 text-amber-400" />
                          <span>Void</span>
                        </button>
                      ) : (
                        <span className="text-slate-500">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      )}

      {/* Persistent 50% House Profit & Pool Control Ledger */}
      {adminTab === 'ledger' && (
        <HouseProfitControlPanel
          draws={draws}
          results={results}
          tickets={tickets}
          clients={clients}
          scopedTenantId={role === 'owner' ? undefined : scopedTenantId || undefined}
        />
      )}

      {/* Immutable Audit & Activity Logs */}
      {adminTab === 'audit' && <AuditLogPanel />}
    </div>
  );
}
