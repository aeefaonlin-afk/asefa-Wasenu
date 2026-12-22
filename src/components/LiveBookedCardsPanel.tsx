import { useMemo } from 'react';
import { ArrowRightLeft, Layers, Trophy } from 'lucide-react';
import { calculateKenoPayout } from '../lib/sound';
import {
  DigitalTicket,
  DrawRecord,
  PublicBetFeedItem,
  UserProfile,
  UserRole,
} from '../types/nexaplay';

export interface LiveBookedCardItem {
  id: string;
  label: string;
  subLabel: string;
  drawCode: string;
  selectedNumbers: number[];
  matchedNumbers: number[];
  matchCount: number;
  stakeCards: number;
  multiplier: number;
  payoutCards: number;
  isOwn: boolean;
}

interface LiveBookedCardsPanelProps {
  draw: DrawRecord | null;
  draws?: DrawRecord[];
  onSelectDraw?: (drawId: string) => void;
  tickets: DigitalTicket[];
  publicBetFeed: PublicBetFeedItem[];
  role: UserRole;
  linkEntryType?: UserProfile['entryLinkType'];
  accentHex?: string;
  goldHex?: string;
  showDrawnNumbers?: boolean;
  compact?: boolean;
  maxHeightClass?: string;
}

function buildBookedCardsForDraw(
  targetDraw: DrawRecord,
  tickets: DigitalTicket[],
  publicBetFeed: PublicBetFeedItem[],
  isOperatorSession: boolean
): LiveBookedCardItem[] {
  const drawnSet = new Set(targetDraw.drawnNumbers ?? []);
  const drawTickets = tickets.filter(
    (t) =>
      (t.drawId === targetDraw.id || t.drawCode === targetDraw.drawCode) &&
      t.status !== 'voided'
  );
  const drawFeed = publicBetFeed.filter(
    (f) =>
      (f.drawId === targetDraw.id || f.drawCode === targetDraw.drawCode) &&
      f.status !== 'Voided'
  );

  const items: LiveBookedCardItem[] = [];
  const seenCounts = new Map<string, number>();

  drawTickets.forEach((t) => {
    const sig = `${t.selectedNumbers.join('-')}_${t.stakeCards ?? 2}`;
    seenCounts.set(sig, (seenCounts.get(sig) ?? 0) + 1);
    const matched = t.selectedNumbers.filter((n) => drawnSet.has(n));
    const stake = t.stakeCards ?? 2;
    const calc = calculateKenoPayout(t.selectedNumbers.length, matched.length, stake);
    const payoutCards = (t.payoutCards ?? 0) > 0 ? (t.payoutCards ?? 0) : calc.payoutCards;
    const multiplier = (t.payoutMultiplier ?? 0) > 0 ? (t.payoutMultiplier ?? 0) : calc.multiplier;

    items.push({
      id: `tck-${t.id}`,
      label: isOperatorSession ? t.ticketCode : `${t.ticketCode} (You)`,
      subLabel: t.username,
      drawCode: targetDraw.drawCode,
      selectedNumbers: t.selectedNumbers,
      matchedNumbers: matched,
      matchCount: matched.length,
      stakeCards: stake,
      multiplier,
      payoutCards,
      isOwn: true,
    });
  });

  if (isOperatorSession) {
    drawFeed.forEach((f) => {
      if (!Array.isArray(f.selectedNumbers) || f.selectedNumbers.length === 0) return;
      const sig = `${f.selectedNumbers.join('-')}_${f.stakeCards}`;
      const existing = seenCounts.get(sig) ?? 0;
      if (existing > 0) {
        seenCounts.set(sig, existing - 1);
        return;
      }
      const matched = f.selectedNumbers.filter((n) => drawnSet.has(n));
      const calc = calculateKenoPayout(f.selectedNumbers.length, matched.length, f.stakeCards);
      items.push({
        id: `fed-${f.id}`,
        label: f.maskedPlayer,
        subLabel: `${f.selectedNumbers.length} nums`,
        drawCode: targetDraw.drawCode,
        selectedNumbers: f.selectedNumbers,
        matchedNumbers: matched,
        matchCount: matched.length,
        stakeCards: f.stakeCards,
        multiplier: calc.multiplier,
        payoutCards: calc.payoutCards,
        isOwn: false,
      });
    });
  }

  return items.sort(
    (a, b) =>
      b.payoutCards - a.payoutCards ||
      b.matchCount - a.matchCount ||
      b.stakeCards - a.stakeCards
  );
}

export function LiveBookedCardsPanel({
  draw,
  draws = [],
  onSelectDraw,
  tickets,
  publicBetFeed,
  role,
  linkEntryType = 'direct',
  accentHex = '#10B981',
  goldHex = '#D4AF37',
  showDrawnNumbers = false,
  compact = false,
  maxHeightClass = 'max-h-[260px]',
}: LiveBookedCardsPanelProps) {
  const isOperatorSession = (role === 'owner' || role === 'admin') && linkEntryType !== 'play';
  const drawnNumbers = draw?.drawnNumbers ?? [];

  const { activeCards, sourceDraw, isBranchFallback } = useMemo(() => {
    if (!draw) {
      return {
        activeCards: [] as LiveBookedCardItem[],
        sourceDraw: null as DrawRecord | null,
        isBranchFallback: false,
      };
    }

    const primaryCards = buildBookedCardsForDraw(draw, tickets, publicBetFeed, isOperatorSession);
    if (primaryCards.length > 0 || draws.length === 0) {
      return {
        activeCards: primaryCards,
        sourceDraw: draw,
        isBranchFallback: false,
      };
    }

    // Check sibling draws in the same branch so booked cards never appear hidden when a newer round is open
    const branchSiblings = draws
      .filter((d) => d.id !== draw.id && d.clientId === draw.clientId)
      .sort((a, b) => {
        const rank = (s: DrawRecord['status']) => (s === 'live' ? 0 : s === 'scheduled' ? 1 : 2);
        return rank(a.status) - rank(b.status);
      });

    for (const sibling of branchSiblings) {
      const siblingCards = buildBookedCardsForDraw(sibling, tickets, publicBetFeed, isOperatorSession);
      if (siblingCards.length > 0) {
        return {
          activeCards: siblingCards,
          sourceDraw: sibling,
          isBranchFallback: true,
        };
      }
    }

    return {
      activeCards: primaryCards,
      sourceDraw: draw,
      isBranchFallback: false,
    };
  }, [draw, draws, tickets, publicBetFeed, isOperatorSession]);

  if (!draw) return null;

  const effectiveDraw = sourceDraw ?? draw;
  const effectiveDrawnNumbers = effectiveDraw.drawnNumbers ?? [];
  const isDrawFinished = Boolean(
    effectiveDraw.status === 'completed' || effectiveDrawnNumbers.length >= 20
  );

  const totalStakeCards = activeCards.reduce((sum, c) => sum + c.stakeCards, 0);
  const totalWonCards = activeCards.reduce((sum, c) => sum + c.payoutCards, 0);
  const winnersOrHitsCount = activeCards.filter((c) =>
    isDrawFinished ? c.payoutCards > 0 : c.matchCount > 0
  ).length;
  const takenUniqueCount = new Set(activeCards.flatMap((c) => c.selectedNumbers)).size;
  const displayCardCount = isBranchFallback
    ? activeCards.length
    : Math.max(activeCards.length, draw.totalTickets ?? 0);
  const activePlayersCount = new Set(
    activeCards.map((c) => (c.isOwn ? `own:${c.subLabel}` : c.label.toLowerCase()))
  ).size;

  return (
    <section
      className={`rounded-xl border border-white/10 bg-[#081216] ${
        compact ? 'p-3 space-y-2.5' : 'p-3.5 sm:p-4 space-y-3'
      }`}
    >
      {/* Optional Drawn Balls Strip right above the booked cards */}
      {showDrawnNumbers && (
        <div className="space-y-1.5 pb-2 border-b border-white/10">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
            <span className="font-bold text-[#FDE68A]">
              Called Numbers ({drawnNumbers.length}/20) · {draw.drawCode}
            </span>
            <span
              className={
                draw.status === 'completed'
                  ? 'text-amber-300 font-semibold'
                  : 'text-emerald-300 font-semibold'
              }
            >
              {draw.status === 'completed' ? 'Final 20/20' : 'Live Calling'}
            </span>
          </div>
          {drawnNumbers.length === 0 ? (
            <p className="text-[11px] text-slate-400">
              Waiting for balls.
            </p>
          ) : (
            <div className="flex flex-wrap gap-1">
              {drawnNumbers.map((ball, idx) => (
                <span
                  key={ball}
                  className={`w-7 h-6 rounded text-[11px] font-mono font-bold flex items-center justify-center tabular-nums border ${
                    idx === drawnNumbers.length - 1
                      ? 'bg-[#D4AF37] text-slate-950 border-amber-100 font-extrabold shadow'
                      : 'bg-emerald-600/25 text-emerald-200 border-emerald-500/40'
                  }`}
                >
                  {String(ball).padStart(2, '0')}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Booked Cards Count & Total Stake Summary directly below Called Numbers */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-1.5 font-display font-bold text-white">
          <Layers className="w-4 h-4 shrink-0" style={{ color: accentHex }} />
          <span>Booked Cards</span>
        </div>
        <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums">
          <span className="text-slate-200">
            Players: <strong className="text-[#34D399]">{activePlayersCount}</strong>
          </span>
          <span className="text-slate-600">·</span>
          <span className="text-slate-200">
            Cards: <strong className="text-emerald-300">{displayCardCount}</strong>
          </span>
          <span className="text-slate-600">·</span>
          <span className="text-slate-200">
            Total Bet: <strong className="text-[#FDE68A]">{totalStakeCards.toLocaleString()}</strong>
          </span>
          <span className="text-slate-600">·</span>
          <span className="text-slate-300">
            Nums: <strong className="text-amber-300">{takenUniqueCount}/80</strong>
          </span>
          {totalWonCards > 0 && (
            <>
              <span className="text-slate-600">·</span>
              <span className="inline-flex items-center gap-1 text-[#D4AF37] font-bold">
                <Trophy className="w-3 h-3" />
                Won: {totalWonCards.toLocaleString()}
              </span>
            </>
          )}
          {effectiveDrawnNumbers.length > 0 && totalWonCards === 0 && winnersOrHitsCount > 0 && (
            <>
              <span className="text-slate-600">·</span>
              <span className="text-emerald-300 font-semibold">Hits: {winnersOrHitsCount}</span>
            </>
          )}
        </div>
      </div>

      {/* Sibling Branch Round Banner when focused draw has 0 cards but another branch round has active booked cards */}
      {isBranchFallback && sourceDraw && (
        <div className="rounded-lg border border-amber-400/40 bg-amber-500/10 px-2.5 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span className="text-amber-200 font-medium">
            Showing <strong className="font-mono">{activeCards.length}</strong> booked card(s) on{' '}
            <strong className="font-mono">{sourceDraw.drawCode}</strong> ({sourceDraw.status.toUpperCase()}).
          </span>
          {onSelectDraw && (
            <button
              type="button"
              onClick={() => onSelectDraw(sourceDraw.id)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#D4AF37] hover:bg-[#E5C158] text-slate-950 font-bold cursor-pointer"
            >
              <ArrowRightLeft className="w-3 h-3" />
              <span>Switch to {sourceDraw.drawCode}</span>
            </button>
          )}
        </div>
      )}

      {/* Live Booked Cards List */}
      {activeCards.length === 0 ? (
        <p className="text-[11px] text-amber-200/85 py-2">
          Waiting for players to pick numbers 1–80 before starting the draw.
        </p>
      ) : (
        <div className={`space-y-1.5 overflow-y-auto pr-1 ${maxHeightClass}`}>
          {activeCards.slice(0, 40).map((card) => {
            const matchedSet = new Set(card.matchedNumbers);
            const isWinner = card.payoutCards > 0;
            return (
              <div
                key={card.id}
                style={{
                  borderColor: isWinner ? goldHex : `${accentHex}33`,
                }}
                className={`rounded-lg border px-2.5 py-2 space-y-1.5 ${
                  isWinner ? 'bg-[#10241B]' : 'bg-[#0C171C]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
                  <span className="font-bold text-white truncate">
                    {card.label}{' '}
                    <span className="text-slate-400 font-normal">
                      · {card.subLabel}
                      {isBranchFallback ? ` · ${card.drawCode}` : ''}
                    </span>
                  </span>
                  <span className="font-bold shrink-0">
                    <span className="text-slate-200">Bet: {card.stakeCards.toLocaleString()}</span>
                    <span className="text-slate-600 mx-1.5">·</span>
                    <span
                      className={
                        isWinner
                          ? 'text-[#FDE68A]'
                          : isDrawFinished
                            ? 'text-slate-400'
                            : card.matchCount > 0
                              ? 'text-emerald-300'
                              : 'text-amber-300'
                      }
                    >
                      {isWinner
                        ? `Won: ${card.payoutCards.toLocaleString()} (${card.multiplier}x)`
                        : isDrawFinished
                          ? `Won: 0 (${card.matchCount}/${card.selectedNumbers.length})`
                          : card.matchCount > 0
                            ? `Hit ${card.matchCount}/${card.selectedNumbers.length} · Live`
                            : `${card.selectedNumbers.length} nums · Waiting`}
                    </span>
                  </span>
                </div>

                <div className="flex flex-wrap gap-1">
                  {card.selectedNumbers.map((num) => {
                    const hit = matchedSet.has(num);
                    return (
                      <span
                        key={num}
                        className={`w-6 h-6 rounded text-[11px] font-mono font-extrabold flex items-center justify-center tabular-nums border ${
                          hit
                            ? 'bg-[#D4AF37] text-slate-950 border-amber-200 shadow-sm'
                            : 'bg-white/10 text-slate-200 border-white/10'
                        }`}
                      >
                        {String(num).padStart(2, '0')}
                      </span>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

export default LiveBookedCardsPanel;
