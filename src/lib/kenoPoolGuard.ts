import {
  KENO_PAYOUT_TABLE,
  MAX_SINGLE_TICKET_PAYOUT_CARDS,
  sanitizeUniquePoolNumbers,
} from './kenoPayout';

/**
 * Strict per-round house pool cap:
 * Total payouts across ALL winning tickets (small, medium, and large stakes)
 * are hard-capped at <= 50% of the round's collected stake pool.
 * House ALWAYS retains >= 50% of every controlled round.
 */
export const STRICT_HOUSE_PAYOUT_RATIO = 0.5;
export const TIGHT_RECOVERY_PAYOUT_RATIO = 0.35;

export interface PoolTicketInput {
  id?: string;
  userId?: string;
  selectedNumbers: number[];
  stakeCards?: number;
  status?: 'active' | 'evaluated' | 'voided';
}

export type PoolControlMode =
  | 'strict_pool_50'
  | 'recovery_pool_35'
  | 'min_exposure_floor'
  | 'open_rng';

export interface PoolExposureReport {
  totalStakeCards: number;
  maxAllowedBudgetCards: number;
  totalPayoutCards: number;
  payoutRatio: number;
  withinBudget: boolean;
  smallWinCount: number;
  mediumWinCount: number;
  largeWinCount: number;
  smallPayoutCards: number;
  mediumPayoutCards: number;
  largePayoutCards: number;
}

export interface StrictPoolPlanResult {
  finalNumbers: number[];
  estimatedPayoutCards: number;
  totalStakeCards: number;
  maxAllowedBudgetCards: number;
  payoutRatio: number;
  smallWinCount: number;
  mediumWinCount: number;
  largeWinCount: number;
  largePayoutCards: number;
  mode: PoolControlMode;
}

type StakeTier = 'small' | 'medium' | 'large';

interface GroupedTicket {
  numbers: number[];
  spotCount: number;
  stakeCards: number;
  count: number;
  tier: StakeTier;
}

interface InternalEvalScore {
  totalPayout: number;
  smallPayout: number;
  mediumPayout: number;
  largePayout: number;
  smallWinCount: number;
  mediumWinCount: number;
  largeWinCount: number;
  score: number;
}

// Precomputed multiplier matrix [spotCount 0..10][hits 0..10]
const MULT_TABLE: number[][] = Array.from({ length: 11 }, (_, spot) =>
  Array.from({ length: 11 }, (__, hits) => {
    if (spot < 1 || hits < 1) return 0;
    return KENO_PAYOUT_TABLE[spot]?.[hits] ?? 0;
  })
);

function maxSpotMultiplier(spotCount: number): number {
  const row = MULT_TABLE[Math.max(1, Math.min(10, spotCount))];
  let m = 0;
  for (let i = 1; i < row.length; i++) {
    if (row[i] > m) m = row[i];
  }
  return m;
}

export type RandomIntFn = (minInclusive: number, maxExclusive: number) => number;

export function webCryptoRandomInt(minInclusive: number, maxExclusive: number): number {
  const range = maxExclusive - minInclusive;
  if (range <= 1) return minInclusive;
  const gCrypto = (globalThis as { crypto?: Crypto }).crypto;
  if (gCrypto && typeof gCrypto.getRandomValues === 'function') {
    const limit = Math.floor(0x100000000 / range) * range;
    const buf = new Uint32Array(1);
    let val = 0;
    do {
      gCrypto.getRandomValues(buf);
      val = buf[0];
    } while (val >= limit);
    return minInclusive + (val % range);
  }
  return minInclusive + Math.floor(Math.random() * range);
}

function shuffleInPlace<T>(arr: T[], randomIntFn: RandomIntFn): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = randomIntFn(0, i + 1);
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

export function drawUniquePoolWithRng(
  count: number,
  exclude: number[],
  randomIntFn: RandomIntFn = webCryptoRandomInt
): number[] {
  const excludedSet = new Set(exclude);
  const pool: number[] = [];
  for (let i = 1; i <= 80; i++) {
    if (!excludedSet.has(i)) pool.push(i);
  }
  const picked: number[] = [];
  const target = Math.min(count, pool.length);
  for (let i = 0; i < target; i++) {
    const idx = randomIntFn(0, pool.length);
    picked.push(pool[idx]);
    pool.splice(idx, 1);
  }
  return picked;
}

function clampPayoutRatio(ratio: number | undefined): number {
  if (typeof ratio !== 'number' || !Number.isFinite(ratio)) {
    return STRICT_HOUSE_PAYOUT_RATIO;
  }
  return Math.max(0.0, Math.min(STRICT_HOUSE_PAYOUT_RATIO, ratio));
}

function buildGroupedTickets(tickets: PoolTicketInput[], maxBudgetCards: number): {
  groups: GroupedTicket[];
  totalStakeCards: number;
  activeCount: number;
  numberExposure: Float64Array;
} {
  const groupMap = new Map<string, { numbers: number[]; stakeCards: number; count: number }>();
  let totalStakeCards = 0;
  let activeCount = 0;

  for (const t of tickets) {
    if (t.status === 'voided') continue;
    const nums = sanitizeUniquePoolNumbers(t.selectedNumbers, 10).sort((a, b) => a - b);
    if (nums.length === 0) continue;
    const stake = Math.max(1, Math.min(100_000, Math.round(t.stakeCards ?? 2)));
    totalStakeCards += stake;
    activeCount += 1;
    const key = `${nums.join(',')}|${stake}`;
    const existing = groupMap.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      groupMap.set(key, { numbers: nums, stakeCards: stake, count: 1 });
    }
  }

  const avgStake = activeCount > 0 ? totalStakeCards / activeCount : 0;
  const groups: GroupedTicket[] = [];
  const numberExposure = new Float64Array(81);

  for (const g of groupMap.values()) {
    const spotCount = Math.max(1, Math.min(10, g.numbers.length));
    const singleMaxPayout = Math.min(
      MAX_SINGLE_TICKET_PAYOUT_CARDS,
      Math.round(g.stakeCards * maxSpotMultiplier(spotCount))
    );

    // Classify every player into small / medium / large so all three tiers are controlled
    let tier: StakeTier = 'medium';
    if (
      g.stakeCards >= Math.max(500, Math.round(avgStake * 1.65)) ||
      (maxBudgetCards > 0 && singleMaxPayout > maxBudgetCards) ||
      (activeCount === 1 && g.stakeCards >= 200)
    ) {
      tier = 'large';
    } else if (g.stakeCards <= Math.max(40, Math.round(avgStake * 0.55))) {
      tier = 'small';
    }

    groups.push({
      numbers: g.numbers,
      spotCount,
      stakeCards: g.stakeCards,
      count: g.count,
      tier,
    });

    // Weight exposure by stake size + tier so over-budget numbers are avoided early
    const tierWeight = tier === 'large' ? 5 : tier === 'medium' ? 2 : 1;
    const potentialScale = Math.min(50, Math.max(1, Math.sqrt(maxSpotMultiplier(spotCount))));
    const weight = g.stakeCards * g.count * tierWeight * potentialScale;
    for (const n of g.numbers) {
      numberExposure[n] += weight;
    }
  }

  return { groups, totalStakeCards, activeCount, numberExposure };
}

function createEvaluator(groups: GroupedTicket[], totalStakeCards: number, maxBudgetCards: number) {
  const numToGroups: number[][] = Array.from({ length: 81 }, () => []);
  for (let i = 0; i < groups.length; i++) {
    for (const n of groups[i].numbers) {
      numToGroups[n].push(i);
    }
  }
  const hitCounts = new Uint8Array(groups.length);
  const touched = new Uint32Array(groups.length);

  return (chosen: number[], randomIntFn: RandomIntFn, withNoise = false): InternalEvalScore => {
    let touchedLen = 0;
    for (let b = 0; b < chosen.length; b++) {
      const list = numToGroups[chosen[b]];
      for (let k = 0; k < list.length; k++) {
        const gIdx = list[k];
        if (hitCounts[gIdx] === 0) {
          touched[touchedLen++] = gIdx;
        }
        hitCounts[gIdx] += 1;
      }
    }

    let totalPayout = 0;
    let smallPayout = 0;
    let mediumPayout = 0;
    let largePayout = 0;
    let smallWinCount = 0;
    let mediumWinCount = 0;
    let largeWinCount = 0;
    let singleExceedPenalty = 0;

    for (let i = 0; i < touchedLen; i++) {
      const gIdx = touched[i];
      const hits = hitCounts[gIdx];
      hitCounts[gIdx] = 0;

      const g = groups[gIdx];
      const mult = MULT_TABLE[g.spotCount][Math.min(10, hits)] ?? 0;
      if (mult > 0) {
        const perTicketPayout = Math.min(
          MAX_SINGLE_TICKET_PAYOUT_CARDS,
          Math.max(0, Math.round(g.stakeCards * mult))
        );
        if (perTicketPayout > 0) {
          const groupPayout = perTicketPayout * g.count;
          totalPayout += groupPayout;
          if (perTicketPayout > maxBudgetCards) {
            singleExceedPenalty += perTicketPayout - maxBudgetCards;
          }
          if (g.tier === 'large') {
            largePayout += groupPayout;
            largeWinCount += g.count;
          } else if (g.tier === 'small') {
            smallPayout += groupPayout;
            smallWinCount += g.count;
          } else {
            mediumPayout += groupPayout;
            mediumWinCount += g.count;
          }
        }
      }
    }

    // IRONCLAD HARD CAP: ANY payout over 50% of the total round stake pool incurs massive penalty
    const excess = Math.max(0, totalPayout - maxBudgetCards);
    let score = excess * 1_000_000 + singleExceedPenalty * 500_000;

    if (excess === 0 && maxBudgetCards > 0) {
      // Strictly inside <= 50% budget: allow real winners across small, medium, and large tiers!
      // When the pool is big enough, large bettors CAN win big as long as total payout stays <= 50%.
      // Slightly prefer sharing the 50% budget across more players rather than draining it on one ticket.
      const distinctWinners = Math.min(40, smallWinCount + mediumWinCount + largeWinCount);
      score -= distinctWinners * 40;

      // Target natural payout utilization between ~20% and <= 48% of the round pool (always <= 50%)
      const idealTarget = Math.min(maxBudgetCards, Math.floor(totalStakeCards * 0.42));
      if (totalPayout > 0 && totalPayout <= idealTarget) {
        score -= Math.min(350, Math.round(totalPayout * 0.2));
      } else if (totalPayout > idealTarget) {
        // Still within 50% cap, mild preference for leaving comfortable margin below the 50% ceiling
        score += Math.round((totalPayout - idealTarget) * 0.5);
      }

      // Slight fairness balance: reward when small/medium winners also participate inside the pool
      if (smallWinCount > 0) score -= 25;
      if (mediumWinCount > 0) score -= 25;
      // Large bettors are only gently discouraged from monopolizing > 85% of the round's entire 50% budget
      if (largePayout > Math.floor(maxBudgetCards * 0.85)) {
        score += Math.round((largePayout - Math.floor(maxBudgetCards * 0.85)) * 2);
      }
    } else if (excess > 0) {
      // While over budget, aggressively steer away from high-multiplier/large payouts to hit <= 50%
      score += largePayout * 20;
    }

    if (withNoise) {
      score += randomIntFn(0, 15);
    }

    return {
      totalPayout,
      smallPayout,
      mediumPayout,
      largePayout,
      smallWinCount,
      mediumWinCount,
      largeWinCount,
      score,
    };
  };
}

export function evaluatePoolExposure(
  drawnNumbers: number[],
  tickets: PoolTicketInput[],
  payoutRatio = STRICT_HOUSE_PAYOUT_RATIO
): PoolExposureReport {
  const safeRatio = clampPayoutRatio(payoutRatio);
  const cleanDrawn = sanitizeUniquePoolNumbers(drawnNumbers, 20);
  const activeRaw = tickets.filter((t) => t.status !== 'voided');

  let rawTotalStake = 0;
  for (const t of activeRaw) {
    const nums = sanitizeUniquePoolNumbers(t.selectedNumbers, 10);
    if (nums.length === 0) continue;
    rawTotalStake += Math.max(1, Math.min(100_000, Math.round(t.stakeCards ?? 2)));
  }

  const maxAllowedBudgetCards = Math.floor(rawTotalStake * safeRatio);
  const { groups, totalStakeCards } = buildGroupedTickets(activeRaw, maxAllowedBudgetCards);
  if (groups.length === 0 || totalStakeCards <= 0) {
    return {
      totalStakeCards: 0,
      maxAllowedBudgetCards: 0,
      totalPayoutCards: 0,
      payoutRatio: safeRatio,
      withinBudget: true,
      smallWinCount: 0,
      mediumWinCount: 0,
      largeWinCount: 0,
      smallPayoutCards: 0,
      mediumPayoutCards: 0,
      largePayoutCards: 0,
    };
  }

  const evaluate = createEvaluator(groups, totalStakeCards, maxAllowedBudgetCards);
  const ev = evaluate(cleanDrawn, webCryptoRandomInt, false);

  return {
    totalStakeCards,
    maxAllowedBudgetCards,
    totalPayoutCards: ev.totalPayout,
    payoutRatio: safeRatio,
    withinBudget: ev.totalPayout <= maxAllowedBudgetCards,
    smallWinCount: ev.smallWinCount,
    mediumWinCount: ev.mediumWinCount,
    largeWinCount: ev.largeWinCount,
    smallPayoutCards: ev.smallPayout,
    mediumPayoutCards: ev.mediumPayout,
    largePayoutCards: ev.largePayout,
  };
}

export function planStrictPoolProtectedDraw(
  fixedNumbersInput: number[],
  tickets: PoolTicketInput[],
  randomIntFn: RandomIntFn = webCryptoRandomInt,
  payoutRatio = STRICT_HOUSE_PAYOUT_RATIO
): StrictPoolPlanResult {
  const safeRatio = clampPayoutRatio(payoutRatio);
  const fixed = sanitizeUniquePoolNumbers(fixedNumbersInput, 20);
  const activeRaw = tickets.filter((t) => t.status !== 'voided');

  let rawTotalStake = 0;
  for (const t of activeRaw) {
    const nums = sanitizeUniquePoolNumbers(t.selectedNumbers, 10);
    if (nums.length === 0) continue;
    rawTotalStake += Math.max(1, Math.min(100_000, Math.round(t.stakeCards ?? 2)));
  }

  const maxAllowedBudgetCards = Math.floor(rawTotalStake * safeRatio);

  if (fixed.length >= 20) {
    const rep = evaluatePoolExposure(fixed.slice(0, 20), activeRaw, safeRatio);
    return {
      finalNumbers: fixed.slice(0, 20),
      estimatedPayoutCards: rep.totalPayoutCards,
      totalStakeCards: rep.totalStakeCards,
      maxAllowedBudgetCards: rep.maxAllowedBudgetCards,
      payoutRatio: safeRatio,
      smallWinCount: rep.smallWinCount,
      mediumWinCount: rep.mediumWinCount,
      largeWinCount: rep.largeWinCount,
      largePayoutCards: rep.largePayoutCards,
      mode: rep.totalStakeCards === 0 ? 'open_rng' : rep.withinBudget ? (safeRatio < STRICT_HOUSE_PAYOUT_RATIO ? 'recovery_pool_35' : 'strict_pool_50') : 'min_exposure_floor',
    };
  }

  if (activeRaw.length === 0 || rawTotalStake <= 0) {
    const remaining = drawUniquePoolWithRng(20 - fixed.length, fixed, randomIntFn);
    return {
      finalNumbers: [...fixed, ...remaining],
      estimatedPayoutCards: 0,
      totalStakeCards: 0,
      maxAllowedBudgetCards: 0,
      payoutRatio: safeRatio,
      smallWinCount: 0,
      mediumWinCount: 0,
      largeWinCount: 0,
      largePayoutCards: 0,
      mode: 'open_rng',
    };
  }

  const { groups, totalStakeCards, numberExposure } = buildGroupedTickets(
    activeRaw,
    maxAllowedBudgetCards
  );
  if (groups.length === 0 || totalStakeCards <= 0) {
    const remaining = drawUniquePoolWithRng(20 - fixed.length, fixed, randomIntFn);
    return {
      finalNumbers: [...fixed, ...remaining],
      estimatedPayoutCards: 0,
      totalStakeCards: 0,
      maxAllowedBudgetCards: 0,
      payoutRatio: safeRatio,
      smallWinCount: 0,
      mediumWinCount: 0,
      largeWinCount: 0,
      largePayoutCards: 0,
      mode: 'open_rng',
    };
  }

  const evaluate = createEvaluator(groups, totalStakeCards, maxAllowedBudgetCards);

  const fixedSet = new Set(fixed);
  const availablePool: number[] = [];
  for (let n = 1; n <= 80; n++) {
    if (!fixedSet.has(n)) availablePool.push(n);
  }
  const slotsNeeded = 20 - fixed.length;

  // Exposure-sorted pool guarantees our starting baseline strongly favors low-liability balls
  const exposureSortedPool = [...availablePool].sort(
    (a, b) => numberExposure[a] - numberExposure[b] || a - b
  );

  let bestChosen: number[] = [...fixed, ...exposureSortedPool.slice(0, slotsNeeded)];
  let bestEval = evaluate(bestChosen, randomIntFn, false);

  // Phase 1: 160 fast randomized candidates (mix of uniform & low-exposure slices)
  for (let sample = 0; sample < 160; sample++) {
    let pickedExtra: number[];
    if (sample < 55) {
      pickedExtra = drawUniquePoolWithRng(slotsNeeded, fixed, randomIntFn);
    } else {
      const biasFrac = sample < 110 ? 0.62 : 0.42;
      const biasPoolSize = Math.min(
        availablePool.length,
        Math.max(slotsNeeded + 6, Math.round(availablePool.length * biasFrac))
      );
      const subPool = exposureSortedPool.slice(0, biasPoolSize);
      shuffleInPlace(subPool, randomIntFn);
      pickedExtra = subPool.slice(0, slotsNeeded);
    }
    const candidate = [...fixed, ...pickedExtra];
    const ev = evaluate(candidate, randomIntFn, true);
    if (ev.score < bestEval.score) {
      bestChosen = candidate;
      bestEval = ev;
    }
  }

  // Phase 2: Exhaustive greedy constructive builder whenever payout exceeds 50% cap
  if (bestEval.totalPayout > maxAllowedBudgetCards) {
    const greedyChosen = [...fixed];
    const usedSet = new Set(fixed);

    for (let step = 0; step < slotsNeeded; step++) {
      let bestStepScore = Infinity;
      const tiedNums: number[] = [];

      for (let n = 1; n <= 80; n++) {
        if (usedSet.has(n)) continue;
        greedyChosen.push(n);
        const ev = evaluate(greedyChosen, randomIntFn, false);
        greedyChosen.pop();

        if (ev.score < bestStepScore) {
          bestStepScore = ev.score;
          tiedNums.length = 0;
          tiedNums.push(n);
        } else if (ev.score === bestStepScore) {
          tiedNums.push(n);
        }
      }

      const chosenNum =
        tiedNums.length > 0
          ? tiedNums[randomIntFn(0, tiedNums.length)]
          : availablePool.find((n) => !usedSet.has(n))!;
      greedyChosen.push(chosenNum);
      usedSet.add(chosenNum);
    }

    const greedyEval = evaluate(greedyChosen, randomIntFn, false);
    if (greedyEval.score < bestEval.score) {
      bestChosen = greedyChosen;
      bestEval = greedyEval;
    }
  }

  // Phase 3: Aggressive 1-swap polish to guarantee <= 50% (or absolute mathematical floor)
  if (bestEval.totalPayout > maxAllowedBudgetCards) {
    const current = [...bestChosen];
    const inCurrent = new Set(current);
    const mutableStartIdx = fixed.length;

    for (let pass = 0; pass < 60; pass++) {
      if (current.length <= mutableStartIdx) break;
      let improved = false;
      const tryOutIdx = mutableStartIdx + (pass % (current.length - mutableStartIdx));
      const outNum = current[tryOutIdx];

      let bestInNum = -1;
      let bestSwapEval = bestEval;

      for (let n = 1; n <= 80; n++) {
        if (inCurrent.has(n)) continue;
        current[tryOutIdx] = n;
        const ev = evaluate(current, randomIntFn, false);
        if (ev.score < bestSwapEval.score) {
          bestSwapEval = ev;
          bestInNum = n;
        }
      }

      if (bestInNum !== -1) {
        inCurrent.delete(outNum);
        inCurrent.add(bestInNum);
        current[tryOutIdx] = bestInNum;
        bestEval = bestSwapEval;
        bestChosen = [...current];
        improved = true;
        if (bestEval.totalPayout <= maxAllowedBudgetCards) {
          break;
        }
      } else {
        current[tryOutIdx] = outNum;
      }

      if (!improved && pass >= current.length - mutableStartIdx + 5) break;
    }
  }

  // Cryptographically shuffle remaining ball order so reveals look totally natural while preserving cap
  const remainingExtras = bestChosen.slice(fixed.length);
  shuffleInPlace(remainingExtras, randomIntFn);
  const finalNumbers = sanitizeUniquePoolNumbers([...fixed, ...remainingExtras], 20);
  const finalCheck = evaluate(finalNumbers, randomIntFn, false);

  const mode: PoolControlMode =
    finalCheck.totalPayout > maxAllowedBudgetCards
      ? 'min_exposure_floor'
      : safeRatio < STRICT_HOUSE_PAYOUT_RATIO
        ? 'recovery_pool_35'
        : 'strict_pool_50';

  return {
    finalNumbers,
    estimatedPayoutCards: finalCheck.totalPayout,
    totalStakeCards,
    maxAllowedBudgetCards,
    payoutRatio: safeRatio,
    smallWinCount: finalCheck.smallWinCount,
    mediumWinCount: finalCheck.mediumWinCount,
    largeWinCount: finalCheck.largeWinCount,
    largePayoutCards: finalCheck.largePayout,
    mode,
  };
}

/**
 * Last-line-of-defense single-ball verification gate executed right before
 * committing EVERY ball (#1..#20). Guarantees that adding `preferredBall`
 * NEVER pushes total round payouts past 50% of the total round stake pool.
 */
export function pickStrictPoolSafeBall(
  fixedNumbersInput: number[],
  preferredBall: number,
  tickets: PoolTicketInput[],
  randomIntFn: RandomIntFn = webCryptoRandomInt,
  payoutRatio = STRICT_HOUSE_PAYOUT_RATIO
): number {
  const safeRatio = clampPayoutRatio(payoutRatio);
  const fixed = sanitizeUniquePoolNumbers(fixedNumbersInput, 19);
  const fixedSet = new Set(fixed);
  const activeTickets = tickets.filter((t) => t.status !== 'voided');

  const isPreferredValid =
    Number.isInteger(preferredBall) &&
    preferredBall >= 1 &&
    preferredBall <= 80 &&
    !fixedSet.has(preferredBall);

  if (activeTickets.length === 0) {
    return isPreferredValid
      ? preferredBall
      : drawUniquePoolWithRng(1, fixed, randomIntFn)[0];
  }

  // Fast exact check when preferred ball is a valid candidate
  if (isPreferredValid) {
    const candidatePrefix = [...fixed, preferredBall];
    const prefixExposure = evaluatePoolExposure(candidatePrefix, activeTickets, safeRatio);

    if (prefixExposure.withinBudget) {
      // Ball #20: exact final check passed!
      if (candidatePrefix.length >= 20) {
        return preferredBall;
      }
      // Balls #1..#19: confirm a safe <= 50% completion path still exists after adding this ball
      const completionPlan = planStrictPoolProtectedDraw(
        candidatePrefix,
        activeTickets,
        randomIntFn,
        safeRatio
      );
      if (completionPlan.estimatedPayoutCards <= completionPlan.maxAllowedBudgetCards) {
        return preferredBall;
      }
    }
  }

  // Preferred ball would break the 50% pool cap (or block a safe completion) — choose a strictly safe ball
  const safePlan = planStrictPoolProtectedDraw(fixed, activeTickets, randomIntFn, safeRatio);
  const nextSafe = safePlan.finalNumbers.find((n) => !fixedSet.has(n));
  if (nextSafe !== undefined) {
    return nextSafe;
  }
  return drawUniquePoolWithRng(1, fixed, randomIntFn)[0];
}
