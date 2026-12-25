import { useMemo } from 'react';
import {
  MAX_SINGLE_TICKET_PAYOUT_CARDS,
  calculateKenoPayout,
  getPayoutTableForSpot,
} from '../lib/kenoPayout';

export interface CardPayoutTableProps {
  selectedNumbers: number[];
  stakeCards: number;
  ratePerEtb: number;
  matchedCount?: number;
  isDrawComplete?: boolean;
  variant?: 'dark' | 'print';
  compact?: boolean;
  showCombos?: boolean;
  title?: string;
}

function formatEtbClean(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0';
  const rounded = Math.round(value * 100) / 100;
  return Number.isInteger(rounded)
    ? rounded.toLocaleString('en-US')
    : rounded.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

function padBall(n: number): string {
  return String(n).padStart(2, '0');
}

function buildComboHint(nums: number[], hits: number): string | null {
  const sorted = [...nums].sort((a, b) => a - b).map(padBall);
  const count = sorted.length;
  if (count === 0 || count > 3) return null;

  if (count === 1 && hits === 1) {
    return `#${sorted[0]}`;
  }
  if (count === 2) {
    if (hits === 1) return `#${sorted[0]} or #${sorted[1]}`;
    if (hits === 2) return `#${sorted[0]}+#${sorted[1]}`;
  }
  if (count === 3) {
    if (hits === 1) return `#${sorted[0]}, #${sorted[1]}, or #${sorted[2]}`;
    if (hits === 2) {
      return `${sorted[0]}+${sorted[1]} / ${sorted[0]}+${sorted[2]} / ${sorted[1]}+${sorted[2]}`;
    }
    if (hits === 3) return `${sorted[0]}+${sorted[1]}+${sorted[2]}`;
  }
  return null;
}

interface TierDisplayRow {
  hits: number;
  multiplier: number;
  payoutEtb: number;
  isWin: boolean;
  comboHint: string | null;
}

export function CardPayoutTable({
  selectedNumbers,
  stakeCards,
  ratePerEtb,
  matchedCount,
  isDrawComplete = false,
  variant = 'dark',
  compact = false,
  showCombos = true,
  title,
}: CardPayoutTableProps) {
  const safeRate = ratePerEtb > 0 ? ratePerEtb : 10;
  const cleanStakeCards = Math.max(1, Math.round(stakeCards || 1));
  const stakeEtb = cleanStakeCards / safeRate;
  const spotCount = Math.max(1, Math.min(10, selectedNumbers.length));

  const { rows, maxWinEtb, minWinningHit } = useMemo(() => {
    const table = getPayoutTableForSpot(spotCount);
    const winningHits = Object.keys(table)
      .map(Number)
      .filter((h) => h >= 1 && h <= spotCount)
      .sort((a, b) => a - b);
    const firstWinHit = winningHits[0] ?? spotCount + 1;

    const showEveryHit = spotCount <= 6 && !compact;
    const hitList: number[] = showEveryHit
      ? Array.from({ length: spotCount }, (_, idx) => idx + 1)
      : winningHits;

    const list: TierDisplayRow[] = hitList.map((hits) => {
      const calc = calculateKenoPayout(spotCount, hits, cleanStakeCards);
      return {
        hits,
        multiplier: calc.multiplier,
        payoutEtb: calc.payoutCards / safeRate,
        isWin: calc.isWinner,
        comboHint: showCombos ? buildComboHint(selectedNumbers, hits) : null,
      };
    });

    const maxEtb = list.reduce((acc, r) => (r.payoutEtb > acc ? r.payoutEtb : acc), 0);
    return {
      rows: list,
      maxWinEtb: maxEtb,
      minWinningHit: firstWinHit,
    };
  }, [spotCount, cleanStakeCards, safeRate, selectedNumbers, compact, showCombos]);

  if (selectedNumbers.length === 0) return null;

  const isPrint = variant === 'print';
  const showZeroSummary =
    (compact || spotCount > 6) && minWinningHit > 1 && minWinningHit <= spotCount;
  const zeroRangeLabel =
    minWinningHit === 2 ? '1 Hit = 0 ETB' : `1–${minWinningHit - 1} Hits = 0 ETB`;

  if (compact) {
    return (
      <div
        className={`rounded-lg border px-2 py-1.5 space-y-1 font-mono tabular-nums ${
          isPrint
            ? 'border-slate-300 bg-slate-50 text-slate-900'
            : 'border-white/10 bg-[#0D1513]/90 text-slate-200'
        }`}
      >
        <div className="flex items-center justify-between gap-2 text-[9px] sm:text-[10px]">
          <span className={isPrint ? 'text-slate-600 font-semibold' : 'text-slate-400 font-semibold'}>
            {title || `Win Table (${spotCount} ${spotCount === 1 ? 'pick' : 'picks'} · ${formatEtbClean(stakeEtb)} ETB)`}
          </span>
          <span className={isPrint ? 'text-emerald-700 font-extrabold' : 'text-[#FDE68A] font-extrabold'}>
            Max {formatEtbClean(maxWinEtb)} ETB
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1 text-[9px] sm:text-[10px]">
          {showZeroSummary && (
            <span
              className={`px-1.5 py-0.5 rounded border whitespace-nowrap ${
                isPrint
                  ? 'border-slate-200 bg-white text-slate-500'
                  : 'border-white/10 bg-white/[0.03] text-slate-400'
              }`}
            >
              {zeroRangeLabel}
            </span>
          )}
          {rows.map((row) => {
            const isMatchedHit =
              typeof matchedCount === 'number' && matchedCount === row.hits && isDrawComplete;
            const comboShort =
              showCombos && spotCount <= 3 && row.hits === spotCount
                ? ` (${row.comboHint})`
                : '';
            return (
              <span
                key={row.hits}
                className={`px-1.5 py-0.5 rounded border whitespace-nowrap font-bold ${
                  isMatchedHit
                    ? isPrint
                      ? 'bg-[#D4AF37] border-slate-900 text-slate-950'
                      : 'bg-[#00A859] border-emerald-200 text-white'
                    : isPrint
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                }`}
              >
                {row.hits}/{spotCount}
                {comboShort}: {row.multiplier}x ={' '}
                <span className={isMatchedHit ? '' : isPrint ? 'text-slate-950' : 'text-[#FDE68A]'}>
                  {formatEtbClean(row.payoutEtb)} ETB
                </span>
              </span>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div
      className={`rounded-xl border p-2.5 space-y-1.5 font-mono tabular-nums ${
        isPrint
          ? 'border-slate-300 bg-slate-50 text-slate-900'
          : 'border-emerald-500/30 bg-[#0B1914]/95 text-slate-100'
      }`}
    >
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className={isPrint ? 'font-bold text-slate-800' : 'font-bold text-emerald-200'}>
          {title ||
            `Card Payout · Bet ${formatEtbClean(stakeEtb)} ETB (${spotCount} ${
              spotCount === 1 ? 'Pick' : 'Picks'
            })`}
        </span>
        <span
          className={`font-extrabold whitespace-nowrap ${
            isPrint ? 'text-emerald-700' : 'text-[#FDE68A]'
          }`}
        >
          Max: {formatEtbClean(maxWinEtb)} ETB
        </span>
      </div>

      <div className="divide-y divide-white/5 space-y-0">
        {showZeroSummary && (
          <div
            className={`flex items-center justify-between gap-2 px-2 py-1 rounded text-[11px] ${
              isPrint ? 'text-slate-500 bg-white' : 'text-slate-400 bg-white/[0.02]'
            }`}
          >
            <span>{minWinningHit === 2 ? '1 Hit' : `1–${minWinningHit - 1} Hits`}</span>
            <span className="font-semibold">0 ETB (No Prize)</span>
          </div>
        )}

        {rows.map((row) => {
          const isCurrentMatch =
            typeof matchedCount === 'number' && matchedCount === row.hits;
          return (
            <div
              key={row.hits}
              className={`flex items-center justify-between gap-2 px-2 py-1.5 rounded text-[11px] ${
                isCurrentMatch && row.isWin
                  ? isPrint
                    ? 'bg-[#D4AF37]/30 border border-slate-900 text-slate-950 font-extrabold'
                    : 'bg-[#00A859]/25 border border-emerald-400/60 text-white font-extrabold'
                  : row.isWin
                    ? isPrint
                      ? 'text-slate-900'
                      : 'text-slate-100'
                    : isPrint
                      ? 'text-slate-500'
                      : 'text-slate-400'
              }`}
            >
              <div className="min-w-0 flex flex-col sm:flex-row sm:items-center sm:gap-1.5">
                <span className="font-bold whitespace-nowrap">
                  {row.hits === spotCount && spotCount > 1
                    ? `All ${row.hits} Hits`
                    : row.hits === 1
                      ? '1 Hit'
                      : `${row.hits} Hits`}
                </span>
                {row.comboHint && (
                  <span
                    className={`text-[10px] truncate ${
                      isPrint ? 'text-slate-600' : 'text-slate-300/85'
                    }`}
                  >
                    ({row.comboHint})
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0 whitespace-nowrap">
                {row.isWin ? (
                  <>
                    <span
                      className={`text-[10px] font-bold ${
                        isPrint ? 'text-emerald-700' : 'text-emerald-300'
                      }`}
                    >
                      {row.multiplier}x
                    </span>
                    <span
                      className={`font-extrabold ${
                        isPrint ? 'text-slate-950' : 'text-[#FDE68A]'
                      }`}
                    >
                      {formatEtbClean(row.payoutEtb)} ETB
                    </span>
                  </>
                ) : (
                  <span className="text-[10px] font-semibold">0 ETB</span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Clean 1–8 picks quick-reference guide shown BEFORE a player picks any numbers
 * so they know exact potential payouts for picking 1, 2, 3, ..., 8 numbers at the current stake.
 */
export function SpotPayoutQuickGuide({
  stakeEtb,
  ratePerEtb,
  activeSpotCount = 0,
  onSelectSpotCount,
}: {
  stakeEtb: number;
  ratePerEtb: number;
  activeSpotCount?: number;
  onSelectSpotCount?: (spot: number) => void;
}) {
  const safeRate = ratePerEtb > 0 ? ratePerEtb : 10;
  const stakeCards = Math.max(1, Math.round(Math.max(1, stakeEtb) * safeRate));

  const items = useMemo(() => {
    return [1, 2, 3, 4, 5, 6, 7, 8].map((spot) => {
      const table = getPayoutTableForSpot(spot);
      const hitsList = Object.keys(table).map(Number).sort((a, b) => a - b);
      const topHit = hitsList[hitsList.length - 1] ?? spot;
      const minHit = hitsList[0] ?? spot;
      const topCalc = calculateKenoPayout(spot, topHit, stakeCards);
      const minCalc = calculateKenoPayout(spot, minHit, stakeCards);
      return {
        spot,
        minHit,
        minMultiplier: minCalc.multiplier,
        minWinEtb: Math.min(MAX_SINGLE_TICKET_PAYOUT_CARDS, minCalc.payoutCards) / safeRate,
        topMultiplier: topCalc.multiplier,
        topWinEtb: Math.min(MAX_SINGLE_TICKET_PAYOUT_CARDS, topCalc.payoutCards) / safeRate,
      };
    });
  }, [stakeCards, safeRate]);

  return (
    <div className="rounded-xl border border-white/10 bg-[#12191C] p-2.5 space-y-2">
      <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
        <span className="font-bold text-slate-200">
          Win Guide · Bet <strong className="text-[#FDE68A]">{formatEtbClean(stakeEtb)} ETB</strong>
        </span>
        <span className="text-slate-400 text-[10px]">Tap 1–8 picks</span>
      </div>
      <div className="grid grid-cols-4 gap-1.5 font-mono tabular-nums">
        {items.map((item) => {
          const active = activeSpotCount === item.spot;
          return (
            <button
              key={item.spot}
              type="button"
              onClick={() => onSelectSpotCount?.(item.spot)}
              className={`rounded-lg border px-1.5 py-1.5 text-left transition-colors ${
                onSelectSpotCount ? 'cursor-pointer hover:border-emerald-400/50' : ''
              } ${
                active
                  ? 'border-[#00A859] bg-[#00A859]/20 text-white'
                  : 'border-white/10 bg-[#182126] text-slate-200'
              }`}
            >
              <div className="flex items-center justify-between text-[10px]">
                <span className="font-extrabold text-emerald-300">{item.spot} Pick</span>
                <span className="text-slate-400">{item.topMultiplier}x</span>
              </div>
              <p className="text-[11px] font-extrabold text-[#FDE68A] truncate">
                {formatEtbClean(item.topWinEtb)}
              </p>
              <p className="text-[9px] text-slate-400 truncate">
                {item.minHit < item.spot
                  ? `${item.minHit}h: ${formatEtbClean(item.minWinEtb)}`
                  : `${item.spot}h win`}
              </p>
            </button>
          );
        })}
      </div>
    </div>
  );
}
