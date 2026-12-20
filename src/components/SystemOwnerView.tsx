import { useEffect, useState } from 'react';
import {
  Crown,
  Building2,
  KeyRound,
  Palette,
  RefreshCw,
  LifeBuoy,
  ShieldAlert,
  UserCog,
  FileBarChart2,
  Trash2,
  Link2,
  UserCheck,
  UserX,
  ArrowLeft,
  X,
  Copy,
  Check,
  ExternalLink,
  FileDown,
} from 'lucide-react';
import { useNexaPlay } from '../context/NexaPlayContext';
import { downloadHall1to80Pdf } from '../lib/hallSlipPdf';
import {
  buildAdminConsoleLink,
  buildAllBranchLinksText,
  buildApproveLink,
  buildBroadcastLink,
  buildLiveAdminConsoleLink,
  buildLiveApproveLink,
  buildLivePlayerLink,
  buildPlayerLink,
  buildStoreLink,
  buildTvLink,
  copyTextReliable,
  isDevPreviewHost,
  validateShareUrl,
} from '../lib/publicLinks';
import { formatTimestamp } from '../lib/sound';
import { TICKET_COLOR_THEMES, TicketColorThemeId } from '../lib/ticketThemes';
import {
  OWNER_PAYMENT_ACCOUNTS,
  adminUpdateUserAccount,
  createSupportTicket,
  ownerDeleteUserAccount,
  purgeLegacySampleRecords,
  saveClientPlatform,
  saveSoftwareLicense,
  updateClientQuickFields,
  updateLicenseQuickFields,
  updatePlatformSettings,
} from '../services/nexaplayService';
import {
  ClientStatus,
  LicenseStatus,
  LogoVariant,
  SupportPriority,
  UserRole,
} from '../types/nexaplay';
import { NexaPlayLogo } from './NexaPlayLogo';
import { PaymentApprovalCard } from './PaymentApprovalCard';
import { SubTenantCommissionDashboard } from './SubTenantCommissionDashboard';

export function SystemOwnerView() {
  const {
    profile,
    role,
    clients,
    licenses,
    supportTickets,
    settings,
    draws,
    tickets,
    users,
    goBack,
    canGoBack,
    homeSection,
    setActiveSection,
  } = useNexaPlay();

  const [clientName, setClientName] = useState('');
  const [clientRegion, setClientRegion] = useState('');
  const [clientBrand, setClientBrand] = useState('NexaPlayKeno');
  const [clientAdminEmail, setClientAdminEmail] = useState('');
  const [clientStatus, setClientStatus] = useState<ClientStatus>('active');
  const [clientVersion, setClientVersion] = useState(settings.softwareVersion || '2.4.0');
  const [clientCashEtb, setClientCashEtb] = useState(0);
  const [clientInitialCards, setClientInitialCards] = useState(0);
  const [clientCommissionPct, setClientCommissionPct] = useState(15);
  const [purgingSamples, setPurgingSamples] = useState(false);

  const [licClientId, setLicClientId] = useState(clients[0]?.id || 'client-nexaplay-hq');
  const [licKey, setLicKey] = useState(() => `NXP-PRO-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 8999)}`);
  const [licStatus, setLicStatus] = useState<LicenseStatus>('active');
  const [licTerminals, setLicTerminals] = useState(25);
  const [licDays, setLicDays] = useState(365);

  const [brandName, setBrandName] = useState(settings.brandName || 'NexaPlayKeno');
  const [tagline, setTagline] = useState(settings.tagline || 'Digital Draw Entertainment Platform');
  const [logoVariant, setLogoVariant] = useState<LogoVariant>(settings.logoVariant || 'hexagon');
  const [accentColor, setAccentColor] = useState(settings.accentColor || '#10B981');
  const [goldColor, setGoldColor] = useState(settings.goldColor || '#D4AF37');
  const [cardThemeId, setCardThemeId] = useState<TicketColorThemeId>(
    (settings.cardThemeId as TicketColorThemeId) || 'emerald'
  );
  const [requireLinkApproval, setRequireLinkApproval] = useState(
    Boolean(settings.requireLinkApproval)
  );
  const [softwareVersion, setSoftwareVersion] = useState(settings.softwareVersion || '2.4.0');
  const [releaseChannel, setReleaseChannel] = useState(settings.releaseChannel || 'Stable Production');
  const [maintenanceMode, setMaintenanceMode] = useState(Boolean(settings.maintenanceMode));
  const [paymentAccountName, setPaymentAccountName] = useState(
    settings.paymentAccountName || OWNER_PAYMENT_ACCOUNTS.paymentAccountName
  );
  const [paymentAccountNumber, setPaymentAccountNumber] = useState(
    settings.paymentAccountNumber || OWNER_PAYMENT_ACCOUNTS.paymentAccountNumber
  );
  const [paymentAwashName, setPaymentAwashName] = useState(
    settings.paymentAwashName || OWNER_PAYMENT_ACCOUNTS.paymentAwashName
  );
  const [paymentAwashNumber, setPaymentAwashNumber] = useState(
    settings.paymentAwashNumber || OWNER_PAYMENT_ACCOUNTS.paymentAwashNumber
  );
  const [paymentTelebirrName, setPaymentTelebirrName] = useState(
    settings.paymentTelebirrName || OWNER_PAYMENT_ACCOUNTS.paymentTelebirrName
  );
  const [paymentTelebirrNumber, setPaymentTelebirrNumber] = useState(
    settings.paymentTelebirrNumber || OWNER_PAYMENT_ACCOUNTS.paymentTelebirrNumber
  );
  const [paymentInstructions, setPaymentInstructions] = useState(settings.paymentInstructions || '');

  const [supSubject, setSupSubject] = useState('');
  const [supMessage, setSupMessage] = useState('');
  const [supPriority, setSupPriority] = useState<SupportPriority>('normal');
  const [notice, setNotice] = useState<string | null>(null);
  const [selectedLinkClientId, setSelectedLinkClientId] = useState<string>(
    clients[0]?.id || 'client-nexaplay-hq'
  );
  const [copiedLinkKey, setCopiedLinkKey] = useState<string | null>(null);
  const [generatingPdf, setGeneratingPdf] = useState(false);

  useEffect(() => {
    setBrandName(settings.brandName || 'NexaPlayKeno');
    setTagline(settings.tagline || 'Digital Draw Entertainment Platform');
    setLogoVariant(settings.logoVariant || 'hexagon');
    setAccentColor(settings.accentColor || '#10B981');
    setGoldColor(settings.goldColor || '#D4AF37');
    setCardThemeId((settings.cardThemeId as TicketColorThemeId) || 'emerald');
    setRequireLinkApproval(Boolean(settings.requireLinkApproval));
    setSoftwareVersion(settings.softwareVersion || '2.4.0');
    setReleaseChannel(settings.releaseChannel || 'Stable Production');
    setMaintenanceMode(Boolean(settings.maintenanceMode));
    setPaymentAccountName(
      settings.paymentAccountName || OWNER_PAYMENT_ACCOUNTS.paymentAccountName
    );
    setPaymentAccountNumber(
      settings.paymentAccountNumber || OWNER_PAYMENT_ACCOUNTS.paymentAccountNumber
    );
    setPaymentAwashName(settings.paymentAwashName || OWNER_PAYMENT_ACCOUNTS.paymentAwashName);
    setPaymentAwashNumber(
      settings.paymentAwashNumber || OWNER_PAYMENT_ACCOUNTS.paymentAwashNumber
    );
    setPaymentTelebirrName(
      settings.paymentTelebirrName || OWNER_PAYMENT_ACCOUNTS.paymentTelebirrName
    );
    setPaymentTelebirrNumber(
      settings.paymentTelebirrNumber || OWNER_PAYMENT_ACCOUNTS.paymentTelebirrNumber
    );
    setPaymentInstructions(settings.paymentInstructions || '');
  }, [settings]);

  if (role !== 'owner' || !profile) {
    return (
      <div className="rounded-xl border border-[#D4AF37]/30 bg-[#0D1512] p-10 text-center space-y-4 max-w-xl mx-auto mt-10">
        <ShieldAlert className="w-8 h-8 text-[#D4AF37] mx-auto" />
        <h1 className="text-xl font-display font-bold text-white">Owner Access Required</h1>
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

  const handleSaveClient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    try {
      const savedClientId = await saveClientPlatform(profile, {
        name: clientName,
        region: clientRegion,
        brandName: clientBrand,
        accentHex: accentColor,
        status: clientStatus,
        adminEmail: clientAdminEmail,
        softwareVersion: clientVersion,
        initialCashPaidEtb: clientCashEtb,
        initialCards: clientInitialCards,
        commissionRatePercent: clientCommissionPct,
        cardRatePerEtb: 10,
      });
      const savedCards = clientInitialCards;
      setSelectedLinkClientId(savedClientId);
      setClientName('');
      setClientRegion('');
      setClientAdminEmail('');
      setClientCashEtb(0);
      setClientInitialCards(0);
      setNotice(`Buyer saved (${savedCards.toLocaleString()} Cards) — Share Links updated.`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Unable to save buyer client.');
    }
  };

  const handlePurgeSamples = async () => {
    if (!profile) return;
    setPurgingSamples(true);
    try {
      const res = await purgeLegacySampleRecords(profile);
      if (res.removedCount > 0 || res.resetHqWallet) {
        setNotice(
          `Cleaned ${res.removedCount} empty/sample record(s)${res.resetHqWallet ? ' and reset un-funded HQ wallet to 0 Cards' : ''}.`
        );
      } else {
        setNotice('Verified: 0 empty or sample records exist in Firestore.');
      }
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Unable to clean sample records.');
    } finally {
      setPurgingSamples(false);
    }
  };

  const handleSaveLicense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    try {
      const targetClient = clients.find((c) => c.id === licClientId) || clients[0];
      await saveSoftwareLicense(profile, {
        clientId: targetClient?.id || 'client-nexaplay-hq',
        clientName: targetClient?.name || 'NexaPlayKeno Flagship Studio',
        licenseKey: licKey,
        softwareVersion,
        activationStatus: licStatus,
        maxTerminals: licTerminals,
        expiresDays: licDays,
      });
      setLicKey(`NXP-PRO-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 8999)}`);
      setNotice('Software license issued.');
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Unable to save software license.');
    }
  };

  const handleSaveBrandingAndRelease = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    try {
      await updatePlatformSettings(profile, {
        ...settings,
        brandName,
        tagline,
        logoVariant,
        accentColor,
        goldColor,
        cardThemeId,
        requireLinkApproval,
        softwareVersion,
        releaseChannel,
        maintenanceMode,
        paymentAccountName,
        paymentAccountNumber,
        paymentAwashName,
        paymentAwashNumber,
        paymentTelebirrName,
        paymentTelebirrNumber,
        paymentInstructions,
      });
      setNotice('Global colors, logo, CBE/Awash/Telebirr accounts, and release published.');
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Unable to publish settings.');
    }
  };

  const handleCreateSupport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    try {
      const targetClient = clients[0];
      await createSupportTicket(profile, {
        clientId: targetClient?.id || 'client-nexaplay-hq',
        clientName: targetClient?.name || 'NexaPlayKeno HQ',
        subject: supSubject,
        message: supMessage,
        priority: supPriority,
      });
      setSupSubject('');
      setSupMessage('');
      setNotice('Support record logged.');
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Unable to log support record.');
    }
  };

  const activeClientsCount = clients.filter((c) => c.status === 'active').length;
  const activeLicensesCount = licenses.filter((l) => l.activationStatus === 'active').length;
  const openSupportCount =
    supportTickets.filter((s) => {
      const isUncredited =
        (s.subject.startsWith('Player Deposit') || s.subject.startsWith('Card Wallet Refill')) &&
        !s.message.includes('Credited') &&
        !s.message.includes('Rejected');
      return s.status !== 'resolved' || isUncredited;
    }).length + users.filter((u) => u.status === 'pending' && u.role !== 'owner').length;
  const clientAdmins = users.filter((u) => u.role === 'admin' || u.role === 'owner');
  const manageableUsers = users.filter((u) => u.role !== 'owner');

  const resolvedLinkBranchId = selectedLinkClientId || clients[0]?.id || 'client-nexaplay-hq';
  const livePlayerUrl = buildLivePlayerLink(resolvedLinkBranchId);
  const publicPlayerUrl = buildPlayerLink(resolvedLinkBranchId);
  const showLiveSplit = isDevPreviewHost() && livePlayerUrl !== publicPlayerUrl;
  const standaloneLinks = [
    ...(showLiveSplit
      ? [
          {
            key: 'adminLive',
            title: 'Current Working Admin Link (Live Now)',
            url: buildLiveAdminConsoleLink(),
            accent: 'border-[#D4AF37]/60 text-[#FDE68A]',
          },
          {
            key: 'approveLive',
            title: 'Current Working Approve Link (Live Now)',
            url: buildLiveApproveLink(),
            accent: 'border-cyan-400/60 text-cyan-300',
          },
          {
            key: 'playLive',
            title: 'Current Working Player Link (Live Now)',
            url: livePlayerUrl,
            accent: 'border-emerald-400/60 text-emerald-300',
          },
        ]
      : []),
    {
      key: 'player',
      title: showLiveSplit ? 'Public Player Link (After Publish)' : 'Player 1–80 Link',
      url: publicPlayerUrl,
      accent: showLiveSplit ? 'border-amber-400/40 text-amber-300' : 'border-emerald-500/35 text-emerald-300',
    },
    {
      key: 'approve',
      title: showLiveSplit ? 'Payment Approve Link (After Publish)' : 'Payment Approve & Reject Link',
      url: buildApproveLink(),
      accent: 'border-emerald-400/50 text-emerald-300',
    },
    {
      key: 'store',
      title: 'Store Buyer Link',
      url: buildStoreLink(resolvedLinkBranchId),
      accent: 'border-cyan-500/35 text-cyan-300',
    },
    {
      key: 'broadcast',
      title: 'Broadcast TV Link',
      url: buildBroadcastLink(resolvedLinkBranchId),
      accent: 'border-white/15 text-slate-200',
    },
    {
      key: 'tv',
      title: 'Hall TV Link',
      url: buildTvLink(resolvedLinkBranchId),
      accent: 'border-amber-500/35 text-amber-200',
    },
    {
      key: 'admin',
      title: showLiveSplit ? 'Admin Console Link (After Publish)' : 'Admin Console Link',
      url: buildAdminConsoleLink(),
      accent: 'border-[#D4AF37]/40 text-[#FDE68A]',
    },
  ];

  const handleCopyStandaloneLink = async (key: string, url: string) => {
    const allowLive = key === 'playLive' || key === 'adminLive' || key === 'approveLive';
    if (key !== 'all' && !validateShareUrl(url, allowLive)) {
      setNotice('Invalid link detected.');
      return;
    }
    const ok = await copyTextReliable(url);
    if (ok) {
      setCopiedLinkKey(key);
      setNotice(key === 'all' ? 'All branch links copied.' : 'Link copied.');
      window.setTimeout(() => setCopiedLinkKey(null), 2000);
    } else {
      setNotice('Copy blocked.');
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-white/10">
        <div>
          <div className="flex items-center gap-2 text-xs text-[#D4AF37] font-medium">
            <Crown className="w-4 h-4" />
            <span>Owner</span>
          </div>
          <h1 className="text-2xl font-display font-bold text-white mt-1">
            System Owner
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-xs">
          <div>
            <p className="text-slate-400">Clients</p>
            <p className="text-lg font-mono font-bold text-white tabular-nums">{clients.length}</p>
          </div>
          <div>
            <p className="text-slate-400">Licenses</p>
            <p className="text-lg font-mono font-bold text-emerald-400 tabular-nums">{licenses.length}</p>
          </div>
          <div>
            <p className="text-slate-400">Users / Draws</p>
            <p className="text-lg font-mono font-bold text-[#D4AF37] tabular-nums">
              {users.length} / {draws.length}
            </p>
          </div>
          <div className="flex items-center gap-2 ml-2">
            <button
              type="button"
              onClick={() => setActiveSection('approve')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#00A859] hover:brightness-110 text-xs font-bold text-white cursor-pointer"
            >
              <UserCheck className="w-3.5 h-3.5" />
              <span>Approve ({openSupportCount})</span>
            </button>
            <button
              type="button"
              disabled={purgingSamples}
              onClick={() => void handlePurgeSamples()}
              title="Verify & remove empty (0-bet) rounds and legacy sample records from Firestore"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-amber-400/35 bg-amber-500/10 hover:bg-amber-500/20 disabled:opacity-50 text-xs font-semibold text-amber-200 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{purgingSamples ? 'Cleaning...' : 'Clean Empty'}</span>
            </button>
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
              aria-label="Close System Owner"
              className="p-2 rounded-lg border border-white/15 hover:bg-white/5 text-slate-300 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* System Reports Summary */}
      <section className="rounded-xl border border-white/10 bg-[#0D1512] p-5 grid grid-cols-2 sm:grid-cols-5 gap-4 text-xs">
        <div className="space-y-1">
          <div className="flex items-center gap-1.5 text-slate-400">
            <FileBarChart2 className="w-3.5 h-3.5 text-emerald-400" />
            <span>Active Installations</span>
          </div>
          <p className="text-lg font-mono font-bold text-white tabular-nums">
            {activeClientsCount} / {clients.length}
          </p>
        </div>
        <div className="space-y-1">
          <span className="text-slate-400 block">Valid Licenses</span>
          <p className="text-lg font-mono font-bold text-emerald-400 tabular-nums">
            {activeLicensesCount} / {licenses.length}
          </p>
        </div>
        <div className="space-y-1">
          <span className="text-slate-400 block">Client Admins</span>
          <p className="text-lg font-mono font-bold text-white tabular-nums">
            {clientAdmins.length}
          </p>
        </div>
        <div className="space-y-1">
          <span className="text-slate-400 block">Total Tickets Issued</span>
          <p className="text-lg font-mono font-bold text-white tabular-nums">
            {tickets.length}
          </p>
        </div>
        <div className="space-y-1">
          <span className="text-slate-400 block">Open Support Cases</span>
          <p className="text-lg font-mono font-bold text-[#D4AF37] tabular-nums">
            {openSupportCount}
          </p>
        </div>
      </section>

      {/* Standalone Public & Admin Share Links (Zero AI Studio Exposure) */}
      <section className="rounded-xl border border-emerald-500/30 bg-[#0D1512] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
            <Link2 className="w-4 h-4" />
            <span>Share Links</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {clients.length > 0 && (
              <label className="text-xs flex items-center gap-2 shrink-0">
                <span className="text-slate-400">Branch:</span>
                <select
                  value={resolvedLinkBranchId}
                  onChange={(e) => setSelectedLinkClientId(e.target.value)}
                  className="rounded-lg bg-[#060A08] border border-white/15 px-2.5 py-1.5 text-white"
                >
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <button
              type="button"
              onClick={() => {
                const branchObj = clients.find((c) => c.id === resolvedLinkBranchId);
                void handleCopyStandaloneLink(
                  'all',
                  buildAllBranchLinksText({
                    brandName: branchObj?.brandName || settings.brandName || 'NexaPlayKeno',
                    branchName: branchObj?.name || 'Main Hall',
                    clientId: resolvedLinkBranchId,
                  })
                );
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-400/40 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200 text-xs font-semibold cursor-pointer shrink-0 whitespace-nowrap"
            >
              {copiedLinkKey === 'all' ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>{copiedLinkKey === 'all' ? 'Copied All' : 'Copy All'}</span>
            </button>
            <button
              type="button"
              disabled={generatingPdf}
              onClick={async () => {
                setGeneratingPdf(true);
                try {
                  const branchObj = clients.find((c) => c.id === resolvedLinkBranchId);
                  const filename = await downloadHall1to80Pdf({
                    brandName: branchObj?.brandName || settings.brandName || 'NexaPlayKeno',
                    branchName: branchObj?.name || 'Main Hall',
                    playerUrl: buildPlayerLink(resolvedLinkBranchId),
                    pages: 5,
                    accentHex: branchObj?.accentHex || settings.accentColor,
                  });
                  setNotice(`Downloaded ${filename} (20 slips · 1–80 + QR).`);
                } catch (err) {
                  setNotice(err instanceof Error ? err.message : 'Unable to generate PDF.');
                } finally {
                  setGeneratingPdf(false);
                }
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#D4AF37] hover:bg-[#E5C158] disabled:opacity-50 text-slate-950 text-xs font-extrabold cursor-pointer shrink-0 whitespace-nowrap"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>{generatingPdf ? 'Building PDF...' : 'Download 1–80 PDF'}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          {standaloneLinks.map((item) => (
            <div
              key={item.key}
              className={`rounded-lg border bg-[#060A08] p-3.5 space-y-2 ${item.accent}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold">{item.title}</span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleCopyStandaloneLink(item.key, item.url)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white/10 hover:bg-white/15 text-white font-semibold cursor-pointer"
                  >
                    {copiedLinkKey === item.key ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedLinkKey === item.key ? 'Copied' : 'Copy'}</span>
                  </button>
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2 py-1 rounded border border-white/15 hover:bg-white/10 text-slate-200"
                    title="Open standalone app link"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>
              <p className="font-mono text-[11px] text-slate-300 break-all select-all">
                {item.url}
              </p>
            </div>
          ))}
        </div>
      </section>

      {notice && (
        <div className="p-3.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-xs text-emerald-200">
          {notice}
        </div>
      )}

      {/* Multi-Tenant Commission Tracking & Buyer Card Wallet Top-Up Dashboard */}
      <SubTenantCommissionDashboard />

      {/* Client Platforms + Software Licenses */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Clients */}
        <div className="xl:col-span-6 rounded-xl border border-white/10 bg-[#0D1512] p-6 space-y-5">
          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-emerald-400" />
            <h2 className="text-base font-display font-semibold text-white">Client Platform Management</h2>
          </div>

          <form onSubmit={(e) => void handleSaveClient(e)} className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <input
              type="text"
              value={clientName}
              onChange={(e) => setClientName(e.target.value)}
              placeholder="Client Venue / Platform Name"
              required
              className="rounded-lg bg-[#060A08] border border-white/15 px-3 py-2 text-white"
            />
            <input
              type="text"
              value={clientRegion}
              onChange={(e) => setClientRegion(e.target.value)}
              placeholder="Region / Node Location"
              required
              className="rounded-lg bg-[#060A08] border border-white/15 px-3 py-2 text-white"
            />
            <input
              type="text"
              value={clientBrand}
              onChange={(e) => setClientBrand(e.target.value)}
              placeholder="Custom Brand Name"
              required
              className="rounded-lg bg-[#060A08] border border-white/15 px-3 py-2 text-white"
            />
            <input
              type="email"
              value={clientAdminEmail}
              onChange={(e) => setClientAdminEmail(e.target.value)}
              placeholder="Client Admin Email"
              className="rounded-lg bg-[#060A08] border border-white/15 px-3 py-2 text-white"
            />
            <select
              value={clientStatus}
              onChange={(e) => setClientStatus(e.target.value as ClientStatus)}
              className="rounded-lg bg-[#060A08] border border-white/15 px-3 py-2 text-white"
            >
              <option value="active">Active</option>
              <option value="maintenance">Maintenance</option>
              <option value="suspended">Suspended</option>
            </select>
            <input
              type="text"
              value={clientVersion}
              onChange={(e) => setClientVersion(e.target.value)}
              placeholder="Software Version"
              required
              className="rounded-lg bg-[#060A08] border border-white/15 px-3 py-2 text-white font-mono"
            />
            <label className="space-y-1">
              <span className="text-[11px] text-slate-400 block">Cash Paid (ETB)</span>
              <input
                type="number"
                min={0}
                step={500}
                value={clientCashEtb}
                onChange={(e) => {
                  const cash = Math.max(0, Number(e.target.value) || 0);
                  setClientCashEtb(cash);
                  setClientInitialCards(cash * 10);
                }}
                className="w-full rounded-lg bg-[#060A08] border border-white/15 px-3 py-2 text-white font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-slate-400 block">Initial Wallet Cards</span>
              <input
                type="number"
                min={0}
                step={1000}
                value={clientInitialCards}
                onChange={(e) => setClientInitialCards(Math.max(0, Number(e.target.value) || 0))}
                className="w-full rounded-lg bg-[#060A08] border border-emerald-500/35 px-3 py-2 text-emerald-300 font-mono font-bold"
              />
            </label>
            <label className="space-y-1 sm:col-span-2">
              <span className="text-[11px] text-slate-400 block">Platform Commission Rate (%)</span>
              <input
                type="number"
                min={0}
                max={100}
                value={clientCommissionPct}
                onChange={(e) => setClientCommissionPct(Math.max(0, Math.min(100, Number(e.target.value) || 0)))}
                className="w-full rounded-lg bg-[#060A08] border border-white/15 px-3 py-2 text-[#D4AF37] font-mono"
              />
            </label>
            <button
              type="submit"
              className="sm:col-span-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
            >
              Provision Buyer Account & Load Cards
            </button>
          </form>

          <div className="divide-y divide-white/5 border-t border-white/10 pt-2 max-h-[260px] overflow-y-auto">
            {clients.map((c) => (
              <div key={c.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                <div className="min-w-0">
                  <p className="font-semibold text-white truncate">
                    {c.name} <span className="text-slate-400 font-normal">· {c.region}</span>
                  </p>
                  <p className="text-slate-400 mt-0.5 truncate">
                    Wallet: <span className="font-mono font-bold text-emerald-300">{(c.cardBalance ?? 0).toLocaleString()} Cards</span> · Comm: {c.commissionRatePercent ?? 15}% · Admin: {c.adminEmail || 'Unassigned'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopyStandaloneLink(`cli-store-${c.id}`, buildStoreLink(c.id))
                    }
                    className="inline-flex items-center gap-1 px-2 py-1 rounded border border-cyan-500/35 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-200 cursor-pointer"
                  >
                    {copiedLinkKey === `cli-store-${c.id}` ? (
                      <Check className="w-3 h-3" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                    <span>Store Link</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopyStandaloneLink(`cli-play-${c.id}`, buildPlayerLink(c.id))
                    }
                    className="inline-flex items-center gap-1 px-2 py-1 rounded border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-200 cursor-pointer"
                  >
                    {copiedLinkKey === `cli-play-${c.id}` ? (
                      <Check className="w-3 h-3" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                    <span>Player Link</span>
                  </button>
                  <select
                    value={c.status}
                    onChange={(e) =>
                      void updateClientQuickFields(profile, c, {
                        status: e.target.value as ClientStatus,
                      }).then(() => setNotice(`Updated ${c.name} status.`))
                    }
                    className="rounded bg-[#060A08] border border-white/15 px-2 py-1 text-xs text-white"
                  >
                    <option value="active">Active</option>
                    <option value="maintenance">Maintenance</option>
                    <option value="suspended">Suspended</option>
                  </select>
                  {c.softwareVersion !== softwareVersion && (
                    <button
                      type="button"
                      onClick={() =>
                        void updateClientQuickFields(profile, c, {
                          softwareVersion,
                        }).then(() => setNotice(`Pushed v${softwareVersion} to ${c.name}.`))
                      }
                      className="px-2 py-1 rounded bg-emerald-600/20 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-600/30 cursor-pointer"
                    >
                      Push v{softwareVersion}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Licenses */}
        <div className="xl:col-span-6 rounded-xl border border-white/10 bg-[#0D1512] p-6 space-y-5">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-[#D4AF37]" />
            <h2 className="text-base font-display font-semibold text-white">Software Licenses & Activation</h2>
          </div>

          <form onSubmit={(e) => void handleSaveLicense(e)} className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <select
              value={licClientId}
              onChange={(e) => setLicClientId(e.target.value)}
              className="rounded-lg bg-[#060A08] border border-white/15 px-3 py-2 text-white"
            >
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={licKey}
              onChange={(e) => setLicKey(e.target.value)}
              required
              className="rounded-lg bg-[#060A08] border border-white/15 px-3 py-2 text-white font-mono"
            />
            <select
              value={licStatus}
              onChange={(e) => setLicStatus(e.target.value as LicenseStatus)}
              className="rounded-lg bg-[#060A08] border border-white/15 px-3 py-2 text-white"
            >
              <option value="active">Active</option>
              <option value="trial">Trial</option>
              <option value="expired">Expired</option>
              <option value="revoked">Revoked</option>
            </select>
            <div className="flex gap-2">
              <input
                type="number"
                min={1}
                value={licTerminals}
                onChange={(e) => setLicTerminals(Number(e.target.value))}
                placeholder="Terminals"
                className="w-1/2 rounded-lg bg-[#060A08] border border-white/15 px-3 py-2 text-white font-mono"
              />
              <input
                type="number"
                min={1}
                value={licDays}
                onChange={(e) => setLicDays(Number(e.target.value))}
                placeholder="Days"
                className="w-1/2 rounded-lg bg-[#060A08] border border-white/15 px-3 py-2 text-white font-mono"
              />
            </div>
            <button
              type="submit"
              className="sm:col-span-2 px-4 py-2 rounded-lg bg-[#D4AF37] hover:bg-[#E5C158] text-slate-950 font-bold cursor-pointer"
            >
              Issue / Activate License
            </button>
          </form>

          <div className="divide-y divide-white/5 border-t border-white/10 pt-2 max-h-[260px] overflow-y-auto">
            {licenses.map((lic) => (
              <div key={lic.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                <div className="min-w-0">
                  <p className="font-mono font-semibold text-white truncate">{lic.licenseKey}</p>
                  <p className="text-slate-400 mt-0.5 truncate">
                    {lic.clientName} · {lic.maxTerminals} terminals · Expires {formatTimestamp(lic.expiresAt)}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <select
                    value={lic.activationStatus}
                    onChange={(e) =>
                      void updateLicenseQuickFields(profile, lic, {
                        activationStatus: e.target.value as LicenseStatus,
                      }).then(() => setNotice(`License ${lic.licenseKey} updated.`))
                    }
                    className="rounded bg-[#060A08] border border-white/15 px-2 py-1 text-xs text-white"
                  >
                    <option value="active">Active</option>
                    <option value="trial">Trial</option>
                    <option value="expired">Expired</option>
                    <option value="revoked">Revoked</option>
                  </select>
                  <button
                    type="button"
                    onClick={() =>
                      void updateLicenseQuickFields(profile, lic, {
                        activationStatus: 'active',
                        extendDays: 365,
                      }).then(() => setNotice(`Extended ${lic.licenseKey} for 365 days.`))
                    }
                    className="px-2 py-1 rounded border border-white/15 hover:bg-white/5 text-[#D4AF37] cursor-pointer"
                  >
                    +1 Year
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Branding Customization & Software Update Governance */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={(e) => void handleSaveBrandingAndRelease(e)}
          className="lg:col-span-6 rounded-xl border border-white/10 bg-[#0D1512] p-6 space-y-4"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Palette className="w-4 h-4 text-emerald-400" />
              <h2 className="text-base font-display font-semibold text-white">
                Branding, Logo & Software Release Control
              </h2>
            </div>
            <NexaPlayLogo
              brandName={brandName || 'NexaPlayKeno'}
              variant={logoVariant}
              accentColor={accentColor}
              goldColor={goldColor}
              size="sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-slate-400 block">Platform Brand Name</span>
              <input
                type="text"
                value={brandName}
                onChange={(e) => setBrandName(e.target.value)}
                className="w-full rounded-lg bg-[#060A08] border border-white/15 px-3 py-2 text-white"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400 block">Tagline</span>
              <input
                type="text"
                value={tagline}
                onChange={(e) => setTagline(e.target.value)}
                className="w-full rounded-lg bg-[#060A08] border border-white/15 px-3 py-2 text-white"
              />
            </label>
            <div className="sm:col-span-2 space-y-1.5">
              <span className="text-slate-400 block">Logo Emblem Geometry</span>
              <div className="grid grid-cols-3 gap-2">
                {(['hexagon', 'diamond', 'ring'] as const).map((variant) => (
                  <button
                    key={variant}
                    type="button"
                    onClick={() => setLogoVariant(variant)}
                    className={`py-2 px-3 rounded-lg border capitalize font-medium cursor-pointer transition-colors ${
                      logoVariant === variant
                        ? 'bg-emerald-600/25 border-emerald-400 text-white'
                        : 'bg-[#060A08] border-white/15 text-slate-400 hover:text-white'
                    }`}
                  >
                    {variant}
                  </button>
                ))}
              </div>
            </div>
            <label className="space-y-1">
              <span className="text-slate-400 block">Primary Accent Hex (Player & UI)</span>
              <input
                type="color"
                value={accentColor}
                onChange={(e) => setAccentColor(e.target.value)}
                className="w-full h-9 rounded-lg bg-[#060A08] border border-white/15 px-1 py-1 cursor-pointer"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400 block">Royal Gold Hex</span>
              <input
                type="color"
                value={goldColor}
                onChange={(e) => setGoldColor(e.target.value)}
                className="w-full h-9 rounded-lg bg-[#060A08] border border-white/15 px-1 py-1 cursor-pointer"
              />
            </label>

            <div className="sm:col-span-2 space-y-1.5">
              <span className="text-slate-400 block">
                Global Player Link & Ticket Card Theme (Owner Only)
              </span>
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                {TICKET_COLOR_THEMES.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setCardThemeId(t.id);
                      setAccentColor(t.accentHex);
                    }}
                    title={t.name}
                    className={`p-2 rounded-lg border flex flex-col items-center gap-1 cursor-pointer transition-all ${
                      cardThemeId === t.id
                        ? 'border-white bg-white/10 scale-[1.03]'
                        : 'border-white/10 bg-[#060A08] opacity-80 hover:opacity-100'
                    }`}
                  >
                    <span
                      className="w-6 h-6 rounded-full border border-white/30 shadow-sm"
                      style={{ background: t.swatchHex }}
                    />
                    <span className="text-[10px] text-slate-300 truncate max-w-full">
                      {t.name.split(' ')[0]}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <label className="space-y-1">
              <span className="text-slate-400 block">Software Version</span>
              <input
                type="text"
                value={softwareVersion}
                onChange={(e) => setSoftwareVersion(e.target.value)}
                className="w-full rounded-lg bg-[#060A08] border border-white/15 px-3 py-2 text-white font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400 block">Release Channel</span>
              <select
                value={releaseChannel}
                onChange={(e) => setReleaseChannel(e.target.value)}
                className="w-full rounded-lg bg-[#060A08] border border-white/15 px-3 py-2 text-white"
              >
                <option value="Stable Production">Stable Production</option>
                <option value="Long-Term Support">Long-Term Support</option>
                <option value="Preview Channel">Preview Channel</option>
              </select>
            </label>

            <div className="sm:col-span-2 pt-2 border-t border-white/10 space-y-2.5">
              <span className="text-slate-300 font-semibold block">
                Owner Deposit Accounts (CBE Bank · Awash Bank · Telebirr)
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  value={paymentAccountName}
                  onChange={(e) => setPaymentAccountName(e.target.value)}
                  maxLength={100}
                  placeholder="CBE Account Holder"
                  className="w-full rounded-lg bg-[#060A08] border border-white/15 px-3 py-2 text-white placeholder:text-slate-500"
                />
                <input
                  type="text"
                  value={paymentAccountNumber}
                  onChange={(e) => setPaymentAccountNumber(e.target.value)}
                  maxLength={80}
                  placeholder="CBE Bank Account Number"
                  className="w-full rounded-lg bg-[#060A08] border border-[#D4AF37]/35 px-3 py-2 text-[#FDE68A] font-mono placeholder:text-slate-500"
                />
                <input
                  type="text"
                  value={paymentAwashName}
                  onChange={(e) => setPaymentAwashName(e.target.value)}
                  maxLength={100}
                  placeholder="Awash Bank Account Holder"
                  className="w-full rounded-lg bg-[#060A08] border border-white/15 px-3 py-2 text-white placeholder:text-slate-500"
                />
                <input
                  type="text"
                  value={paymentAwashNumber}
                  onChange={(e) => setPaymentAwashNumber(e.target.value)}
                  maxLength={80}
                  placeholder="Awash Bank Account Number"
                  className="w-full rounded-lg bg-[#060A08] border border-[#D4AF37]/35 px-3 py-2 text-[#FDE68A] font-mono placeholder:text-slate-500"
                />
                <input
                  type="text"
                  value={paymentTelebirrName}
                  onChange={(e) => setPaymentTelebirrName(e.target.value)}
                  maxLength={100}
                  placeholder="Telebirr Name"
                  className="w-full rounded-lg bg-[#060A08] border border-white/15 px-3 py-2 text-white placeholder:text-slate-500"
                />
                <input
                  type="text"
                  value={paymentTelebirrNumber}
                  onChange={(e) => setPaymentTelebirrNumber(e.target.value)}
                  maxLength={80}
                  placeholder="Telebirr Phone Number"
                  className="w-full rounded-lg bg-[#060A08] border border-emerald-500/35 px-3 py-2 text-emerald-300 font-mono placeholder:text-slate-500"
                />
              </div>
              <input
                type="text"
                value={paymentInstructions}
                onChange={(e) => setPaymentInstructions(e.target.value)}
                maxLength={240}
                placeholder="Deposit note (optional)"
                className="w-full rounded-lg bg-[#060A08] border border-white/15 px-3 py-2 text-white placeholder:text-slate-500"
              />
            </div>
          </div>

          <label className="flex items-center justify-between pt-2 text-xs text-slate-300">
            <span>Require Owner Approval for New Link Visitors</span>
            <input
              type="checkbox"
              checked={requireLinkApproval}
              onChange={(e) => setRequireLinkApproval(e.target.checked)}
              className="accent-emerald-500 w-4 h-4"
            />
          </label>

          <label className="flex items-center justify-between pt-1 text-xs text-slate-300">
            <span>Global Maintenance Mode</span>
            <input
              type="checkbox"
              checked={maintenanceMode}
              onChange={(e) => setMaintenanceMode(e.target.checked)}
              className="accent-emerald-500 w-4 h-4"
            />
          </label>

          <button
            type="submit"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Apply Global Branding & Release</span>
          </button>
        </form>

        {/* Client Administrator Governance & Support */}
        <div className="lg:col-span-6 space-y-6">
          {/* Link Visitors & Buyer Access Control */}
          <div className="rounded-xl border border-white/10 bg-[#0D1512] p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <UserCog className="w-4 h-4 text-[#D4AF37]" />
                <h2 className="text-base font-display font-semibold text-white">
                  Accounts &amp; Access
                </h2>
              </div>
              <span className="text-[11px] font-mono text-slate-400">
                {manageableUsers.length} account(s)
              </span>
            </div>
            {manageableUsers.length === 0 ? (
              <p className="text-xs text-slate-400">
                No accounts yet.
              </p>
            ) : (
              <div className="divide-y divide-white/5 max-h-[260px] overflow-y-auto">
                {manageableUsers.map((u) => (
                  <div key={u.uid} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2">
                        <p className="font-semibold text-white truncate">{u.displayName}</p>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase ${
                            u.status === 'active'
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : u.status === 'pending'
                                ? 'bg-amber-500/20 text-amber-300'
                                : 'bg-red-500/20 text-red-300'
                          }`}
                        >
                          {u.status}
                        </span>
                      </div>
                      <p className="text-slate-400 font-mono truncate flex items-center gap-1.5">
                        <span>{u.userCode}</span>
                        <span>·</span>
                        <span className="inline-flex items-center gap-1 text-cyan-300">
                          <Link2 className="w-3 h-3" />
                          {u.entryLinkType || 'direct'}
                        </span>
                        {u.entryLinkClientId && <span>({u.entryLinkClientId})</span>}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <select
                        value={u.role}
                        onChange={(e) =>
                          void adminUpdateUserAccount(profile, u.uid, {
                            role: e.target.value as UserRole,
                          })
                            .then(() => setNotice(`Updated ${u.displayName} role to ${e.target.value}.`))
                            .catch((err) =>
                              setNotice(err instanceof Error ? err.message : 'Unable to update role.')
                            )
                        }
                        aria-label={`Role for ${u.displayName}`}
                        className="rounded bg-[#060A08] border border-white/15 px-2 py-1 text-xs text-white"
                      >
                        <option value="user">Player</option>
                        <option value="admin">Store Buyer</option>
                      </select>

                      {clients.length > 0 && (
                        <select
                          value={u.clientId || clients[0].id}
                          onChange={(e) =>
                            void adminUpdateUserAccount(profile, u.uid, {
                              clientId: e.target.value,
                            })
                              .then(() => setNotice(`Assigned ${u.displayName} to selected branch.`))
                              .catch((err) =>
                                setNotice(err instanceof Error ? err.message : 'Unable to update branch.')
                              )
                          }
                          aria-label={`Branch for ${u.displayName}`}
                          className="rounded bg-[#060A08] border border-white/15 px-2 py-1 text-xs text-slate-200 max-w-[140px]"
                        >
                          {clients.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      )}

                      {u.entryLinkType === 'store' && u.role === 'user' && (
                        <button
                          type="button"
                          onClick={() =>
                            void adminUpdateUserAccount(profile, u.uid, {
                              role: 'admin',
                              status: 'active',
                              clientId: u.entryLinkClientId || u.clientId,
                            })
                              .then(() => setNotice(`Activated ${u.displayName} as Store Buyer.`))
                              .catch((err) =>
                                setNotice(err instanceof Error ? err.message : 'Unable to activate Store Buyer.')
                              )
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-cyan-500/20 border border-cyan-400/45 text-cyan-200 hover:bg-cyan-500/30 font-semibold cursor-pointer"
                        >
                          <UserCheck className="w-3.5 h-3.5" />
                          <span>Activate Store</span>
                        </button>
                      )}

                      {u.status !== 'active' ? (
                        <button
                          type="button"
                          onClick={() =>
                            void adminUpdateUserAccount(profile, u.uid, { status: 'active' })
                              .then(() => setNotice(`Approved ${u.displayName}.`))
                              .catch((err) =>
                                setNotice(err instanceof Error ? err.message : 'Unable to approve user.')
                              )
                          }
                          title="Approve access"
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-600/25 border border-emerald-500/40 text-emerald-200 hover:bg-emerald-600/35 cursor-pointer"
                        >
                          <UserCheck className="w-3.5 h-3.5" />
                          <span>Approve</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            void adminUpdateUserAccount(profile, u.uid, { status: 'suspended' })
                              .then(() => setNotice(`Suspended ${u.displayName}.`))
                              .catch((err) =>
                                setNotice(err instanceof Error ? err.message : 'Unable to suspend user.')
                              )
                          }
                          title="Suspend access"
                          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-amber-400/35 text-amber-300 hover:bg-amber-500/10 cursor-pointer"
                        >
                          <UserX className="w-3.5 h-3.5" />
                          <span>Block</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() =>
                          void ownerDeleteUserAccount(profile, u.uid)
                            .then(() => setNotice(`Deleted ${u.displayName} (${u.userCode}).`))
                            .catch((err) =>
                              setNotice(err instanceof Error ? err.message : 'Unable to delete user.')
                            )
                        }
                        title="Permanently delete visitor"
                        aria-label={`Delete ${u.displayName}`}
                        className="p-1.5 rounded border border-red-500/35 text-red-300 hover:bg-red-500/15 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Support Management */}
          <div className="rounded-xl border border-white/10 bg-[#0D1512] p-6 space-y-4">
            <div className="flex items-center gap-2">
              <LifeBuoy className="w-4 h-4 text-[#D4AF37]" />
              <h2 className="text-base font-display font-semibold text-white">Support Management</h2>
            </div>

            <form onSubmit={(e) => void handleCreateSupport(e)} className="space-y-3 text-xs">
              <div className="flex gap-2">
                <input
                  type="text"
                  value={supSubject}
                  onChange={(e) => setSupSubject(e.target.value)}
                  placeholder="Support subject"
                  required
                  className="flex-1 rounded-lg bg-[#060A08] border border-white/15 px-3 py-2 text-white"
                />
                <select
                  value={supPriority}
                  onChange={(e) => setSupPriority(e.target.value as SupportPriority)}
                  className="rounded-lg bg-[#060A08] border border-white/15 px-3 py-2 text-white"
                >
                  <option value="low">Low</option>
                  <option value="normal">Normal</option>
                  <option value="high">High</option>
                  <option value="critical">Critical</option>
                </select>
              </div>
              <textarea
                rows={2}
                value={supMessage}
                onChange={(e) => setSupMessage(e.target.value)}
                placeholder="Client platform request or maintenance note..."
                required
                className="w-full rounded-lg bg-[#060A08] border border-white/15 px-3 py-2 text-white"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-lg border border-white/15 hover:bg-white/5 text-white font-medium cursor-pointer"
              >
                Log Support Case
              </button>
            </form>

            <p className="text-[11px] text-amber-200/90 bg-amber-500/10 border border-amber-400/30 rounded-lg px-3 py-2">
              Authorize or reject incoming player payments below: verify ETB amount &amp; Tx Ref, then tap <strong className="text-emerald-300">Approve</strong> or <strong className="text-rose-300">Reject</strong> beside each person.
            </p>

            <div className="space-y-3.5 border-t border-white/10 pt-3">
              {supportTickets.length === 0 ? (
                <p className="text-xs text-slate-400 py-4 text-center">No cases.</p>
              ) : (
                supportTickets.map((st) => (
                  <PaymentApprovalCard
                    key={st.id}
                    ticket={st}
                    allTickets={supportTickets}
                    actor={profile}
                    role={role}
                    onSuccess={(msg) => setNotice(msg)}
                    onError={(err) => setNotice(err)}
                  />
                ))
              )}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
