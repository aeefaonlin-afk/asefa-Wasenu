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

  const { topRow } = useMemo(() => {
    const table = getPayoutTableForSpot(spotCount);
    const winningHits = Object.keys(table)
      .map(Number)
      .filter((h) => h >= 1 && h <= spotCount)
      .sort((a, b) => a - b);

    const bestHit = winningHits.includes(spotCount)
      ? spotCount
      : winningHits[winningHits.length - 1] ?? spotCount;
    const calc = calculateKenoPayout(spotCount, bestHit, cleanStakeCards);
    const row: TierDisplayRow = {
      hits: bestHit,
      multiplier: calc.multiplier,
      payoutEtb: Math.min(MAX_SINGLE_TICKET_PAYOUT_CARDS, calc.payoutCards) / safeRate,
      isWin: calc.isWinner,
      comboHint: null,
    };

    return { topRow: row };
  }, [spotCount, cleanStakeCards, safeRate]);

  if (selectedNumbers.length === 0 || !topRow.isWin) return null;

  const isPrint = variant === 'print';
  const hitLabel = topRow.hits === 1 ? '1 Hit' : `All ${topRow.hits} Hits`;
  const payoutLabel = `${formatEtbClean(topRow.payoutEtb)} ETB`;
  const isMatchedHit =
    typeof matchedCount === 'number' &&
    matchedCount === topRow.hits &&
    (compact ? isDrawComplete : true);

  if (compact) {
    return (
      <div
        className={`rounded-lg border px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums ${
          isMatchedHit
            ? isPrint
              ? 'bg-[#D4AF37]/30 border-slate-900 text-slate-950 font-extrabold'
              : 'bg-[#00A859]/25 border-emerald-400/60 text-white font-extrabold'
            : isPrint
              ? 'border-slate-300 bg-slate-50 text-slate-900'
              : 'border-emerald-500/30 bg-[#0D1513]/90 text-slate-100'
        }`}
      >
        <span className="font-bold whitespace-nowrap">{hitLabel}</span>
        <span
          className={`font-extrabold whitespace-nowrap ${
            isMatchedHit ? '' : isPrint ? 'text-slate-950' : 'text-[#FDE68A]'
          }`}
        >
          {payoutLabel}
        </span>
      </div>
    );
  }

  return (
    <div
      className={`rounded-xl border px-3 py-2 flex items-center justify-between gap-2 text-xs font-mono tabular-nums ${
        isMatchedHit
          ? isPrint
            ? 'bg-[#D4AF37]/30 border-slate-900 text-slate-950 font-extrabold'
            : 'bg-[#00A859]/25 border-emerald-400/60 text-white font-extrabold'
          : isPrint
            ? 'border-slate-300 bg-slate-50 text-slate-900'
            : 'border-emerald-500/30 bg-[#0B1914]/95 text-slate-100'
      }`}
    >
      <span className="font-bold whitespace-nowrap">{hitLabel}</span>
      <span
        className={`font-extrabold whitespace-nowrap ${
          isMatchedHit ? '' : isPrint ? 'text-slate-950' : 'text-[#FDE68A]'
        }`}
      >
        {payoutLabel}
      </span>
    </div>
  );
}

/**
 * Hidden by owner request so the 1–8 picks quick-guide grid never clutters the board.
 */
export function SpotPayoutQuickGuide(_props: {
  stakeEtb: number;
  ratePerEtb: number;
  activeSpotCount?: number;
  onSelectSpotCount?: (spot: number) => void;
}) {
  return null;
}
