import crypto from 'node:crypto';
import {
  KENO_PAYOUT_TABLE,
  MAX_SINGLE_TICKET_PAYOUT_CARDS,
  SettlementTicketInput,
  sanitizeUniquePoolNumbers,
} from './kenoPayout';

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
  maxAllowedBudgetCards: number;
  mode: 'house_protected_pool' | 'solo_controlled' | 'min_exposure_floor' | 'open_rng';
}

interface TicketGroup {
  numbers: number[];
  spotCount: number;
  stakeCards: number;
  count: number;
  isWhale: boolean;
}

interface EvalScore {
  totalPayout: number;
  whalePayout: number;
  smallWinCount: number;
  score: number;
}

// Precompute integer payout multipliers lookup table [spotCount 1..10][hits 0..10]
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

function cryptoShuffleInPlace<T>(arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

export function drawCryptoUniquePool(count: number, exclude: number[]): number[] {
  const excludedSet = new Set(exclude);
  const pool: number[] = [];
  for (let i = 1; i <= 80; i++) {
    if (!excludedSet.has(i)) pool.push(i);
  }
  const picked: number[] = [];
  const target = Math.min(count, pool.length);
  for (let i = 0; i < target; i++) {
    const idx = crypto.randomInt(0, pool.length);
    picked.push(pool[idx]);
    pool.splice(idx, 1);
  }
  return picked;
}

export function planProtectedDrawSet(
  fixedNumbersInput: number[],
  tickets: SettlementTicketInput[],
  ledger: HouseLedgerState
): RiskPlanResult {
  const fixed = sanitizeUniquePoolNumbers(fixedNumbersInput, 20);
  if (fixed.length >= 20) {
    return {
      finalNumbers: fixed.slice(0, 20),
      estimatedPayoutCards: 0,
      totalStakeCards: 0,
      whalePayoutCards: 0,
      smallWinCount: 0,
      maxAllowedBudgetCards: 0,
      mode: 'open_rng',
    };
  }

  const activeTickets = tickets.filter((t) => t.status !== 'voided');
  if (activeTickets.length === 0) {
    const remaining = drawCryptoUniquePool(20 - fixed.length, fixed);
    return {
      finalNumbers: [...fixed, ...remaining],
      estimatedPayoutCards: 0,
      totalStakeCards: 0,
      whalePayoutCards: 0,
      smallWinCount: 0,
      maxAllowedBudgetCards: 0,
      mode: 'open_rng',
    };
  }

  // Group identical (sortedNumbers, stakeCards) entries for O(unique patterns) speed with zero rounding error
  const groupMap = new Map<string, { numbers: number[]; stakeCards: number; count: number }>();
  let totalStakeCards = 0;

  for (const t of activeTickets) {
    const nums = sanitizeUniquePoolNumbers(t.selectedNumbers, 10).sort((a, b) => a - b);
    if (nums.length === 0) continue;
    const stake = Math.max(1, Math.min(100_000, Math.round(t.stakeCards ?? 2)));
    totalStakeCards += stake;
    const key = `${nums.join(',')}|${stake}`;
    const existing = groupMap.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      groupMap.set(key, { numbers: nums, stakeCards: stake, count: 1 });
    }
  }

  if (groupMap.size === 0 || totalStakeCards <= 0) {
    const remaining = drawCryptoUniquePool(20 - fixed.length, fixed);
    return {
      finalNumbers: [...fixed, ...remaining],
      estimatedPayoutCards: 0,
      totalStakeCards: 0,
      whalePayoutCards: 0,
      smallWinCount: 0,
      maxAllowedBudgetCards: 0,
      mode: 'open_rng',
    };
  }

  const avgStake = totalStakeCards / activeTickets.length;
  const isSingleSmallBet = activeTickets.length === 1 && totalStakeCards < 500;
  const isSingleLargeBet = activeTickets.length === 1 && totalStakeCards >= 500;

  // Determine strict round payout budget so house keeps a sustainable edge and avoids drain
  let maxAllowedBudgetCards = 0;
  let mode: RiskPlanResult['mode'] = 'house_protected_pool';

  if (isSingleSmallBet) {
    mode = 'solo_controlled';
    const roll = crypto.randomInt(0, 100);
    if (ledger.netReserveCards >= totalStakeCards * 2 && roll < 26) {
      maxAllowedBudgetCards = Math.min(
        Math.round(totalStakeCards * 3.5),
        Math.floor(ledger.netReserveCards * 0.35),
        400
      );
    } else if (ledger.netReserveCards >= totalStakeCards && roll < 18) {
      maxAllowedBudgetCards = Math.min(
        totalStakeCards * 2,
        Math.floor(ledger.netReserveCards * 0.35)
      );
    } else {
      maxAllowedBudgetCards = 0;
    }
  } else if (isSingleLargeBet) {
    mode = 'solo_controlled';
    const roll = crypto.randomInt(0, 100);
    // Single high-stake ticket: protect bankroll aggressively; tiny win allowed only rarely if large surplus exists
    if (ledger.netReserveCards >= totalStakeCards * 4 && roll < 12) {
      maxAllowedBudgetCards = Math.min(
        Math.round(totalStakeCards * 1.5),
        Math.floor(ledger.netReserveCards * 0.2)
      );
    } else {
      maxAllowedBudgetCards = 0;
    }
  } else {
    // Multi-player / active pool: reserve at least ~58% house profit (payout budget <= 42%), tighter if reserve is negative
    const ratio = ledger.netReserveCards < 0 ? 0.25 : 0.42;
    maxAllowedBudgetCards = Math.floor(totalStakeCards * ratio);
  }

  const groups: TicketGroup[] = [];
  const numberExposure = new Float64Array(81);

  for (const g of groupMap.values()) {
    const spotCount = Math.max(1, Math.min(10, g.numbers.length));
    const singleMaxPayout = Math.min(
      MAX_SINGLE_TICKET_PAYOUT_CARDS,
      Math.round(g.stakeCards * maxSpotMultiplier(spotCount))
    );
    const isWhale =
      g.stakeCards >= 1000 ||
      (activeTickets.length >= 3 && g.stakeCards >= Math.max(250, Math.round(avgStake * 1.65))) ||
      (activeTickets.length >= 2 && singleMaxPayout > Math.max(2500, totalStakeCards * 0.55)) ||
      isSingleLargeBet;

    groups.push({
      numbers: g.numbers,
      spotCount,
      stakeCards: g.stakeCards,
      count: g.count,
      isWhale,
    });

    const weight = g.stakeCards * g.count * (isWhale ? 6 : 1);
    for (const n of g.numbers) {
      numberExposure[n] += weight;
    }
  }

  // Adjacency index: number (1..80) -> group indices
  const numToGroups: number[][] = Array.from({ length: 81 }, () => []);
  for (let i = 0; i < groups.length; i++) {
    for (const n of groups[i].numbers) {
      numToGroups[n].push(i);
    }
  }

  const hitCounts = new Uint8Array(groups.length);
  const touched = new Uint32Array(groups.length);

  const evaluateNumbers = (chosen: number[], withNoise = false): EvalScore => {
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
    let whalePayout = 0;
    let smallWinCount = 0;
    let bigMultPenalty = 0;

    for (let i = 0; i < touchedLen; i++) {
      const gIdx = touched[i];
      const hits = hitCounts[gIdx];
      hitCounts[gIdx] = 0; // reset inline for O(touched) cleanup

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
          if (g.isWhale) {
            whalePayout += groupPayout;
          } else {
            smallWinCount += g.count;
          }
          if (mult >= 10) {
            bigMultPenalty += groupPayout;
          }
        }
      }
    }

    const excess = Math.max(0, totalPayout - maxAllowedBudgetCards);
    let score = excess * 10_000 + whalePayout * 40 + bigMultPenalty * 8;

    // When safely inside house budget and zero whale payout, encourage small-stake winners on pools
    if (excess === 0 && whalePayout === 0 && maxAllowedBudgetCards > 0) {
      score -= Math.min(smallWinCount, 30) * 18;
      // Gently nudge modest utilization (up to ~32% of pool) on multi-player rounds so game stays exciting
      const idealSmallUtilization = Math.min(maxAllowedBudgetCards, Math.floor(totalStakeCards * 0.28));
      const smallWinPayout = totalPayout - whalePayout;
      if (smallWinPayout > 0 && smallWinPayout <= idealSmallUtilization) {
        score -= Math.min(200, Math.round(smallWinPayout * 0.25));
      }
    }

    if (withNoise) {
      score += crypto.randomInt(0, 12);
    }

    return { totalPayout, whalePayout, smallWinCount, score };
  };

  const fixedSet = new Set(fixed);
  const availablePool: number[] = [];
  for (let n = 1; n <= 80; n++) {
    if (!fixedSet.has(n)) availablePool.push(n);
  }
  const slotsNeeded = 20 - fixed.length;

  // Sort available numbers by lowest stake exposure first for biased sampling & fallback
  const exposureSortedPool = [...availablePool].sort(
    (a, b) => numberExposure[a] - numberExposure[b] || a - b
  );

  let bestChosen: number[] = [...fixed, ...exposureSortedPool.slice(0, slotsNeeded)];
  let bestEval = evaluateNumbers(bestChosen, false);

  // Phase 1: 100 fast candidate samples (mix of uniform & low-exposure weighted random draws)
  for (let sample = 0; sample < 100; sample++) {
    let pickedExtra: number[];
    if (sample < 40) {
      // Uniform random draw
      pickedExtra = drawCryptoUniquePool(slotsNeeded, fixed);
    } else {
      // Low-exposure biased draw: favor lower-risk pool slice while keeping randomness
      const biasPoolSize = Math.min(
        availablePool.length,
        Math.max(slotsNeeded + 8, Math.round(availablePool.length * (sample < 75 ? 0.65 : 0.45)))
      );
      const subPool = exposureSortedPool.slice(0, biasPoolSize);
      cryptoShuffleInPlace(subPool);
      pickedExtra = subPool.slice(0, slotsNeeded);
    }
    const candidate = [...fixed, ...pickedExtra];
    const ev = evaluateNumbers(candidate, true);
    if (ev.score < bestEval.score) {
      bestChosen = candidate;
      bestEval = ev;
    }
  }

  // Phase 2: Greedy constructive builder if still exposed or over budget
  if (bestEval.score > 0 || bestEval.totalPayout > maxAllowedBudgetCards || bestEval.whalePayout > 0) {
    const greedyChosen = [...fixed];
    const usedSet = new Set(fixed);

    for (let step = 0; step < slotsNeeded; step++) {
      const stepCandidates: { num: number; score: number }[] = [];
      for (let n = 1; n <= 80; n++) {
        if (usedSet.has(n)) continue;
        greedyChosen.push(n);
        const ev = evaluateNumbers(greedyChosen, false);
        stepCandidates.push({ num: n, score: ev.score });
        greedyChosen.pop();
      }
      stepCandidates.sort((a, b) => a.score - b.score);
      // Pick randomly from top-2 lowest-risk numbers at each step for natural board variety
      const topBand =
        stepCandidates.length > 1 &&
        stepCandidates[1].score <= stepCandidates[0].score + Math.max(5, Math.abs(stepCandidates[0].score) * 0.02)
          ? 2
          : 1;
      const chosenNum = stepCandidates[crypto.randomInt(0, topBand)].num;
      greedyChosen.push(chosenNum);
      usedSet.add(chosenNum);
    }

    const greedyEval = evaluateNumbers(greedyChosen, false);
    if (greedyEval.score < bestEval.score) {
      bestChosen = greedyChosen;
      bestEval = greedyEval;
    }
  }

  // Phase 3: Fast 1-swap polish if budget or whale protection still wants tighter optimization
  if (bestEval.totalPayout > maxAllowedBudgetCards || bestEval.whalePayout > 0) {
    const current = [...bestChosen];
    const inCurrent = new Set(current);
    const mutableStartIdx = fixed.length;

    for (let pass = 0; pass < 40; pass++) {
      let improved = false;
      const tryOutIdx = mutableStartIdx + crypto.randomInt(0, current.length - mutableStartIdx);
      const outNum = current[tryOutIdx];

      let bestInNum = -1;
      let bestSwapEval = bestEval;

      for (let n = 1; n <= 80; n++) {
        if (inCurrent.has(n)) continue;
        current[tryOutIdx] = n;
        const ev = evaluateNumbers(current, false);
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
      } else {
        current[tryOutIdx] = outNum;
      }

      if (!improved && pass >= 20) break;
    }
  }

  if (bestEval.totalPayout > maxAllowedBudgetCards) {
    mode = 'min_exposure_floor';
  }

  // Cryptographically shuffle the remaining drawn order while preserving fixed drawn prefix
  const remainingExtras = bestChosen.slice(fixed.length);
  cryptoShuffleInPlace(remainingExtras);
  const finalNumbers = sanitizeUniquePoolNumbers([...fixed, ...remainingExtras], 20);

  return {
    finalNumbers,
    estimatedPayoutCards: bestEval.totalPayout,
    totalStakeCards,
    whalePayoutCards: bestEval.whalePayout,
    smallWinCount: bestEval.smallWinCount,
    maxAllowedBudgetCards,
    mode,
  };
}
