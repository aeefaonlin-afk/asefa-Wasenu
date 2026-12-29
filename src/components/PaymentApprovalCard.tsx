import { useMemo, useRef, useState } from 'react';
import {
  ArrowUpFromLine,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  FileText,
  Inbox,
  MessageSquare,
  Phone,
  Send,
  ShieldAlert,
  ShieldCheck,
  User,
  Wallet,
  XCircle,
} from 'lucide-react';
import { copyTextReliable } from '../lib/publicLinks';
import { parseVerifiedScreenshotTag } from '../lib/receiptVerification';
import { formatTimestamp } from '../lib/sound';
import {
  approveBranchRefillRequest,
  approvePlayerDepositRequest,
  parseCardsFromSupportTicket,
  parseEtbFromSupportTicket,
  rejectPlayerDepositRequest,
  rejectSupportTicketRequest,
  resolveWithdrawRequest,
  sendAdminPaymentReply,
  updateSupportTicketStatus,
} from '../services/nexaplayService';
import { ClientPlatform, SupportTicket, UserProfile, UserRole } from '../types/nexaplay';

interface PaymentApprovalCardProps {
  ticket: SupportTicket;
  allTickets?: SupportTicket[];
  users?: UserProfile[];
  clients?: ClientPlatform[];
  actor: UserProfile | null;
  role: UserRole;
  onSuccess?: (message: string) => void;
  onError?: (message: string) => void;
}

interface ParsedPaymentInfo {
  kind: 'deposit' | 'withdraw' | 'refill' | 'support';
  channel: string;
  reference: string;
  playerCode: string;
  etbAmount: number;
  cardsAmount: number;
  isDuplicateRef: boolean;
  duplicateIds: string[];
  proofUrls: string[];
  verificationScore: number;
  verificationTone: 'strong' | 'review' | 'warning';
  verificationSummary: string;
}

const REJECT_PRESETS = [
  'Lakk. Reference / Tx sirrii miti',
  'Kaffaltiin baankii/Telebirr hin galle',
  'Lakk. Reference kun duraan itti fayyadameera',
  'Maallaqni ergame fi gaafatame wal hin simu',
  'Herregni fudhattuu sirrii miti',
];

function extractPhoneFromTicketOrUser(
  message: string,
  u: UserProfile | null | undefined
): string {
  const fromMsg = message.match(/(?:\+?251\s?9\d{8}|09\d{8}|07\d{8})/);
  if (fromMsg) return fromMsg[0].replace(/\s+/g, '');
  if (u) {
    const candidate = `${u.username || ''} ${u.displayName || ''}`;
    const fromUser = candidate.match(/(?:\+?251\s?9\d{8}|09\d{8}|07\d{8})/);
    if (fromUser) return fromUser[0].replace(/\s+/g, '');
  }
  return '';
}

function extractSafeHttpsUrls(text: string): string[] {
  const matches = text.match(/https:\/\/[^\s|"'<>]+/gi) || [];
  const valid: string[] = [];
  for (const raw of matches) {
    try {
      const cleaned = raw.replace(/[),.;]+$/, '');
      const parsed = new URL(cleaned);
      if (parsed.protocol === 'https:' && !valid.includes(parsed.toString())) {
        valid.push(parsed.toString());
      }
    } catch {
      // Ignore malformed URLs
    }
  }
  return valid.slice(0, 3);
}

function analyzePaymentTicket(
  ticket: SupportTicket,
  allTickets: SupportTicket[],
  branchRate: number
): ParsedPaymentInfo {
  const isRefill = ticket.subject.startsWith('Card Wallet Refill');
  const isDepositSubject = ticket.subject.startsWith('Player Deposit');
  const isWithdraw = ticket.subject.startsWith('Player Withdraw');
  const cardsAmount = parseCardsFromSupportTicket(ticket, branchRate);
  const etbAmount = parseEtbFromSupportTicket(ticket, branchRate);

  const kind: ParsedPaymentInfo['kind'] =
    isDepositSubject
      ? 'deposit'
      : isWithdraw
        ? 'withdraw'
        : isRefill
          ? 'refill'
          : 'support';

  const msg = ticket.message || '';
  const parts = msg.split('|').map((p) => p.trim());
  const rawChannel = parts[0] || (kind === 'withdraw' ? 'Payout' : 'Payment');
  const channel = rawChannel.replace(/\s+/g, ' ').slice(0, 32);

  const txMatch = msg.match(/(?:^|\|)\s*(?:Tx|Ref|Reference):\s*([^|·\n]+)/i);
  const accMatch = msg.match(/(?:^|\|)\s*(?:Acc|Account):\s*([^|·\n]+)/i);
  const phoneOrCodeMatch =
    msg.match(/\((0\d{8,11}|\+251\d{8,10}|NXP-[A-Z0-9]+)\)/i) ||
    msg.match(/\b(NXP-[A-Z0-9]+)\b/i);

  const reference =
    (txMatch?.[1] || accMatch?.[1] || '').trim() ||
    parts[1]?.trim() ||
    msg.trim();

  const playerCode = phoneOrCodeMatch?.[1] || '';
  const proofUrls = extractSafeHttpsUrls(msg);

  const normalizedRef = reference.toLowerCase();
  const duplicateIds: string[] = [];
  if (kind === 'deposit' && normalizedRef.length >= 3) {
    for (const other of allTickets) {
      if (other.id === ticket.id) continue;
      if (!other.subject.startsWith('Player Deposit')) continue;
      if (other.message.includes('Rejected')) continue;
      const otherTx = other.message
        .match(/(?:^|\|)\s*(?:Tx|Ref|Reference):\s*([^|·\n]+)/i)?.[1]
        ?.trim()
        .toLowerCase();
      if (otherTx && otherTx === normalizedRef) {
        duplicateIds.push(other.id);
      }
    }
  }
  const isDuplicateRef = duplicateIds.length > 0;

  let score = 20;
  if (reference.length >= 4) score += 15;
  if (reference.length >= 8) score += 25;
  if (/\d/.test(reference) && /[a-zA-Z]/.test(reference)) score += 20;
  else if (/^\d{8,}$/.test(reference)) score += 15;
  if (etbAmount > 0 && cardsAmount > 0) score += 15;
  if (isDuplicateRef) score = 15;
  score = Math.max(15, Math.min(95, score));

  if (isDuplicateRef) {
    return {
      kind,
      channel,
      reference,
      playerCode,
      etbAmount,
      cardsAmount,
      isDuplicateRef,
      duplicateIds,
      proofUrls,
      verificationScore: score,
      verificationTone: 'warning',
      verificationSummary: `Of eeggannoo (${score}%): Lakk. Ref kun duraan galmaa'ee jira (${duplicateIds.slice(0, 2).join(', ')}) — osoo hin mirkaneessin dura baankii keessatti ilaalaa!`,
    };
  }

  if (score >= 85) {
    return {
      kind,
      channel,
      reference,
      playerCode,
      etbAmount,
      cardsAmount,
      isDuplicateRef,
      duplicateIds,
      proofUrls,
      verificationScore: score,
      verificationTone: 'strong',
      verificationSummary: `Mirkanaa'e (${score}%): Lakk. Ref sirriitti argameera; maqaa, hammi ETB fi herrega fudhattuu mirkaneessaa.`,
    };
  }

  return {
    kind,
    channel,
    reference,
    playerCode,
    etbAmount,
    cardsAmount,
    isDuplicateRef,
    duplicateIds,
    proofUrls,
    verificationScore: score,
    verificationTone: 'review',
    verificationSummary: `Ilaalaa (${score}%): Ragaa hunda dubbisaa; Lakk. Ref fi hammi ETB baankii/Telebirr wajjin wal bira qabaa.`,
  };
}

export function PaymentApprovalCard({
  ticket,
  allTickets = [],
  users = [],
  clients = [],
  actor,
  role,
  onSuccess,
  onError,
}: PaymentApprovalCardProps) {
  const [busyAction, setBusyAction] = useState<'approve' | 'reject' | 'reply' | null>(null);
  const [confirmStep, setConfirmStep] = useState<'none' | 'approve' | 'reject'>('none');
  const [rejectReason, setRejectReason] = useState('');
  const [replyOpen, setReplyOpen] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [copiedRef, setCopiedRef] = useState(false);
  const [copiedId, setCopiedId] = useState(false);
  const [cardError, setCardError] = useState<string | null>(null);
  const actionLockRef = useRef(false);

  const verifiedScreenshot = useMemo(
    () => parseVerifiedScreenshotTag(ticket.message || ''),
    [ticket.message]
  );

  const matchedClient = useMemo(
    () => clients.find((c) => c.id === ticket.clientId) || null,
    [clients, ticket.clientId]
  );
  const branchRate =
    matchedClient?.cardRatePerEtb && matchedClient.cardRatePerEtb > 0
      ? matchedClient.cardRatePerEtb
      : 10;
  const matchedPlayer = useMemo(
    () => users.find((u) => u.uid === ticket.submittedByUid) || null,
    [users, ticket.submittedByUid]
  );
  const playerPhone = useMemo(
    () => extractPhoneFromTicketOrUser(ticket.message || '', matchedPlayer),
    [ticket.message, matchedPlayer]
  );

  const parsed = useMemo(
    () => analyzePaymentTicket(ticket, allTickets, branchRate),
    [ticket, allTickets, branchRate]
  );

  const isResolved =
    ticket.status === 'resolved' &&
    !(
      (parsed.kind === 'deposit' || parsed.kind === 'refill') &&
      !ticket.message.includes('Credited') &&
      !ticket.message.includes('Rejected')
    );
  const isRejected = isResolved && ticket.message.includes('Rejected');

  const handleCopyRef = async () => {
    const ok = await copyTextReliable(parsed.reference);
    if (ok) {
      setCopiedRef(true);
      window.setTimeout(() => setCopiedRef(false), 1800);
    }
  };

  const handleCopyId = async () => {
    const ok = await copyTextReliable(ticket.id);
    if (ok) {
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 1800);
    }
  };

  const handleConfirmApprove = async () => {
    if (!actor || busyAction || actionLockRef.current) return;
    actionLockRef.current = true;
    setBusyAction('approve');
    setCardError(null);
    try {
      if (parsed.kind === 'deposit') {
        const nextBal = await approvePlayerDepositRequest(actor, ticket);
        const amountAddedLabel =
          parsed.etbAmount > 0
            ? `${parsed.etbAmount.toLocaleString()} ETB (+${parsed.cardsAmount.toLocaleString()} Cards)`
            : `+${parsed.cardsAmount.toLocaleString()} Cards`;
        onSuccess?.(
          `Approved ${amountAddedLabel} for ${ticket.submittedByName} (Balance: ${nextBal.toLocaleString()} Cards).`
        );
      } else if (parsed.kind === 'withdraw') {
        await resolveWithdrawRequest(actor, ticket, 'approve');
        onSuccess?.(`Approved withdraw payout for ${ticket.submittedByName}.`);
      } else if (parsed.kind === 'refill') {
        const res = await approveBranchRefillRequest(actor, ticket);
        onSuccess?.(
          `Credited +${res.cardsAdded.toLocaleString()} Cards to ${res.clientName} (Balance: ${res.newBalance.toLocaleString()}).`
        );
      } else {
        await updateSupportTicketStatus(actor, ticket.id, 'resolved');
        onSuccess?.(`Approved request for ${ticket.submittedByName}.`);
      }
      setConfirmStep('none');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to approve request.';
      setCardError(msg);
      onError?.(msg);
    } finally {
      actionLockRef.current = false;
      setBusyAction(null);
    }
  };

  const handleConfirmReject = async () => {
    if (!actor || busyAction) return;
    setBusyAction('reject');
    setCardError(null);
    const finalReason = rejectReason.trim() || 'Payment proof not verified';
    try {
      if (parsed.kind === 'deposit') {
        await rejectPlayerDepositRequest(actor, ticket, finalReason);
        onSuccess?.(`Rejected deposit from ${ticket.submittedByName} (${finalReason}).`);
      } else if (parsed.kind === 'withdraw') {
        await resolveWithdrawRequest(actor, ticket, 'reject', finalReason);
        onSuccess?.(`Rejected & refunded withdraw to ${ticket.submittedByName} (${finalReason}).`);
      } else {
        await rejectSupportTicketRequest(actor, ticket, finalReason);
        onSuccess?.(`Rejected request from ${ticket.submittedByName} (${finalReason}).`);
      }
      setConfirmStep('none');
      setRejectReason('');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reject request.';
      setCardError(msg);
      onError?.(msg);
    } finally {
      setBusyAction(null);
    }
  };

  const handleSendReply = async () => {
    if (!actor || busyAction || replyText.trim().length < 2) return;
    setBusyAction('reply');
    setCardError(null);
    try {
      await sendAdminPaymentReply(actor, ticket, replyText);
      onSuccess?.(`Reply sent to ${ticket.submittedByName}.`);
      setReplyText('');
      setReplyOpen(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to send reply.';
      setCardError(msg);
      onError?.(msg);
    } finally {
      setBusyAction(null);
    }
  };

  const headerTypeLabel =
    parsed.kind === 'deposit'
      ? `DEPOSIT · ${parsed.channel.toUpperCase()}`
      : parsed.kind === 'withdraw'
        ? `WITHDRAW · ${parsed.channel.toUpperCase()}`
        : parsed.kind === 'refill'
          ? `BRANCH REFILL · ${parsed.channel.toUpperCase()}`
          : ticket.subject.toUpperCase();

  const cardBorderClass = isResolved
    ? isRejected
      ? 'border border-rose-500/45 bg-[#0C172B]'
      : 'border border-emerald-500/45 bg-[#0B1C23]'
    : parsed.isDuplicateRef
      ? 'border-2 border-rose-500 bg-[#1B1018] shadow-xl'
      : 'border-2 border-[#EAB308] bg-[#0B182E] shadow-xl';

  const verificationBoxClass =
    parsed.verificationTone === 'strong'
      ? 'border-emerald-500/45 bg-[#0E261F]'
      : parsed.verificationTone === 'warning'
        ? 'border-rose-500/55 bg-[#2A131A]'
        : 'border-[#A16E24]/70 bg-[#251B11]';

  const playerBalanceCards = matchedPlayer?.rewardBalance ?? 0;
  const playerBalanceEtb = playerBalanceCards / branchRate;

  return (
    <article className={`rounded-2xl p-4 sm:p-5 space-y-3.5 text-xs ${cardBorderClass}`}>
      {/* Header Row: Kind/Channel + Player on Left, ETB & Cards Amount on Right */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5 text-xs font-extrabold tracking-wide text-[#FBBF24]">
            {parsed.kind === 'withdraw' ? (
              <ArrowUpFromLine className="w-3.5 h-3.5 shrink-0" />
            ) : parsed.kind === 'refill' ? (
              <Wallet className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <Inbox className="w-3.5 h-3.5 shrink-0" />
            )}
            <span className="truncate">{headerTypeLabel}</span>
            {ticket.priority === 'high' && !isResolved && (
              <span className="px-1.5 py-0.5 rounded bg-rose-500/20 border border-rose-400/40 text-[10px] font-bold text-rose-200 uppercase">
                High
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-baseline gap-2">
            <h3 className="text-lg font-display font-extrabold text-white leading-tight">
              {ticket.submittedByName}
            </h3>
            {(matchedPlayer?.userCode || parsed.playerCode) && (
              <span className="font-mono text-xs text-slate-300">
                ({matchedPlayer?.userCode || parsed.playerCode})
              </span>
            )}
          </div>
        </div>

        <div className="text-right shrink-0 pt-0.5 space-y-0.5">
          {parsed.etbAmount > 0 ? (
            <p className="text-2xl font-mono font-extrabold text-[#FBBF24] tabular-nums leading-none whitespace-nowrap">
              {parsed.etbAmount.toLocaleString()} ETB
            </p>
          ) : parsed.cardsAmount > 0 ? (
            <p className="text-lg font-mono font-extrabold text-[#FBBF24] tabular-nums leading-none whitespace-nowrap">
              {parsed.cardsAmount.toLocaleString()} Cards
            </p>
          ) : (
            <p className="text-sm font-bold text-[#FBBF24] uppercase">{ticket.priority}</p>
          )}
          {parsed.etbAmount > 0 && parsed.cardsAmount > 0 && (
            <p className="font-mono text-[11px] font-semibold text-emerald-300 tabular-nums">
              {parsed.cardsAmount.toLocaleString()} Cards
            </p>
          )}
        </div>
      </div>

      {/* Complete Metadata Grid (Branch, Ticket ID, Time, Phone/Wallet Snapshot) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 rounded-xl bg-[#070E1C]/80 border border-white/10 p-3 text-[11px]">
        <div className="flex items-center gap-2 min-w-0">
          <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <span className="text-slate-400">Branch:</span>
          <span className="font-semibold text-white truncate">
            {matchedClient?.name || ticket.clientName || ticket.clientId}
          </span>
        </div>
        <div className="flex items-center gap-2 min-w-0">
          <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <span className="text-slate-400">Submitted:</span>
          <span className="font-mono text-slate-200 truncate">
            {formatTimestamp(ticket.createdAt)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span className="text-slate-400">ID:</span>
            <span className="font-mono text-slate-200 truncate">{ticket.id}</span>
          </div>
          <button
            type="button"
            onClick={() => void handleCopyId()}
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white/5 hover:bg-white/15 text-[10px] text-slate-300 cursor-pointer shrink-0"
            title="Copy Ticket ID"
          >
            {copiedId ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
          </button>
        </div>
        {(playerPhone || matchedPlayer) && (
          <div className="flex items-center gap-2 min-w-0">
            {playerPhone ? (
              <Phone className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            ) : (
              <User className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            )}
            <span className="text-slate-400">{playerPhone ? 'Phone:' : 'Status:'}</span>
            <span className="font-mono text-white truncate">
              {playerPhone || matchedPlayer?.status || '—'}
            </span>
          </div>
        )}
        {matchedPlayer && (
          <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-white/10">
            <span className="text-slate-400">
              Current Wallet:{' '}
              <strong className="font-mono text-emerald-300">
                {playerBalanceEtb.toLocaleString(undefined, { maximumFractionDigits: 2 })} ETB
              </strong>{' '}
              <span className="font-mono text-slate-300">
                ({playerBalanceCards.toLocaleString()} Cards)
              </span>
            </span>
            <span className="text-[10px] font-mono uppercase text-slate-300">
              Account: {matchedPlayer.status}
            </span>
          </div>
        )}
      </div>

      {/* Reference / Payout Account Box with One-Click Copy */}
      <div className="rounded-xl bg-[#070E1C] border border-white/15 px-4 py-3 flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <p className="text-xs font-bold text-[#FBBF24]">
            {parsed.kind === 'withdraw' ? 'Payout Account / Reference:' : 'Transaction Reference / SMS:'}
          </p>
          <p className="font-mono text-sm font-bold text-white break-all select-all">
            {parsed.reference}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleCopyRef()}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-bold text-white cursor-pointer shrink-0"
        >
          {copiedRef ? (
            <>
              <Check className="w-3.5 h-3.5 text-emerald-400" />
              <span className="text-emerald-300">Copied</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>

      {/* Complete Verbatim Proof Message (NEVER truncated!) */}
      <div className="rounded-xl bg-[#050B16] border border-white/10 px-4 py-3 space-y-1.5">
        <p className="text-[11px] font-bold text-slate-300">
          Full Proof &amp; Details Submitted by Player
        </p>
        <p className="font-semibold text-[11px] text-slate-200">{ticket.subject}</p>
        <p className="font-mono text-[11px] text-slate-300 whitespace-pre-wrap break-words leading-relaxed select-all">
          {ticket.message || '—'}
        </p>
        {parsed.proofUrls.length > 0 && (
          <div className="flex flex-wrap gap-2 pt-1.5">
            {parsed.proofUrls.map((url) => (
              <a
                key={url}
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-[11px] font-bold text-sky-200"
              >
                <ExternalLink className="w-3 h-3" />
                <span>Open Receipt Link</span>
              </a>
            ))}
          </div>
        )}
      </div>

      {/* SMS / Duplicate Verification Box */}
      {(parsed.kind === 'deposit' || parsed.kind === 'withdraw') && (
        <div className={`rounded-xl border px-4 py-3 space-y-1.5 ${verificationBoxClass}`}>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#FBBF24]">
              {parsed.verificationTone === 'warning' ? (
                <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
              ) : (
                <ShieldCheck className="w-4 h-4 text-[#FBBF24] shrink-0" />
              )}
              <span>{parsed.isDuplicateRef ? 'Duplicate Reference Alert' : 'Verification Check'}</span>
            </div>
            <span className="font-mono text-xs font-extrabold text-white tabular-nums">
              {parsed.verificationScore}%
            </span>
          </div>
          <p className="text-xs text-slate-200 leading-relaxed">{parsed.verificationSummary}</p>
          {verifiedScreenshot && (
            <div className="mt-1.5 inline-flex flex-wrap items-center gap-1.5 rounded-lg border border-emerald-400/45 bg-emerald-500/20 px-2.5 py-1 text-[11px] font-bold text-emerald-200">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
              <span>Real Screenshot Verified</span>
              <span className="font-mono font-normal text-emerald-100/90">
                · {verifiedScreenshot.dateTimeText}
                {verifiedScreenshot.hashShort ? ` · ${verifiedScreenshot.hashShort}` : ''}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Inline Card Error */}
      {cardError && (
        <div className="rounded-xl border border-rose-500/45 bg-rose-500/15 px-3.5 py-2.5 text-xs font-semibold text-rose-200">
          {cardError}
        </div>
      )}

      {/* History Status Banner */}
      {isResolved && (
        <div
          className={`rounded-xl px-3.5 py-2.5 space-y-1 ${
            isRejected
              ? 'bg-rose-500/15 border border-rose-500/35 text-rose-200'
              : 'bg-emerald-500/15 border border-emerald-500/35 text-emerald-200'
          }`}
        >
          <div className="flex items-center justify-between gap-2 font-bold">
            <span>{isRejected ? 'Rejected' : 'Approved'}</span>
            <span className="font-mono text-[10px] text-slate-300">
              {formatTimestamp(ticket.updatedAt)}
            </span>
          </div>
        </div>
      )}

      {/* Action Buttons with 2-Step Inline Confirm Guard (no window.confirm) */}
      {actor && (
        <div className="space-y-2.5 pt-1">
          {!isResolved && parsed.kind === 'refill' && role !== 'owner' ? (
            <div className="px-3.5 py-2.5 rounded-xl bg-amber-500/20 border border-amber-400/40 text-amber-200 font-bold w-fit">
              Owner Approval Required
            </div>
          ) : (
            !isResolved && (
              <>
                {confirmStep === 'none' && (
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => {
                        setCardError(null);
                        setConfirmStep('approve');
                      }}
                      className="inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] rounded-xl bg-[#10D58B] hover:brightness-110 disabled:opacity-50 text-[#032316] text-sm font-extrabold cursor-pointer whitespace-nowrap shadow-md transition-transform active:scale-[0.98]"
                    >
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>Approve</span>
                    </button>
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => {
                        setCardError(null);
                        setConfirmStep('reject');
                      }}
                      className="inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] rounded-xl bg-[#F40B48] hover:brightness-110 disabled:opacity-50 text-white text-sm font-extrabold cursor-pointer whitespace-nowrap shadow-md transition-transform active:scale-[0.98]"
                    >
                      <XCircle className="w-4 h-4 shrink-0" />
                      <span>Reject</span>
                    </button>
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => setReplyOpen((prev) => !prev)}
                      className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl bg-[#0284C7] hover:bg-[#0369A1] disabled:opacity-50 text-white text-sm font-extrabold cursor-pointer whitespace-nowrap shadow-md"
                    >
                      <MessageSquare className="w-4 h-4 shrink-0" />
                      <span>Reply</span>
                    </button>
                  </div>
                )}

                {confirmStep === 'approve' && (
                  <div className="rounded-xl border border-emerald-400/50 bg-[#0A261C] p-3.5 space-y-2.5">
                    <p className="text-xs font-bold text-emerald-200">
                      {parsed.kind === 'deposit'
                        ? `Confirm crediting ${parsed.etbAmount > 0 ? `${parsed.etbAmount.toLocaleString()} ETB ` : ''}(+${parsed.cardsAmount.toLocaleString()} Cards) to ${ticket.submittedByName}?`
                        : parsed.kind === 'withdraw'
                          ? `Confirm withdraw payout of ${parsed.etbAmount.toLocaleString()} ETB to ${ticket.submittedByName} is PAID?`
                          : `Confirm approving ${ticket.subject} for ${ticket.submittedByName}?`}
                    </p>
                    {parsed.isDuplicateRef && (
                      <p className="text-[11px] font-bold text-rose-300">
                        Warning: Duplicate Ref detected ({parsed.duplicateIds.slice(0, 2).join(', ')}). Double-check before approving.
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => void handleConfirmApprove()}
                        className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] rounded-lg bg-[#10D58B] hover:brightness-110 disabled:opacity-50 text-[#032316] text-xs font-extrabold cursor-pointer"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>{busyAction === 'approve' ? 'Approving...' : 'Confirm Approve'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => setConfirmStep('none')}
                        className="px-3.5 py-2 min-h-[40px] rounded-lg border border-white/20 text-slate-200 hover:bg-white/10 text-xs font-semibold cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                {confirmStep === 'reject' && (
                  <div className="rounded-xl border border-rose-500/55 bg-[#2A1018] p-3.5 space-y-2.5">
                    <p className="text-xs font-bold text-rose-200">
                      {parsed.kind === 'withdraw'
                        ? `Reject withdraw & refund ${parsed.cardsAmount.toLocaleString()} Cards back to ${ticket.submittedByName}?`
                        : `Reject request from ${ticket.submittedByName}? (Select or type reason)`}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {REJECT_PRESETS.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setRejectReason(preset)}
                          className={`px-2 py-1 rounded-lg border text-[11px] cursor-pointer text-left ${
                            rejectReason === preset
                              ? 'bg-rose-500/35 border-rose-300 text-white font-semibold'
                              : 'bg-rose-500/10 border-rose-400/30 text-rose-100 hover:bg-rose-500/20'
                          }`}
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                    <input
                      type="text"
                      value={rejectReason}
                      onChange={(e) => setRejectReason(e.target.value)}
                      maxLength={120}
                      placeholder="Sababa (optional rejection reason)..."
                      className="w-full rounded-lg bg-[#14070B] border border-rose-400/35 px-3 py-2 text-xs text-white placeholder:text-rose-200/50 focus:outline-none focus:border-rose-300"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => void handleConfirmReject()}
                        className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] rounded-lg bg-[#F40B48] hover:brightness-110 disabled:opacity-50 text-white text-xs font-extrabold cursor-pointer"
                      >
                        <XCircle className="w-4 h-4" />
                        <span>{busyAction === 'reject' ? 'Rejecting...' : 'Confirm Reject'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => {
                          setConfirmStep('none');
                          setRejectReason('');
                        }}
                        className="px-3.5 py-2 min-h-[40px] rounded-lg border border-white/20 text-slate-200 hover:bg-white/10 text-xs font-semibold cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </>
            )
          )}

          {isResolved && (
            <div>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => setReplyOpen((prev) => !prev)}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 min-h-[40px] rounded-xl bg-[#0284C7] hover:bg-[#0369A1] disabled:opacity-50 text-white text-xs font-extrabold cursor-pointer whitespace-nowrap shadow-md"
              >
                <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                <span>Send Reply</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Inline Reply Composer */}
      {replyOpen && actor && (
        <div className="rounded-xl border border-sky-400/35 bg-[#061322] p-3 space-y-2.5">
          <div className="flex flex-wrap gap-1.5">
            {[
              'Maaloo lakk. Reference / Tx sirrii ergi.',
              'Kaffaltiin kee ilaallamaa jira, xiqqoo eegi.',
              "Kaffaltiin mirkanaa'ee herrega keetti galeera.",
            ].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setReplyText(preset)}
                className="px-2.5 py-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/30 text-[11px] text-sky-200 cursor-pointer text-left"
              >
                {preset}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={replyText}
              onChange={(e) => setReplyText(e.target.value)}
              placeholder={`Message ${ticket.submittedByName}...`}
              className="flex-1 min-w-0 rounded-lg bg-[#040B14] border border-white/15 px-3 py-2 text-xs text-white focus:outline-none focus:border-sky-400"
            />
            <button
              type="button"
              disabled={busyAction !== null || replyText.trim().length < 2}
              onClick={() => void handleSendReply()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0284C7] hover:bg-[#0369A1] disabled:opacity-50 text-white text-xs font-bold cursor-pointer shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{busyAction === 'reply' ? 'Sending...' : 'Send'}</span>
            </button>
          </div>
        </div>
      )}
    </article>
  );
}
