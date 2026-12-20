export const MAX_SINGLE_TICKET_PAYOUT_CARDS = 500000;

// Fast Keno payout multipliers (20 balls drawn from 80)
export const KENO_PAYOUT_TABLE: Record<number, Record<number, number>> = {
  1: { 1: 3.5 },
  2: { 1: 1, 2: 10 },
  3: { 2: 2, 3: 50 },
  4: { 2: 1.5, 3: 10, 4: 80 },
  5: { 2: 1, 3: 3, 4: 30, 5: 150 },
  6: { 3: 2, 4: 15, 5: 60, 6: 500 },
  7: { 3: 2, 4: 4, 5: 20, 6: 80, 7: 1000 },
  8: { 4: 5, 5: 25, 6: 200, 7: 2000, 8: 5000 },
  9: { 4: 2, 5: 10, 6: 125, 7: 1000, 8: 5000, 9: 10000 },
  10: { 5: 1, 6: 30, 7: 300, 8: 2000, 9: 10000, 10: 10000 },
};

export function getPayoutTableForSpot(spotCount: number): Record<number, number> {
  const safeSpot = Math.max(1, Math.min(10, Math.round(spotCount)));
  return KENO_PAYOUT_TABLE[safeSpot] || {};
}

export interface KenoSpotTierRow {
  hits: number;
  multiplier: number;
  payoutCards: number;
}

export function getSpotPayoutTiers(spotCount: number, stakeCards = 2): KenoSpotTierRow[] {
  const table = getPayoutTableForSpot(spotCount);
  const cleanStake = Math.max(1, Math.round(stakeCards || 2));
  return Object.entries(table)
    .map(([hitsStr, multiplier]) => ({
      hits: Number(hitsStr),
      multiplier,
      payoutCards: Math.min(MAX_SINGLE_TICKET_PAYOUT_CARDS, Math.round(cleanStake * multiplier)),
    }))
    .sort((a, b) => a.hits - b.hits);
}

export function calculateKenoPayout(
  spotCount: number,
  matchCount: number,
  stakeCards: number
): { multiplier: number; payoutCards: number; isWinner: boolean } {
  const table = getPayoutTableForSpot(spotCount);
  const multiplier = table[matchCount] ?? 0;
  const cleanStake = Math.max(1, Math.round(stakeCards || 2));
  const rawPayout = Math.round(cleanStake * multiplier);
  const payoutCards = Math.min(MAX_SINGLE_TICKET_PAYOUT_CARDS, Math.max(0, rawPayout));
  return {
    multiplier,
    payoutCards,
    isWinner: multiplier > 0 && payoutCards > 0,
  };
}

export function evaluateMatchTier(spotCount: number, matchCount: number): string {
  if (matchCount <= 0) return 'No Match';
  const { multiplier } = calculateKenoPayout(spotCount, matchCount, 1);
  if (multiplier > 0) {
    return `Win ${multiplier}x · ${matchCount}/${spotCount} Hit`;
  }
  return `${matchCount}/${spotCount} Hit (No Prize)`;
}

export interface SettlementTicketInput {
  id: string;
  userId: string;
  selectedNumbers: number[];
  spotCount?: number;
  stakeCards?: number;
  status: 'active' | 'evaluated' | 'voided';
  redeemed?: boolean;
}

export interface EvaluatedTicketResult {
  id: string;
  userId: string;
  matchedNumbers: number[];
  matchCount: number;
  outcomeLabel: string;
  payoutMultiplier: number;
  payoutCards: number;
  isWinner: boolean;
}

export interface DrawSettlementSummary {
  finalNumbers: number[];
  bonusNumber: number;
  evaluatedTickets: EvaluatedTicketResult[];
  userRewardTotals: Record<string, number>;
  matchedTicketsCount: number;
  winningTicketsCount: number;
  highestMatch: number;
  totalPayoutCards: number;
  topMatchTier: string;
}

export function sanitizeUniquePoolNumbers(nums: unknown[], maxLen = 20): number[] {
  const unique: number[] = [];
  const seen = new Set<number>();
  for (const item of nums) {
    if (typeof item === 'number' && Number.isInteger(item) && item >= 1 && item <= 80 && !seen.has(item)) {
      seen.add(item);
      unique.push(item);
      if (unique.length >= maxLen) break;
    }
  }
  return unique;
}

export function evaluateTicketsAgainstDraw(
  finalNumbers: number[],
  tickets: SettlementTicketInput[]
): Omit<DrawSettlementSummary, 'finalNumbers' | 'bonusNumber'> {
  const finalSet = new Set(finalNumbers);
  const evaluatedTickets: EvaluatedTicketResult[] = [];
  const userRewardTotals: Record<string, number> = {};
  let matchedTicketsCount = 0;
  let winningTicketsCount = 0;
  let highestMatch = 0;
  let totalPayoutCards = 0;
  let bestMultiplier = 0;

  for (const ticket of tickets) {
    if (ticket.status === 'voided') continue;
    const cleanSelected = sanitizeUniquePoolNumbers(ticket.selectedNumbers, 10);
    const spotCount = Math.max(1, Math.min(10, ticket.spotCount || cleanSelected.length || 1));
    const stakeCards = Math.max(1, Math.min(100000, Math.round(ticket.stakeCards ?? 2)));

    const matchedNumbers = cleanSelected.filter((n) => finalSet.has(n));
    const matchCount = matchedNumbers.length;
    if (matchCount > 0) matchedTicketsCount += 1;
    if (matchCount > highestMatch) highestMatch = matchCount;

    const payout = calculateKenoPayout(spotCount, matchCount, stakeCards);
    const outcomeLabel = evaluateMatchTier(spotCount, matchCount);

    if (payout.isWinner) {
      winningTicketsCount += 1;
      totalPayoutCards += payout.payoutCards;
      if (payout.multiplier > bestMultiplier) bestMultiplier = payout.multiplier;
      userRewardTotals[ticket.userId] = (userRewardTotals[ticket.userId] ?? 0) + payout.payoutCards;
    }

    evaluatedTickets.push({
      id: ticket.id,
      userId: ticket.userId,
      matchedNumbers,
      matchCount,
      outcomeLabel,
      payoutMultiplier: payout.multiplier,
      payoutCards: payout.payoutCards,
      isWinner: payout.isWinner,
    });
  }

  const topMatchTier =
    bestMultiplier > 0
      ? `${bestMultiplier}x Top Prize (${highestMatch}-Hit)`
      : highestMatch > 0
        ? `${highestMatch}-Spot Entertainment Match`
        : 'Standard Draw Complete';

  return {
    evaluatedTickets,
    userRewardTotals,
    matchedTicketsCount,
    winningTicketsCount,
    highestMatch,
    totalPayoutCards,
    topMatchTier,
  };
}
