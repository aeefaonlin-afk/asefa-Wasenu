import crypto from 'node:crypto';
import { SettlementTicketInput } from './kenoPayout';
import {
  PoolControlMode,
  STRICT_HOUSE_PAYOUT_RATIO,
  TIGHT_RECOVERY_PAYOUT_RATIO,
  drawUniquePoolWithRng,
  evaluatePoolExposure,
  planStrictPoolProtectedDraw,
} from './kenoPoolGuard';

export interface HouseLedgerState {
  roundsSettled: number;
  totalStakeCards: number;
  totalPayoutCards: number;
  netReserveCards: number;
  updatedAt: string;
}

export interface RiskPlanResult {
  finalNumbers: number[];
  estimatedPayoutCards: number;
  totalStakeCards: number;
  whalePayoutCards: number;
  smallWinCount: number;
  mediumWinCount: number;
  largeWinCount: number;
  maxAllowedBudgetCards: number;
  payoutRatio: number;
  mode: PoolControlMode;
}

export { evaluatePoolExposure, STRICT_HOUSE_PAYOUT_RATIO };

export function drawCryptoUniquePool(count: number, exclude: number[]): number[] {
  return drawUniquePoolWithRng(count, exclude, (min, max) => crypto.randomInt(min, max));
}

export function resolveEffectivePayoutRatio(ledger: HouseLedgerState): number {
  // Always strictly <= 50% of the round's total stake pool.
  // If the house reserve ever dips negative, tighten temporarily to 35% until reserve recovers.
  return ledger.netReserveCards < 0
    ? TIGHT_RECOVERY_PAYOUT_RATIO
    : STRICT_HOUSE_PAYOUT_RATIO;
}

export function planProtectedDrawSet(
  fixedNumbersInput: number[],
  tickets: SettlementTicketInput[],
  ledger: HouseLedgerState
): RiskPlanResult {
  const payoutRatio = resolveEffectivePayoutRatio(ledger);
  const plan = planStrictPoolProtectedDraw(
    fixedNumbersInput,
    tickets,
    (min, max) => crypto.randomInt(min, max),
    payoutRatio
  );

  return {
    finalNumbers: plan.finalNumbers,
    estimatedPayoutCards: plan.estimatedPayoutCards,
    totalStakeCards: plan.totalStakeCards,
    whalePayoutCards: plan.largePayoutCards,
    smallWinCount: plan.smallWinCount,
    mediumWinCount: plan.mediumWinCount,
    largeWinCount: plan.largeWinCount,
    maxAllowedBudgetCards: plan.maxAllowedBudgetCards,
    payoutRatio: plan.payoutRatio,
    mode: plan.mode,
  };
}
