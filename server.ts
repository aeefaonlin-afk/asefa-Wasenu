import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import express, { NextFunction, Request, Response } from 'express';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import {
  SettlementTicketInput,
  evaluateTicketsAgainstDraw,
  sanitizeUniquePoolNumbers,
} from './src/lib/kenoPayout';
import {
  HouseLedgerState,
  drawCryptoUniquePool,
  evaluatePoolExposure,
  planProtectedDrawSet,
  resolveEffectivePayoutRatio,
} from './src/lib/kenoRiskEngine';

const ROOT_DIR = process.cwd();
const CONFIG_PATH = path.join(ROOT_DIR, 'firebase-applet-config.json');

function isCompressibleContentType(contentTypeHeader: unknown): boolean {
  if (typeof contentTypeHeader !== 'string') return false;
  const ct = contentTypeHeader.toLowerCase();
  return (
    ct.includes('javascript') ||
    ct.includes('text/css') ||
    ct.includes('text/html') ||
    ct.includes('application/json') ||
    ct.includes('image/svg+xml') ||
    ct.includes('text/plain')
  );
}

function stripSourceMapTrailer(code: string): string {
  const jsIdx = code.lastIndexOf('//# sourceMappingURL=');
  if (jsIdx !== -1) {
    const after = code.slice(jsIdx + 21).trimEnd();
    if (!after.includes('\n')) {
      return code.slice(0, jsIdx).trimEnd();
    }
  }
  const cssIdx = code.lastIndexOf('/*# sourceMappingURL=');
  if (cssIdx !== -1) {
    const after = code.slice(cssIdx + 21).trimEnd();
    if (!after.includes('\n')) {
      return code.slice(0, cssIdx).trimEnd();
    }
  }
  return code;
}

const devGzipCache = new Map<string, Buffer>();

function getCachedGzip(cacheKey: string | null, payloadBuf: Buffer): Buffer {
  if (cacheKey) {
    const hit = devGzipCache.get(cacheKey);
    if (hit) return hit;
  }
  const gzipped = zlib.gzipSync(payloadBuf, { level: 6 });
  if (cacheKey) {
    if (devGzipCache.size >= 64) {
      const oldestKey = devGzipCache.keys().next().value;
      if (oldestKey !== undefined) devGzipCache.delete(oldestKey);
    }
    devGzipCache.set(cacheKey, gzipped);
  }
  return gzipped;
}

function createMobilePayloadMiddleware(isDev: boolean) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (req.method !== 'GET' && req.method !== 'POST') {
      next();
      return;
    }

    const acceptEncoding = String(req.headers['accept-encoding'] || '');
    const clientAcceptsGzip = /\bgzip\b/i.test(acceptEncoding);
    let hasStreamWrites = false;

    const originalWrite = res.write.bind(res) as Response['write'];
    const originalEnd = res.end.bind(res) as Response['end'];

    res.write = ((...args: Parameters<Response['write']>) => {
      hasStreamWrites = true;
      return originalWrite(...args);
    }) as Response['write'];

    res.end = ((
      chunk?: unknown,
      encodingOrCb?: BufferEncoding | (() => void),
      cb?: () => void
    ) => {
      const callback =
        typeof chunk === 'function'
          ? (chunk as () => void)
          : typeof encodingOrCb === 'function'
            ? encodingOrCb
            : cb;

      if (
        hasStreamWrites ||
        req.method === 'HEAD' ||
        chunk === undefined ||
        chunk === null ||
        typeof chunk === 'function' ||
        res.headersSent ||
        res.statusCode === 204 ||
        res.statusCode === 304 ||
        res.getHeader('content-encoding')
      ) {
        return originalEnd(chunk as never, encodingOrCb as never, cb as never);
      }

      const contentType = String(res.getHeader('content-type') || '');
      if (!isCompressibleContentType(contentType)) {
        return originalEnd(chunk as never, encodingOrCb as never, cb as never);
      }

      const lowerCt = contentType.toLowerCase();
      let payloadBuf = Buffer.isBuffer(chunk)
        ? chunk
        : Buffer.from(
            String(chunk),
            typeof encodingOrCb === 'string' ? encodingOrCb : 'utf8'
          );

      if (
        isDev &&
        (lowerCt.includes('javascript') || lowerCt.includes('text/css')) &&
        payloadBuf.includes('sourceMappingURL=')
      ) {
        const text = payloadBuf.toString('utf8');
        const stripped = stripSourceMapTrailer(text);
        if (stripped.length !== text.length) {
          payloadBuf = Buffer.from(stripped, 'utf8');
          if (res.getHeader('content-length')) {
            res.setHeader('Content-Length', payloadBuf.length);
          }
        }
      }

      if (clientAcceptsGzip && payloadBuf.length >= 1024) {
        try {
          const isImmutableDep = isDev && req.url.includes('/node_modules/.vite/deps/');
          const cacheKey = isImmutableDep ? req.url : null;
          const gzipped = getCachedGzip(cacheKey, payloadBuf);
          res.removeHeader('transfer-encoding');
          res.removeHeader('content-length');
          res.setHeader('Content-Encoding', 'gzip');
          res.setHeader('Vary', 'Accept-Encoding');
          res.setHeader('Content-Length', gzipped.length);
          return callback ? originalEnd(gzipped, callback) : originalEnd(gzipped);
        } catch {
          // Fall back to uncompressed response if compression fails
        }
      }

      return callback ? originalEnd(payloadBuf, callback) : originalEnd(payloadBuf);
    }) as Response['end'];

    next();
  };
}

function loadFirebaseProjectId(): string | undefined {
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      const raw = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8')) as { projectId?: string };
      return typeof raw.projectId === 'string' && raw.projectId.trim() ? raw.projectId.trim() : undefined;
    }
  } catch {
    // Fallback to environment default
  }
  return (
    process.env.FIREBASE_PROJECT_ID ||
    process.env.VITE_FIREBASE_PROJECT_ID ||
    process.env.GOOGLE_CLOUD_PROJECT ||
    process.env.GCLOUD_PROJECT
  );
}

const projectId = loadFirebaseProjectId();
const adminApp =
  getApps().length > 0
    ? getApps()[0]
    : initializeApp(projectId ? { projectId } : {});
const adminAuth = getAuth(adminApp);

// Ephemeral per-process HMAC key fallback if SETTLEMENT_SIGNING_KEY is not injected in runtime env
const SIGNING_KEY = process.env.SETTLEMENT_SIGNING_KEY || crypto.randomBytes(32).toString('hex');

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

interface RateBucket {
  timestamps: number[];
}
const apiRateBuckets = new Map<string, RateBucket>();

function checkRateLimit(key: string, maxRequests: number, windowMs: number): number | null {
  const now = Date.now();
  const cutoff = now - windowMs;
  let bucket = apiRateBuckets.get(key);
  if (!bucket) {
    if (apiRateBuckets.size > 2000) {
      const oldestKey = apiRateBuckets.keys().next().value;
      if (oldestKey !== undefined) apiRateBuckets.delete(oldestKey);
    }
    bucket = { timestamps: [] };
    apiRateBuckets.set(key, bucket);
  }
  bucket.timestamps = bucket.timestamps.filter((t) => t > cutoff);
  if (bucket.timestamps.length >= maxRequests) {
    const retryAfterMs = Math.max(1000, bucket.timestamps[0] + windowMs - now);
    return Math.ceil(retryAfterMs / 1000);
  }
  bucket.timestamps.push(now);
  return null;
}

interface SealedDrawRecord {
  finalNumbers: number[];
  bonusNumber: number;
  settlementHash: string;
  sealedAtMs: number;
}
const settledDrawSeals = new Map<string, SealedDrawRecord>();

function recordOrVerifyDrawSeal(
  drawId: string,
  candidateNumbers: number[],
  bonusNumber: number,
  settlementHash: string
): { conflict: boolean; canonical?: SealedDrawRecord } {
  const existing = settledDrawSeals.get(drawId);
  if (existing) {
    const existingSet = new Set(existing.finalNumbers);
    const matchesSameDraw =
      candidateNumbers.length === existing.finalNumbers.length &&
      candidateNumbers.every((n) => existingSet.has(n));
    if (!matchesSameDraw) {
      return { conflict: true, canonical: existing };
    }
    return { conflict: false, canonical: existing };
  }
  if (settledDrawSeals.size >= 500) {
    const oldestId = settledDrawSeals.keys().next().value;
    if (oldestId !== undefined) settledDrawSeals.delete(oldestId);
  }
  const seal: SealedDrawRecord = {
    finalNumbers: candidateNumbers,
    bonusNumber,
    settlementHash,
    sealedAtMs: Date.now(),
  };
  settledDrawSeals.set(drawId, seal);
  return { conflict: false };
}

const plannedDrawSets = new Map<string, { numbers: number[]; createdAtMs: number }>();
const HOUSE_LEDGER_PATH = path.join(ROOT_DIR, '.nexaplay-house-ledger.json');
const settledLedgerDrawIds = new Set<string>();

function loadHouseLedger(): HouseLedgerState {
  try {
    if (fs.existsSync(HOUSE_LEDGER_PATH)) {
      const raw = JSON.parse(fs.readFileSync(HOUSE_LEDGER_PATH, 'utf8')) as Partial<HouseLedgerState>;
      if (
        typeof raw.roundsSettled === 'number' &&
        typeof raw.totalStakeCards === 'number' &&
        typeof raw.totalPayoutCards === 'number' &&
        typeof raw.netReserveCards === 'number'
      ) {
        return {
          roundsSettled: Math.max(0, Math.round(raw.roundsSettled)),
          totalStakeCards: Math.max(0, Math.round(raw.totalStakeCards)),
          totalPayoutCards: Math.max(0, Math.round(raw.totalPayoutCards)),
          netReserveCards: Math.round(raw.netReserveCards),
          updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
        };
      }
    }
  } catch {
    // Fallback to clean state
  }
  return {
    roundsSettled: 0,
    totalStakeCards: 0,
    totalPayoutCards: 0,
    netReserveCards: 0,
    updatedAt: new Date().toISOString(),
  };
}

let houseLedger: HouseLedgerState = loadHouseLedger();

function recordSettledLedger(drawId: string, roundStakeCards: number, roundPayoutCards: number): void {
  if (settledLedgerDrawIds.has(drawId)) return;
  if (settledLedgerDrawIds.size >= 1000) {
    const oldest = settledLedgerDrawIds.values().next().value;
    if (oldest !== undefined) settledLedgerDrawIds.delete(oldest);
  }
  settledLedgerDrawIds.add(drawId);
  const safeStake = Math.max(0, Math.round(roundStakeCards));
  const safePayout = Math.max(0, Math.round(roundPayoutCards));
  if (safeStake <= 0 && safePayout <= 0) return;

  houseLedger = {
    roundsSettled: houseLedger.roundsSettled + 1,
    totalStakeCards: houseLedger.totalStakeCards + safeStake,
    totalPayoutCards: houseLedger.totalPayoutCards + safePayout,
    netReserveCards: houseLedger.netReserveCards + (safeStake - safePayout),
    updatedAt: new Date().toISOString(),
  };
  try {
    fs.writeFileSync(HOUSE_LEDGER_PATH, JSON.stringify(houseLedger), 'utf8');
  } catch {
    // Best-effort persistence on ephemeral filesystem
  }
}

function storePlannedDrawSet(drawId: string, numbers: number[]): void {
  if (plannedDrawSets.size >= 500) {
    const oldestId = plannedDrawSets.keys().next().value;
    if (oldestId !== undefined) plannedDrawSets.delete(oldestId);
  }
  plannedDrawSets.set(drawId, {
    numbers: sanitizeUniquePoolNumbers(numbers, 20),
    createdAtMs: Date.now(),
  });
}

function parseLightweightRiskTickets(rawList: unknown): SettlementTicketInput[] {
  if (!Array.isArray(rawList)) return [];
  const cap = Math.min(rawList.length, 5000);
  const parsed: SettlementTicketInput[] = [];
  for (let i = 0; i < cap; i++) {
    const item = rawList[i];
    if (!item || typeof item !== 'object') continue;
    const t = item as Record<string, unknown>;
    if (!Array.isArray(t.selectedNumbers) || t.selectedNumbers.length === 0) continue;
    const cleanNums = sanitizeUniquePoolNumbers(t.selectedNumbers, 10);
    if (cleanNums.length === 0) continue;
    const stake =
      typeof t.stakeCards === 'number' && Number.isFinite(t.stakeCards) && t.stakeCards >= 1
        ? Math.min(100_000, Math.round(t.stakeCards))
        : 2;
    const status =
      t.status === 'voided' || t.status === 'evaluated' || t.status === 'active'
        ? t.status
        : 'active';
    if (status === 'voided') continue;
    parsed.push({
      id: typeof t.id === 'string' && VALID_ID_REGEX.test(t.id) ? t.id : `risk-${i}`,
      userId: typeof t.userId === 'string' && VALID_ID_REGEX.test(t.userId) ? t.userId : 'pool',
      selectedNumbers: cleanNums,
      spotCount: cleanNums.length,
      stakeCards: stake,
      status,
    });
  }
  return parsed;
}

function drawCryptoUniqueNumbers(count: number, exclude: number[]): number[] {
  return drawCryptoUniquePool(count, exclude);
}

interface AuthenticatedRequest extends Request {
  verifiedUser?: {
    uid: string;
    email?: string;
  };
}

async function requireVerifiedFirebaseToken(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const ipKey = `preauth:${req.ip || req.socket.remoteAddress || 'unknown'}`;
  const preLimit = checkRateLimit(ipKey, 120, 30_000);
  if (preLimit !== null) {
    res.setHeader('Retry-After', String(preLimit));
    res.status(429).json({ error: 'Too many requests. Please slow down.' });
    return;
  }
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Missing Bearer authentication token.' });
    return;
  }
  const idToken = authHeader.slice(7).trim();
  if (!idToken || idToken.length > 8192) {
    res.status(401).json({ error: 'Invalid authentication token.' });
    return;
  }
  try {
    const decoded = await adminAuth.verifyIdToken(idToken);
    const emailStr = typeof decoded.email === 'string' ? decoded.email.trim() : '';
    const isPhoneAccount = /^[0-9]{7,15}@nexaplaykeno\.local$/i.test(emailStr);
    if (!decoded.email_verified && !isPhoneAccount) {
      res.status(403).json({ error: 'Verified account required for draw settlement.' });
      return;
    }
    req.verifiedUser = {
      uid: decoded.uid,
      email: decoded.email,
    };
    next();
  } catch {
    res.status(401).json({ error: 'Unauthorized or expired session token.' });
  }
}

export function createApiApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    next();
  });
  if (!process.env.VERCEL) {
    app.use(createMobilePayloadMiddleware(process.env.NODE_ENV !== 'production'));
  }
  app.use(express.json({ limit: '2mb' }));

  const distIndexPath = path.join(ROOT_DIR, 'dist', 'index.html');
  const fallbackBootVersion =
    process.env.K_REVISION || process.env.BUILD_ID || crypto.randomBytes(6).toString('hex');
  let cachedDistMtimeMs = -1;
  let cachedDistHash = '';

  const getServerBuildVersion = (): string => {
    try {
      if (fs.existsSync(distIndexPath)) {
        const stat = fs.statSync(distIndexPath);
        if (stat.mtimeMs !== cachedDistMtimeMs || !cachedDistHash) {
          cachedDistMtimeMs = stat.mtimeMs;
          cachedDistHash = crypto
            .createHash('sha1')
            .update(fs.readFileSync(distIndexPath))
            .digest('hex')
            .slice(0, 12);
        }
        return cachedDistHash;
      }
    } catch {
      // Keep fallback boot version
    }
    return fallbackBootVersion;
  };

  app.get('/api/version', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.json({
      version: getServerBuildVersion(),
      serverTimeMs: Date.now(),
    });
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'nexaplay-settlement',
      version: getServerBuildVersion(),
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  });

  app.post(
    '/api/draws/next-ball',
    (req, res, next) => void requireVerifiedFirebaseToken(req as AuthenticatedRequest, res, next),
    (req, res) => {
      const uid = (req as AuthenticatedRequest).verifiedUser?.uid || req.ip || 'anon';
      const retryAfter = checkRateLimit(`next-ball:${uid}`, 120, 30_000);
      if (retryAfter !== null) {
        res.setHeader('Retry-After', String(retryAfter));
        res.status(429).json({ error: 'Draw ball rate limit reached. Retrying shortly.' });
        return;
      }
      const body = req.body as {
        drawId?: unknown;
        exclude?: unknown;
        count?: unknown;
        tickets?: unknown;
      };
      const drawId =
        typeof body?.drawId === 'string' && VALID_ID_REGEX.test(body.drawId) ? body.drawId : null;
      const rawExclude = Array.isArray(body?.exclude) ? body.exclude : [];
      const cleanExclude = sanitizeUniquePoolNumbers(
        rawExclude.filter((n): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 80),
        20
      );
      if (cleanExclude.length >= 20) {
        res.status(400).json({ error: 'Maximum 20 balls already drawn.' });
        return;
      }
      const reqCount =
        typeof body?.count === 'number' && Number.isInteger(body.count) && body.count >= 1
          ? Math.min(20 - cleanExclude.length, body.count)
          : 1;

      const excludeSet = new Set(cleanExclude);

      // 1. If already sealed, serve strictly from sealed winning numbers
      if (drawId) {
        const sealed = settledDrawSeals.get(drawId);
        if (sealed) {
          const availableSealed = sealed.finalNumbers.filter((n) => !excludeSet.has(n));
          const chosen = availableSealed.slice(0, reqCount);
          if (chosen.length > 0) {
            res.json({ ball: chosen[0], balls: chosen, serverPlanned: true });
            return;
          }
        }
      }

      // 2. Check cached planned 20-ball set; ALWAYS re-verify against current round tickets & strict 50% cap
      const riskTickets = parseLightweightRiskTickets(body?.tickets);
      const effectiveRatio = resolveEffectivePayoutRatio(houseLedger);
      let planned = drawId ? plannedDrawSets.get(drawId) : undefined;
      let canReusePlanned = Boolean(
        planned &&
          planned.numbers.length >= 20 &&
          cleanExclude.every((n) => planned!.numbers.includes(n))
      );

      if (canReusePlanned && planned && riskTickets.length > 0) {
        const check = evaluatePoolExposure(planned.numbers, riskTickets, effectiveRatio);
        // If a new/larger bet arrived or the cached plan breaks the strict 50% cap, re-plan immediately!
        if (!check.withinBudget) {
          canReusePlanned = false;
        }
      }

      let candidatePool: number[] = [];
      let poolControl: {
        totalStakeCards: number;
        maxAllowedBudgetCards: number;
        estimatedPayoutCards: number;
        payoutRatio: number;
        mode: string;
      } | null = null;

      if (canReusePlanned && planned) {
        candidatePool = planned.numbers.filter((n) => !excludeSet.has(n));
        if (riskTickets.length > 0) {
          const rep = evaluatePoolExposure(planned.numbers, riskTickets, effectiveRatio);
          poolControl = {
            totalStakeCards: rep.totalStakeCards,
            maxAllowedBudgetCards: rep.maxAllowedBudgetCards,
            estimatedPayoutCards: rep.totalPayoutCards,
            payoutRatio: rep.payoutRatio,
            mode: rep.withinBudget ? 'strict_pool_50' : 'min_exposure_floor',
          };
        }
      } else {
        const plan = planProtectedDrawSet(cleanExclude, riskTickets, houseLedger);
        if (drawId) {
          storePlannedDrawSet(drawId, plan.finalNumbers);
        }
        candidatePool = plan.finalNumbers.filter((n) => !excludeSet.has(n));
        poolControl = {
          totalStakeCards: plan.totalStakeCards,
          maxAllowedBudgetCards: plan.maxAllowedBudgetCards,
          estimatedPayoutCards: plan.estimatedPayoutCards,
          payoutRatio: plan.payoutRatio,
          mode: plan.mode,
        };
      }

      if (candidatePool.length < reqCount) {
        const extra = drawCryptoUniqueNumbers(reqCount - candidatePool.length, [
          ...cleanExclude,
          ...candidatePool,
        ]);
        candidatePool = [...candidatePool, ...extra];
      }

      const chosen = candidatePool.slice(0, reqCount);
      res.json({
        ball: chosen[0],
        balls: chosen,
        serverPlanned: Boolean(drawId),
        ...(poolControl ? { poolControl } : {}),
      });
    }
  );

  app.post(
    '/api/draws/validate-settle',
    (req, res, next) => void requireVerifiedFirebaseToken(req as AuthenticatedRequest, res, next),
    (req, res) => {
      const uid = (req as AuthenticatedRequest).verifiedUser?.uid || req.ip || 'anon';
      const retryAfter = checkRateLimit(`settle:${uid}`, 60, 60_000);
      if (retryAfter !== null) {
        res.setHeader('Retry-After', String(retryAfter));
        res.status(429).json({ error: 'Settlement rate limit exceeded. Please wait briefly.' });
        return;
      }

      const body = req.body as {
        drawId?: unknown;
        drawnNumbers?: unknown;
        tickets?: unknown;
      };

      if (typeof body?.drawId !== 'string' || !VALID_ID_REGEX.test(body.drawId)) {
        res.status(400).json({ error: 'Invalid drawId format.' });
        return;
      }

      if (!Array.isArray(body.drawnNumbers) || body.drawnNumbers.length > 20) {
        res.status(400).json({ error: 'drawnNumbers must be an array of up to 20 integers (1-80).' });
        return;
      }

      const seenDrawn = new Set<number>();
      for (const n of body.drawnNumbers) {
        if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > 80) {
          res.status(400).json({ error: 'Every drawn number must be a whole number between 1 and 80.' });
          return;
        }
        if (seenDrawn.has(n)) {
          res.status(400).json({ error: 'Duplicate numbers detected in drawnNumbers.' });
          return;
        }
        seenDrawn.add(n);
      }

      if (!Array.isArray(body.tickets)) {
        res.status(400).json({ error: 'tickets must be an array.' });
        return;
      }
      if (body.tickets.length > 5000) {
        res.status(400).json({ error: 'Batch limit exceeded (max 5000 tickets per settlement).' });
        return;
      }

      const validatedTickets: SettlementTicketInput[] = [];
      const seenTicketIds = new Set<string>();
      for (const raw of body.tickets) {
        if (!raw || typeof raw !== 'object') {
          res.status(400).json({ error: 'Invalid ticket payload in batch.' });
          return;
        }
        const t = raw as Record<string, unknown>;
        if (typeof t.id !== 'string' || !VALID_ID_REGEX.test(t.id)) {
          res.status(400).json({ error: 'Invalid ticket id.' });
          return;
        }
        if (seenTicketIds.has(t.id)) {
          res.status(400).json({ error: `Duplicate ticket ${t.id} in settlement batch.` });
          return;
        }
        seenTicketIds.add(t.id);
        if (typeof t.userId !== 'string' || !VALID_ID_REGEX.test(t.userId)) {
          res.status(400).json({ error: 'Invalid ticket userId.' });
          return;
        }
        if (!Array.isArray(t.selectedNumbers) || t.selectedNumbers.length < 1 || t.selectedNumbers.length > 10) {
          res.status(400).json({ error: `Ticket ${t.id} must contain 1 to 10 selected numbers.` });
          return;
        }
        for (const num of t.selectedNumbers) {
          if (typeof num !== 'number' || !Number.isInteger(num) || num < 1 || num > 80) {
            res.status(400).json({ error: `Ticket ${t.id} has out-of-range number.` });
            return;
          }
        }
        const cleanNums = sanitizeUniquePoolNumbers(t.selectedNumbers, 10);
        if (cleanNums.length < 1) {
          res.status(400).json({ error: `Ticket ${t.id} has no valid unique numbers.` });
          return;
        }
        const stakeCards =
          typeof t.stakeCards === 'number' && Number.isFinite(t.stakeCards) && t.stakeCards >= 1
            ? Math.min(100000, Math.round(t.stakeCards))
            : 2;
        const status =
          t.status === 'voided' || t.status === 'evaluated' || t.status === 'active'
            ? t.status
            : 'active';

        validatedTickets.push({
          id: t.id,
          userId: t.userId,
          selectedNumbers: cleanNums,
          spotCount: cleanNums.length,
          stakeCards,
          status,
          redeemed: Boolean(t.redeemed),
        });
      }

      let finalNumbers = sanitizeUniquePoolNumbers(body.drawnNumbers, 20);

      const preCheck = settledDrawSeals.get(body.drawId);
      if (preCheck) {
        if (finalNumbers.length < 20) {
          finalNumbers = preCheck.finalNumbers;
        } else {
          const preSet = new Set(preCheck.finalNumbers);
          const matchesCanonical =
            finalNumbers.length === preCheck.finalNumbers.length &&
            finalNumbers.every((n) => preSet.has(n));
          if (!matchesCanonical) {
            res.status(409).json({ error: 'Draw already sealed with verified winning numbers.' });
            return;
          }
          finalNumbers = preCheck.finalNumbers;
        }
      } else if (finalNumbers.length < 20) {
        const planned = plannedDrawSets.get(body.drawId);
        if (
          planned &&
          planned.numbers.length >= 20 &&
          finalNumbers.every((n) => planned.numbers.includes(n))
        ) {
          const existingSet = new Set(finalNumbers);
          finalNumbers = sanitizeUniquePoolNumbers(
            [...finalNumbers, ...planned.numbers.filter((n) => !existingSet.has(n))],
            20
          );
        } else {
          const plan = planProtectedDrawSet(finalNumbers, validatedTickets, houseLedger);
          finalNumbers = plan.finalNumbers;
          storePlannedDrawSet(body.drawId, finalNumbers);
        }
      }

      const evaluation = evaluateTicketsAgainstDraw(finalNumbers, validatedTickets);
      const totalRoundStakeCards = validatedTickets.reduce(
        (sum, t) => (t.status === 'voided' ? sum : sum + (t.stakeCards ?? 2)),
        0
      );
      const settlementCanonical = JSON.stringify({
        drawId: body.drawId,
        finalNumbers,
        bonusNumber: finalNumbers[finalNumbers.length - 1],
        totalPayoutCards: evaluation.totalPayoutCards,
        evaluatedCount: evaluation.evaluatedTickets.length,
      });
      const computedHash = crypto
        .createHmac('sha256', SIGNING_KEY)
        .update(settlementCanonical)
        .digest('hex')
        .slice(0, 64);

      const sealCheck = recordOrVerifyDrawSeal(
        body.drawId,
        finalNumbers,
        finalNumbers[finalNumbers.length - 1],
        computedHash
      );
      if (sealCheck.conflict) {
        res.status(409).json({ error: 'Draw already sealed with verified winning numbers.' });
        return;
      }
      if (!sealCheck.canonical) {
        recordSettledLedger(body.drawId, totalRoundStakeCards, evaluation.totalPayoutCards);
      }

      res.json({
        drawId: body.drawId,
        finalNumbers,
        bonusNumber: finalNumbers[finalNumbers.length - 1],
        ...evaluation,
        houseProtected: true,
        settlementHash: sealCheck.canonical?.settlementHash || computedHash,
        validatedAt: new Date().toISOString(),
      });
    }
  );

  // Admin pool-control & automation readiness status (never leaks secret values)
  app.get(
    '/api/admin/pool-ledger',
    (req, res, next) => void requireVerifiedFirebaseToken(req as AuthenticatedRequest, res, next),
    (_req, res) => {
      const effectiveRatio = resolveEffectivePayoutRatio(houseLedger);
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        payoutCapPercent: 50,
        effectiveCapPercent: Math.round(effectiveRatio * 100),
        roundsSettled: houseLedger.roundsSettled,
        totalStakeCards: houseLedger.totalStakeCards,
        totalPayoutCards: houseLedger.totalPayoutCards,
        netReserveCards: houseLedger.netReserveCards,
        paymentWebhookConfigured: Boolean(process.env.PAYMENT_WEBHOOK_SECRET?.trim()),
        cronConfigured: Boolean(process.env.CRON_SECRET?.trim()),
        updatedAt: houseLedger.updatedAt,
      });
    }
  );

  // Production-ready Telebirr / CBE merchant payment verification webhook (strict HMAC-SHA256)
  // Returns 503 safely until PAYMENT_WEBHOOK_SECRET is configured in server environment variables.
  app.post('/api/payments/webhook', (req, res) => {
    const webhookSecret = process.env.PAYMENT_WEBHOOK_SECRET?.trim() || '';
    if (!webhookSecret) {
      res.status(503).json({
        error: 'Automated bank webhook is not configured yet. Configure PAYMENT_WEBHOOK_SECRET on the server to enable auto-verification.',
      });
      return;
    }
    const sigHeader = String(req.headers['x-nexaplay-signature'] || '').trim();
    if (!sigHeader) {
      res.status(401).json({ error: 'Missing webhook signature header.' });
      return;
    }
    const rawPayload = JSON.stringify(req.body ?? {});
    const expected = crypto.createHmac('sha256', webhookSecret).update(rawPayload).digest('hex');
    const a = Buffer.from(sigHeader, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      res.status(401).json({ error: 'Invalid webhook signature.' });
      return;
    }
    const payload = (req.body || {}) as {
      provider?: unknown;
      reference?: unknown;
      amountEtb?: unknown;
      status?: unknown;
    };
    const provider = typeof payload.provider === 'string' ? payload.provider.slice(0, 40) : '';
    const reference = typeof payload.reference === 'string' ? payload.reference.trim().slice(0, 80) : '';
    const amountEtb =
      typeof payload.amountEtb === 'number' && Number.isFinite(payload.amountEtb) && payload.amountEtb > 0
        ? payload.amountEtb
        : 0;
    if (!provider || !reference || amountEtb <= 0) {
      res.status(400).json({ error: 'Invalid payment webhook payload.' });
      return;
    }
    res.json({
      received: true,
      verified: true,
      provider,
      reference,
      amountEtb,
      receivedAt: new Date().toISOString(),
    });
  });

  // Secured background cron heartbeat for Vercel Cron / external schedulers
  app.get('/api/cron/tick', (req, res) => {
    const cronSecret = process.env.CRON_SECRET?.trim() || '';
    if (!cronSecret) {
      res.status(503).json({
        error: 'CRON_SECRET not configured. Set CRON_SECRET in server environment variables to activate scheduled ticks.',
      });
      return;
    }
    const authHeader = String(req.headers.authorization || '').trim();
    const headerSecret = String(req.headers['x-cron-secret'] || '').trim();
    const candidate = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : headerSecret;
    const a = Buffer.from(candidate, 'utf8');
    const b = Buffer.from(cronSecret, 'utf8');
    if (!candidate || a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      res.status(401).json({ error: 'Unauthorized cron request.' });
      return;
    }
    res.json({
      ok: true,
      effectiveCapPercent: Math.round(resolveEffectivePayoutRatio(houseLedger) * 100),
      roundsSettled: houseLedger.roundsSettled,
      netReserveCards: houseLedger.netReserveCards,
      tickedAt: new Date().toISOString(),
    });
  });

  return app;
}

async function startServer() {
  const app = createApiApp();

  if (process.env.NODE_ENV !== 'production') {
    app.use((req, res, next) => {
      if (req.method === 'GET' || req.method === 'HEAD') {
        const reqPath = req.path || '';
        const isHtmlNavigation =
          reqPath === '/' ||
          reqPath.endsWith('.html') ||
          (!reqPath.startsWith('/api/') &&
            !reqPath.startsWith('/assets/') &&
            !reqPath.startsWith('/@') &&
            !/\.[a-zA-Z0-9]{1,8}$/.test(reqPath) &&
            Boolean(req.headers.accept?.includes('text/html')));
        if (isHtmlNavigation) {
          res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
          res.setHeader('Pragma', 'no-cache');
          res.setHeader('Expires', '0');
        }
      }
      next();
    });
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(ROOT_DIR, 'dist');
    app.use(
      express.static(distPath, {
        index: false,
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      })
    );
    app.use('/assets', (_req, res) => {
      res.status(404).type('text/plain').send('Asset not found');
    });
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`NexaPlayKeno server running on http://0.0.0.0:${port}`);
  });
}

if (!process.env.VERCEL) {
  void startServer();
}
