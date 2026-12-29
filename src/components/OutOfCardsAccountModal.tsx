import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowLeft,
  ArrowUpFromLine,
  Check,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  Crown,
  HelpCircle,
  ImagePlus,
  Landmark,
  LogOut,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Store,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { useNexaPlay } from '../context/NexaPlayContext';
import { auth } from '../lib/firebase';
import {
  OWNER_PAYMENT_ACCOUNTS,
  createSupportTicket,
  submitPlayerDepositNotice,
  submitWalletWithdrawRequest,
  topUpClientCardWallet,
} from '../services/nexaplayService';
import {
  getPaymentRefFormatHint,
  validateBankTransactionRef,
} from '../lib/paymentRefValidation';
import {
  ReceiptVerificationResult,
  compressReceiptImageToBase64,
} from '../lib/receiptVerification';
import { ClientPlatform } from '../types/nexaplay';

interface OutOfCardsAccountModalProps {
  open: boolean;
  onClose: () => void;
  targetBranch: ClientPlatform | null;
  stakeCards: number;
  initialTab?: 'deposit' | 'withdraw';
  onQuickTopUpDone?: () => void;
}

type PaymentMethodId = 'telebirr' | 'cbe' | 'awash';

export function OutOfCardsAccountModal({
  open,
  onClose,
  targetBranch,
  stakeCards,
  initialTab = 'deposit',
  onQuickTopUpDone,
}: OutOfCardsAccountModalProps) {
  const {
    profile,
    role,
    linkEntryType,
    playerPreviewMode,
    settings,
    supportTickets,
    clients,
    setActiveSection,
    triggerRefresh,
    signOutUser,
  } = useNexaPlay();

  const [tab, setTab] = useState<'deposit' | 'withdraw'>(initialTab);
  const [selectedChannel, setSelectedChannel] = useState<PaymentMethodId>('telebirr');
  const [copiedAccount, setCopiedAccount] = useState(false);
  const [showHowTo, setShowHowTo] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(19 * 60 + 59);

  const [loadingTopUp, setLoadingTopUp] = useState<number | null>(null);
  const [requestCashEtb, setRequestCashEtb] = useState<number>(1000);
  const [playerDepositEtb, setPlayerDepositEtb] = useState<number>(100);
  const [depositRef, setDepositRef] = useState<string>('');
  const [withdrawEtb, setWithdrawEtb] = useState<number>(50);
  const [withdrawAccount, setWithdrawAccount] = useState<string>('');
  const [sendingRequest, setSendingRequest] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submittedConfirmation, setSubmittedConfirmation] = useState<{
    kind: 'deposit' | 'withdraw';
    amountEtb: number;
    channel: string;
    detailLabel: string;
    detailValue: string;
  } | null>(null);

  // Real payment screenshot verification state
  const [screenshotPreviewUrl, setScreenshotPreviewUrl] = useState<string | null>(null);
  const [verifyingScreenshot, setVerifyingScreenshot] = useState(false);
  const [screenshotResult, setScreenshotResult] = useState<ReceiptVerificationResult | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const actionLockRef = useRef(false);
  const verifyLockRef = useRef(false);

  const resetScreenshotVerification = () => {
    setScreenshotPreviewUrl(null);
    setScreenshotResult(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    setErrorMessage(null);
    setStatusMessage(null);
    setSubmittedConfirmation(null);
    setSecondsLeft(19 * 60 + 59);
    resetScreenshotVerification();
  }, [open, initialTab]);

  useEffect(() => {
    if (!open || tab !== 'deposit') return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [open, tab]);

  const myRecentRequests = useMemo(() => {
    if (!profile?.uid) return [];
    return supportTickets
      .filter(
        (st) =>
          st.submittedByUid === profile.uid &&
          (st.subject.startsWith('Player Deposit') || st.subject.startsWith('Player Withdraw'))
      )
      .slice(0, 4);
  }, [supportTickets, profile?.uid]);

  if (!open) return null;

  const isOwnerDirect = role === 'owner' && linkEntryType === 'direct' && !playerPreviewMode;
  const isStoreAdmin =
    role === 'admin' &&
    !playerPreviewMode &&
    linkEntryType !== 'play' &&
    linkEntryType !== 'tv' &&
    linkEntryType !== 'broadcast';

  const resolvedBranch: ClientPlatform = targetBranch ||
    clients[0] || {
      id: profile?.clientId || 'client-nexaplay-hq',
      name: 'NexaPlay HQ',
      region: 'ET',
      brandName: settings.brandName || 'NexaPlayKeno',
      status: 'active',
      softwareVersion: '2.4.0',
      cardBalance: 0,
      cardRatePerEtb: 10,
      createdAt: null,
      updatedAt: null,
    };

  const cardBalance = resolvedBranch.cardBalance ?? 0;
  const ratePerEtb = resolvedBranch.cardRatePerEtb ?? 10;
  const personalCards = profile?.rewardBalance ?? 0;
  const personalEtb = ratePerEtb > 0 ? personalCards / ratePerEtb : personalCards;
  const maxWithdrawEtb = Math.floor(personalEtb);

  const channelConfigs: Record<
    PaymentMethodId,
    {
      id: PaymentMethodId;
      label: string;
      shortLabel: string;
      appName: string;
      step2Action: string;
      accountLabel: string;
      holder: string;
      account: string;
      placeholder: string;
    }
  > = {
    telebirr: {
      id: 'telebirr',
      label: 'Telebirr P2P',
      shortLabel: 'Telebirr',
      appName: 'Telebirr app',
      step2Action: 'Send Money to Individual',
      accountLabel: 'Mobile number',
      holder: settings.paymentTelebirrName?.trim() || OWNER_PAYMENT_ACCOUNTS.paymentTelebirrName,
      account:
        settings.paymentTelebirrNumber?.trim() || OWNER_PAYMENT_ACCOUNTS.paymentTelebirrNumber,
      placeholder: '09...',
    },
    cbe: {
      id: 'cbe',
      label: 'CBE Bank',
      shortLabel: 'CBE',
      appName: 'CBE Mobile / Birr',
      step2Action: 'Transfer to CBE Account',
      accountLabel: 'Account number',
      holder: settings.paymentAccountName?.trim() || OWNER_PAYMENT_ACCOUNTS.paymentAccountName,
      account: settings.paymentAccountNumber?.trim() || OWNER_PAYMENT_ACCOUNTS.paymentAccountNumber,
      placeholder: '1000...',
    },
    awash: {
      id: 'awash',
      label: 'Awash Bank',
      shortLabel: 'Awash',
      appName: 'AwashBirr app',
      step2Action: 'Transfer to Awash Account',
      accountLabel: 'Account number',
      holder: settings.paymentAwashName?.trim() || OWNER_PAYMENT_ACCOUNTS.paymentAwashName,
      account: settings.paymentAwashNumber?.trim() || OWNER_PAYMENT_ACCOUNTS.paymentAwashNumber,
      placeholder: '013...',
    },
  };

  const activeChannel = channelConfigs[selectedChannel];
  const timerMins = Math.floor(secondsLeft / 60);
  const timerSecs = secondsLeft % 60;
  const formattedTimer = `${String(timerMins).padStart(2, '0')}:${String(timerSecs).padStart(2, '0')}`;

  const handleCopyAccount = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedAccount(true);
      window.setTimeout(() => setCopiedAccount(false), 1800);
    } catch {
      setErrorMessage('Copy failed. Please copy the number manually.');
    }
  };

  const handlePasteTo = async (setter: (val: string) => void, maxLen = 240) => {
    setErrorMessage(null);
    try {
      const text = await navigator.clipboard.readText();
      if (text && text.trim()) {
        setter(text.trim().slice(0, maxLen));
      } else {
        setErrorMessage('Clipboard is empty.');
      }
    } catch {
      setErrorMessage('Paste blocked by browser. Please long-press input to paste.');
    }
  };

  const handleOwnerTopUp = async (cashEtb: number, cards: number) => {
    if (!profile || !isOwnerDirect || !targetBranch) return;
    setLoadingTopUp(cards);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await topUpClientCardWallet(
        profile,
        targetBranch,
        cashEtb,
        cards,
        'Quick top-up from Wallet modal'
      );
      setStatusMessage(`+${cards.toLocaleString()} Cards loaded.`);
      onQuickTopUpDone?.();
      window.setTimeout(() => {
        setStatusMessage(null);
        onClose();
      }, 650);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Error');
    } finally {
      setLoadingTopUp(null);
    }
  };

  const handleSendRefillRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    const cleanCash = Math.max(100, Math.round(Number(requestCashEtb) || 0));
    const requestedCards = cleanCash * ratePerEtb;
    setSendingRequest(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await createSupportTicket(profile, {
        clientId: resolvedBranch.id,
        clientName: resolvedBranch.name,
        subject: `Card Wallet Refill · ${cleanCash.toLocaleString('en-US')} ETB (${requestedCards.toLocaleString('en-US')} Cards)`,
        message: `${profile.displayName} (${profile.userCode}) on ${resolvedBranch.name} (${cardBalance.toLocaleString('en-US')} left) +${requestedCards.toLocaleString('en-US')} (${cleanCash.toLocaleString('en-US')} ETB).`,
        priority: 'high',
      });
      setStatusMessage(`Refill request (+${cleanCash.toLocaleString()} ETB) sent.`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Error');
    } finally {
      setSendingRequest(false);
    }
  };

  const handleScreenshotSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || verifyLockRef.current) return;
    verifyLockRef.current = true;
    setVerifyingScreenshot(true);
    setScreenshotResult(null);
    setErrorMessage(null);

    try {
      const cleanCash = Math.max(10, Math.round(Number(playerDepositEtb) || 0));
      const { base64, mimeType, previewUrl } = await compressReceiptImageToBase64(file);
      setScreenshotPreviewUrl(previewUrl);

      const currentUser = auth.currentUser;
      if (!currentUser) {
        throw new Error('Please sign in first to verify your payment screenshot.');
      }
      const idToken = await currentUser.getIdToken();
      const res = await fetch('/api/payments/verify-screenshot', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          imageBase64: base64,
          mimeType,
          channel: selectedChannel,
          claimedAmountEtb: cleanCash,
          claimedRef: depositRef.trim() || undefined,
          expectedReceiverName: activeChannel.holder,
          expectedReceiverAccount: activeChannel.account,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as ReceiptVerificationResult;
      if (!res.ok && !Array.isArray(data.checks)) {
        throw new Error(data.reason || 'Screenshot verification failed. Try again.');
      }

      setScreenshotResult(data);
      if (data.approved && data.extracted?.detectedTransactionId) {
        setDepositRef(data.extracted.detectedTransactionId);
      } else if (!data.approved && data.reason) {
        setErrorMessage(data.reason);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to verify screenshot right now.';
      setScreenshotResult({
        approved: false,
        reason: msg,
        summary: 'Verification did not pass.',
        checks: [],
      });
      setErrorMessage(msg);
    } finally {
      verifyLockRef.current = false;
      setVerifyingScreenshot(false);
    }
  };

  const handleSendPlayerDepositNotice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || actionLockRef.current) return;
    const cleanCash = Math.max(10, Math.round(Number(playerDepositEtb) || 0));

    if (!screenshotResult?.approved || !screenshotResult.verifiedTag) {
      setErrorMessage(
        'Upload a real, recent payment screenshot first so the system can verify date, time, amount, and receipt authenticity.'
      );
      return;
    }

    const refCheck = validateBankTransactionRef(depositRef, selectedChannel);
    if (!refCheck.valid) {
      setErrorMessage(
        refCheck.error || `Paste or enter a valid ${activeChannel.shortLabel} transaction code.`
      );
      return;
    }
    actionLockRef.current = true;
    setSendingRequest(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await submitPlayerDepositNotice(
        profile,
        resolvedBranch,
        cleanCash,
        activeChannel.label,
        refCheck.normalizedRef,
        screenshotResult.verifiedTag
      );
      setDepositRef('');
      resetScreenshotVerification();
      setSubmittedConfirmation({
        kind: 'deposit',
        amountEtb: cleanCash,
        channel: activeChannel.label,
        detailLabel: 'Transaction Code',
        detailValue: refCheck.normalizedRef,
      });
      setStatusMessage(null);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Error');
    } finally {
      actionLockRef.current = false;
      setSendingRequest(false);
    }
  };

  const handleSubmitWithdraw = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    const cleanEtb = Math.round(Number(withdrawEtb) || 0);
    if (cleanEtb < 10) {
      setErrorMessage('Minimum withdraw is 10 ETB.');
      return;
    }
    if (cleanEtb > maxWithdrawEtb) {
      setErrorMessage(`Maximum available is ${maxWithdrawEtb} ETB.`);
      return;
    }
    if (withdrawAccount.trim().length < 4) {
      setErrorMessage(`Enter your ${activeChannel.accountLabel}.`);
      return;
    }
    const channelLabel =
      selectedChannel === 'cbe'
        ? 'CBE Bank'
        : selectedChannel === 'awash'
          ? 'Awash Bank'
          : 'Telebirr';

    if (actionLockRef.current) return;
    actionLockRef.current = true;
    setSendingRequest(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const deducted = await submitWalletWithdrawRequest(
        profile,
        resolvedBranch,
        cleanEtb,
        channelLabel,
        withdrawAccount.trim()
      );
      setWithdrawAccount('');
      setSubmittedConfirmation({
        kind: 'withdraw',
        amountEtb: cleanEtb,
        channel: channelLabel,
        detailLabel: 'Remaining Balance',
        detailValue: `${deducted.toLocaleString()} Cards`,
      });
      setStatusMessage(null);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Error');
    } finally {
      actionLockRef.current = false;
      setSendingRequest(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/80 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="p2p-wallet-title"
    >
      <div className="w-full max-w-md rounded-3xl bg-[#F8FAFB] text-slate-900 shadow-2xl overflow-hidden my-auto border border-slate-200">
        {/* Top P2P Header */}
        <div className="bg-white px-4 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onClose}
            aria-label="Back"
            className="w-9 h-9 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-700 cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          <div className="flex items-center gap-1.5 min-w-0">
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-extrabold">
              <Wallet className="w-3.5 h-3.5 text-emerald-600" />
              <span>pay</span>
            </span>
            <h2
              id="p2p-wallet-title"
              className="text-sm font-bold text-slate-900 truncate"
            >
              {activeChannel.label}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close wallet modal"
            className="w-9 h-9 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-600 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Deposit / Withdraw Switcher & Balance */}
        <div className="px-4 pt-3 space-y-3">
          <div className="flex items-center justify-between gap-2 text-xs px-1">
            <span className="font-mono font-bold text-slate-500 truncate">
              ID: {profile?.userCode || '—'}
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <span className="font-mono font-extrabold text-emerald-700 tabular-nums">
                {personalEtb.toFixed(2)} ETB
              </span>
              <button
                type="button"
                onClick={() => triggerRefresh()}
                title="Refresh"
                aria-label="Refresh wallet"
                className="p-1.5 rounded-lg bg-slate-200/80 hover:bg-slate-300/80 text-slate-700 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  void signOutUser();
                }}
                title="Sign Out"
                aria-label="Sign Out"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-[11px] font-semibold text-rose-700 cursor-pointer"
              >
                <LogOut className="w-3 h-3" />
                <span>Sign Out</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-slate-200/80 text-xs font-bold">
            <button
              type="button"
              onClick={() => {
                setTab('deposit');
                setSubmittedConfirmation(null);
                setErrorMessage(null);
                setStatusMessage(null);
              }}
              className={`h-10 rounded-xl inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                tab === 'deposit'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ArrowDownToLine className="w-3.5 h-3.5 text-emerald-600" />
              <span>Deposit</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('withdraw');
                setSubmittedConfirmation(null);
                setErrorMessage(null);
                setStatusMessage(null);
              }}
              className={`h-10 rounded-xl inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                tab === 'withdraw'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ArrowUpFromLine className="w-3.5 h-3.5 text-amber-600" />
              <span>Withdraw</span>
            </button>
          </div>

          {/* Method Switcher Card (Telebirr P2P / CBE / Awash) */}
          <div className="grid grid-cols-3 gap-1.5">
            {(['telebirr', 'cbe', 'awash'] as PaymentMethodId[]).map((id) => {
              const cfg = channelConfigs[id];
              const active = selectedChannel === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setSelectedChannel(id);
                    setCopiedAccount(false);
                    setSubmittedConfirmation(null);
                    resetScreenshotVerification();
                  }}
                  className={`h-11 rounded-2xl border px-2 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                    active
                      ? 'bg-white border-lime-500 text-slate-950 shadow-sm'
                      : 'bg-slate-100 border-slate-200 text-slate-600 hover:bg-white'
                  }`}
                >
                  {id === 'telebirr' ? (
                    <Smartphone className={`w-3.5 h-3.5 ${active ? 'text-lime-600' : 'text-slate-500'}`} />
                  ) : (
                    <Landmark className={`w-3.5 h-3.5 ${active ? 'text-lime-600' : 'text-slate-500'}`} />
                  )}
                  <span className="truncate">{cfg.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="p-4 space-y-3.5 text-xs">
          {submittedConfirmation ? (
            <div className="rounded-2xl border-2 border-emerald-400 bg-emerald-50 p-5 text-center space-y-4">
              <div className="w-16 h-16 rounded-full bg-emerald-500 text-white mx-auto flex items-center justify-center shadow-lg shadow-emerald-500/30">
                <CheckCircle2 className="w-10 h-10" strokeWidth={2.5} />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-lg font-display font-extrabold text-emerald-950">
                  {submittedConfirmation.kind === 'deposit'
                    ? 'Your request was successful!'
                    : 'Your withdrawal was successful!'}
                </h3>
                <p className="text-xs text-emerald-900/90 leading-relaxed">
                  {submittedConfirmation.kind === 'deposit'
                    ? 'Your deposit message has been submitted successfully. Admin will verify your bank receipt and credit your balance shortly.'
                    : 'Your withdrawal message has been submitted successfully. Admin will approve and send your payout shortly.'}
                </p>
              </div>
              <div className="rounded-xl bg-white border border-emerald-200 p-3 text-left space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">Amount</span>
                  <span className="font-mono font-extrabold text-emerald-700">
                    {submittedConfirmation.amountEtb.toLocaleString()} ETB
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">Method</span>
                  <span className="font-bold text-slate-900">{submittedConfirmation.channel}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">{submittedConfirmation.detailLabel}</span>
                  <span className="font-mono font-bold text-slate-900 truncate max-w-[170px]">
                    {submittedConfirmation.detailValue}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100">
                  <span className="text-slate-500">Status</span>
                  <span className="inline-flex items-center gap-1 font-bold text-emerald-700">
                    <Check className="w-3.5 h-3.5" strokeWidth={3} />
                    <span>Submitted — Pending Approval</span>
                  </span>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setSubmittedConfirmation(null)}
                  className="h-11 rounded-xl border border-emerald-300 bg-white hover:bg-emerald-100/60 text-emerald-900 text-xs font-bold cursor-pointer"
                >
                  New Request
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSubmittedConfirmation(null);
                    onClose();
                  }}
                  className="h-11 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          ) : tab === 'deposit' ? (
            <form onSubmit={(e) => void handleSendPlayerDepositNotice(e)} className="space-y-3.5">
              {/* Payment of X ETB + Countdown Pill (Exact Reference Look) */}
              <div className="bg-white rounded-2xl border border-slate-200 p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-baseline gap-2">
                    <span className="text-slate-500 font-medium">Payment of</span>
                    <span className="text-base font-extrabold text-slate-950 font-mono tabular-nums">
                      {playerDepositEtb} ETB
                    </span>
                  </div>
                  <div className="inline-flex items-center gap-1.5 rounded-full bg-slate-950 text-white px-3 py-1 text-[11px] font-mono tabular-nums">
                    <span className="font-bold">{formattedTimer}</span>
                    <span className="text-slate-300 font-sans">Time left</span>
                  </div>
                </div>

                {/* Amount Presets & Input */}
                <div className="grid grid-cols-5 gap-1.5">
                  {[50, 100, 200, 500, 1000].map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => {
                        if (playerDepositEtb !== amt) {
                          setPlayerDepositEtb(amt);
                          resetScreenshotVerification();
                        }
                      }}
                      className={`h-9 rounded-xl font-mono text-xs font-bold border cursor-pointer transition-colors ${
                        playerDepositEtb === amt
                          ? 'bg-lime-400/25 border-lime-500 text-slate-950'
                          : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {amt}
                    </button>
                  ))}
                </div>

                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <label className="flex items-center gap-2 flex-1">
                    <span className="text-[11px] font-semibold text-slate-500 whitespace-nowrap">
                      Amount (ETB)
                    </span>
                    <input
                      type="number"
                      min={10}
                      step={10}
                      value={playerDepositEtb}
                      onChange={(e) => {
                        setPlayerDepositEtb(Math.max(10, Number(e.target.value) || 10));
                        resetScreenshotVerification();
                      }}
                      aria-label="Deposit ETB amount"
                      className="w-24 rounded-xl bg-slate-100 border border-slate-200 px-3 py-1.5 font-mono font-bold text-slate-950 focus:outline-none focus:border-lime-500"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowHowTo((prev) => !prev)}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 hover:text-slate-950 cursor-pointer"
                  >
                    <HelpCircle className="w-3.5 h-3.5 text-lime-600" />
                    <span>How to deposit?</span>
                  </button>
                </div>

                {showHowTo && (
                  <p className="text-[11px] text-slate-600 bg-slate-50 rounded-xl p-2.5 border border-slate-200 leading-relaxed">
                    1. Copy the {activeChannel.accountLabel} below. 2. Open {activeChannel.appName} and transfer {playerDepositEtb} ETB. 3. Paste the Transaction number and press Confirm.
                  </p>
                )}
              </div>

              {/* 3-Step Numbered P2P Deposit Flow */}
              <div className="space-y-3">
                {/* Step 1: Copy Mobile/Account Number */}
                <div className="space-y-2">
                  <div className="flex items-center gap-2.5">
                    <span className="w-6 h-6 rounded-full bg-slate-200 text-slate-800 text-xs font-bold flex items-center justify-center shrink-0">
                      1
                    </span>
                    <span className="text-sm font-semibold text-slate-800">
                      Copy {activeChannel.accountLabel}
                    </span>
                  </div>
                  <div className="rounded-2xl bg-slate-200/70 border border-slate-200 px-4 py-3 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[11px] text-slate-500">
                        {activeChannel.accountLabel} · {activeChannel.holder}
                      </p>
                      <p className="font-mono text-base font-extrabold text-slate-950 tracking-wide truncate">
                        {activeChannel.account}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCopyAccount(activeChannel.account)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-xs font-bold text-slate-800 cursor-pointer shrink-0"
                    >
                      {copiedAccount ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Step 2: Open App Instructions */}
                <div className="flex items-start gap-2.5">
                  <span className="w-6 h-6 rounded-full bg-slate-200 text-slate-800 text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                    2
                  </span>
                  <p className="text-xs sm:text-[13px] font-medium text-slate-800 leading-relaxed">
                    Open {activeChannel.appName} &gt; {activeChannel.step2Action} &gt; Paste the{' '}
                    {activeChannel.accountLabel} &gt; Make the transfer
                  </p>
                </div>

                {/* Step 3: Transaction Number + Paste CTA */}
                <div className="space-y-2">
                  <div className="flex items-start gap-2.5">
                    <span className="w-6 h-6 rounded-full bg-slate-200 text-slate-800 text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                      3
                    </span>
                    <p className="text-xs sm:text-[13px] font-medium text-slate-800 leading-relaxed">
                      Copy the transaction number &gt; Paste a transaction number or link below
                    </p>
                  </div>

                  {(() => {
                    const liveRefCheck = validateBankTransactionRef(depositRef, selectedChannel);
                    const hasRefInput = depositRef.trim().length > 0;
                    return (
                      <div className="space-y-1.5">
                        <div
                          className={`rounded-2xl bg-white border-2 p-2 pl-3.5 flex items-center gap-2 ${
                            hasRefInput && !liveRefCheck.valid
                              ? 'border-red-400 focus-within:border-red-500'
                              : liveRefCheck.valid
                                ? 'border-emerald-500 focus-within:border-emerald-600'
                                : 'border-lime-400 focus-within:border-lime-500'
                          }`}
                        >
                          <div className="flex-1 min-w-0">
                            <label
                              htmlFor="p2p-tx-input"
                              className="block text-[10px] font-semibold text-slate-500"
                            >
                              {selectedChannel === 'cbe'
                                ? 'CBE FT code or receipt link'
                                : selectedChannel === 'awash'
                                  ? 'Awash reference code or link'
                                  : 'Telebirr Tx ID or receipt link'}
                            </label>
                            <input
                              id="p2p-tx-input"
                              type="text"
                              value={depositRef}
                              onChange={(e) => {
                                if (errorMessage) setErrorMessage(null);
                                setDepositRef(e.target.value);
                              }}
                              maxLength={240}
                              placeholder={
                                selectedChannel === 'cbe'
                                  ? 'FT25014ABCD9'
                                  : selectedChannel === 'awash'
                                    ? 'Paste Awash reference...'
                                    : 'CGE48X9P2K'
                              }
                              className="w-full bg-transparent text-sm font-mono font-bold text-slate-950 placeholder:text-slate-400 placeholder:font-sans placeholder:font-normal focus:outline-none"
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => void handlePasteTo(setDepositRef, 240)}
                            className="h-10 px-4 rounded-xl bg-lime-400 hover:bg-lime-300 text-slate-950 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                          >
                            <ClipboardPaste className="w-3.5 h-3.5" />
                            <span>Paste</span>
                          </button>
                        </div>
                        {hasRefInput && !liveRefCheck.valid ? (
                          <p className="text-[11px] font-medium text-red-600 px-1">
                            {liveRefCheck.error}
                          </p>
                        ) : liveRefCheck.valid ? (
                          <p className="text-[11px] font-semibold text-emerald-700 px-1">
                            Code detected:{' '}
                            <span className="font-mono font-extrabold">
                              {liveRefCheck.normalizedRef}
                            </span>
                          </p>
                        ) : (
                          <p className="text-[11px] text-slate-500 px-1">
                            {getPaymentRefFormatHint(selectedChannel)}
                          </p>
                        )}
                      </div>
                    );
                  })()}
                </div>
              </div>

              {/* Step 4: Real Payment Screenshot Verification */}
              <div className="space-y-2">
                <div className="flex items-start gap-2.5">
                  <span className="w-6 h-6 rounded-full bg-slate-200 text-slate-800 text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                    4
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs sm:text-[13px] font-semibold text-slate-900 leading-snug">
                      Upload Real Payment Screenshot (Required)
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Auto-checks receipt authenticity, date, time, amount, receiver &amp; Tx ID.
                    </p>
                  </div>
                </div>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => void handleScreenshotSelected(e)}
                  className="hidden"
                  aria-label="Upload payment screenshot"
                />

                {!screenshotPreviewUrl ? (
                  <button
                    type="button"
                    disabled={verifyingScreenshot}
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full rounded-2xl border-2 border-dashed border-slate-300 hover:border-emerald-500 bg-white px-4 py-4 flex flex-col items-center justify-center gap-1.5 text-slate-700 hover:text-emerald-700 cursor-pointer transition-colors"
                  >
                    <ImagePlus className="w-6 h-6 text-emerald-600" />
                    <span className="text-xs font-bold">
                      Tap to upload {activeChannel.shortLabel} screenshot
                    </span>
                    <span className="text-[10px] text-slate-500">
                      JPG / PNG / WebP · Must show date, time, amount &amp; Tx ID
                    </span>
                  </button>
                ) : (
                  <div className="rounded-2xl border border-slate-200 bg-white p-2.5 space-y-2.5">
                    <div className="flex items-center gap-3">
                      <img
                        src={screenshotPreviewUrl}
                        alt="Uploaded receipt preview"
                        className="w-14 h-16 object-cover rounded-xl border border-slate-200 shrink-0"
                      />
                      <div className="flex-1 min-w-0 space-y-1">
                        {verifyingScreenshot ? (
                          <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-700">
                            <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
                            <span>Verifying receipt, date &amp; time...</span>
                          </div>
                        ) : screenshotResult?.approved ? (
                          <div className="flex items-center gap-1.5 text-xs font-extrabold text-emerald-700">
                            <ShieldCheck className="w-4 h-4 shrink-0" />
                            <span>Real Screenshot Verified!</span>
                          </div>
                        ) : (
                          <div className="flex items-center gap-1.5 text-xs font-extrabold text-rose-700">
                            <ShieldAlert className="w-4 h-4 shrink-0" />
                            <span>Screenshot Rejected</span>
                          </div>
                        )}
                        <p className="text-[10px] text-slate-600 leading-snug">
                          {verifyingScreenshot
                            ? 'Inspecting screenshot authenticity against server time...'
                            : screenshotResult?.summary || screenshotResult?.reason || ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={verifyingScreenshot}
                        onClick={() => resetScreenshotVerification()}
                        title="Remove screenshot"
                        aria-label="Remove screenshot"
                        className="p-2 rounded-xl bg-slate-100 hover:bg-rose-50 text-slate-600 hover:text-rose-600 cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {!verifyingScreenshot && screenshotResult && screenshotResult.checks.length > 0 && (
                      <div className="grid grid-cols-2 gap-1 pt-1 border-t border-slate-100">
                        {screenshotResult.checks.map((chk) => (
                          <div
                            key={chk.key}
                            title={chk.detail}
                            className={`flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-semibold ${
                              chk.passed
                                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                : 'bg-rose-50 text-rose-800 border border-rose-200'
                            }`}
                          >
                            {chk.passed ? (
                              <Check className="w-3 h-3 shrink-0 text-emerald-600" />
                            ) : (
                              <X className="w-3 h-3 shrink-0 text-rose-600" />
                            )}
                            <span className="truncate">{chk.label}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    {!verifyingScreenshot && screenshotResult && !screenshotResult.approved && (
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="w-full h-9 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-800 cursor-pointer"
                      >
                        Upload Another Screenshot
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Bright Lime Confirm Button */}
              <button
                type="submit"
                disabled={sendingRequest || verifyingScreenshot || !screenshotResult?.approved}
                className="w-full h-12 rounded-2xl bg-lime-400 hover:bg-lime-300 disabled:opacity-45 text-slate-950 text-sm font-extrabold tracking-wide cursor-pointer shadow-sm transition-colors"
              >
                {sendingRequest
                  ? 'Sending...'
                  : verifyingScreenshot
                    ? 'Verifying Screenshot...'
                    : !screenshotResult?.approved
                      ? 'Upload & Verify Screenshot First'
                      : 'Confirm Verified Deposit'}
              </button>
            </form>
          ) : (
            /* Guided Withdraw View */
            <form onSubmit={(e) => void handleSubmitWithdraw(e)} className="space-y-3.5">
              <div className="bg-white rounded-2xl border border-slate-200 p-3.5 flex items-center justify-between">
                <div>
                  <p className="text-[11px] text-slate-500 font-medium">Available to withdraw</p>
                  <p className="text-base font-extrabold text-slate-950 font-mono tabular-nums">
                    {personalEtb.toFixed(2)} ETB
                  </p>
                </div>
                <span className="text-[11px] font-mono font-semibold text-emerald-700">
                  Min 10 ETB
                </span>
              </div>

              {/* Step 1: Receive Number */}
              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded-full bg-slate-200 text-slate-800 text-xs font-bold flex items-center justify-center shrink-0">
                    1
                  </span>
                  <span className="text-sm font-semibold text-slate-800">
                    Your {activeChannel.label} {activeChannel.accountLabel}
                  </span>
                </div>
                <div className="rounded-2xl bg-white border-2 border-lime-400 p-2 pl-3.5 flex items-center gap-2">
                  <div className="flex-1 min-w-0">
                    <label
                      htmlFor="p2p-withdraw-acc"
                      className="block text-[10px] font-semibold text-slate-500"
                    >
                      {activeChannel.accountLabel}
                    </label>
                    <input
                      id="p2p-withdraw-acc"
                      type="text"
                      value={withdrawAccount}
                      onChange={(e) => setWithdrawAccount(e.target.value)}
                      maxLength={60}
                      placeholder={activeChannel.placeholder}
                      className="w-full bg-transparent text-sm font-mono font-bold text-slate-950 placeholder:text-slate-400 focus:outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => void handlePasteTo(setWithdrawAccount, 60)}
                    className="h-10 px-4 rounded-xl bg-lime-400 hover:bg-lime-300 text-slate-950 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    <ClipboardPaste className="w-3.5 h-3.5" />
                    <span>Paste</span>
                  </button>
                </div>
              </div>

              {/* Step 2: Withdraw Amount */}
              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded-full bg-slate-200 text-slate-800 text-xs font-bold flex items-center justify-center shrink-0">
                    2
                  </span>
                  <span className="text-sm font-semibold text-slate-800">Withdraw amount (ETB)</span>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={10}
                    max={Math.max(10, maxWithdrawEtb)}
                    step={1}
                    value={withdrawEtb}
                    onChange={(e) => setWithdrawEtb(Math.max(10, Number(e.target.value) || 10))}
                    aria-label="Withdraw ETB amount"
                    className="flex-1 h-11 rounded-2xl bg-white border border-slate-300 px-3.5 font-mono text-sm font-extrabold text-slate-950 focus:outline-none focus:border-lime-500"
                  />
                  <button
                    type="button"
                    onClick={() => setWithdrawEtb(Math.max(10, maxWithdrawEtb))}
                    className="h-11 px-4 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white font-mono text-xs font-bold cursor-pointer"
                  >
                    MAX ({maxWithdrawEtb})
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={sendingRequest || maxWithdrawEtb < 10}
                className="w-full h-12 rounded-2xl bg-lime-400 hover:bg-lime-300 disabled:opacity-45 text-slate-950 text-sm font-extrabold tracking-wide cursor-pointer shadow-sm transition-colors"
              >
                {sendingRequest
                  ? 'Sending...'
                  : maxWithdrawEtb < 10
                    ? 'Min 10 ETB Required'
                    : `Confirm Withdraw · ${withdrawEtb} ETB`}
              </button>
            </form>
          )}

          {/* Operator Quick Tools (Owner / Store Admin only) */}
          {(isOwnerDirect || isStoreAdmin) && targetBranch && (
            <div className="pt-2 border-t border-slate-200 space-y-2">
              {isOwnerDirect && (
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    disabled={loadingTopUp !== null}
                    onClick={() => void handleOwnerTopUp(100, 1000)}
                    className="h-10 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold cursor-pointer"
                  >
                    {loadingTopUp === 1000 ? '...' : '+1,000'}
                  </button>
                  <button
                    type="button"
                    disabled={loadingTopUp !== null}
                    onClick={() => void handleOwnerTopUp(1000, 10000)}
                    className="h-10 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold cursor-pointer"
                  >
                    {loadingTopUp === 10000 ? '...' : '+10,000'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      setActiveSection('owner');
                    }}
                    className="h-10 rounded-xl bg-slate-900 text-white font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Crown className="w-3.5 h-3.5 text-amber-400" />
                    <span>Owner</span>
                  </button>
                </div>
              )}

              {isStoreAdmin && (
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={100}
                    step={100}
                    value={requestCashEtb}
                    onChange={(e) => setRequestCashEtb(Math.max(100, Number(e.target.value) || 100))}
                    aria-label="Store refill ETB"
                    className="w-24 h-10 rounded-xl bg-white border border-slate-300 px-2.5 font-mono font-bold text-slate-900"
                  />
                  <button
                    type="button"
                    disabled={sendingRequest}
                    onClick={(e) => void handleSendRefillRequest(e)}
                    className="flex-1 h-10 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold cursor-pointer"
                  >
                    Store Refill
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      setActiveSection('store');
                    }}
                    className="h-10 px-3 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-900 font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Store className="w-3.5 h-3.5" />
                    <span>Store</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {myRecentRequests.length > 0 && (
            <div className="space-y-1 max-h-24 overflow-y-auto">
              {myRecentRequests.map((req) => {
                const isDepositReq = req.subject.startsWith('Player Deposit');
                const isWithdrawReq = req.subject.startsWith('Player Withdraw');
                const isReqRejected = req.message.includes('Rejected');
                const isReqApproved = isDepositReq
                  ? req.message.includes('Credited')
                  : isWithdrawReq
                    ? req.message.includes('Paid')
                    : req.message.includes('Credited') ||
                      req.message.includes('Paid') ||
                      (req.status === 'resolved' && !isReqRejected);
                return (
                  <div
                    key={req.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white border border-slate-200 text-[11px]"
                  >
                    <span className="truncate text-slate-700 font-mono">{req.subject}</span>
                    <span
                      className={`font-bold shrink-0 ${
                        isReqRejected
                          ? 'text-rose-600'
                          : isReqApproved
                            ? 'text-emerald-600'
                            : 'text-amber-600'
                      }`}
                    >
                      {isReqRejected
                        ? 'Rejected (Stopped)'
                        : isReqApproved
                          ? isWithdrawReq
                            ? 'Approved (Paid)'
                            : 'Approved (Added)'
                          : 'Pending Approval'}
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          {errorMessage && (
            <div className="p-2.5 rounded-xl border border-red-300 bg-red-50 text-red-700 text-xs font-medium">
              {errorMessage}
            </div>
          )}
          {statusMessage && (
            <div className="p-2.5 rounded-xl border border-emerald-300 bg-emerald-50 text-emerald-800 text-xs font-semibold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
              <span>{statusMessage}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
