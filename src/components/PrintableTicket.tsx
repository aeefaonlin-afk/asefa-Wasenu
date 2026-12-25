import { useMemo, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Printer, FileText, ArrowLeft, CreditCard, Plus, X } from 'lucide-react';
import { useNexaPlay } from '../context/NexaPlayContext';
import { buildPlayerLink } from '../lib/publicLinks';
import { formatTimestamp } from '../lib/sound';
import {
  TICKET_COLOR_THEMES,
  TicketColorTheme,
  TicketColorThemeId,
  getTicketTheme,
} from '../lib/ticketThemes';
import { updatePlatformSettings } from '../services/nexaplayService';
import { DigitalTicket } from '../types/nexaplay';
import { NexaPlayLogo } from './NexaPlayLogo';
import {
  TicketHoloSealSvg,
  TicketSecurityBannerSvg,
  TicketWatermarkPatternSvg,
} from './TicketArtwork';
import { CardPayoutTable } from './CardPayoutTable';

interface PrintableTicketProps {
  ticket?: DigitalTicket | null;
}

type CardPrintFormat = 'cr80' | 'sheet4' | 'pocket' | 'a4' | 'hall80';

export function CompactPassCard({
  ticket,
  theme,
  brandName,
  logoVariant,
  ratePerEtb = 10,
}: {
  ticket: DigitalTicket;
  theme: TicketColorTheme;
  brandName: string;
  logoVariant?: 'hexagon' | 'diamond' | 'ring';
  ratePerEtb?: number;
}) {
  const matchedSet = new Set(ticket.matchedNumbers || []);

  return (
    <div
      style={{ borderColor: theme.cardBorder }}
      className="bg-white text-slate-950 rounded-xl border-2 overflow-hidden shadow-sm flex flex-col justify-between relative"
    >
      {/* Card Header Band with Branded SVG Security Artwork */}
      <div
        style={{ background: theme.headerGradient }}
        className="relative px-4 py-2.5 flex items-center justify-between gap-2 text-white overflow-hidden"
      >
        <TicketSecurityBannerSvg theme={theme} ticketCode={ticket.ticketCode} />
        <div className="relative z-10 flex items-center justify-between gap-2 w-full">
          <NexaPlayLogo
            brandName={brandName}
            variant={logoVariant}
            accentColor={theme.accentHex}
            goldColor={theme.secondaryHex}
            size="sm"
          />
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-white/95">
              {ticket.status}
            </span>
            <TicketHoloSealSvg theme={theme} size={26} />
          </div>
        </div>
      </div>

      {/* Card Body with Guilloché Watermark */}
      <div className="relative p-3.5 flex items-center justify-between gap-3 flex-1">
        <TicketWatermarkPatternSvg theme={theme} />
        <div className="relative z-10 space-y-2 min-w-0 flex-1">
          <div className="grid grid-cols-2 gap-2 text-[10px]">
            <div>
              <p className="text-slate-500">Ticket ID</p>
              <p className="font-mono font-bold text-slate-950 tabular-nums truncate">
                {ticket.ticketCode}
              </p>
            </div>
            <div>
              <p className="text-slate-500">Draw ID</p>
              <p className="font-mono font-bold text-slate-950 tabular-nums truncate">
                {ticket.drawCode}
              </p>
            </div>
          </div>

          {/* Spot Chips */}
          <div className="flex flex-wrap gap-1">
            {ticket.selectedNumbers.map((num) => {
              const isMatch = matchedSet.has(num);
              return (
                <span
                  key={num}
                  style={
                    isMatch
                      ? undefined
                      : { backgroundColor: theme.badgeBg, color: theme.badgeText }
                  }
                  className={`w-6 h-6 rounded font-mono text-[10px] font-bold flex items-center justify-center tabular-nums ${
                    isMatch ? 'bg-[#D4AF37] text-slate-950' : ''
                  }`}
                >
                  {String(num).padStart(2, '0')}
                </span>
              );
            })}
          </div>

          <div className="flex items-center justify-between text-[10px] text-slate-500 pt-0.5">
            <span className="truncate font-medium text-slate-800">{ticket.username}</span>
            <span className="font-semibold" style={{ color: theme.badgeText }}>
              {ticket.outcomeLabel}
            </span>
          </div>
        </div>

        {/* Colored QR Scan Slot */}
        <div
          data-qr-slot="dynamic-ticket-qr"
          style={{ borderColor: theme.qrFrameBorder }}
          className="relative z-10 p-1.5 rounded-lg border-2 bg-white shrink-0"
        >
          <QRCodeSVG
            value={ticket.qrPayload || ticket.ticketCode}
            size={68}
            level="M"
            fgColor={theme.qrFgColor}
            bgColor="#FFFFFF"
          />
        </div>
      </div>

      {/* Printed Payout Breakdown Strip */}
      <div className="relative z-10 px-3 pb-2.5">
        <CardPayoutTable
          selectedNumbers={ticket.selectedNumbers}
          stakeCards={ticket.stakeCards ?? 2}
          ratePerEtb={ratePerEtb}
          matchedCount={matchedSet.size}
          isDrawComplete={ticket.status === 'evaluated'}
          variant="print"
          compact
        />
      </div>
    </div>
  );
}

export function PrintableTicket({ ticket: propTicket }: PrintableTicketProps = {}) {
  const {
    profile,
    role,
    linkEntryType,
    activeClient,
    tickets,
    settings,
    selectedTicketForPrint,
    setSelectedTicketForPrint,
    setActiveSection,
    goBack,
    setNewTicketModalOpen,
  } = useNexaPlay();

  const activeTicket = useMemo(
    () => propTicket || selectedTicketForPrint || null,
    [propTicket, selectedTicketForPrint]
  );

  const [formatMode, setFormatMode] = useState<CardPrintFormat>(
    propTicket || selectedTicketForPrint ? 'cr80' : 'hall80'
  );
  const themeId = (settings.cardThemeId as TicketColorThemeId) || 'emerald';
  const activeTheme = useMemo(() => getTicketTheme(themeId), [themeId]);

  const handleSelectTheme = (id: TicketColorThemeId) => {
    if (role !== 'owner' || !profile) return;
    void updatePlatformSettings(profile, { cardThemeId: id });
  };

  const resolvedTicket = useMemo(
    () => activeTicket || tickets[0] || null,
    [activeTicket, tickets]
  );
  const branchPlayUrl = useMemo(
    () => buildPlayerLink(activeClient?.id || profile?.clientId || 'client-nexaplay-hq'),
    [activeClient?.id, profile?.clientId]
  );
  const rawEffectiveBrand = activeClient?.brandName || settings.brandName || 'NexaPlayKeno';
  const effectiveBrandName =
    rawEffectiveBrand.toLowerCase().replace(/[^a-z0-9]/g, '') === 'nexaplay'
      ? 'NexaPlayKeno'
      : rawEffectiveBrand;
  const effectiveRatePerEtb =
    activeClient?.cardRatePerEtb && activeClient.cardRatePerEtb > 0
      ? activeClient.cardRatePerEtb
      : 10;

  const selectedSet = useMemo(
    () => new Set(resolvedTicket?.selectedNumbers || []),
    [resolvedTicket]
  );
  const matchedSet = useMemo(
    () => new Set(resolvedTicket?.matchedNumbers || []),
    [resolvedTicket]
  );
  const numbers1to80 = useMemo(() => Array.from({ length: 80 }, (_, i) => i + 1), []);

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="space-y-6">
      {/* Clean Screen Toolbar */}
      <div className="no-print flex flex-col xl:flex-row xl:items-center justify-between gap-4 pb-4 border-b border-white/10">
        <div className="flex items-center gap-2.5">
          <CreditCard className="w-5 h-5 text-[#D4AF37]" />
          <div>
            <h1 className="text-xl font-display font-bold text-white">Card Print Studio</h1>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {tickets.length > 0 && !propTicket && formatMode !== 'hall80' && (
            <select
              value={resolvedTicket?.id || ''}
              onChange={(e) => {
                const found = tickets.find((t) => t.id === e.target.value) || null;
                setSelectedTicketForPrint(found);
              }}
              aria-label="Select ticket to print"
              className="rounded-lg bg-[#0D1512] border border-white/15 px-3 py-2 text-xs text-white"
            >
              {tickets.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.ticketCode} · {t.drawCode}
                </option>
              ))}
            </select>
          )}

          {/* QR & Card Color Picker (System Owner Console Only) */}
          {role === 'owner' && linkEntryType !== 'play' && (
            <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0D1512] border border-white/10">
              <span className="text-[11px] text-slate-400 mr-1">Owner Color:</span>
              {TICKET_COLOR_THEMES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => handleSelectTheme(t.id)}
                  title={t.name}
                  aria-label={t.name}
                  style={{ background: t.swatchHex }}
                  className={`w-4 h-4 rounded-full cursor-pointer transition-transform ${
                    themeId === t.id ? 'ring-2 ring-white scale-110' : 'opacity-70 hover:opacity-100'
                  }`}
                />
              ))}
            </div>
          )}

          {/* Card Print Formats */}
          <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#0D1512] border border-white/10">
            {(
              [
                { id: 'hall80', label: '1–80 Slips' },
                { id: 'cr80', label: 'ID Card' },
                { id: 'sheet4', label: '4-Up Cards' },
                { id: 'pocket', label: 'Pocket Card' },
                { id: 'a4', label: 'A4 Sheet' },
              ] as const
            ).map((mode) => (
              <button
                key={mode.id}
                type="button"
                onClick={() => setFormatMode(mode.id)}
                className={`px-2.5 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 ${
                  formatMode === mode.id
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {mode.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => goBack()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/15 hover:bg-white/5 text-xs text-slate-200 cursor-pointer whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back</span>
          </button>

          <button
            type="button"
            onClick={() => setNewTicketModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Ticket</span>
          </button>

          <button
            type="button"
            onClick={handlePrint}
            disabled={formatMode !== 'hall80' && !resolvedTicket}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#D4AF37] hover:bg-[#E5C158] disabled:opacity-45 text-slate-950 text-xs font-bold cursor-pointer whitespace-nowrap"
          >
            <Printer className="w-4 h-4" />
            <span>{formatMode === 'hall80' ? 'Print 1–80 Slips' : 'Print Card'}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSection('ticket')}
            aria-label="Close Card Print Studio"
            className="p-2 rounded-lg border border-white/15 hover:bg-white/5 text-slate-300 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Printable Output */}
      {formatMode === 'hall80' ? (
        <div className="print-only-sheet grid grid-cols-1 md:grid-cols-2 gap-4 max-w-4xl mx-auto">
          {[1, 2, 3, 4].map((slot) => (
            <div
              key={slot}
              style={{ borderColor: activeTheme.cardBorder }}
              className="bg-white text-slate-950 rounded-xl border-2 overflow-hidden shadow-sm p-3.5 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200">
                <div>
                  <p className="font-display text-sm font-extrabold text-slate-950">
                    {effectiveBrandName} · 1–80 Slip #{slot}
                  </p>
                  <p className="text-[10px] text-slate-600">
                    Circle 1–10 numbers &amp; hand to cashier · Or scan QR to play on phone
                  </p>
                </div>
                <div className="p-1 rounded border border-slate-300 bg-white shrink-0">
                  <QRCodeSVG
                    value={branchPlayUrl}
                    size={44}
                    level="M"
                    fgColor={activeTheme.qrFgColor}
                    bgColor="#FFFFFF"
                  />
                </div>
              </div>

              <div className="grid grid-cols-10 gap-1">
                {numbers1to80.map((num) => (
                  <div
                    key={num}
                    className="h-6 rounded border border-slate-300 bg-slate-50 font-mono text-[11px] font-bold text-slate-900 flex items-center justify-center tabular-nums"
                  >
                    {String(num).padStart(2, '0')}
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-3 pt-1 text-[10px] text-slate-600">
                <div className="border-b border-dashed border-slate-400 pb-1">
                  Player Name:
                </div>
                <div className="border-b border-dashed border-slate-400 pb-1">
                  Cash Bet (ETB):
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : !resolvedTicket ? (
        <div className="no-print rounded-xl border border-white/10 bg-[#0D1512] p-12 text-center space-y-3">
          <FileText className="w-8 h-8 text-slate-500 mx-auto" />
          <p className="text-sm font-medium text-white">No Ticket Selected</p>
          <button
            type="button"
            onClick={() => setNewTicketModalOpen(true)}
            className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-medium cursor-pointer"
          >
            Create Digital Ticket
          </button>
        </div>
      ) : formatMode === 'cr80' ? (
        <div className="flex flex-col items-center gap-6 py-2">
          {/* Front CR80 Pass Card */}
          <div className="print-card-cr80 w-full max-w-[400px]">
            <CompactPassCard
              ticket={resolvedTicket}
              theme={activeTheme}
              brandName={effectiveBrandName}
              logoVariant={settings.logoVariant}
              ratePerEtb={effectiveRatePerEtb}
            />
          </div>

          {/* Back CR80 Verification Matrix Card */}
          <div className="print-card-cr80 w-full max-w-[400px] bg-white text-slate-950 rounded-xl border border-slate-300 p-3.5 space-y-2">
            <div className="flex items-center justify-between text-[10px] text-slate-600">
              <span className="font-mono font-bold text-slate-900">{resolvedTicket.ticketCode}</span>
              <span>1–80 Matrix</span>
            </div>
            <div className="grid grid-cols-10 gap-0.5">
              {numbers1to80.map((num) => {
                const isSel = selectedSet.has(num);
                const isMatch = matchedSet.has(num);
                return (
                  <div
                    key={num}
                    style={
                      isSel && !isMatch
                        ? { backgroundColor: activeTheme.accentHex, color: '#FFFFFF' }
                        : undefined
                    }
                    className={`h-4 rounded-[3px] text-[8px] font-mono flex items-center justify-center tabular-nums ${
                      isMatch
                        ? 'bg-[#D4AF37] text-slate-950 font-extrabold'
                        : isSel
                          ? 'font-bold'
                          : 'bg-slate-100 text-slate-400'
                    }`}
                  >
                    {String(num).padStart(2, '0')}
                  </div>
                );
              })}
            </div>
            <p className="text-[9px] text-slate-500 text-center">
              Issued {formatTimestamp(resolvedTicket.createdAt)}
            </p>
          </div>
        </div>
      ) : formatMode === 'sheet4' ? (
        <div className="print-only-sheet grid grid-cols-1 md:grid-cols-2 gap-4 max-w-4xl mx-auto">
          {[0, 1, 2, 3].map((slot) => (
            <CompactPassCard
              key={slot}
              ticket={resolvedTicket}
              theme={activeTheme}
              brandName={effectiveBrandName}
              logoVariant={settings.logoVariant}
              ratePerEtb={effectiveRatePerEtb}
            />
          ))}
        </div>
      ) : (
        <div className="flex justify-center">
          <article
            style={{ borderColor: activeTheme.cardBorder }}
            className={`bg-white text-slate-950 rounded-xl border-2 shadow-xl overflow-hidden ${
              formatMode === 'pocket'
                ? 'print-card-pocket w-full max-w-[400px]'
                : 'print-only-sheet w-full max-w-3xl'
            }`}
          >
            {/* Gradient Card Header with Branded SVG Artwork */}
            <header
              style={{ background: activeTheme.headerGradient }}
              className="relative px-6 py-4 flex items-center justify-between gap-4 text-white overflow-hidden"
            >
              <TicketSecurityBannerSvg theme={activeTheme} ticketCode={resolvedTicket.ticketCode} />
              <div className="relative z-10 flex items-center justify-between gap-4 w-full">
                <NexaPlayLogo
                  brandName={effectiveBrandName}
                  variant={settings.logoVariant}
                  accentColor={activeTheme.accentHex}
                  goldColor={activeTheme.secondaryHex}
                  size={formatMode === 'pocket' ? 'sm' : 'md'}
                />
                <div className="flex items-center gap-2.5">
                  <span className="text-xs font-mono font-bold uppercase">{resolvedTicket.status}</span>
                  <TicketHoloSealSvg theme={activeTheme} size={formatMode === 'pocket' ? 30 : 36} />
                </div>
              </div>
            </header>

            <div className={`relative ${formatMode === 'pocket' ? 'p-5 space-y-4' : 'p-7 space-y-5'}`}>
              <TicketWatermarkPatternSvg theme={activeTheme} />
              <div className="relative z-10 space-y-4">
              {/* Identifiers */}
              <div
                className={`grid ${
                  formatMode === 'pocket' ? 'grid-cols-2 gap-3' : 'grid-cols-2 sm:grid-cols-4 gap-4'
                } pb-4 border-b border-slate-200 text-xs`}
              >
                <div>
                  <p className="text-slate-500">Ticket ID</p>
                  <p className="font-mono font-bold text-slate-950 tabular-nums mt-0.5">
                    {resolvedTicket.ticketCode}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Draw ID</p>
                  <p className="font-mono font-bold text-slate-950 tabular-nums mt-0.5">
                    {resolvedTicket.drawCode}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Holder</p>
                  <p className="font-semibold text-slate-900 mt-0.5 truncate">
                    {resolvedTicket.username}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Issued</p>
                  <p className="font-mono text-slate-800 tabular-nums mt-0.5">
                    {formatTimestamp(resolvedTicket.createdAt)}
                  </p>
                </div>
              </div>

              {/* Selected Spots */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap gap-1.5">
                  {resolvedTicket.selectedNumbers.map((num) => (
                    <span
                      key={num}
                      style={{ backgroundColor: activeTheme.badgeBg, color: activeTheme.badgeText }}
                      className="w-8 h-8 rounded-md font-mono text-xs font-bold flex items-center justify-center tabular-nums"
                    >
                      {String(num).padStart(2, '0')}
                    </span>
                  ))}
                </div>
                <span className="text-xs font-bold" style={{ color: activeTheme.badgeText }}>
                  {resolvedTicket.outcomeLabel}
                </span>
              </div>

              {/* Printed Exact ETB Payout Table */}
              <CardPayoutTable
                selectedNumbers={resolvedTicket.selectedNumbers}
                stakeCards={resolvedTicket.stakeCards ?? 2}
                ratePerEtb={effectiveRatePerEtb}
                matchedCount={matchedSet.size}
                isDrawComplete={resolvedTicket.status === 'evaluated'}
                variant="print"
              />

              {/* 1-80 Verification Grid */}
              <div className="grid grid-cols-10 gap-1 py-3 border-t border-b border-slate-200">
                {numbers1to80.map((num) => {
                  const isSel = selectedSet.has(num);
                  const isMatch = matchedSet.has(num);
                  return (
                    <div
                      key={num}
                      style={
                        isSel && !isMatch
                          ? {
                              backgroundColor: activeTheme.accentHex,
                              borderColor: activeTheme.accentHex,
                              color: '#FFFFFF',
                            }
                          : undefined
                      }
                      className={`h-6 rounded text-[10px] font-mono flex items-center justify-center tabular-nums border ${
                        isMatch
                          ? 'bg-[#D4AF37] text-slate-950 border-slate-900 font-extrabold'
                          : isSel
                            ? 'font-bold'
                            : 'bg-slate-50 text-slate-400 border-slate-200'
                      }`}
                    >
                      {String(num).padStart(2, '0')}
                    </div>
                  );
                })}
              </div>

              {/* Dynamic Colored QR Footer */}
              <footer className="flex items-center justify-between gap-4">
                <div className="text-xs text-slate-600 space-y-0.5">
                  <p className="font-semibold text-slate-900">QR Verification</p>
                  <p className="text-[11px] text-slate-500">
                    {activeTheme.name}
                  </p>
                </div>
                <div
                  data-qr-slot="dynamic-ticket-qr"
                  style={{ borderColor: activeTheme.qrFrameBorder }}
                  className="p-2 border-2 rounded-lg bg-white shrink-0"
                >
                  <QRCodeSVG
                    value={resolvedTicket.qrPayload || resolvedTicket.ticketCode}
                    size={formatMode === 'pocket' ? 74 : 92}
                    level="M"
                    fgColor={activeTheme.qrFgColor}
                    bgColor="#FFFFFF"
                  />
                </div>
              </footer>
              </div>
            </div>
          </article>
        </div>
      )}
    </div>
  );
}

export default PrintableTicket;
