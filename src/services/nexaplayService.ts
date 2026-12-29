import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  BOOTSTRAPPED_OWNER_EMAIL,
  OperationType,
  auth,
  db,
  handleFirestoreError,
  isFirestoreTransientError,
} from '../lib/firebase';
import { DEFAULT_ADMIN_PIN_HASH } from '../lib/adminLock';
import { buildTicketVerifyLink } from '../lib/publicLinks';
import {
  getAlignedCycleTargetMs,
  getRoundTargetMs,
  getSyncedNowMs,
  hasServerClockSynced,
  isOnAlignedBoundary,
  syncServerClock,
  toTimestampMs,
} from '../lib/serverClock';
import {
  STRICT_HOUSE_PAYOUT_RATIO,
  pickStrictPoolSafeBall,
  planStrictPoolProtectedDraw,
  webCryptoRandomInt,
} from '../lib/kenoPoolGuard';

async function ensureFreshClockForFirstBet(): Promise<void> {
  if (hasServerClockSynced() || typeof fetch !== 'function') return;
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 800);
  try {
    const start = Date.now();
    const res = await fetch('/api/version', { cache: 'no-store', signal: controller.signal });
    if (res.ok) {
      const data = (await res.json()) as { serverTimeMs?: unknown };
      if (typeof data.serverTimeMs === 'number' && Number.isFinite(data.serverTimeMs)) {
        syncServerClock(data.serverTimeMs, Math.max(0, Date.now() - start));
      }
    }
  } catch {
    // Fallback cleanly to current getSyncedNowMs() if offline or slow
  } finally {
    window.clearTimeout(timeout);
  }
}
import { generateUniqueId } from '../lib/sound';
import {
  ActivityLog,
  ClientPlatform,
  ClientStatus,
  DigitalTicket,
  DrawRecord,
  DrawResult,
  DrawSchedule,
  LicenseStatus,
  NotificationItem,
  PlatformSetting,
  PublicBetFeedItem,
  RecurrenceFrequency,
  ScheduleType,
  SoftwareLicense,
  SupportPriority,
  SupportStatus,
  SupportTicket,
  SystemBackup,
  UserPrivateInfo,
  UserProfile,
  UserRole,
  WalletTopup,
} from '../types/nexaplay';
import {
  createDrawSchedule,
  deleteDrawSchedule,
  ensureFirestoreOnline,
  isFirestoreOfflineError,
  updateDrawSchedule,
} from './db';

import { OWNER_PAYMENT_ACCOUNTS } from '../lib/paymentAccounts';
import { validateBankTransactionRef } from '../lib/paymentRefValidation';
import { isSyntheticPhoneEmail } from '../lib/phoneAuth';
export { OWNER_PAYMENT_ACCOUNTS };

function isMissingIndexError(error: unknown): boolean {
  if (!error) return false;
  const code = typeof error === 'object' && 'code' in error ? String((error as { code?: unknown }).code) : '';
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  return (
    code === 'failed-precondition' ||
    msg.includes('requires an index') ||
    msg.includes('failed-precondition')
  );
}

function toTimestampMillis(val: unknown): number {
  if (!val) return 0;
  if (val instanceof Date) return Number.isNaN(val.getTime()) ? 0 : val.getTime();
  if (typeof val === 'string' || typeof val === 'number') {
    const ms = new Date(val).getTime();
    return Number.isNaN(ms) ? 0 : ms;
  }
  if (typeof val === 'object' && val !== null && 'toDate' in val) {
    const d = (val as { toDate: () => Date }).toDate();
    return Number.isNaN(d.getTime()) ? 0 : d.getTime();
  }
  if (typeof val === 'object' && val !== null && 'seconds' in val) {
    return (val as { seconds: number }).seconds * 1000;
  }
  return 0;
}

// Ensure unique integers within [1, 80] and bounded count
export function sanitizeDrawNumbers(nums: number[], maxLen = 20): number[] {
  const unique = Array.from(
    new Set(nums.filter((n) => Number.isInteger(n) && n >= 1 && n <= 80))
  );
  return unique.slice(0, maxLen);
}

export function drawRandomUniqueNumbers(count: number, exclude: number[] = []): number[] {
  const pool: number[] = [];
  const excludedSet = new Set(exclude);
  for (let i = 1; i <= 80; i++) {
    if (!excludedSet.has(i)) pool.push(i);
  }
  const picked: number[] = [];
  const target = Math.min(count, pool.length);
  for (let i = 0; i < target; i++) {
    const idx = Math.floor(Math.random() * pool.length);
    picked.push(pool[idx]);
    pool.splice(idx, 1);
  }
  return picked;
}

export interface RoundRiskTicketInput {
  id?: string;
  userId?: string;
  selectedNumbers: number[];
  stakeCards: number;
}

const roundRiskTicketsCache = new Map<string, RoundRiskTicketInput[]>();

function cacheRoundRiskTickets(drawId: string, list: RoundRiskTicketInput[]): void {
  if (roundRiskTicketsCache.size >= 100) {
    const oldest = roundRiskTicketsCache.keys().next().value;
    if (oldest !== undefined) roundRiskTicketsCache.delete(oldest);
  }
  roundRiskTicketsCache.set(drawId, list);
}

async function loadRoundRiskTickets(
  actor: UserProfile,
  drawId: string,
  expectedMinCount = 0
): Promise<RoundRiskTicketInput[]> {
  if (!drawId) return [];
  const cached = roundRiskTicketsCache.get(drawId);
  if (cached && (expectedMinCount <= 0 || cached.length >= expectedMinCount)) {
    return cached;
  }

  const collected: RoundRiskTicketInput[] = [];
  const isOperator = actor.role === 'owner' || actor.role === 'admin';
  try {
    if (isOperator) {
      const snap = await getDocs(
        query(collection(db, 'tickets'), where('drawId', '==', drawId))
      );
      snap.forEach((tDoc) => {
        const t = tDoc.data() as DigitalTicket;
        if (t.drawId !== drawId || t.status === 'voided') return;
        const cleanNums = sanitizeDrawNumbers(t.selectedNumbers, 10);
        if (cleanNums.length === 0) return;
        collected.push({
          id: t.id,
          userId: t.userId,
          selectedNumbers: cleanNums,
          stakeCards: Math.max(1, Math.round(t.stakeCards ?? 2)),
        });
      });
    } else {
      const [feedSnap, ownSnap] = await Promise.all([
        getDocs(
          query(
            collection(db, 'publicBetFeed'),
            where('visibility', '==', 'public'),
            where('drawId', '==', drawId)
          )
        ).catch((err) => {
          if (!isMissingIndexError(err)) throw err;
          return getDocs(
            query(collection(db, 'publicBetFeed'), where('visibility', '==', 'public'), limit(350))
          );
        }),
        getDocs(
          query(collection(db, 'tickets'), where('userId', '==', actor.uid), limit(150))
        ).catch(() => null),
      ]);

      const ownEntries: RoundRiskTicketInput[] = [];
      const ownSigCounts = new Map<string, number>();
      ownSnap?.forEach((tDoc) => {
        const t = tDoc.data() as DigitalTicket;
        if (t.drawId !== drawId || t.status === 'voided') return;
        const cleanNums = sanitizeDrawNumbers(t.selectedNumbers, 10).sort((a, b) => a - b);
        if (cleanNums.length === 0) return;
        const stake = Math.max(1, Math.round(t.stakeCards ?? 2));
        ownEntries.push({
          id: t.id,
          userId: t.userId,
          selectedNumbers: cleanNums,
          stakeCards: stake,
        });
        const sig = `${cleanNums.join('-')}_${stake}`;
        ownSigCounts.set(sig, (ownSigCounts.get(sig) ?? 0) + 1);
      });
      collected.push(...ownEntries);

      feedSnap.forEach((fDoc) => {
        const item = fDoc.data() as PublicBetFeedItem;
        if (item.drawId !== drawId || item.status === 'Voided') return;
        const cleanNums = sanitizeDrawNumbers(item.selectedNumbers, 10).sort((a, b) => a - b);
        if (cleanNums.length === 0) return;
        const stake = Math.max(1, Math.round(item.stakeCards ?? 2));
        const sig = `${cleanNums.join('-')}_${stake}`;
        const ownRem = ownSigCounts.get(sig) ?? 0;
        if (ownRem > 0) {
          ownSigCounts.set(sig, ownRem - 1);
          return;
        }
        collected.push({
          id: item.id,
          userId: item.maskedPlayer || 'pool',
          selectedNumbers: cleanNums,
          stakeCards: stake,
        });
      });
    }
    cacheRoundRiskTickets(drawId, collected);
  } catch {
    // Non-blocking fallback: return any gathered partial risk entries
  }
  return collected;
}

export async function fetchNextCryptoBall(
  exclude: number[] = [],
  drawId?: string,
  tickets?: RoundRiskTicketInput[]
): Promise<number> {
  const batch = await fetchNextBatchCryptoBalls(1, exclude, drawId, tickets);
  return batch[0];
}

export async function fetchNextBatchCryptoBalls(
  count = 1,
  exclude: number[] = [],
  drawId?: string,
  tickets?: RoundRiskTicketInput[]
): Promise<number[]> {
  const cleanExclude = sanitizeDrawNumbers(exclude, 20);
  const safeCount = Math.max(1, Math.min(20 - cleanExclude.length, Math.round(count)));
  try {
    const currentUser = auth.currentUser;
    if (currentUser) {
      const idToken = await currentUser.getIdToken();
      const bodyPayload: Record<string, unknown> = {
        exclude: cleanExclude,
        count: safeCount,
      };
      if (drawId) bodyPayload.drawId = drawId;
      if (tickets && tickets.length > 0) {
        bodyPayload.tickets = tickets.slice(0, 5000);
      }
      const controller = new AbortController();
      const abortTimer = globalThis.setTimeout(() => controller.abort(), 3500);
      let res: Response;
      try {
        res = await fetch('/api/draws/next-ball', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify(bodyPayload),
          signal: controller.signal,
        });
      } finally {
        globalThis.clearTimeout(abortTimer);
      }
      if (res.ok) {
        const data = (await res.json()) as { ball?: number; balls?: number[] };
        const excludeSet = new Set(cleanExclude);
        const candidates = Array.isArray(data.balls)
          ? data.balls
          : typeof data.ball === 'number'
            ? [data.ball]
            : [];
        const valid = sanitizeDrawNumbers(candidates, safeCount).filter((n) => !excludeSet.has(n));
        if (valid.length >= safeCount) {
          return valid.slice(0, safeCount);
        }
        if (valid.length > 0) {
          const rest =
            tickets && tickets.length > 0
              ? planStrictPoolProtectedDraw(
                  [...cleanExclude, ...valid],
                  tickets,
                  webCryptoRandomInt,
                  STRICT_HOUSE_PAYOUT_RATIO
                ).finalNumbers.filter(
                  (n) => !excludeSet.has(n) && !valid.includes(n)
                ).slice(0, safeCount - valid.length)
              : drawRandomUniqueNumbers(safeCount - valid.length, [...cleanExclude, ...valid]);
          return [...valid, ...rest];
        }
      }
    }
  } catch {
    // Fallback strictly to pool-protected 50% draw engine (never blind unprotected RNG when bets exist)
  }
  if (tickets && tickets.length > 0) {
    const excludeSet = new Set(cleanExclude);
    const plan = planStrictPoolProtectedDraw(
      cleanExclude,
      tickets,
      webCryptoRandomInt,
      STRICT_HOUSE_PAYOUT_RATIO
    );
    const safeBalls = plan.finalNumbers.filter((n) => !excludeSet.has(n));
    if (safeBalls.length >= safeCount) {
      return safeBalls.slice(0, safeCount);
    }
  }
  return drawRandomUniqueNumbers(safeCount, cleanExclude);
}

export async function logActivity(
  actorUid: string,
  actorName: string,
  actorRole: UserRole,
  action: string,
  category: ActivityLog['category'],
  targetId: string,
  details: string
): Promise<void> {
  const id = generateUniqueId('LOG');
  const path = `activityLogs/${id}`;
  try {
    await setDoc(doc(db, 'activityLogs', id), {
      id,
      actorUid,
      actorName: actorName.slice(0, 80) || 'Operator',
      actorRole,
      action: action.slice(0, 80),
      category,
      targetId: targetId.slice(0, 128),
      details: details.slice(0, 400),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function createNotification(
  userId: string,
  scope: NotificationItem['scope'],
  category: NotificationItem['category'],
  title: string,
  message: string
): Promise<void> {
  const id = generateUniqueId('NTF');
  const path = `notifications/${id}`;
  try {
    await setDoc(doc(db, 'notifications', id), {
      id,
      userId,
      scope,
      category,
      title: title.slice(0, 120),
      message: message.slice(0, 320),
      isRead: false,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  const path = `notifications/${notificationId}`;
  try {
    await updateDoc(doc(db, 'notifications', notificationId), {
      isRead: true,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export interface LinkEntryMeta {
  entryLinkType?: 'play' | 'tv' | 'broadcast' | 'store' | 'direct';
  entryLinkClientId?: string;
  phone?: string;
}

export async function syncUserOnSignIn(
  uid: string,
  email: string,
  displayName: string,
  linkMeta?: LinkEntryMeta
): Promise<{ profile: UserProfile; resolvedRole: UserRole }> {
  const userRef = doc(db, 'users', uid);
  const privateRef = doc(db, 'users', uid, 'private', 'info');

  let resolvedRole: UserRole = 'user';
  const normalizedEmail = email.toLowerCase();

  let readCompleted = false;
  try {
    const readInitialDocs = () =>
      Promise.all([
        getDoc(doc(db, 'owners', uid)),
        normalizedEmail === BOOTSTRAPPED_OWNER_EMAIL
          ? Promise.resolve(null)
          : getDoc(doc(db, 'admins', uid)),
        getDoc(userRef),
        getDoc(doc(db, 'settings', 'platform')).catch(() => null),
      ]);

    let initialResults;
    let lastReadErr: unknown;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        initialResults = await readInitialDocs();
        lastReadErr = undefined;
        break;
      } catch (readErr) {
        lastReadErr = readErr;
        if (!isFirestoreTransientError(readErr) || attempt === 2) break;
        await new Promise((resolve) => window.setTimeout(resolve, 1500 * (attempt + 1)));
      }
    }
    if (!initialResults) {
      throw lastReadErr;
    }
    readCompleted = true;
    const [ownerSnap, adminSnap, existingSnap, settingsSnap] = initialResults;

    if (normalizedEmail === BOOTSTRAPPED_OWNER_EMAIL) {
      resolvedRole = 'owner';
    } else if (ownerSnap.exists()) {
      resolvedRole = 'owner';
    } else if (adminSnap?.exists()) {
      resolvedRole = 'admin';
    }

    const rawDisplayName = (displayName || email.split('@')[0] || 'Member').trim();
    const cleanDisplayName = (rawDisplayName.length >= 2 ? rawDisplayName : `${rawDisplayName || 'M'}__`).slice(0, 80);
    const strippedUsername = cleanDisplayName.toLowerCase().replace(/[^a-z0-9_.-]/g, '').slice(0, 30);
    const cleanUsername = strippedUsername.length >= 2 ? strippedUsername : `user_${uid.slice(0, 6)}`;
    const linkType = linkMeta?.entryLinkType || 'direct';
    const linkClient = (linkMeta?.entryLinkClientId || 'client-nexaplay-hq').slice(0, 64);
    const seenAtIso = new Date().toISOString();

    if (!existingSnap.exists()) {
      let initialStatus: UserProfile['status'] = 'active';
      const isDirectPhonePlayer = isSyntheticPhoneEmail(email) && linkType !== 'store';
      if (
        resolvedRole === 'user' &&
        !isDirectPhonePlayer &&
        settingsSnap?.exists() &&
        settingsSnap.data()?.requireLinkApproval === true
      ) {
        initialStatus = 'pending';
      }

      const userCode = `NXP-${uid.slice(0, 6).toUpperCase()}`;
      const newProfile: UserProfile = {
        uid,
        userCode,
        username: cleanUsername,
        displayName: cleanDisplayName,
        role: resolvedRole,
        status: initialStatus,
        clientId: linkClient,
        ticketsCount: 0,
        rewardBalance: 0,
        totalWinningsCards: 0,
        entryLinkType: linkType,
        entryLinkClientId: linkClient,
        lastLinkSeenAt: seenAtIso,
        registeredAt: serverTimestamp(),
        lastActiveAt: serverTimestamp(),
      };
      const writes: Promise<unknown>[] = [
        setDoc(userRef, newProfile),
        setDoc(privateRef, {
          uid,
          email,
          phone: (linkMeta?.phone || '').replace(/[^0-9+]/g, '').slice(0, 32),
          notes: linkMeta?.phone
            ? `Phone account registered via ${linkType} link (${linkClient}).`
            : linkType !== 'direct'
              ? `Joined via ${linkType} link (${linkClient}).`
              : 'Verified Google workspace account.',
          updatedAt: serverTimestamp(),
        }),
      ];
      if (normalizedEmail === BOOTSTRAPPED_OWNER_EMAIL && !ownerSnap.exists()) {
        writes.push(
          setDoc(doc(db, 'owners', uid), {
            uid,
            email,
            grantedBy: uid,
            role: 'owner',
            createdAt: serverTimestamp(),
          })
        );
      }
      await Promise.all(writes);

      void logActivity(
        uid,
        cleanDisplayName,
        resolvedRole,
        'USER_REGISTERED',
        'user',
        uid,
        `Registered account ${cleanDisplayName} (${userCode}) on ${linkClient} via ${linkType} link.`
      ).catch(() => undefined);

      return {
        profile: { ...newProfile, registeredAt: new Date(), lastActiveAt: new Date() },
        resolvedRole,
      };
    } else {
      const existingData = existingSnap.data() as UserProfile;
      const updatePayload: Record<string, unknown> = {};
      let needsCriticalUpdate = false;

      const linkChanged =
        Boolean(linkMeta?.entryLinkType) &&
        (existingData.entryLinkType !== linkType || existingData.entryLinkClientId !== linkClient);

      if (linkChanged) {
        updatePayload.entryLinkType = linkType;
        updatePayload.entryLinkClientId = linkClient;
        updatePayload.lastLinkSeenAt = seenAtIso;
      }
      if (normalizedEmail === BOOTSTRAPPED_OWNER_EMAIL && existingData.role !== 'owner') {
        updatePayload.role = 'owner';
        needsCriticalUpdate = true;
      }
      if (resolvedRole !== 'user' && existingData.status === 'pending') {
        updatePayload.status = 'active';
        needsCriticalUpdate = true;
      }
      if (typeof existingData.rewardBalance !== 'number') {
        updatePayload.rewardBalance = 0;
        needsCriticalUpdate = true;
      }
      if (typeof existingData.totalWinningsCards !== 'number') {
        updatePayload.totalWinningsCards = 0;
        needsCriticalUpdate = true;
      }

      const lastActiveMs = toTimestampMillis(existingData.lastActiveAt);
      const staleLastActive = !lastActiveMs || Date.now() - lastActiveMs > 300_000;
      if (Object.keys(updatePayload).length > 0 || staleLastActive) {
        updatePayload.lastActiveAt = serverTimestamp();
        if (needsCriticalUpdate) {
          try {
            await updateDoc(userRef, updatePayload);
          } catch (updateErr) {
            if (!isFirestoreTransientError(updateErr)) {
              throw updateErr;
            }
            if (isFirestoreOfflineError(updateErr)) {
              await ensureFirestoreOnline();
            }
            await new Promise((resolve) => window.setTimeout(resolve, 400));
            await updateDoc(userRef, updatePayload).catch(() => undefined);
          }
        } else {
          void updateDoc(userRef, updatePayload).catch(() => undefined);
        }
      }

      let privChecked = false;
      try {
        privChecked = sessionStorage.getItem(`nxp_priv_ok_${uid}`) === '1';
      } catch {
        // Ignore storage unavailability
      }
      if (!privChecked) {
        void getDoc(privateRef)
          .then((privSnap) => {
            if (!privSnap.exists()) {
              return setDoc(privateRef, {
                uid,
                email,
                phone: '',
                notes: '',
                updatedAt: serverTimestamp(),
              });
            }
            return undefined;
          })
          .then(() => {
            try {
              sessionStorage.setItem(`nxp_priv_ok_${uid}`, '1');
            } catch {
              // Ignore storage unavailability
            }
          })
          .catch(() => undefined);
      }

      const finalProfile: UserProfile = {
        ...existingData,
        ...(updatePayload.entryLinkType ? { entryLinkType: linkType } : {}),
        ...(updatePayload.entryLinkClientId ? { entryLinkClientId: linkClient } : {}),
        ...(updatePayload.lastLinkSeenAt ? { lastLinkSeenAt: seenAtIso } : {}),
        ...(updatePayload.role ? { role: updatePayload.role as UserRole } : {}),
        ...(updatePayload.status ? { status: updatePayload.status as UserProfile['status'] } : {}),
        ...(typeof updatePayload.rewardBalance === 'number'
          ? { rewardBalance: updatePayload.rewardBalance }
          : {}),
        ...(typeof updatePayload.totalWinningsCards === 'number'
          ? { totalWinningsCards: updatePayload.totalWinningsCards }
          : {}),
      };
      return {
        profile: finalProfile,
        resolvedRole: resolvedRole === 'user' ? finalProfile.role : resolvedRole,
      };
    }
  } catch (error) {
    if (isFirestoreOfflineError(error)) {
      throw error;
    }
    handleFirestoreError(
      error,
      readCompleted ? OperationType.WRITE : OperationType.GET,
      `users/${uid}`
    );
  }
}

export async function recordUserLinkEntry(
  uid: string,
  entryLinkType: 'play' | 'tv' | 'broadcast' | 'store' | 'direct',
  entryLinkClientId?: string
): Promise<void> {
  try {
    const payload: Record<string, unknown> = {
      entryLinkType,
      lastLinkSeenAt: new Date().toISOString(),
      lastActiveAt: serverTimestamp(),
    };
    if (entryLinkClientId) {
      payload.entryLinkClientId = entryLinkClientId.slice(0, 64);
    }
    await updateDoc(doc(db, 'users', uid), payload);
  } catch {
    // Best-effort telemetry update
  }
}

export async function updateOwnUserProfile(
  uid: string,
  displayName: string,
  username: string,
  phone: string
): Promise<void> {
  try {
    const cleanName = displayName.trim().slice(0, 80);
    const cleanUser = username.trim().slice(0, 60);
    await updateDoc(doc(db, 'users', uid), {
      displayName: cleanName,
      username: cleanUser,
      lastActiveAt: serverTimestamp(),
    });
    const privRef = doc(db, 'users', uid, 'private', 'info');
    const privSnap = await getDoc(privRef);
    if (privSnap.exists()) {
      await updateDoc(privRef, {
        phone: phone.trim().slice(0, 32),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(privRef, {
        uid,
        email: auth.currentUser?.email || `${cleanUser || uid.slice(0, 6)}@nexaplay.local`,
        phone: phone.trim().slice(0, 32),
        notes: 'Updated via account profile.',
        updatedAt: serverTimestamp(),
      });
    }
    await logActivity(
      uid,
      cleanName || 'Player',
      'user',
      'UPDATE_OWN_PROFILE',
      'user',
      uid,
      `Saved profile (${cleanName} / @${cleanUser})`
    ).catch(() => undefined);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function fetchUserPrivateInfo(uid: string): Promise<UserPrivateInfo | null> {
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'private', 'info'));
    return snap.exists() ? (snap.data() as UserPrivateInfo) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${uid}/private/info`);
  }
}

export async function adminUpdateUserAccount(
  actor: UserProfile,
  targetUid: string,
  updates: { status?: UserProfile['status']; role?: UserRole; clientId?: string }
): Promise<void> {
  try {
    const targetRef = doc(db, 'users', targetUid);
    const snap = await getDoc(targetRef);
    if (!snap.exists()) throw new Error('Target user not found.');
    const existing = snap.data() as UserProfile;

    await updateDoc(targetRef, {
      status: updates.status ?? existing.status,
      role: updates.role ?? existing.role,
      clientId: updates.clientId ?? existing.clientId,
      lastActiveAt: serverTimestamp(),
    });

    const resolvedRole = updates.role ?? existing.role;
    if (actor.role === 'owner' && (updates.role || resolvedRole === 'admin')) {
      const priv = await fetchUserPrivateInfo(targetUid).catch(() => null);
      const targetEmail = priv?.email || `${existing.username}@nexaplay.local`;
      if (resolvedRole === 'admin') {
        await setDoc(
          doc(db, 'admins', targetUid),
          {
            uid: targetUid,
            email: targetEmail,
            grantedBy: actor.uid,
            role: 'admin',
            createdAt: serverTimestamp(),
          },
          { merge: true }
        );
      } else if (resolvedRole === 'owner') {
        await setDoc(
          doc(db, 'owners', targetUid),
          {
            uid: targetUid,
            email: targetEmail,
            grantedBy: actor.uid,
            role: 'owner',
            createdAt: serverTimestamp(),
          },
          { merge: true }
        );
      } else if (updates.role && updates.role !== existing.role) {
        await deleteDoc(doc(db, 'admins', targetUid)).catch(() => undefined);
      }
    }

    void logActivity(
      actor.uid,
      actor.displayName,
      actor.role,
      'UPDATE_USER_ACCOUNT',
      'user',
      targetUid,
      `Updated user ${existing.username}: status=${updates.status ?? existing.status}, role=${updates.role ?? existing.role}`
    ).catch(() => undefined);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${targetUid}`);
  }
}

export async function adminAdjustUserBalance(
  actor: UserProfile,
  targetUid: string,
  cardsDelta: number,
  note?: string
): Promise<number> {
  if (actor.role !== 'owner' && actor.role !== 'admin') {
    throw new Error('Only System Owner or Store Admin can credit player balances.');
  }
  const cleanDelta = Math.round(Number(cardsDelta));
  if (!Number.isFinite(cleanDelta) || cleanDelta === 0) {
    throw new Error('Enter a valid non-zero balance adjustment.');
  }
  const path = `users/${targetUid}`;
  try {
    const targetRef = doc(db, 'users', targetUid);
    const snap = await getDoc(targetRef);
    if (!snap.exists()) throw new Error('Player account not found.');
    const target = snap.data() as UserProfile;
    if (target.role === 'owner' && actor.role !== 'owner') {
      throw new Error('Only System Owner can adjust System Owner balances.');
    }
    const prevBal = typeof target.rewardBalance === 'number' ? target.rewardBalance : 0;
    const nextBal = Math.max(0, Math.min(1_000_000_000, prevBal + cleanDelta));

    await updateDoc(targetRef, {
      rewardBalance: nextBal,
      lastActiveAt: serverTimestamp(),
    });

    const reasonText = (note || 'Manual account balance update').trim().slice(0, 140);
    void logActivity(
      actor.uid,
      actor.displayName,
      actor.role,
      'ADJUST_USER_BALANCE',
      'wallet',
      targetUid,
      `${cleanDelta > 0 ? '+' : ''}${cleanDelta.toLocaleString()} Cards for ${target.displayName} (${target.userCode}) -> ${nextBal.toLocaleString()} Cards (${reasonText})`
    ).catch(() => undefined);

    if (cleanDelta > 0) {
      void createNotification(
        targetUid,
        'user',
        'ticket',
        'Account Balance Credited',
        `+${cleanDelta.toLocaleString()} Cards added to your balance (New Balance: ${nextBal.toLocaleString()} Cards).`
      ).catch(() => undefined);
    }

    return nextBal;
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('Store Admin') ||
        error.message.includes('System Owner') ||
        error.message.includes('not found') ||
        error.message.includes('adjustment'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function ownerDeleteUserAccount(
  actor: UserProfile,
  targetUid: string
): Promise<void> {
  if (actor.role !== 'owner') {
    throw new Error('Only System Owner can permanently delete link visitors or user accounts.');
  }
  if (targetUid === actor.uid) {
    throw new Error('Cannot delete your own active System Owner account.');
  }
  const path = `users/${targetUid}`;
  try {
    const snap = await getDoc(doc(db, 'users', targetUid));
    if (!snap.exists()) throw new Error('User record not found.');
    const target = snap.data() as UserProfile;
    if (target.role === 'owner') {
      throw new Error('Cannot delete another System Owner record.');
    }

    await deleteDoc(doc(db, 'users', targetUid, 'private', 'info')).catch(() => undefined);
    await deleteDoc(doc(db, 'admins', targetUid)).catch(() => undefined);
    await deleteDoc(doc(db, 'users', targetUid));

    await logActivity(
      actor.uid,
      actor.displayName,
      actor.role,
      'DELETE_LINK_USER',
      'user',
      targetUid,
      `Deleted user ${target.displayName} (${target.userCode}, entry=${target.entryLinkType || 'direct'})`
    );
  } catch (error) {
    if (error instanceof Error && (error.message.includes('System Owner') || error.message.includes('not found'))) {
      throw error;
    }
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- Draws & Results ---
function assertBranchDrawAccess(
  actor: UserProfile,
  targetClientId?: string,
  allowPublicAuto = true
): void {
  if (!allowPublicAuto && actor.role !== 'owner' && actor.role !== 'admin') {
    throw new Error('Only Store Buyers or System Owner can control live draws.');
  }
  if (actor.role === 'admin' && actor.clientId && targetClientId && actor.clientId !== targetClientId) {
    throw new Error('Store Buyers can only manage draws for their own assigned branch.');
  }
}

export async function createOrGetOpenDraw(
  actor: UserProfile,
  input: {
    title: string;
    drawCode: string;
    clientId: string;
    countdownSeconds: number;
    status: 'scheduled' | 'live';
    ifNoneOpen?: boolean;
  }
): Promise<DrawRecord> {
  assertBranchDrawAccess(actor, input.clientId, true);
  const id = generateUniqueId('DRW');
  const path = `draws/${id}`;
  try {
    if (input.ifNoneOpen) {
      const openSnap = await getDocs(
        query(
          collection(db, 'draws'),
          where('visibility', '==', 'public'),
          orderBy('createdAt', 'desc'),
          limit(12)
        )
      ).catch((err) => {
        if (isMissingIndexError(err)) {
          return getDocs(
            query(collection(db, 'draws'), where('visibility', '==', 'public'), limit(40))
          ).catch(() => null);
        }
        return null;
      });
      const alreadyOpen = openSnap?.docs
        .map((d) => d.data() as DrawRecord)
        .find(
          (d) =>
            d.clientId === input.clientId &&
            (d.status === 'live' || d.status === 'scheduled') &&
            (d.drawnNumbers?.length ?? 0) < 20
        );
      if (alreadyOpen) {
        return alreadyOpen;
      }
    }

    const syncedNowMs = getSyncedNowMs();
    const aligned = getAlignedCycleTargetMs(syncedNowMs, 60, 60);
    const countdownSec = 60;
    const scheduledTs = Timestamp.fromDate(new Date(aligned.targetMs));
    const nowTs = Timestamp.now();
    await setDoc(doc(db, 'draws', id), {
      id,
      drawCode: input.drawCode.trim().slice(0, 40),
      clientId: input.clientId,
      title: input.title.trim().slice(0, 100),
      status: input.status,
      visibility: 'public',
      scheduledAt: scheduledTs,
      drawnNumbers: [],
      countdownSeconds: countdownSec,
      totalTickets: 0,
      matchedOutcomes: 0,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    void logActivity(
      actor.uid,
      actor.displayName,
      actor.role,
      'CREATE_DRAW',
      'draw',
      id,
      `Created draw ${input.drawCode} (${input.title}) with status ${input.status}`
    ).catch(() => undefined);
    if (actor.role === 'owner' || actor.role === 'admin') {
      void createNotification(
        actor.uid,
        'broadcast',
        'draw',
        `Draw ${input.drawCode} Scheduled`,
        `${input.title} is open for digital ticket selections.`
      ).catch(() => undefined);
    }
    return {
      id,
      drawCode: input.drawCode.trim().slice(0, 40),
      clientId: input.clientId,
      title: input.title.trim().slice(0, 100),
      status: input.status,
      visibility: 'public',
      scheduledAt: scheduledTs,
      drawnNumbers: [],
      countdownSeconds: countdownSec,
      totalTickets: 0,
      matchedOutcomes: 0,
      createdBy: actor.uid,
      createdAt: nowTs,
      updatedAt: nowTs,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function createNewDraw(
  actor: UserProfile,
  input: {
    title: string;
    drawCode: string;
    clientId: string;
    countdownSeconds: number;
    status: 'scheduled' | 'live';
    ifNoneOpen?: boolean;
  }
): Promise<string> {
  const created = await createOrGetOpenDraw(actor, input);
  return created.id;
}

export async function getDrawById(drawId: string): Promise<DrawRecord | null> {
  if (!drawId) return null;
  const snap = await getDoc(doc(db, 'draws', drawId));
  return snap.exists() ? (snap.data() as DrawRecord) : null;
}

export interface DrawCompletionSummary {
  finalNumbers: number[];
  matchedTicketsCount: number;
  winningTicketsCount: number;
  totalPayoutCards: number;
  creditedUsersCount: number;
  settlementHash: string;
}

export async function drawNextBallForLiveDraw(
  actor: UserProfile,
  draw: DrawRecord,
  options?: { allowEarlyManual?: boolean }
): Promise<{
  numberDrawn: number;
  completed: boolean;
  totalPayoutCards?: number;
  creditedUsersCount?: number;
}> {
  assertBranchDrawAccess(actor, draw.clientId, true);
  const allowEarlyManual = Boolean(
    options?.allowEarlyManual && (actor.role === 'owner' || actor.role === 'admin')
  );
  const path = `draws/${draw.id}`;
  const drawRef = doc(db, 'draws', draw.id);
  try {
    const preExisting = sanitizeDrawNumbers(draw.drawnNumbers, 20);
    if (draw.status === 'completed' || preExisting.length >= 20) {
      if (draw.status !== 'completed') {
        const settlement = await completeAndVerifyDraw(actor, {
          ...draw,
          drawnNumbers: preExisting,
        });
        return {
          numberDrawn: preExisting[preExisting.length - 1] ?? 1,
          completed: true,
          totalPayoutCards: settlement.totalPayoutCards,
          creditedUsersCount: settlement.creditedUsersCount,
        };
      }
      await claimCompletedRoundOwnTickets(actor, draw).catch(() => 0);
      return {
        numberDrawn: preExisting[preExisting.length - 1] ?? 1,
        completed: true,
      };
    }

    const expectedTickets = Math.max(0, Math.round(draw.totalTickets ?? 0));
    const cachedRisk = roundRiskTicketsCache.get(draw.id);
    const shouldLoadRisk =
      expectedTickets > 0 &&
      (preExisting.length === 0 || !cachedRisk || cachedRisk.length < expectedTickets);
    const riskTickets = shouldLoadRisk
      ? await Promise.race([
          loadRoundRiskTickets(actor, draw.id, expectedTickets).catch(() => cachedRisk ?? null),
          new Promise<RoundRiskTicketInput[] | null>((resolve) => {
            globalThis.setTimeout(() => resolve(cachedRisk ?? null), 3500);
          }),
        ])
      : cachedRisk;
    const activeRiskList = Array.isArray(riskTickets) ? riskTickets : [];
    if (
      preExisting.length === 0 &&
      !allowEarlyManual &&
      (expectedTickets <= 0 ||
        ((actor.role === 'owner' || actor.role === 'admin') &&
          Array.isArray(riskTickets) &&
          riskTickets.length === 0))
    ) {
      throw new Error('Waiting for players to bet before starting the 1–20 draw.');
    }
    // Always pass active round tickets on EVERY ball (#1..#20) so stateless serverless & fallbacks enforce <= 50%
    const candidateBall = await fetchNextCryptoBall(
      preExisting,
      draw.id,
      activeRiskList.length > 0 ? activeRiskList : undefined
    );

    const txResult = await runTransaction(db, async (tx) => {
      const txSnap = await tx.get(drawRef);
      if (!txSnap.exists()) {
        throw new Error('Draw record not found.');
      }
      const txData = txSnap.data() as DrawRecord;
      const txExisting = sanitizeDrawNumbers(txData.drawnNumbers, 20);
      if (txData.status === 'completed' || txExisting.length >= 20) {
        return {
          alreadyDone: true,
          isCompletedStatus: txData.status === 'completed',
          pickedNum: txExisting[txExisting.length - 1] ?? candidateBall,
          updatedNumbers: txExisting,
          reachedFull: true,
          latestDraw: txData,
        };
      }

      // Hard server-transaction lock: NEVER write Ball #1 before at least one player bet is committed
      // AND the full 60-second countdown (hardened against stale pre-bet scheduledAt / wrong local clock) ends.
      if (txExisting.length === 0 && !allowEarlyManual) {
        const txTickets =
          typeof txData.totalTickets === 'number' ? Math.max(0, Math.round(txData.totalTickets)) : 0;
        if (txTickets <= 0) {
          throw new Error('Waiting for players to bet before starting the 1–20 draw.');
        }
        const txTargetMs = getRoundTargetMs(txData, true);
        const nowCheckMs = getSyncedNowMs();
        if (!txTargetMs || nowCheckMs < txTargetMs) {
          let healTargetMs: number | null = null;
          if (txTickets === 1 && (actor.role === 'admin' || actor.role === 'owner')) {
            const rawSchedMs = toTimestampMs(txData.scheduledAt);
            const rawUpdMs = toTimestampMs(txData.updatedAt);
            if (rawUpdMs && (!rawSchedMs || rawSchedMs < rawUpdMs + 45_000)) {
              healTargetMs = rawUpdMs + 60_000;
            }
          }
          return {
            alreadyDone: false,
            isCompletedStatus: false,
            blockedByCountdown: true,
            healTargetMs,
            pickedNum: candidateBall,
            updatedNumbers: txExisting,
            reachedFull: false,
            latestDraw: txData,
          };
        }
      }

      const rawNextNum = !txExisting.includes(candidateBall)
        ? candidateBall
        : drawRandomUniqueNumbers(1, txExisting)[0];
      // Final atomic 50% round-pool safety gate right before committing ANY ball (#1..#20)
      const nextNum =
        activeRiskList.length > 0
          ? pickStrictPoolSafeBall(
              txExisting,
              rawNextNum,
              activeRiskList,
              webCryptoRandomInt,
              STRICT_HOUSE_PAYOUT_RATIO
            )
          : rawNextNum;
      const updatedNumbers = sanitizeDrawNumbers([...txExisting, nextNum], 20);
      const reachedFull = updatedNumbers.length >= 20;

      tx.update(drawRef, {
        status: 'live',
        drawnNumbers: updatedNumbers,
        updatedAt: serverTimestamp(),
      });

      return {
        alreadyDone: false,
        isCompletedStatus: false,
        blockedByCountdown: false,
        healTargetMs: null as number | null,
        pickedNum: nextNum,
        updatedNumbers,
        reachedFull,
        latestDraw: txData,
      };
    });

    if ('blockedByCountdown' in txResult && txResult.blockedByCountdown) {
      if (txResult.healTargetMs) {
        void updateDoc(drawRef, {
          countdownSeconds: 60,
          scheduledAt: Timestamp.fromDate(new Date(txResult.healTargetMs)),
          updatedAt: serverTimestamp(),
        }).catch(() => undefined);
      }
      throw new Error('Countdown 60s still running before starting the 1–20 draw.');
    }

    if (txResult.alreadyDone) {
      if (!txResult.isCompletedStatus && txResult.updatedNumbers.length >= 20) {
        try {
          const settlement = await completeAndVerifyDraw(actor, {
            ...txResult.latestDraw,
            drawnNumbers: txResult.updatedNumbers,
          });
          return {
            numberDrawn: txResult.pickedNum,
            completed: true,
            totalPayoutCards: settlement.totalPayoutCards,
            creditedUsersCount: settlement.creditedUsersCount,
          };
        } catch {
          await claimCompletedRoundOwnTickets(actor, txResult.latestDraw).catch(() => 0);
        }
      } else {
        await claimCompletedRoundOwnTickets(actor, txResult.latestDraw).catch(() => 0);
      }
      return {
        numberDrawn: txResult.pickedNum,
        completed: true,
      };
    }

    void logActivity(
      actor.uid,
      actor.displayName,
      actor.role,
      'DRAW_NUMBER',
      'draw',
      draw.id,
      `Drew unique ball #${txResult.pickedNum} for ${draw.drawCode} (${txResult.updatedNumbers.length}/20)`
    ).catch(() => undefined);

    if (txResult.reachedFull) {
      try {
        const settlement = await completeAndVerifyDraw(actor, {
          ...txResult.latestDraw,
          drawnNumbers: txResult.updatedNumbers,
        });
        return {
          numberDrawn: txResult.pickedNum,
          completed: true,
          totalPayoutCards: settlement.totalPayoutCards,
          creditedUsersCount: settlement.creditedUsersCount,
        };
      } catch (settleErr) {
        if (settleErr instanceof Error && settleErr.message.includes('already completed')) {
          const latestSnap = await getDoc(drawRef).catch(() => null);
          const latestData = latestSnap?.exists()
            ? (latestSnap.data() as DrawRecord)
            : { ...txResult.latestDraw, status: 'completed' as const, drawnNumbers: txResult.updatedNumbers };
          await claimCompletedRoundOwnTickets(actor, latestData).catch(() => 0);
          return {
            numberDrawn: txResult.pickedNum,
            completed: true,
          };
        }
        throw settleErr;
      }
    }

    return { numberDrawn: txResult.pickedNum, completed: false };
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('Server validation') ||
        error.message.includes('already completed') ||
        error.message.includes('not found') ||
        error.message.includes('Countdown 60s still running') ||
        error.message.includes('Waiting for players to bet'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function drawBatchNumbersForLiveDraw(
  actor: UserProfile,
  draw: DrawRecord,
  batchCount = 5
): Promise<{
  numbersDrawn: number[];
  completed: boolean;
  totalPayoutCards?: number;
  creditedUsersCount?: number;
}> {
  assertBranchDrawAccess(actor, draw.clientId);
  const path = `draws/${draw.id}`;
  const cleanExisting = sanitizeDrawNumbers(draw.drawnNumbers, 20);
  const remainingSlots = 20 - cleanExisting.length;
  if (remainingSlots <= 0) {
    throw new Error('Draw already reached maximum 20 unique numbers.');
  }
  const expectedTickets = Math.max(0, Math.round(draw.totalTickets ?? 0));
  const cachedRisk = roundRiskTicketsCache.get(draw.id);
  const riskTickets =
    expectedTickets > 0 && (cleanExisting.length === 0 || !cachedRisk || cachedRisk.length < expectedTickets)
      ? await loadRoundRiskTickets(actor, draw.id, expectedTickets).catch(() => cachedRisk ?? [])
      : cachedRisk ?? [];
  const picked = await fetchNextBatchCryptoBalls(
    Math.min(batchCount, remainingSlots),
    cleanExisting,
    draw.id,
    riskTickets.length > 0 ? riskTickets : undefined
  );
  const updatedNumbers = sanitizeDrawNumbers([...cleanExisting, ...picked], 20);
  const reachedFull = updatedNumbers.length >= 20;

  try {
    await updateDoc(doc(db, 'draws', draw.id), {
      status: 'live',
      drawnNumbers: updatedNumbers,
      updatedAt: serverTimestamp(),
    });

    void logActivity(
      actor.uid,
      actor.displayName,
      actor.role,
      'DRAW_BATCH_NUMBERS',
      'draw',
      draw.id,
      `Drew ${picked.length} unique numbers (${picked.join(', ')}) for ${draw.drawCode} (${updatedNumbers.length}/20)`
    ).catch(() => undefined);

    if (reachedFull) {
      const settlement = await completeAndVerifyDraw(actor, {
        ...draw,
        drawnNumbers: updatedNumbers,
      });
      return {
        numbersDrawn: picked,
        completed: true,
        totalPayoutCards: settlement.totalPayoutCards,
        creditedUsersCount: settlement.creditedUsersCount,
      };
    }

    return { numbersDrawn: picked, completed: false };
  } catch (error) {
    if (error instanceof Error && (error.message.includes('Server validation') || error.message.includes('already completed'))) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function addManualBallToDraw(
  actor: UserProfile,
  draw: DrawRecord,
  ballNumber: number
): Promise<number[]> {
  assertBranchDrawAccess(actor, draw.clientId);
  if (!Number.isInteger(ballNumber) || ballNumber < 1 || ballNumber > 80) {
    throw new Error('Enter a valid whole number between 1 and 80.');
  }
  const cleanExisting = sanitizeDrawNumbers(draw.drawnNumbers, 20);
  if (cleanExisting.includes(ballNumber)) {
    throw new Error(`Number #${String(ballNumber).padStart(2, '0')} is already drawn in ${draw.drawCode} (duplicate prevented).`);
  }
  if (cleanExisting.length >= 20) {
    throw new Error('Draw already reached maximum 20 unique numbers.');
  }

  const updatedNumbers = sanitizeDrawNumbers([...cleanExisting, ballNumber], 20);
  const path = `draws/${draw.id}`;
  try {
    await updateDoc(doc(db, 'draws', draw.id), {
      status: 'live',
      drawnNumbers: updatedNumbers,
      updatedAt: serverTimestamp(),
    });

    await logActivity(
      actor.uid,
      actor.displayName,
      actor.role,
      'MANUAL_BALL_ENTRY',
      'draw',
      draw.id,
      `Recorded verified ball #${ballNumber} for ${draw.drawCode} (${updatedNumbers.length}/20)`
    );

    if (updatedNumbers.length >= 20) {
      await completeAndVerifyDraw(actor, {
        ...draw,
        drawnNumbers: updatedNumbers,
      });
    }

    return updatedNumbers;
  } catch (error) {
    if (error instanceof Error && (error.message.includes('Server validation') || error.message.includes('already completed'))) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

interface ServerSettlementResponse {
  drawId: string;
  finalNumbers: number[];
  bonusNumber: number;
  evaluatedTickets: {
    id: string;
    userId: string;
    matchedNumbers: number[];
    matchCount: number;
    outcomeLabel: string;
    payoutMultiplier: number;
    payoutCards: number;
    isWinner: boolean;
  }[];
  userRewardTotals: Record<string, number>;
  matchedTicketsCount: number;
  winningTicketsCount: number;
  highestMatch: number;
  totalPayoutCards: number;
  topMatchTier: string;
  settlementHash: string;
}

async function fetchValidateSettleWithTimeout(
  idToken: string,
  body: Record<string, unknown>,
  timeoutMs = 15000
): Promise<{ res: Response; payload: Partial<ServerSettlementResponse> & { error?: string } }> {
  const maxAttempts = 2;
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch('/api/draws/validate-settle', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      const payload = (await res.json().catch(() => ({}))) as Partial<ServerSettlementResponse> & {
        error?: string;
      };
      if (res.status >= 500 && attempt < maxAttempts) {
        await new Promise((resolve) => globalThis.setTimeout(resolve, 600));
        continue;
      }
      return { res, payload };
    } catch (err) {
      lastError = err;
      if (attempt < maxAttempts) {
        await new Promise((resolve) => globalThis.setTimeout(resolve, 600));
        continue;
      }
      if (err instanceof Error && err.name === 'AbortError') {
        throw new Error('Server validation timed out. Retrying automatically.');
      }
      throw err;
    } finally {
      globalThis.clearTimeout(timer);
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Server validation failed.');
}

export async function completeAndVerifyDraw(
  actor: UserProfile,
  draw: DrawRecord
): Promise<DrawCompletionSummary> {
  assertBranchDrawAccess(actor, draw.clientId, true);
  const isOperator = actor.role === 'owner' || actor.role === 'admin';
  const path = `draws/${draw.id}`;
  try {
    const currentUser = auth.currentUser;
    if (!currentUser) {
      throw new Error('Authenticated session required for draw validation.');
    }

    const drawRef = doc(db, 'draws', draw.id);
    const freshDrawSnap = await getDoc(drawRef);
    if (freshDrawSnap.exists()) {
      const freshDraw = freshDrawSnap.data() as DrawRecord;
      if (freshDraw.status === 'completed') {
        throw new Error(`Draw ${draw.drawCode} is already completed and settled.`);
      }
    }

    const ticketsSnap = await getDocs(
      isOperator
        ? query(collection(db, 'tickets'), where('drawId', '==', draw.id))
        : query(collection(db, 'tickets'), where('userId', '==', actor.uid))
    );

    const ticketDocsById = new Map<
      string,
      { ref: (typeof ticketsSnap.docs)[number]['ref']; data: DigitalTicket }
    >();
    const ticketInputs: {
      id: string;
      userId: string;
      selectedNumbers: number[];
      spotCount: number;
      stakeCards: number;
      status: DigitalTicket['status'];
      redeemed: boolean;
    }[] = [];

    ticketsSnap.forEach((tDoc) => {
      const tData = tDoc.data() as DigitalTicket;
      if (tData.drawId !== draw.id) return;
      ticketDocsById.set(tDoc.id, { ref: tDoc.ref, data: tData });
      if (tData.status === 'voided') return;
      ticketInputs.push({
        id: tData.id,
        userId: tData.userId,
        selectedNumbers: sanitizeDrawNumbers(tData.selectedNumbers, 10),
        spotCount: tData.spotCount || tData.selectedNumbers.length || 1,
        stakeCards: Math.max(1, Math.round(tData.stakeCards ?? 2)),
        status: tData.status,
        redeemed: Boolean(tData.redeemed),
      });
    });

    const idToken = await currentUser.getIdToken();
    const { res, payload } = await fetchValidateSettleWithTimeout(idToken, {
      drawId: draw.id,
      drawnNumbers: sanitizeDrawNumbers(draw.drawnNumbers, 20),
      tickets: ticketInputs,
    });
    if (!res.ok || !Array.isArray(payload.finalNumbers) || !Array.isArray(payload.evaluatedTickets)) {
      throw new Error(payload.error || `Server validation failed (${res.status}).`);
    }

    const finalNumbers = payload.finalNumbers;
    const bonusNumber = payload.bonusNumber ?? finalNumbers[finalNumbers.length - 1];
    const settlementHash = payload.settlementHash || '';
    const matchedTicketsCount = payload.matchedTicketsCount ?? 0;
    const winningTicketsCount = payload.winningTicketsCount ?? 0;
    const totalPayoutCards = payload.totalPayoutCards ?? 0;
    const topMatchTier = payload.topMatchTier || 'Standard Draw Complete';

    // Aggregate automatic rewards only for tickets not yet auto-credited (idempotency guard)
    const creditByUser = new Map<string, number>();
    for (const evalTicket of payload.evaluatedTickets) {
      const entry = ticketDocsById.get(evalTicket.id);
      if (!entry || entry.data.autoCredited) continue;
      if (evalTicket.payoutCards > 0) {
        if (!isOperator && evalTicket.userId !== actor.uid) continue;
        creditByUser.set(
          evalTicket.userId,
          (creditByUser.get(evalTicket.userId) ?? 0) + evalTicket.payoutCards
        );
      }
    }

    // Read winner user profiles to calculate integer-safe headroom & notification totals
    const userCreditUpdates: {
      uid: string;
      ref: ReturnType<typeof doc>;
      rewardAdd: number;
      nextRewardBalance: number;
      nextTotalWinnings: number;
      useAtomicIncrement: boolean;
    }[] = [];

    const winnerEntries = Array.from(creditByUser.entries())
      .map(([uid, rewardAdd]) => [uid, Math.round(rewardAdd)] as const)
      .filter(([, roundedAdd]) => roundedAdd > 0);
    const winnerSnaps = await Promise.all(
      winnerEntries.map(async ([uid]) => {
        const ref = doc(db, 'users', uid);
        const first = await getDoc(ref).catch(() => null);
        if (first && first.exists()) return first;
        return getDoc(ref).catch(() => null);
      })
    );

    winnerEntries.forEach(([uid, roundedAdd], idx) => {
      const userSnap = winnerSnaps[idx];
      if (!userSnap || !userSnap.exists()) return;
      const userRef = userSnap.ref;
      const uData = userSnap.data() as UserProfile;
      const rawPrevReward = typeof uData.rewardBalance === 'number' && Number.isFinite(uData.rewardBalance) ? Math.max(0, uData.rewardBalance) : 0;
      const rawPrevWinnings = typeof uData.totalWinningsCards === 'number' && Number.isFinite(uData.totalWinningsCards) ? Math.max(0, uData.totalWinningsCards) : 0;
      const prevRewardInt = Math.round(rawPrevReward);
      const prevWinningsInt = Math.round(rawPrevWinnings);
      const cappedPerRule = isOperator ? roundedAdd : Math.min(500_000, roundedAdd);
      const maxHeadroom = Math.max(0, 1_000_000_000 - Math.max(Math.ceil(rawPrevReward), Math.ceil(rawPrevWinnings)));
      const actualAdd = Math.min(cappedPerRule, maxHeadroom);
      if (actualAdd <= 0) return;
      const useAtomicIncrement =
        typeof uData.rewardBalance === 'number' &&
        Number.isInteger(uData.rewardBalance) &&
        (typeof uData.totalWinningsCards !== 'number' || Number.isInteger(uData.totalWinningsCards));
      userCreditUpdates.push({
        uid,
        ref: userRef,
        rewardAdd: actualAdd,
        nextRewardBalance: useAtomicIncrement
          ? prevRewardInt + actualAdd
          : Math.round((rawPrevReward + actualAdd) * 100) / 100,
        nextTotalWinnings: useAtomicIncrement
          ? prevWinningsInt + actualAdd
          : Math.round((rawPrevWinnings + actualAdd) * 100) / 100,
        useAtomicIncrement,
      });
    });

    const creditedUids = new Set(userCreditUpdates.map((u) => u.uid));

    let currentBatch = writeBatch(db);
    let currentBatchCount = 0;
    const pendingBatches = [currentBatch];

    const enqueueUpdate = (ref: ReturnType<typeof doc>, data: Record<string, unknown>) => {
      if (currentBatchCount >= 420) {
        currentBatch = writeBatch(db);
        pendingBatches.push(currentBatch);
        currentBatchCount = 0;
      }
      currentBatch.update(ref, data);
      currentBatchCount += 1;
    };

    const enqueueSet = (ref: ReturnType<typeof doc>, data: Record<string, unknown>) => {
      if (currentBatchCount >= 420) {
        currentBatch = writeBatch(db);
        pendingBatches.push(currentBatch);
        currentBatchCount = 0;
      }
      currentBatch.set(ref, data);
      currentBatchCount += 1;
    };

    const resultId = generateUniqueId('RES');
    enqueueUpdate(drawRef, {
      status: 'completed',
      drawnNumbers: finalNumbers,
      bonusNumber,
      countdownSeconds: 0,
      matchedOutcomes: matchedTicketsCount,
      completedAt: new Date().toISOString(),
      updatedAt: serverTimestamp(),
    });

    enqueueSet(doc(db, 'results', resultId), {
      id: resultId,
      drawId: draw.id,
      drawCode: draw.drawCode,
      clientId: draw.clientId,
      drawnNumbers: finalNumbers,
      bonusNumber,
      verifiedByUid: actor.uid,
      verifiedByName: (actor.displayName || 'Player').trim().slice(0, 80) || 'Player',
      outcomeSummary: `Server-validated 20 unique numbers for ${draw.drawCode}. ${matchedTicketsCount} matched, ${totalPayoutCards.toLocaleString()} Cards credited.`,
      matchedTicketsCount,
      topMatchTier,
      totalPayoutCards,
      serverValidationHash: settlementHash,
      visibility: 'public',
      recordedAt: serverTimestamp(),
    });

    for (const uUpdate of userCreditUpdates) {
      enqueueUpdate(uUpdate.ref, {
        rewardBalance: uUpdate.useAtomicIncrement
          ? increment(uUpdate.rewardAdd)
          : uUpdate.nextRewardBalance,
        totalWinningsCards: uUpdate.useAtomicIncrement
          ? increment(uUpdate.rewardAdd)
          : uUpdate.nextTotalWinnings,
        lastActiveAt: serverTimestamp(),
      });
    }

    for (const evalTicket of payload.evaluatedTickets) {
      const entry = ticketDocsById.get(evalTicket.id);
      if (!entry || entry.data.status !== 'active') continue;
      enqueueUpdate(entry.ref, {
        matchedNumbers: evalTicket.matchedNumbers,
        matchCount: evalTicket.matchCount,
        outcomeLabel: evalTicket.outcomeLabel,
        payoutMultiplier: evalTicket.payoutMultiplier,
        payoutCards: evalTicket.payoutCards,
        validatedByServer: true,
        validationHash: settlementHash,
        autoCredited:
          Boolean(entry.data.autoCredited) ||
          (evalTicket.payoutCards > 0 && creditedUids.has(evalTicket.userId)),
        redeemed: entry.data.redeemed ?? false,
        status: 'evaluated',
        updatedAt: serverTimestamp(),
      });
    }

    for (const b of pendingBatches) {
      await b.commit();
    }

    // Best-effort publicBetFeed status sync after atomic payout commit (never blocks winner payouts)
    if (isOperator) {
      void (async () => {
        try {
          const feedSnap = await getDocs(
            query(
              collection(db, 'publicBetFeed'),
              where('visibility', '==', 'public'),
              where('drawId', '==', draw.id)
            )
          ).catch((err) => {
            if (!isMissingIndexError(err)) throw err;
            return getDocs(
              query(collection(db, 'publicBetFeed'), where('visibility', '==', 'public'), limit(250))
            );
          });
          const feedUpdates: ReturnType<typeof doc>[] = [];
          feedSnap.forEach((fDoc) => {
            const item = fDoc.data() as PublicBetFeedItem;
            if (item.drawId === draw.id && item.status === 'Waiting') {
              feedUpdates.push(fDoc.ref);
            }
          });
          for (let i = 0; i < feedUpdates.length; i += 400) {
            const fb = writeBatch(db);
            feedUpdates.slice(i, i + 400).forEach((ref) => fb.update(ref, { status: 'Evaluated' }));
            await fb.commit();
          }
        } catch {
          // Non-critical feed label sync
        }
      })();
    }

    const creditedCardsTotal = userCreditUpdates.reduce((sum, u) => sum + u.rewardAdd, 0);

    void logActivity(
      actor.uid,
      actor.displayName,
      actor.role,
      'COMPLETE_AND_VERIFY_DRAW',
      'draw',
      draw.id,
      `Server-validated ${draw.drawCode} (${settlementHash.slice(0, 12)}...); evaluated ${payload.evaluatedTickets.length} ticket(s), ${winningTicketsCount} winner(s), ${creditedCardsTotal.toLocaleString()} Cards auto-credited across ${userCreditUpdates.length} account(s).`
    ).catch(() => undefined);

    if (creditedCardsTotal > 0) {
      void logActivity(
        actor.uid,
        actor.displayName,
        actor.role,
        'AUTO_CREDIT_WINNINGS',
        'wallet',
        draw.id,
        `Automatically credited ${creditedCardsTotal.toLocaleString()} Cards to ${userCreditUpdates.length} winner account(s) for ${draw.drawCode}.`
      ).catch(() => undefined);
    }

    if (userCreditUpdates.length > 0) {
      void Promise.allSettled(
        userCreditUpdates.map((uUpdate) =>
          createNotification(
            uUpdate.uid,
            'user',
            'ticket',
            `Winning Reward Credited (${draw.drawCode})`,
            `+${uUpdate.rewardAdd.toLocaleString()} Cards added automatically to your reward balance (Total: ${uUpdate.nextRewardBalance.toLocaleString()} Cards).`
          )
        )
      );
    }

    if (isOperator) {
      void createNotification(
        actor.uid,
        'broadcast',
        'draw',
        `Official Results: ${draw.drawCode}`,
        `${draw.title} finalized & validated. ${matchedTicketsCount} ticket(s) matched (${totalPayoutCards.toLocaleString()} Cards total prize).`
      ).catch(() => undefined);
    }

    return {
      finalNumbers,
      matchedTicketsCount,
      winningTicketsCount,
      totalPayoutCards,
      creditedUsersCount: userCreditUpdates.length,
      settlementHash,
    };
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('Server validation') ||
        error.message.includes('already completed') ||
        error.message.includes('Authenticated session'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function claimCompletedRoundOwnTickets(
  actor: UserProfile,
  draw: DrawRecord
): Promise<number> {
  if (!auth.currentUser || draw.status !== 'completed' || draw.drawnNumbers.length < 20) {
    return 0;
  }
  const ticketsSnap = await getDocs(
    query(collection(db, 'tickets'), where('userId', '==', actor.uid))
  );
  if (ticketsSnap.empty) return 0;

  const activeTicketDocs = new Map<
    string,
    { ref: (typeof ticketsSnap.docs)[number]['ref']; data: DigitalTicket }
  >();
  const activeTicketInputs: {
    id: string;
    userId: string;
    selectedNumbers: number[];
    spotCount: number;
    stakeCards: number;
    status: DigitalTicket['status'];
    redeemed: boolean;
  }[] = [];
  const recoveryTicketRefs: (typeof ticketsSnap.docs)[number]['ref'][] = [];

  ticketsSnap.forEach((tDoc) => {
    const tData = tDoc.data() as DigitalTicket;
    if (tData.drawId !== draw.id) return;
    if (tData.status === 'evaluated' && (tData.payoutCards ?? 0) > 0 && !tData.autoCredited) {
      recoveryTicketRefs.push(tDoc.ref);
      return;
    }
    if (tData.status !== 'active') return;
    activeTicketDocs.set(tDoc.id, { ref: tDoc.ref, data: tData });
    activeTicketInputs.push({
      id: tData.id,
      userId: tData.userId,
      selectedNumbers: sanitizeDrawNumbers(tData.selectedNumbers, 10),
      spotCount: tData.spotCount || tData.selectedNumbers.length || 1,
      stakeCards: Math.max(1, Math.round(tData.stakeCards ?? 2)),
      status: tData.status,
      redeemed: Boolean(tData.redeemed),
    });
  });

  if (recoveryTicketRefs.length === 0 && activeTicketInputs.length === 0) return 0;

  const userRef = doc(db, 'users', actor.uid);
  let totalCreditedAmount = 0;

  // Path A: Instant zero-API atomic credit for tickets already evaluated as winners with !autoCredited
  if (recoveryTicketRefs.length > 0) {
    const recoveredCredited = await runTransaction(db, async (tx) => {
      const userSnap = await tx.get(userRef);
      if (!userSnap.exists()) return 0;
      const tSnaps = await Promise.all(recoveryTicketRefs.slice(0, 100).map((ref) => tx.get(ref)));

      const uData = userSnap.data() as UserProfile;
      const rawPrevReward =
        typeof uData.rewardBalance === 'number' && Number.isFinite(uData.rewardBalance)
          ? Math.max(0, uData.rewardBalance)
          : 0;
      const rawPrevWinnings =
        typeof uData.totalWinningsCards === 'number' && Number.isFinite(uData.totalWinningsCards)
          ? Math.max(0, uData.totalWinningsCards)
          : 0;
      const maxHeadroom = Math.max(
        0,
        1_000_000_000 - Math.max(Math.ceil(rawPrevReward), Math.ceil(rawPrevWinnings))
      );
      const txCap = Math.min(500_000, maxHeadroom);
      if (txCap <= 0) return 0;

      let runningCredit = 0;
      const refsToMarkCredited: ReturnType<typeof doc>[] = [];
      for (const tSnap of tSnaps) {
        if (!tSnap.exists()) continue;
        const fresh = tSnap.data() as DigitalTicket;
        if (fresh.status !== 'evaluated' || fresh.autoCredited) continue;
        const payoutVal = Math.max(0, Math.round(fresh.payoutCards ?? 0));
        if (payoutVal <= 0) continue;
        if (runningCredit + payoutVal > txCap) continue;
        runningCredit += payoutVal;
        refsToMarkCredited.push(tSnap.ref);
      }

      if (runningCredit <= 0 || refsToMarkCredited.length === 0) return 0;

      const isCleanInts =
        Number.isInteger(rawPrevReward) && Number.isInteger(rawPrevWinnings);
      tx.update(userRef, {
        rewardBalance: isCleanInts
          ? rawPrevReward + runningCredit
          : Math.round((rawPrevReward + runningCredit) * 100) / 100,
        totalWinningsCards: isCleanInts
          ? rawPrevWinnings + runningCredit
          : Math.round((rawPrevWinnings + runningCredit) * 100) / 100,
        lastActiveAt: serverTimestamp(),
      });
      for (const ref of refsToMarkCredited) {
        tx.update(ref, {
          autoCredited: true,
          updatedAt: serverTimestamp(),
        });
      }
      return runningCredit;
    });
    totalCreditedAmount += recoveredCredited;
  }

  // Path B: Evaluate active tickets on completed draw via server validation, then credit atomically
  if (activeTicketInputs.length > 0) {
    const idToken = await auth.currentUser.getIdToken();
    const { res, payload } = await fetchValidateSettleWithTimeout(idToken, {
      drawId: draw.id,
      drawnNumbers: sanitizeDrawNumbers(draw.drawnNumbers, 20),
      tickets: activeTicketInputs,
    });
    if (!res.ok || !Array.isArray(payload.evaluatedTickets)) {
      if (totalCreditedAmount > 0) return totalCreditedAmount;
      throw new Error(payload.error || `Server validation failed (${res.status}).`);
    }

    const settlementHash = payload.settlementHash || '';
    const evalsToApply = payload.evaluatedTickets
      .filter((ev) => activeTicketDocs.has(ev.id))
      .slice(0, 200);

    if (evalsToApply.length > 0) {
      const evaluatedCredited = await runTransaction(db, async (tx) => {
        const userSnap = await tx.get(userRef);
        const ticketSnaps = await Promise.all(
          evalsToApply.map((ev) => tx.get(activeTicketDocs.get(ev.id)!.ref))
        );

        const uData = userSnap.exists() ? (userSnap.data() as UserProfile) : null;
        const rawPrevReward =
          uData && typeof uData.rewardBalance === 'number' && Number.isFinite(uData.rewardBalance)
            ? Math.max(0, uData.rewardBalance)
            : 0;
        const rawPrevWinnings =
          uData && typeof uData.totalWinningsCards === 'number' && Number.isFinite(uData.totalWinningsCards)
            ? Math.max(0, uData.totalWinningsCards)
            : 0;
        const maxHeadroom = Math.max(
          0,
          1_000_000_000 - Math.max(Math.ceil(rawPrevReward), Math.ceil(rawPrevWinnings))
        );
        const txCap = uData ? Math.min(500_000, maxHeadroom) : 0;

        let runningCredit = 0;
        const pendingWrites: { ref: ReturnType<typeof doc>; patch: Record<string, unknown> }[] = [];

        evalsToApply.forEach((evalTicket, idx) => {
          const tSnap = ticketSnaps[idx];
          if (!tSnap.exists()) return;
          const fresh = tSnap.data() as DigitalTicket;
          if (fresh.status !== 'active') return;
          const payoutVal = Math.max(0, Math.round(evalTicket.payoutCards ?? 0));
          let markAutoCredited = Boolean(fresh.autoCredited);
          if (!markAutoCredited && payoutVal > 0 && runningCredit + payoutVal <= txCap) {
            runningCredit += payoutVal;
            markAutoCredited = true;
          }
          pendingWrites.push({
            ref: tSnap.ref,
            patch: {
              matchedNumbers: evalTicket.matchedNumbers,
              matchCount: evalTicket.matchCount,
              outcomeLabel: evalTicket.outcomeLabel,
              payoutMultiplier: evalTicket.payoutMultiplier,
              payoutCards: evalTicket.payoutCards,
              validatedByServer: true,
              validationHash: settlementHash,
              autoCredited: markAutoCredited,
              redeemed: fresh.redeemed ?? false,
              status: 'evaluated',
              updatedAt: serverTimestamp(),
            },
          });
        });

        if (pendingWrites.length === 0) return 0;

        if (runningCredit > 0 && uData) {
          const isCleanInts =
            Number.isInteger(rawPrevReward) && Number.isInteger(rawPrevWinnings);
          tx.update(userRef, {
            rewardBalance: isCleanInts
              ? rawPrevReward + runningCredit
              : Math.round((rawPrevReward + runningCredit) * 100) / 100,
            totalWinningsCards: isCleanInts
              ? rawPrevWinnings + runningCredit
              : Math.round((rawPrevWinnings + runningCredit) * 100) / 100,
            lastActiveAt: serverTimestamp(),
          });
        }

        for (const w of pendingWrites) {
          tx.update(w.ref, w.patch);
        }
        return runningCredit;
      });
      totalCreditedAmount += evaluatedCredited;
    }
  }

  if (totalCreditedAmount > 0) {
    void createNotification(
      actor.uid,
      'user',
      'ticket',
      'Winning Reward Credited',
      `+${totalCreditedAmount.toLocaleString()} Cards credited from round ${draw.drawCode}.`
    ).catch(() => undefined);
  }

  return totalCreditedAmount;
}

export async function healCompletedDrawPendingTickets(
  actor: UserProfile,
  draw: DrawRecord
): Promise<number> {
  if (actor.role !== 'owner' && actor.role !== 'admin') return 0;
  if (!auth.currentUser || draw.status !== 'completed' || draw.drawnNumbers.length < 20) {
    return 0;
  }
  const ticketsSnap = await getDocs(
    query(collection(db, 'tickets'), where('drawId', '==', draw.id))
  );
  if (ticketsSnap.empty) return 0;

  const ticketDocsById = new Map<
    string,
    { ref: (typeof ticketsSnap.docs)[number]['ref']; data: DigitalTicket }
  >();
  const ticketInputs: {
    id: string;
    userId: string;
    selectedNumbers: number[];
    spotCount: number;
    stakeCards: number;
    status: DigitalTicket['status'];
    redeemed: boolean;
  }[] = [];

  ticketsSnap.forEach((tDoc) => {
    const tData = tDoc.data() as DigitalTicket;
    if (tData.drawId !== draw.id) return;
    const isUncreditedEvaluatedWin =
      tData.status === 'evaluated' && (tData.payoutCards ?? 0) > 0 && !tData.autoCredited;
    if (tData.status !== 'active' && !isUncreditedEvaluatedWin) return;
    ticketDocsById.set(tDoc.id, { ref: tDoc.ref, data: tData });
    ticketInputs.push({
      id: tData.id,
      userId: tData.userId,
      selectedNumbers: sanitizeDrawNumbers(tData.selectedNumbers, 10),
      spotCount: tData.spotCount || tData.selectedNumbers.length || 1,
      stakeCards: Math.max(1, Math.round(tData.stakeCards ?? 2)),
      status: tData.status,
      redeemed: Boolean(tData.redeemed),
    });
  });

  if (ticketInputs.length === 0) return 0;

  const idToken = await auth.currentUser.getIdToken();
  const { res, payload } = await fetchValidateSettleWithTimeout(idToken, {
    drawId: draw.id,
    drawnNumbers: sanitizeDrawNumbers(draw.drawnNumbers, 20),
    tickets: ticketInputs,
  });
  if (!res.ok || !Array.isArray(payload.evaluatedTickets)) {
    throw new Error(payload.error || `Server validation failed (${res.status}).`);
  }

  const settlementHash = payload.settlementHash || '';
  const creditByUser = new Map<string, number>();
  for (const ev of payload.evaluatedTickets) {
    const entry = ticketDocsById.get(ev.id);
    if (!entry || entry.data.autoCredited) continue;
    if (ev.payoutCards > 0) {
      creditByUser.set(ev.userId, (creditByUser.get(ev.userId) ?? 0) + ev.payoutCards);
    }
  }

  const userUpdates: {
    uid: string;
    ref: ReturnType<typeof doc>;
    rewardAdd: number;
    nextRewardBalance: number;
    nextTotalWinnings: number;
    useAtomicIncrement: boolean;
  }[] = [];
  const healWinnerEntries = Array.from(creditByUser.entries())
    .map(([uid, rewardAdd]) => [uid, Math.round(rewardAdd)] as const)
    .filter(([, roundedAdd]) => roundedAdd > 0);
  const healWinnerSnaps = await Promise.all(
    healWinnerEntries.map(([uid]) => getDoc(doc(db, 'users', uid)).catch(() => null))
  );
  healWinnerEntries.forEach(([uid, roundedAdd], idx) => {
    const uSnap = healWinnerSnaps[idx];
    if (!uSnap?.exists()) return;
    const uRef = uSnap.ref;
    const uData = uSnap.data() as UserProfile;
    const rawPrevReward = typeof uData.rewardBalance === 'number' && Number.isFinite(uData.rewardBalance) ? Math.max(0, uData.rewardBalance) : 0;
    const rawPrevWinnings = typeof uData.totalWinningsCards === 'number' && Number.isFinite(uData.totalWinningsCards) ? Math.max(0, uData.totalWinningsCards) : 0;
    const prevRewardInt = Math.round(rawPrevReward);
    const prevWinningsInt = Math.round(rawPrevWinnings);
    const maxHeadroom = Math.max(0, 1_000_000_000 - Math.max(Math.ceil(rawPrevReward), Math.ceil(rawPrevWinnings)));
    const actualAdd = Math.min(roundedAdd, maxHeadroom);
    if (actualAdd > 0) {
      const useAtomicIncrement =
        typeof uData.rewardBalance === 'number' &&
        Number.isInteger(uData.rewardBalance) &&
        (typeof uData.totalWinningsCards !== 'number' || Number.isInteger(uData.totalWinningsCards));
      userUpdates.push({
        uid,
        ref: uRef,
        rewardAdd: actualAdd,
        nextRewardBalance: useAtomicIncrement
          ? prevRewardInt + actualAdd
          : Math.round((rawPrevReward + actualAdd) * 100) / 100,
        nextTotalWinnings: useAtomicIncrement
          ? prevWinningsInt + actualAdd
          : Math.round((rawPrevWinnings + actualAdd) * 100) / 100,
        useAtomicIncrement,
      });
    }
  });

  const healCreditedUids = new Set(userUpdates.map((u) => u.uid));

  let currentBatch = writeBatch(db);
  let ops = 0;
  const batches = [currentBatch];
  const pushUpdate = (ref: ReturnType<typeof doc>, data: Record<string, unknown>) => {
    if (ops >= 400) {
      currentBatch = writeBatch(db);
      batches.push(currentBatch);
      ops = 0;
    }
    currentBatch.update(ref, data);
    ops += 1;
  };

  for (const uUpd of userUpdates) {
    pushUpdate(uUpd.ref, {
      rewardBalance: uUpd.useAtomicIncrement
        ? increment(uUpd.rewardAdd)
        : uUpd.nextRewardBalance,
      totalWinningsCards: uUpd.useAtomicIncrement
        ? increment(uUpd.rewardAdd)
        : uUpd.nextTotalWinnings,
      lastActiveAt: serverTimestamp(),
    });
  }

  let healedCount = 0;
  for (const ev of payload.evaluatedTickets) {
    const entry = ticketDocsById.get(ev.id);
    if (!entry) continue;
    const isUncreditedEvaluatedWin =
      entry.data.status === 'evaluated' && (entry.data.payoutCards ?? 0) > 0 && !entry.data.autoCredited;
    if (entry.data.status !== 'active' && !isUncreditedEvaluatedWin) continue;
    if (isUncreditedEvaluatedWin) {
      if (!healCreditedUids.has(ev.userId)) continue;
      pushUpdate(entry.ref, {
        autoCredited: true,
        updatedAt: serverTimestamp(),
      });
    } else {
      pushUpdate(entry.ref, {
        matchedNumbers: ev.matchedNumbers,
        matchCount: ev.matchCount,
        outcomeLabel: ev.outcomeLabel,
        payoutMultiplier: ev.payoutMultiplier,
        payoutCards: ev.payoutCards,
        validatedByServer: true,
        validationHash: settlementHash,
        autoCredited:
          Boolean(entry.data.autoCredited) ||
          (ev.payoutCards > 0 && healCreditedUids.has(ev.userId)),
        redeemed: entry.data.redeemed ?? false,
        status: 'evaluated',
        updatedAt: serverTimestamp(),
      });
    }
    healedCount += 1;
  }

  if (healedCount === 0) return 0;
  for (const b of batches) {
    await b.commit();
  }

  if (userUpdates.length > 0) {
    void Promise.allSettled(
      userUpdates.map((u) =>
        createNotification(
          u.uid,
          'user',
          'ticket',
          `Winning Reward Credited (${draw.drawCode})`,
          `+${u.rewardAdd.toLocaleString('en-US')} Cards credited automatically from completed draw ${draw.drawCode}.`
        )
      )
    );
  }

  void logActivity(
    actor.uid,
    actor.displayName,
    actor.role,
    'SELF_HEAL_ORPHANED_TICKETS',
    'draw',
    draw.id,
    `Auto-settled ${healedCount} orphaned active ticket(s) for completed draw ${draw.drawCode}.`
  ).catch(() => undefined);

  return healedCount;
}

export async function updateDrawStatus(
  actor: UserProfile,
  drawId: string,
  drawCode: string,
  status: DrawRecord['status'],
  clientId?: string
): Promise<void> {
  assertBranchDrawAccess(actor, clientId, true);
  try {
    await updateDoc(doc(db, 'draws', drawId), {
      status,
      updatedAt: serverTimestamp(),
    });
    void logActivity(
      actor.uid,
      actor.displayName,
      actor.role,
      'UPDATE_DRAW_STATUS',
      'draw',
      drawId,
      `Changed ${drawCode} status to ${status}`
    ).catch(() => undefined);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `draws/${drawId}`);
  }
}

// --- Draw Scheduling (System Owner Managed) ---
export function computeNextScheduleRun(input: {
  scheduleType: ScheduleType;
  recurrenceFrequency: RecurrenceFrequency;
  intervalMinutes: number;
  daysOfWeek: number[];
  timeOfDay: string;
  scheduledDateTime: Date;
  fromDate?: Date;
}): Date {
  const now = input.fromDate ?? new Date();

  if (input.scheduleType === 'one_off' || input.recurrenceFrequency === 'none') {
    return input.scheduledDateTime;
  }

  if (input.recurrenceFrequency === 'interval') {
    const mins = Math.max(5, Math.min(10080, input.intervalMinutes || 60));
    const base = input.scheduledDateTime.getTime() > now.getTime() ? input.scheduledDateTime : now;
    return new Date(base.getTime() + mins * 60_000);
  }

  const [hhRaw, mmRaw] = (input.timeOfDay || '20:00').split(':');
  const hh = Math.max(0, Math.min(23, Number(hhRaw) || 0));
  const mm = Math.max(0, Math.min(59, Number(mmRaw) || 0));

  const candidate = new Date(now);
  candidate.setHours(hh, mm, 0, 0);

  if (input.recurrenceFrequency === 'daily') {
    if (candidate.getTime() <= now.getTime()) {
      candidate.setDate(candidate.getDate() + 1);
    }
    return candidate;
  }

  // Weekly recurrence over selected daysOfWeek (0=Sun..6=Sat)
  const validDays =
    input.daysOfWeek.length > 0
      ? Array.from(new Set(input.daysOfWeek.filter((d) => d >= 0 && d <= 6))).sort((a, b) => a - b)
      : [now.getDay()];

  for (let offset = 0; offset <= 7; offset++) {
    const probe = new Date(candidate);
    probe.setDate(candidate.getDate() + offset);
    if (validDays.includes(probe.getDay()) && probe.getTime() > now.getTime()) {
      return probe;
    }
  }
  candidate.setDate(candidate.getDate() + 7);
  return candidate;
}

export interface SaveDrawScheduleInput {
  id?: string;
  title: string;
  drawCodePrefix: string;
  clientId: string;
  scheduleType: ScheduleType;
  recurrenceFrequency: RecurrenceFrequency;
  intervalMinutes: number;
  daysOfWeek: number[];
  timeOfDay: string;
  scheduledDateTimeIso: string;
  countdownSeconds: number;
  autoLaunch: boolean;
  isEnabled: boolean;
}

export async function saveDrawSchedule(
  actor: UserProfile,
  input: SaveDrawScheduleInput
): Promise<string> {
  const id = input.id || generateUniqueId('SCH');
  const parsedDate = input.scheduledDateTimeIso ? new Date(input.scheduledDateTimeIso) : new Date(Date.now() + 300_000);
  const validDate = Number.isNaN(parsedDate.getTime()) ? new Date(Date.now() + 300_000) : parsedDate;

  const cleanFrequency: RecurrenceFrequency =
    input.scheduleType === 'one_off'
      ? 'none'
      : input.recurrenceFrequency === 'none'
        ? 'daily'
        : input.recurrenceFrequency;

  const cleanInterval =
    cleanFrequency === 'interval' ? Math.max(5, Math.min(10080, Math.round(input.intervalMinutes || 60))) : 0;

  const cleanDays =
    cleanFrequency === 'weekly'
      ? input.daysOfWeek.length > 0
        ? input.daysOfWeek
        : [validDate.getDay()]
      : [];

  const nextRun = computeNextScheduleRun({
    scheduleType: input.scheduleType,
    recurrenceFrequency: cleanFrequency,
    intervalMinutes: cleanInterval,
    daysOfWeek: cleanDays,
    timeOfDay: input.timeOfDay || '20:00',
    scheduledDateTime: validDate,
  });

  if (input.id) {
    await updateDrawSchedule(id, {
      title: input.title,
      drawCodePrefix: input.drawCodePrefix,
      clientId: input.clientId,
      scheduleType: input.scheduleType,
      recurrenceFrequency: cleanFrequency,
      intervalMinutes: cleanInterval,
      daysOfWeek: cleanDays,
      timeOfDay: input.timeOfDay || '20:00',
      scheduledDateTime: Timestamp.fromDate(validDate),
      nextRunAt: Timestamp.fromDate(nextRun),
      countdownSeconds: input.countdownSeconds,
      autoLaunch: input.autoLaunch,
      isEnabled: input.isEnabled,
    });
  } else {
    await createDrawSchedule({
      id,
      title: input.title,
      drawCodePrefix: input.drawCodePrefix,
      clientId: input.clientId,
      scheduleType: input.scheduleType,
      recurrenceFrequency: cleanFrequency,
      intervalMinutes: cleanInterval,
      daysOfWeek: cleanDays,
      timeOfDay: input.timeOfDay || '20:00',
      scheduledDateTime: Timestamp.fromDate(validDate),
      nextRunAt: Timestamp.fromDate(nextRun),
      countdownSeconds: input.countdownSeconds,
      autoLaunch: input.autoLaunch,
      isEnabled: input.isEnabled,
      visibility: 'public',
      createdBy: actor.uid,
    });
  }

  await logActivity(
    actor.uid,
    actor.displayName,
    actor.role,
    input.id ? 'UPDATE_DRAW_SCHEDULE' : 'CREATE_DRAW_SCHEDULE',
    'draw',
    id,
    `${input.id ? 'Updated' : 'Created'} ${input.scheduleType} draw schedule "${input.title}" (${cleanFrequency})`
  );

  return id;
}

export async function toggleDrawScheduleEnabled(
  actor: UserProfile,
  schedule: DrawSchedule
): Promise<void> {
  const nextEnabled = !schedule.isEnabled;
  await updateDrawSchedule(schedule.id, { isEnabled: nextEnabled });
  await logActivity(
    actor.uid,
    actor.displayName,
    actor.role,
    'TOGGLE_DRAW_SCHEDULE',
    'draw',
    schedule.id,
    `${nextEnabled ? 'Enabled' : 'Paused'} schedule "${schedule.title}"`
  );
}

export async function deleteDrawScheduleRecord(
  actor: UserProfile,
  schedule: DrawSchedule
): Promise<void> {
  await deleteDrawSchedule(schedule.id);
  await logActivity(
    actor.uid,
    actor.displayName,
    actor.role,
    'DELETE_DRAW_SCHEDULE',
    'draw',
    schedule.id,
    `Deleted schedule "${schedule.title}"`
  );
}

export async function triggerDrawFromSchedule(
  actor: UserProfile,
  schedule: DrawSchedule,
  launchStatus: 'scheduled' | 'live' = 'scheduled'
): Promise<string> {
  const dateTag = new Date().toISOString().slice(2, 10).replace(/-/g, '');
  const randSuffix = Math.floor(100 + Math.random() * 899);
  const drawCode = `${schedule.drawCodePrefix}-${dateTag}-${randSuffix}`.slice(0, 40);

  const drawId = await createNewDraw(actor, {
    title: schedule.title,
    drawCode,
    clientId: schedule.clientId,
    countdownSeconds: schedule.countdownSeconds,
    status: launchStatus,
  });

  const now = new Date();
  if (schedule.scheduleType === 'recurring') {
    const nextRun = computeNextScheduleRun({
      scheduleType: schedule.scheduleType,
      recurrenceFrequency: schedule.recurrenceFrequency,
      intervalMinutes: schedule.intervalMinutes,
      daysOfWeek: schedule.daysOfWeek,
      timeOfDay: schedule.timeOfDay,
      scheduledDateTime: now,
      fromDate: now,
    });
    await updateDrawSchedule(schedule.id, {
      nextRunAt: Timestamp.fromDate(nextRun),
      lastTriggeredAt: now.toISOString(),
    });
  } else {
    await updateDrawSchedule(schedule.id, {
      isEnabled: false,
      lastTriggeredAt: now.toISOString(),
    });
  }

  return drawId;
}

function maskPlayerHandle(userCode?: string, uid?: string): string {
  const digits = (userCode || uid || 'NXP').replace(/[^0-9A-Za-z]/g, '');
  const first = digits.slice(0, 1) || 'N';
  const last = digits.slice(-1) || 'P';
  return `${first}***${last}`;
}

// --- Digital Tickets ---
export interface IssueTicketOptions {
  ticketId?: string;
  customerName?: string;
  targetPlayer?: UserProfile | null;
  fundingSource?: 'user' | 'client';
}

export async function issueDigitalTicket(
  actor: UserProfile,
  draw: DrawRecord,
  selectedNumbers: number[],
  stakeCards: number,
  options?: IssueTicketOptions
): Promise<DigitalTicket> {
  const cleanNumbers = sanitizeDrawNumbers(selectedNumbers, 10).sort((a, b) => a - b);
  if (cleanNumbers.length < 1 || cleanNumbers.length > 10) {
    throw new Error('Select between 1 and 10 unique numbers (1-80).');
  }
  const parsedStake = Number(stakeCards);
  if (!Number.isFinite(parsedStake) || parsedStake < 1) {
    throw new Error('Enter a valid stake of at least 1 Card.');
  }
  const cleanStake = Math.min(100000, Math.round(parsedStake));

  const effectiveSource: 'user' | 'client' =
    actor.role === 'user' || options?.fundingSource === 'user' ? 'user' : 'client';
  const canAssignCustomer =
    effectiveSource === 'client' && (actor.role === 'admin' || actor.role === 'owner');
  const assignedPlayer = canAssignCustomer ? options?.targetPlayer ?? null : null;
  const holderUid = assignedPlayer ? assignedPlayer.uid : actor.uid;
  const typedCustomerName = canAssignCustomer ? (options?.customerName || '').trim() : '';
  const holderName = (
    typedCustomerName ||
    assignedPlayer?.displayName ||
    actor.displayName ||
    'Player'
  ).slice(0, 80);

  const requestedId = typeof options?.ticketId === 'string' ? options.ticketId.trim() : '';
  const id = /^[a-zA-Z0-9_-]{6,64}$/.test(requestedId) ? requestedId : generateUniqueId('TCK');
  const feedId = generateUniqueId('FED');
  // Keep ticketCode equal to doc ID so QR / ?verify= links resolve via single-document getDoc for any customer
  const ticketCode = id;
  const qrPayload = buildTicketVerifyLink(ticketCode, draw.clientId).slice(0, 256);

  const path = `tickets/${id}`;
  try {
    if ((draw.totalTickets ?? 0) === 0) {
      await ensureFreshClockForFirstBet();
    }
    const clientRef = doc(db, 'clients', draw.clientId);
    const drawRef = doc(db, 'draws', draw.id);
    const actorUserRef = doc(db, 'users', actor.uid);
    const holderUserRef = holderUid !== actor.uid ? doc(db, 'users', holderUid) : null;
    const ticketRef = doc(db, 'tickets', id);
    const feedRef = doc(db, 'publicBetFeed', feedId);

    const txSummary = await runTransaction(db, async (tx) => {
      const clientSnap = await tx.get(clientRef);
      const drawSnap = await tx.get(drawRef);
      const actorSnap = await tx.get(actorUserRef);
      const holderSnap = holderUserRef ? await tx.get(holderUserRef) : actorSnap;

      if (!clientSnap.exists()) {
        throw new Error('Branch node unavailable.');
      }
      const clientData = clientSnap.data() as ClientPlatform;
      if (clientData.status !== 'active') {
        throw new Error('This branch is currently paused or suspended.');
      }

      if (!actorSnap.exists()) {
        throw new Error('Account profile not found.');
      }
      const freshActor = actorSnap.data() as UserProfile;
      if (freshActor.status !== 'active' && freshActor.role !== 'owner') {
        throw new Error('Account is pending approval or suspended.');
      }
      if (holderUserRef && !holderSnap.exists()) {
        throw new Error('Selected customer account not found.');
      }
      const freshHolder = holderSnap.exists() ? (holderSnap.data() as UserProfile) : freshActor;

      if (!drawSnap.exists()) {
        throw new Error('Round unavailable. Tap BET again.');
      }
      const freshDraw = drawSnap.data() as DrawRecord;
      if (freshDraw.status !== 'live' && freshDraw.status !== 'scheduled') {
        throw new Error('Round completed. Tap BET again for the next round.');
      }
      if ((freshDraw.drawnNumbers?.length ?? 0) > 0) {
        throw new Error('Round already drawing. Wait for the next round.');
      }
      const existingTicketCount =
        typeof freshDraw.totalTickets === 'number' ? Math.max(0, Math.round(freshDraw.totalTickets)) : 0;
      if (existingTicketCount > 0) {
        const roundTargetMs = getRoundTargetMs(freshDraw, true);
        if (roundTargetMs && getSyncedNowMs() >= roundTargetMs - 400) {
          throw new Error('Round closed (60s ended). Wait for the next round.');
        }
      }

      let shouldDeductClientCards = false;
      let currentCardBalance = 0;
      let currentCardsUsed = 0;
      let userRewardBalance = 0;
      const freshHolderTicketsCount =
        typeof freshHolder.ticketsCount === 'number' ? Math.max(0, Math.round(freshHolder.ticketsCount)) : 0;

      if (effectiveSource === 'user') {
        userRewardBalance =
          typeof freshActor.rewardBalance === 'number' && Number.isFinite(freshActor.rewardBalance)
            ? Math.max(0, freshActor.rewardBalance)
            : 0;
        if (userRewardBalance < cleanStake) {
          throw new Error('Insufficient balance. Please Deposit ETB first.');
        }
      } else {
        currentCardBalance =
          typeof clientData.cardBalance === 'number' && Number.isFinite(clientData.cardBalance)
            ? Math.max(0, clientData.cardBalance)
            : 0;
        if (currentCardBalance < cleanStake) {
          throw new Error(
            `Insufficient Card balance (${currentCardBalance.toLocaleString()} Cards left). Top up Cards first.`
          );
        }
        shouldDeductClientCards = true;
        currentCardsUsed =
          typeof clientData.totalCardsUsed === 'number' && Number.isFinite(clientData.totalCardsUsed)
            ? Math.max(0, clientData.totalCardsUsed)
            : 0;
      }

      const prevTotalTickets =
        typeof freshDraw.totalTickets === 'number' ? Math.max(0, Math.round(freshDraw.totalTickets)) : 0;

      tx.set(ticketRef, {
        id,
        ticketCode,
        userId: holderUid,
        username: holderName,
        drawId: draw.id,
        drawCode: draw.drawCode,
        clientId: draw.clientId,
        selectedNumbers: cleanNumbers,
        spotCount: cleanNumbers.length,
        stakeCards: cleanStake,
        fundingSource: effectiveSource,
        matchedNumbers: [],
        matchCount: 0,
        outcomeLabel: 'Pending Draw',
        payoutMultiplier: 0,
        payoutCards: 0,
        redeemed: false,
        status: 'active',
        qrPayload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const maskSource = assignedPlayer?.userCode || typedCustomerName || actor.userCode;
      tx.set(feedRef, {
        id: feedId,
        drawId: draw.id,
        drawCode: draw.drawCode,
        clientId: draw.clientId,
        maskedPlayer: maskPlayerHandle(maskSource, holderUid),
        // Share picked numbers publicly on the live board while keeping player identity masked (zero PII)
        selectedNumbers: cleanNumbers,
        stakeCards: cleanStake,
        status: 'Waiting',
        visibility: 'public',
        createdAt: serverTimestamp(),
      });

      const drawUpdatePatch: Record<string, unknown> = {
        totalTickets: prevTotalTickets + 1,
        updatedAt: serverTimestamp(),
      };
      if (prevTotalTickets === 0) {
        const syncedNowMs = getSyncedNowMs();
        // Strict exact 60s lock on the FIRST bet so 1–80 stays open exactly 60s (never 2 min) before drawing 1–20
        const aligned = getAlignedCycleTargetMs(syncedNowMs, 60, 60);
        drawUpdatePatch.scheduledAt = Timestamp.fromDate(new Date(aligned.targetMs));
      } else if (prevTotalTickets === 1 && (actor.role === 'admin' || actor.role === 'owner')) {
        const rawSchedMs = toTimestampMs(freshDraw.scheduledAt);
        const rawUpdMs = toTimestampMs(freshDraw.updatedAt);
        if (rawUpdMs && (!rawSchedMs || rawSchedMs < rawUpdMs + 45_000)) {
          drawUpdatePatch.scheduledAt = Timestamp.fromDate(new Date(rawUpdMs + 60_000));
        }
      }
      tx.update(drawRef, drawUpdatePatch);

      if (effectiveSource === 'user') {
        tx.update(actorUserRef, {
          ticketsCount: freshHolderTicketsCount + 1,
          rewardBalance: userRewardBalance - cleanStake,
          lastActiveAt: serverTimestamp(),
        });
      } else {
        tx.update(holderUserRef || actorUserRef, {
          ticketsCount: freshHolderTicketsCount + 1,
          lastActiveAt: serverTimestamp(),
        });
        if (shouldDeductClientCards) {
          tx.update(clientRef, {
            cardBalance: currentCardBalance - cleanStake,
            totalCardsUsed: Math.min(1_000_000_000, currentCardsUsed + cleanStake),
            updatedAt: serverTimestamp(),
          });
        }
      }

      return {
        userRewardBalance,
        shouldDeductClientCards,
        currentCardBalance,
      };
    });

    roundRiskTicketsCache.delete(draw.id);

    const walletDeltaMsg =
      effectiveSource === 'user'
        ? ` | Player Bal: ${txSummary.userRewardBalance.toLocaleString()} -> ${(txSummary.userRewardBalance - cleanStake).toLocaleString()}`
        : txSummary.shouldDeductClientCards
          ? ` | Cards: ${txSummary.currentCardBalance.toLocaleString()} -> ${(txSummary.currentCardBalance - cleanStake).toLocaleString()}`
          : '';
    const holderNote =
      holderName !== actor.displayName || holderUid !== actor.uid
        ? ` | Customer: ${holderName}`
        : '';
    void logActivity(
      actor.uid,
      actor.displayName,
      actor.role,
      'ISSUE_DIGITAL_TICKET',
      'wallet',
      id,
      `Sold ${ticketCode} (${cleanNumbers.length} spots, ${cleanStake} Cards) on ${draw.drawCode}${holderNote}${walletDeltaMsg}`
    ).catch(() => undefined);

    const nowTs = Timestamp.now();
    return {
      id,
      ticketCode,
      userId: holderUid,
      username: holderName,
      drawId: draw.id,
      drawCode: draw.drawCode,
      clientId: draw.clientId,
      selectedNumbers: cleanNumbers,
      spotCount: cleanNumbers.length,
      stakeCards: cleanStake,
      fundingSource: effectiveSource,
      matchedNumbers: [],
      matchCount: 0,
      outcomeLabel: 'Pending Draw',
      payoutMultiplier: 0,
      payoutCards: 0,
      redeemed: false,
      status: 'active',
      qrPayload,
      createdAt: nowTs,
      updatedAt: nowTs,
    };
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('Insufficient') ||
        error.message.includes('paused or suspended') ||
        error.message.includes('Deposit') ||
        error.message.includes('unavailable') ||
        error.message.includes('already drawing') ||
        error.message.includes('Round completed') ||
        error.message.includes('Round closed') ||
        error.message.includes('pending approval') ||
        error.message.includes('not found'))
    ) {
      throw error;
    }
    const errCode =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code || '')
        : '';
    const errMsg = error instanceof Error ? error.message : String(error || '');
    if (errCode === 'permission-denied' || errMsg.includes('Missing or insufficient permissions')) {
      try {
        const [drawDiag, userDiag, clientDiag] = await Promise.allSettled([
          getDoc(doc(db, 'draws', draw.id)),
          getDoc(doc(db, 'users', actor.uid)),
          getDoc(doc(db, 'clients', draw.clientId)),
        ]);
        const dData =
          drawDiag.status === 'fulfilled' && drawDiag.value.exists()
            ? (drawDiag.value.data() as Record<string, unknown>)
            : null;
        const uData =
          userDiag.status === 'fulfilled' && userDiag.value.exists()
            ? (userDiag.value.data() as Record<string, unknown>)
            : null;
        const cData =
          clientDiag.status === 'fulfilled' && clientDiag.value.exists()
            ? (clientDiag.value.data() as Record<string, unknown>)
            : null;
        const allowedDrawKeys = new Set([
          'id', 'drawCode', 'clientId', 'title', 'status', 'visibility', 'scheduledAt',
          'completedAt', 'drawnNumbers', 'bonusNumber', 'countdownSeconds', 'totalTickets',
          'matchedOutcomes', 'createdBy', 'createdAt', 'updatedAt',
        ]);
        const allowedUserKeys = new Set([
          'uid', 'userCode', 'username', 'displayName', 'role', 'status', 'clientId',
          'ticketsCount', 'rewardBalance', 'totalWinningsCards', 'entryLinkType',
          'entryLinkClientId', 'lastLinkSeenAt', 'registeredAt', 'lastActiveAt',
        ]);
        const allowedClientKeys = new Set([
          'id', 'name', 'region', 'brandName', 'accentHex', 'status', 'adminEmail', 'adminUid',
          'softwareVersion', 'cardBalance', 'totalCardsLoaded', 'totalCardsUsed', 'totalCashPaid',
          'cardRatePerEtb', 'commissionRatePercent', 'lastVoidedTicketId', 'createdAt', 'updatedAt',
        ]);
        const nowMs = getSyncedNowMs();
        const rawDateNowMs = Date.now();
        const schedMs = dData ? toTimestampMs(dData.scheduledAt) : null;
        const updatedMs = dData ? toTimestampMs(dData.updatedAt) : null;
        const drawnLen = dData && Array.isArray(dData.drawnNumbers) ? dData.drawnNumbers.length : -1;
        const drawStatus = dData ? String(dData.status ?? '') : 'missing';
        const totalTickets = dData && typeof dData.totalTickets === 'number' ? dData.totalTickets : -1;
        const maskLen = maskPlayerHandle(assignedPlayer?.userCode || typedCustomerName || actor.userCode, holderUid).length;
        const userBal = uData && typeof uData.rewardBalance === 'number' ? uData.rewardBalance : null;
        const clientBal = cData && typeof cData.cardBalance === 'number' ? cData.cardBalance : null;
        const isIdOk = (v: unknown) => typeof v === 'string' && v.length >= 1 && v.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(v);
        const isTsLike = (v: unknown) =>
          Boolean(v && typeof v === 'object' && ('toDate' in v || 'seconds' in v));
        const failedChecks: string[] = [];
        if (!dData) failedChecks.push('draw.missing');
        else {
          for (const k of ['id', 'drawCode', 'clientId', 'title', 'status', 'visibility', 'scheduledAt', 'drawnNumbers', 'countdownSeconds', 'totalTickets', 'matchedOutcomes', 'createdBy', 'createdAt', 'updatedAt']) {
            if (!(k in dData)) failedChecks.push(`draw.missing:${k}`);
          }
          if (!isIdOk(dData.id)) failedChecks.push('draw.id');
          if (typeof dData.drawCode !== 'string' || dData.drawCode.length < 3 || dData.drawCode.length > 40) failedChecks.push('draw.drawCode');
          if (typeof dData.clientId !== 'string' || dData.clientId.length < 1 || dData.clientId.length > 64) failedChecks.push('draw.clientId');
          if (typeof dData.title !== 'string' || dData.title.length < 2 || dData.title.length > 100) failedChecks.push('draw.title');
          if (!['scheduled', 'live', 'completed', 'cancelled'].includes(String(dData.status))) failedChecks.push('draw.status');
          if (dData.visibility !== 'public') failedChecks.push('draw.visibility');
          if (!isTsLike(dData.scheduledAt)) failedChecks.push('draw.scheduledAt');
          if (!isTsLike(dData.createdAt)) failedChecks.push('draw.createdAt');
          if (!isTsLike(dData.updatedAt)) failedChecks.push('draw.updatedAt');
          if ('completedAt' in dData && (typeof dData.completedAt !== 'string' || dData.completedAt.length > 64)) failedChecks.push('draw.completedAt');
          if (!Array.isArray(dData.drawnNumbers) || dData.drawnNumbers.length > 20) failedChecks.push('draw.drawnNumbers');
          else if (dData.drawnNumbers.length > 0 && (!Number.isInteger(dData.drawnNumbers[0]) || dData.drawnNumbers[0] < 1 || dData.drawnNumbers[0] > 80)) failedChecks.push('draw.drawnNumbers[0]');
          if ('bonusNumber' in dData && (!Number.isInteger(dData.bonusNumber) || (dData.bonusNumber as number) < 1 || (dData.bonusNumber as number) > 80)) failedChecks.push('draw.bonusNumber');
          if (!Number.isInteger(dData.countdownSeconds) || (dData.countdownSeconds as number) < 0 || (dData.countdownSeconds as number) > 86400) failedChecks.push('draw.countdownSeconds');
          if (!Number.isInteger(dData.totalTickets) || (dData.totalTickets as number) < 0) failedChecks.push('draw.totalTickets');
          if (!Number.isInteger(dData.matchedOutcomes) || (dData.matchedOutcomes as number) < 0) failedChecks.push('draw.matchedOutcomes');
          if (!isIdOk(dData.createdBy)) failedChecks.push('draw.createdBy');
          if (Object.keys(dData).some((k) => !allowedDrawKeys.has(k))) failedChecks.push('draw.extraKeys');
        }
        if (!uData) failedChecks.push('user.missing');
        else {
          for (const k of ['uid', 'userCode', 'username', 'displayName', 'role', 'status', 'clientId', 'registeredAt', 'lastActiveAt']) {
            if (!(k in uData)) failedChecks.push(`user.missing:${k}`);
          }
          if (!isIdOk(uData.uid)) failedChecks.push('user.uid');
          if (typeof uData.userCode !== 'string' || uData.userCode.length < 3 || uData.userCode.length > 32) failedChecks.push('user.userCode');
          if (typeof uData.username !== 'string' || uData.username.length < 2 || uData.username.length > 60) failedChecks.push('user.username');
          if (typeof uData.displayName !== 'string' || uData.displayName.length < 2 || uData.displayName.length > 80) failedChecks.push('user.displayName');
          if (!['user', 'admin', 'owner'].includes(String(uData.role))) failedChecks.push('user.role');
          if (!['active', 'suspended', 'pending'].includes(String(uData.status))) failedChecks.push('user.status');
          if (typeof uData.clientId !== 'string' || uData.clientId.length < 1 || uData.clientId.length > 64) failedChecks.push('user.clientId');
          if ('ticketsCount' in uData && (!Number.isInteger(uData.ticketsCount) || (uData.ticketsCount as number) < 0)) failedChecks.push('user.ticketsCount');
          if ('rewardBalance' in uData && (typeof uData.rewardBalance !== 'number' || uData.rewardBalance < 0 || uData.rewardBalance > 1_000_000_000)) failedChecks.push('user.rewardBalance');
          if ('totalWinningsCards' in uData && (typeof uData.totalWinningsCards !== 'number' || uData.totalWinningsCards < 0 || uData.totalWinningsCards > 1_000_000_000)) failedChecks.push('user.totalWinningsCards');
          if ('entryLinkType' in uData && !['play', 'tv', 'broadcast', 'store', 'direct'].includes(String(uData.entryLinkType))) failedChecks.push('user.entryLinkType');
          if ('entryLinkClientId' in uData && (typeof uData.entryLinkClientId !== 'string' || uData.entryLinkClientId.length > 64)) failedChecks.push('user.entryLinkClientId');
          if ('lastLinkSeenAt' in uData && (typeof uData.lastLinkSeenAt !== 'string' || uData.lastLinkSeenAt.length > 64)) failedChecks.push('user.lastLinkSeenAt');
          if (!isTsLike(uData.registeredAt)) failedChecks.push('user.registeredAt');
          if (!isTsLike(uData.lastActiveAt)) failedChecks.push('user.lastActiveAt');
          if (Object.keys(uData).some((k) => !allowedUserKeys.has(k))) failedChecks.push('user.extraKeys');
        }
        if (!cData) failedChecks.push('client.missing');
        else if (cData.status !== 'active') failedChecks.push(`client.status:${String(cData.status)}`);
        if (!isIdOk(id)) failedChecks.push('ticket.id');
        if (!isIdOk(holderUid)) failedChecks.push('ticket.userId');
        if (holderName.length < 1 || holderName.length > 80) failedChecks.push('ticket.username');
        if (qrPayload.length < 4 || qrPayload.length > 256) failedChecks.push('ticket.qrPayload');
        if (maskLen < 2 || maskLen > 24) failedChecks.push('feed.maskedPlayer');
        if (cleanNumbers.length < 1 || cleanNumbers.length > 10 || !Number.isInteger(cleanNumbers[0])) failedChecks.push('ticket.selectedNumbers');
        if (!Number.isInteger(cleanStake) || cleanStake < 1 || cleanStake > 100000) failedChecks.push('ticket.stakeCards');
        if (auth.currentUser?.uid !== actor.uid) failedChecks.push('auth.uidMismatch');
        const diagPayload = {
          effectiveSource,
          drawStatus,
          drawnLen,
          totalTickets,
          schedDeltaMs: schedMs !== null ? Math.round(schedMs - nowMs) : null,
          schedDeltaRawMs: schedMs !== null ? Math.round(schedMs - rawDateNowMs) : null,
          clockOffsetMs: Math.round(nowMs - rawDateNowMs),
          updatedAgeMs: updatedMs !== null ? Math.round(nowMs - updatedMs) : null,
          drawExtraKeys: dData ? Object.keys(dData).filter((k) => !allowedDrawKeys.has(k)) : [],
          userExtraKeys: uData ? Object.keys(uData).filter((k) => !allowedUserKeys.has(k)) : [],
          clientExtraKeys: cData ? Object.keys(cData).filter((k) => !allowedClientKeys.has(k)) : [],
          failedChecks,
          userBalIsInt: userBal !== null ? Number.isInteger(userBal) : null,
          userRewardBal: userBal,
          clientBalIsInt: clientBal !== null ? Number.isInteger(clientBal) : null,
          clientCardBal: clientBal,
          stakeCards: cleanStake,
          qrPayloadLen: qrPayload.length,
          maskedPlayerLen: maskLen,
        };
        console.error('Ticket tx rule diagnostic:', JSON.stringify(diagPayload));

        if (dData) {
          if (drawStatus !== 'live' && drawStatus !== 'scheduled') {
            throw new Error('Round completed. Tap BET again for the next round.');
          }
          if (drawnLen > 0) {
            throw new Error('Round already drawing. Wait for the next round.');
          }
          if (totalTickets >= 2 && schedMs !== null && nowMs >= schedMs - 1500) {
            throw new Error('Round closed (60s ended). Wait for the next round.');
          }
          if (totalTickets === 1 && updatedMs !== null && nowMs >= updatedMs + 58_500 && (schedMs === null || nowMs >= schedMs - 1500)) {
            throw new Error('Round closed (60s ended). Wait for the next round.');
          }
        }
      } catch (diagErr) {
        if (
          diagErr instanceof Error &&
          (diagErr.message.includes('Round completed') ||
            diagErr.message.includes('already drawing') ||
            diagErr.message.includes('Round closed'))
        ) {
          throw diagErr;
        }
      }
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function voidDigitalTicket(actor: UserProfile, ticket: DigitalTicket): Promise<void> {
  if (actor.role !== 'owner' && actor.role !== 'admin') {
    throw new Error('Only authorized Store Operators or System Owners can void tickets.');
  }
  if (actor.role === 'admin' && actor.clientId && actor.clientId !== ticket.clientId) {
    throw new Error('Store Operators can only void tickets from their assigned branch.');
  }
  const path = `tickets/${ticket.id}`;
  try {
    const ticketRef = doc(db, 'tickets', ticket.id);
    const drawRef = doc(db, 'draws', ticket.drawId);
    const holderRef = doc(db, 'users', ticket.userId);
    const clientRef = doc(db, 'clients', ticket.clientId);

    const voidSummary = await runTransaction(db, async (tx) => {
      const ticketSnap = await tx.get(ticketRef);
      const drawSnap = await tx.get(drawRef);
      const holderSnap = await tx.get(holderRef);
      const clientSnap = await tx.get(clientRef);

      if (!ticketSnap.exists()) {
        throw new Error('Ticket record not found.');
      }
      const freshTicket = ticketSnap.data() as DigitalTicket;
      if (freshTicket.status !== 'active') {
        throw new Error(`Ticket ${freshTicket.ticketCode} is already ${freshTicket.status}.`);
      }

      if (!drawSnap.exists()) {
        throw new Error('Associated draw round not found.');
      }
      const freshDraw = drawSnap.data() as DrawRecord;
      if (freshDraw.status !== 'scheduled' && freshDraw.status !== 'live') {
        throw new Error('Cannot void a ticket after the draw round has finished or been cancelled.');
      }
      if ((freshDraw.drawnNumbers?.length ?? 0) > 0) {
        throw new Error('Cannot void a ticket after balls have already started drawing.');
      }

      const refundCards = Math.max(1, Math.round(freshTicket.stakeCards ?? 2));
      const holderData = holderSnap.exists() ? (holderSnap.data() as UserProfile) : null;
      const refundToUser =
        freshTicket.fundingSource === 'user' ||
        (!freshTicket.fundingSource && holderData?.role === 'user');

      if (refundToUser && !holderSnap.exists()) {
        throw new Error('Player account not found for ticket refund.');
      }
      if (!refundToUser && (!clientSnap.exists() || (clientSnap.data() as ClientPlatform).status !== 'active')) {
        throw new Error('Active branch node required to refund counter ticket.');
      }

      tx.update(ticketRef, {
        status: 'voided',
        outcomeLabel: 'Voided',
        updatedAt: serverTimestamp(),
      });

      tx.update(drawRef, {
        totalTickets: Math.max(0, (freshDraw.totalTickets ?? 0) - 1),
        updatedAt: serverTimestamp(),
      });

      if (refundToUser && holderData) {
        const prevReward = typeof holderData.rewardBalance === 'number' ? holderData.rewardBalance : 0;
        const prevCount = typeof holderData.ticketsCount === 'number' ? holderData.ticketsCount : 0;
        tx.update(holderRef, {
          rewardBalance: prevReward + refundCards,
          ticketsCount: Math.max(0, prevCount - 1),
          lastActiveAt: serverTimestamp(),
        });
      } else {
        if (holderData) {
          const prevCount = typeof holderData.ticketsCount === 'number' ? holderData.ticketsCount : 0;
          tx.update(holderRef, {
            ticketsCount: Math.max(0, prevCount - 1),
            lastActiveAt: serverTimestamp(),
          });
        }
        const clientData = clientSnap.data() as ClientPlatform;
        const prevCardBal = typeof clientData.cardBalance === 'number' ? clientData.cardBalance : 0;
        const prevCardsUsed = typeof clientData.totalCardsUsed === 'number' ? clientData.totalCardsUsed : 0;
        tx.update(clientRef, {
          cardBalance: prevCardBal + refundCards,
          totalCardsUsed: Math.max(0, prevCardsUsed - refundCards),
          lastVoidedTicketId: freshTicket.id,
          updatedAt: serverTimestamp(),
        });
      }

      return {
        ticketCode: freshTicket.ticketCode,
        drawId: freshTicket.drawId,
        stakeCards: refundCards,
        selectedNumbers: freshTicket.selectedNumbers,
        refundTarget: refundToUser ? 'user' : 'client',
      };
    });

    roundRiskTicketsCache.delete(voidSummary.drawId);

    void getDocs(
      query(
        collection(db, 'publicBetFeed'),
        where('visibility', '==', 'public'),
        where('drawId', '==', voidSummary.drawId)
      )
    )
      .catch((err) => {
        if (!isMissingIndexError(err)) return null;
        return getDocs(
          query(collection(db, 'publicBetFeed'), where('visibility', '==', 'public'), limit(250))
        ).catch(() => null);
      })
      .then((feedSnap) => {
        if (!feedSnap) return;
        const sig = voidSummary.selectedNumbers.join(',');
        const matching = feedSnap.docs.find((fDoc) => {
          const d = fDoc.data() as PublicBetFeedItem;
          return (
            d.drawId === voidSummary.drawId &&
            d.status === 'Waiting' &&
            d.stakeCards === voidSummary.stakeCards &&
            d.selectedNumbers.join(',') === sig
          );
        });
        if (matching) {
          return updateDoc(matching.ref, { status: 'Voided' }).catch(() => undefined);
        }
        return undefined;
      });

    void logActivity(
      actor.uid,
      actor.displayName,
      actor.role,
      'VOID_TICKET',
      'wallet',
      ticket.id,
      `Voided ${voidSummary.ticketCode} & refunded +${voidSummary.stakeCards} Cards to ${voidSummary.refundTarget}`
    ).catch(() => undefined);
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('Store Operators') ||
        error.message.includes('not found') ||
        error.message.includes('already') ||
        error.message.includes('Cannot void') ||
        error.message.includes('Active branch'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function redeemDigitalTicket(actor: UserProfile, ticket: DigitalTicket): Promise<DigitalTicket> {
  if (actor.role !== 'admin' && actor.role !== 'owner') {
    throw new Error('Only authorized Store Operators or System Owners can redeem winning tickets.');
  }
  const path = `tickets/${ticket.id}`;
  try {
    const ticketRef = doc(db, 'tickets', ticket.id);
    const snap = await getDoc(ticketRef);
    if (!snap.exists()) throw new Error('Ticket record not found.');
    const latest = snap.data() as DigitalTicket;
    if (latest.status !== 'evaluated') {
      throw new Error('Draw results have not been finalized yet for this ticket.');
    }
    if ((latest.payoutCards ?? 0) <= 0) {
      throw new Error('This ticket has no winning payout prize to redeem.');
    }
    if (latest.redeemed) {
      throw new Error(`Ticket ${latest.ticketCode} was already redeemed on ${latest.redeemedAt || 'record'}.`);
    }

    const redeemedAt = new Date().toISOString();
    const redeemedByName = actor.displayName.slice(0, 80);
    await updateDoc(ticketRef, {
      redeemed: true,
      redeemedAt,
      redeemedByUid: actor.uid,
      redeemedByName,
      updatedAt: serverTimestamp(),
    });

    void logActivity(
      actor.uid,
      actor.displayName,
      actor.role,
      'REDEEM_TICKET_PRIZE',
      'wallet',
      latest.id,
      `Redeemed winning ticket ${latest.ticketCode}: ${latest.payoutCards} Cards (${latest.payoutMultiplier || 0}x on ${latest.matchCount}/${latest.spotCount} hit)`
    ).catch(() => undefined);

    return {
      ...latest,
      redeemed: true,
      redeemedAt,
      redeemedByUid: actor.uid,
      redeemedByName,
    };
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('Store Operators') ||
        error.message.includes('not found') ||
        error.message.includes('not been finalized') ||
        error.message.includes('no winning payout') ||
        error.message.includes('already redeemed'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function lookupTicketByQrOrCode(rawInput: string): Promise<DigitalTicket | null> {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  let code = trimmed;
  if (trimmed.includes('verify=')) {
    try {
      const url = trimmed.startsWith('http') ? new URL(trimmed) : new URL(`https://nexaplay.local/${trimmed.replace(/^\/+/, '')}`);
      const verifyCode = url.searchParams.get('verify');
      if (verifyCode) code = verifyCode.trim();
    } catch {
      const m = trimmed.match(/verify=([a-zA-Z0-9_-]+)/i);
      if (m?.[1]) code = m[1];
    }
  } else if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as { ticketCode?: string };
      if (parsed.ticketCode) code = parsed.ticketCode.trim();
    } catch {
      // Fallback to raw trimmed string
    }
  }

  const normalizedCode = code.toUpperCase();
  try {
    // 1. Direct single-document lookup by Ticket ID (works for customers via shared ?verify= QR links)
    const directUpperSnap = await getDoc(doc(db, 'tickets', normalizedCode));
    if (directUpperSnap.exists()) {
      return directUpperSnap.data() as DigitalTicket;
    }
    if (normalizedCode !== code) {
      const directExactSnap = await getDoc(doc(db, 'tickets', code));
      if (directExactSnap.exists()) {
        return directExactSnap.data() as DigitalTicket;
      }
    }

    // 2. Fallback query by ticketCode (legacy records where ticketCode differed from document ID)
    try {
      const qSnap = await getDocs(
        query(collection(db, 'tickets'), where('ticketCode', '==', normalizedCode), limit(1))
      );
      if (!qSnap.empty) {
        return qSnap.docs[0].data() as DigitalTicket;
      }
      if (normalizedCode !== code) {
        const qExact = await getDocs(
          query(collection(db, 'tickets'), where('ticketCode', '==', code), limit(1))
        );
        if (!qExact.empty) {
          return qExact.docs[0].data() as DigitalTicket;
        }
      }
    } catch {
      // Collection list is restricted to admins and ticket owners; direct ID lookup above handles customer QR passes
    }

    return null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `tickets/${normalizedCode}`);
  }
}

// --- Client Platforms, Sub-Tenant Card Wallets, Licenses, Updates, Support (System Owner & Admin) ---
export async function saveClientPlatform(
  actor: UserProfile,
  client: {
    id?: string;
    name: string;
    region: string;
    brandName: string;
    accentHex: string;
    status: ClientPlatform['status'];
    adminEmail: string;
    softwareVersion: string;
    commissionRatePercent?: number;
    cardRatePerEtb?: number;
    initialCashPaidEtb?: number;
    initialCards?: number;
  }
): Promise<string> {
  const id = client.id || generateUniqueId('CLI');
  const path = `clients/${id}`;
  try {
    const existing = client.id ? await getDoc(doc(db, 'clients', id)) : null;
    const cleanRate = Math.max(1, Math.min(1000, Math.round(client.cardRatePerEtb ?? 10)));
    const cleanCommission = Math.max(0, Math.min(100, Math.round(client.commissionRatePercent ?? 15)));
    if (existing && existing.exists()) {
      await updateDoc(doc(db, 'clients', id), {
        name: client.name.trim().slice(0, 100),
        region: client.region.trim().slice(0, 80),
        brandName: client.brandName.trim().slice(0, 80),
        accentHex: client.accentHex.slice(0, 16),
        status: client.status,
        adminEmail: client.adminEmail.trim().slice(0, 160),
        softwareVersion: client.softwareVersion.trim().slice(0, 32),
        cardRatePerEtb: cleanRate,
        commissionRatePercent: cleanCommission,
        updatedAt: serverTimestamp(),
      });
    } else {
      const cashEtb = Math.max(0, Math.round(client.initialCashPaidEtb ?? 0));
      const initialCards = Math.max(0, Math.round(client.initialCards ?? cashEtb * cleanRate));
      const batch = writeBatch(db);
      batch.set(doc(db, 'clients', id), {
        id,
        name: client.name.trim().slice(0, 100),
        region: client.region.trim().slice(0, 80),
        brandName: client.brandName.trim().slice(0, 80),
        accentHex: client.accentHex.slice(0, 16),
        status: client.status,
        adminEmail: client.adminEmail.trim().slice(0, 160),
        adminUid: '',
        softwareVersion: client.softwareVersion.trim().slice(0, 32),
        cardBalance: initialCards,
        totalCardsLoaded: initialCards,
        totalCardsUsed: 0,
        totalCashPaid: cashEtb,
        cardRatePerEtb: cleanRate,
        commissionRatePercent: cleanCommission,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      if (initialCards > 0) {
        const topupId = generateUniqueId('TOP');
        batch.set(doc(db, 'walletTopups', topupId), {
          id: topupId,
          clientId: id,
          clientName: client.name.trim().slice(0, 100),
          cashPaidEtb: cashEtb,
          cardsAdded: initialCards,
          ratePerEtb: cleanRate,
          previousBalance: 0,
          newBalance: initialCards,
          note: 'Initial buyer wallet allocation',
          loadedByUid: actor.uid,
          loadedByName: actor.displayName.slice(0, 80) || 'System Owner',
          createdAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }
    void logActivity(
      actor.uid,
      actor.displayName,
      actor.role,
      client.id ? 'UPDATE_CLIENT_PLATFORM' : 'CREATE_CLIENT_PLATFORM',
      'owner',
      id,
      `Saved sub-tenant ${client.name} (${client.region}) · ${cleanCommission}% commission`
    ).catch(() => undefined);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function topUpClientCardWallet(
  actor: UserProfile,
  client: ClientPlatform,
  cashPaidEtb: number,
  cardsToAdd: number,
  note = 'Cash payment verified'
): Promise<WalletTopup> {
  if (actor.role !== 'owner') {
    throw new Error('Only System Owner can top up sub-tenant Card balances.');
  }
  const cleanCash = Math.max(0, Math.round(cashPaidEtb));
  const cleanCards = Math.max(1, Math.round(cardsToAdd));
  const ratePerEtb = client.cardRatePerEtb && client.cardRatePerEtb > 0 ? client.cardRatePerEtb : 10;
  const path = `clients/${client.id}`;

  try {
    const clientRef = doc(db, 'clients', client.id);
    const snap = await getDoc(clientRef);
    const current = (snap.exists() ? snap.data() : client) as ClientPlatform;
    const prevBalance = typeof current.cardBalance === 'number' ? current.cardBalance : 0;
    const prevLoaded = typeof current.totalCardsLoaded === 'number' ? current.totalCardsLoaded : prevBalance;
    const prevCash = typeof current.totalCashPaid === 'number' ? current.totalCashPaid : 0;
    const prevUsed = typeof current.totalCardsUsed === 'number' ? current.totalCardsUsed : 0;
    const newBalance = prevBalance + cleanCards;
    const topupId = generateUniqueId('TOP');

    const batch = writeBatch(db);
    batch.update(clientRef, {
      cardBalance: newBalance,
      totalCardsLoaded: prevLoaded + cleanCards,
      totalCardsUsed: prevUsed,
      totalCashPaid: prevCash + cleanCash,
      cardRatePerEtb: current.cardRatePerEtb || ratePerEtb,
      commissionRatePercent: typeof current.commissionRatePercent === 'number' ? current.commissionRatePercent : 15,
      updatedAt: serverTimestamp(),
    });

    const topupPayload: WalletTopup = {
      id: topupId,
      clientId: client.id,
      clientName: client.name.slice(0, 100),
      cashPaidEtb: cleanCash,
      cardsAdded: cleanCards,
      ratePerEtb,
      previousBalance: prevBalance,
      newBalance,
      note: note.trim().slice(0, 200) || 'Card credit top-up',
      loadedByUid: actor.uid,
      loadedByName: actor.displayName.slice(0, 80) || 'System Owner',
      createdAt: new Date(),
    };

    batch.set(doc(db, 'walletTopups', topupId), {
      ...topupPayload,
      createdAt: serverTimestamp(),
    });

    await batch.commit();

    void logActivity(
      actor.uid,
      actor.displayName,
      actor.role,
      'TOPUP_SUBTENANT_CARDS',
      'wallet',
      client.id,
      `Loaded +${cleanCards.toLocaleString()} Cards (${cleanCash.toLocaleString()} ETB) to ${client.name}; balance=${prevBalance.toLocaleString()} -> ${newBalance.toLocaleString()}`
    ).catch(() => undefined);

    return topupPayload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveSoftwareLicense(
  actor: UserProfile,
  input: {
    id?: string;
    clientId: string;
    clientName: string;
    licenseKey: string;
    softwareVersion: string;
    activationStatus: LicenseStatus;
    maxTerminals: number;
    expiresDays: number;
  }
): Promise<void> {
  const id = input.id || generateUniqueId('LIC');
  const path = `licenses/${id}`;
  try {
    const expiresAt = Timestamp.fromDate(
      new Date(Date.now() + Math.max(1, input.expiresDays) * 86400000)
    );
    const existing = input.id ? await getDoc(doc(db, 'licenses', id)) : null;
    if (existing && existing.exists()) {
      await updateDoc(doc(db, 'licenses', id), {
        clientId: input.clientId,
        clientName: input.clientName.slice(0, 100),
        licenseKey: input.licenseKey.slice(0, 64),
        softwareVersion: input.softwareVersion.slice(0, 32),
        activationStatus: input.activationStatus,
        maxTerminals: input.maxTerminals,
        expiresAt,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'licenses', id), {
        id,
        clientId: input.clientId,
        clientName: input.clientName.slice(0, 100),
        licenseKey: input.licenseKey.slice(0, 64),
        softwareVersion: input.softwareVersion.slice(0, 32),
        activationStatus: input.activationStatus,
        maxTerminals: input.maxTerminals,
        issuedAt: serverTimestamp(),
        expiresAt,
        updatedAt: serverTimestamp(),
      });
    }
    void logActivity(
      actor.uid,
      actor.displayName,
      actor.role,
      input.id ? 'UPDATE_LICENSE' : 'ISSUE_LICENSE',
      'owner',
      id,
      `License ${input.licenseKey} for ${input.clientName} -> ${input.activationStatus}`
    ).catch(() => undefined);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateClientQuickFields(
  actor: UserProfile,
  client: ClientPlatform,
  updates: {
    status?: ClientStatus;
    softwareVersion?: string;
    commissionRatePercent?: number;
    cardRatePerEtb?: number;
  }
): Promise<void> {
  const path = `clients/${client.id}`;
  try {
    const nextStatus = updates.status ?? client.status;
    const nextVersion = (updates.softwareVersion ?? client.softwareVersion).trim().slice(0, 32);
    const nextCommission =
      updates.commissionRatePercent !== undefined
        ? Math.max(0, Math.min(100, Math.round(updates.commissionRatePercent)))
        : (client.commissionRatePercent ?? 15);
    const nextRate =
      updates.cardRatePerEtb !== undefined
        ? Math.max(1, Math.min(1000, Math.round(updates.cardRatePerEtb)))
        : (client.cardRatePerEtb ?? 10);

    await updateDoc(doc(db, 'clients', client.id), {
      status: nextStatus,
      softwareVersion: nextVersion,
      commissionRatePercent: nextCommission,
      cardRatePerEtb: nextRate,
      updatedAt: serverTimestamp(),
    });
    await logActivity(
      actor.uid,
      actor.displayName,
      actor.role,
      'UPDATE_CLIENT_NODE',
      'owner',
      client.id,
      `Updated ${client.name}: status=${nextStatus}, commission=${nextCommission}%, rate=${nextRate} Cards/ETB`
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateLicenseQuickFields(
  actor: UserProfile,
  license: SoftwareLicense,
  updates: { activationStatus?: LicenseStatus; extendDays?: number }
): Promise<void> {
  const path = `licenses/${license.id}`;
  try {
    const nextStatus = updates.activationStatus ?? license.activationStatus;
    const payload: Record<string, unknown> = {
      activationStatus: nextStatus,
      updatedAt: serverTimestamp(),
    };
    if (updates.extendDays && updates.extendDays > 0) {
      payload.expiresAt = Timestamp.fromDate(
        new Date(Date.now() + updates.extendDays * 86400000)
      );
    }
    await updateDoc(doc(db, 'licenses', license.id), payload);
    await logActivity(
      actor.uid,
      actor.displayName,
      actor.role,
      'UPDATE_LICENSE_STATUS',
      'owner',
      license.id,
      `License ${license.licenseKey} -> ${nextStatus}${updates.extendDays ? ` (+${updates.extendDays}d)` : ''}`
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updatePlatformSettings(
  actor: UserProfile,
  updates: Partial<PlatformSetting>
): Promise<void> {
  const path = 'settings/platform';
  try {
    const ref = doc(db, 'settings', 'platform');
    const snap = await getDoc(ref);
    const existingData = snap.exists() ? (snap.data() as Partial<PlatformSetting>) : {};
    if (snap.exists() && actor.role !== 'owner') {
      const branchPatch: Record<string, unknown> = {
        soundEnabled: updates.soundEnabled ?? existingData.soundEnabled ?? true,
        chimeVolume: updates.chimeVolume ?? existingData.chimeVolume ?? 65,
        autoAdvanceSeconds: 60,
        showTicker: updates.showTicker ?? existingData.showTicker ?? true,
        autoPrintTicket: updates.autoPrintTicket ?? existingData.autoPrintTicket ?? false,
        updatedBy: actor.uid,
        updatedAt: serverTimestamp(),
      };
      await updateDoc(ref, branchPatch);
      await logActivity(
        actor.uid,
        actor.displayName,
        actor.role,
        'UPDATE_SETTINGS',
        'settings',
        'platform',
        `Updated branch display & audio settings (autoPrint=${branchPatch.autoPrintTicket})`
      );
      return;
    }
    const resolvedPinHash = updates.adminPinHash ?? existingData.adminPinHash;
    const payload: Record<string, unknown> = {
      id: 'platform',
      scope: 'public',
      brandName:
        !updates.brandName ||
        (updates.brandName.toLowerCase().includes('nexaplay') &&
          !updates.brandName.toLowerCase().includes('keno'))
          ? !existingData.brandName ||
            (existingData.brandName.toLowerCase().includes('nexaplay') &&
              !existingData.brandName.toLowerCase().includes('keno'))
            ? 'NexaPlayKeno'
            : existingData.brandName
          : updates.brandName,
      tagline: updates.tagline ?? existingData.tagline ?? 'Digital Draw Entertainment Platform',
      logoVariant: updates.logoVariant ?? existingData.logoVariant ?? 'hexagon',
      accentColor: updates.accentColor ?? existingData.accentColor ?? '#10B981',
      goldColor: updates.goldColor ?? existingData.goldColor ?? '#D4AF37',
      cardThemeId: updates.cardThemeId ?? existingData.cardThemeId ?? 'emerald',
      requireLinkApproval: updates.requireLinkApproval ?? existingData.requireLinkApproval ?? false,
      soundEnabled: updates.soundEnabled ?? existingData.soundEnabled ?? true,
      chimeVolume: updates.chimeVolume ?? existingData.chimeVolume ?? 65,
      tvGridSize: 80,
      autoAdvanceSeconds: 60,
      showTicker: updates.showTicker ?? existingData.showTicker ?? true,
      autoPrintTicket: updates.autoPrintTicket ?? existingData.autoPrintTicket ?? false,
      softwareVersion: updates.softwareVersion ?? existingData.softwareVersion ?? '2.4.0',
      releaseChannel: updates.releaseChannel ?? existingData.releaseChannel ?? 'Stable Production',
      maintenanceMode: updates.maintenanceMode ?? existingData.maintenanceMode ?? false,
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    };
    const cbeName = String(
      updates.paymentAccountName ??
        existingData.paymentAccountName ??
        OWNER_PAYMENT_ACCOUNTS.paymentAccountName
    )
      .trim()
      .slice(0, 100);
    const cbeNumber = String(
      updates.paymentAccountNumber ??
        existingData.paymentAccountNumber ??
        OWNER_PAYMENT_ACCOUNTS.paymentAccountNumber
    )
      .trim()
      .slice(0, 80);
    const awashName = String(
      updates.paymentAwashName ??
        existingData.paymentAwashName ??
        OWNER_PAYMENT_ACCOUNTS.paymentAwashName
    )
      .trim()
      .slice(0, 100);
    const awashNumber = String(
      updates.paymentAwashNumber ??
        existingData.paymentAwashNumber ??
        OWNER_PAYMENT_ACCOUNTS.paymentAwashNumber
    )
      .trim()
      .slice(0, 80);
    const telebirrName = String(
      updates.paymentTelebirrName ??
        existingData.paymentTelebirrName ??
        OWNER_PAYMENT_ACCOUNTS.paymentTelebirrName
    )
      .trim()
      .slice(0, 100);
    const telebirrNumber = String(
      updates.paymentTelebirrNumber ??
        existingData.paymentTelebirrNumber ??
        OWNER_PAYMENT_ACCOUNTS.paymentTelebirrNumber
    )
      .trim()
      .slice(0, 80);

    if (cbeName) payload.paymentAccountName = cbeName;
    if (cbeNumber) payload.paymentAccountNumber = cbeNumber;
    if (awashName) payload.paymentAwashName = awashName;
    if (awashNumber) payload.paymentAwashNumber = awashNumber;
    if (telebirrName) payload.paymentTelebirrName = telebirrName;
    if (telebirrNumber) payload.paymentTelebirrNumber = telebirrNumber;
    if (updates.paymentInstructions !== undefined || existingData.paymentInstructions !== undefined) {
      payload.paymentInstructions = String(
        updates.paymentInstructions ?? existingData.paymentInstructions ?? ''
      )
        .trim()
        .slice(0, 240);
    }
    if (typeof resolvedPinHash === 'string' && resolvedPinHash.length >= 64) {
      payload.adminPinHash = resolvedPinHash;
    } else {
      payload.adminPinHash = DEFAULT_ADMIN_PIN_HASH;
    }
    if (snap.exists()) {
      await updateDoc(ref, payload);
    } else {
      await setDoc(ref, payload);
    }
    await logActivity(
      actor.uid,
      actor.displayName,
      actor.role,
      'UPDATE_SETTINGS',
      'settings',
      'platform',
      `Updated platform & broadcast configuration (v${payload.softwareVersion}, logo=${payload.logoVariant}, autoPrint=${payload.autoPrintTicket})`
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function createSupportTicket(
  actor: UserProfile,
  input: { clientId: string; clientName: string; subject: string; message: string; priority: SupportPriority }
): Promise<void> {
  const id = generateUniqueId('SUP');
  const path = `supportTickets/${id}`;
  try {
    await setDoc(doc(db, 'supportTickets', id), {
      id,
      clientId: input.clientId,
      clientName: input.clientName.slice(0, 100),
      submittedByUid: actor.uid,
      submittedByName: actor.displayName.slice(0, 80),
      subject: input.subject.trim().slice(0, 140),
      message: input.message.trim().slice(0, 800),
      priority: input.priority,
      status: 'open',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    void logActivity(
      actor.uid,
      actor.displayName,
      actor.role,
      'CREATE_SUPPORT_TICKET',
      'owner',
      id,
      `Submitted support ticket: ${input.subject}`
    ).catch(() => undefined);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateSupportTicketStatus(
  actor: UserProfile,
  supportId: string,
  status: SupportStatus
): Promise<void> {
  const path = `supportTickets/${supportId}`;
  try {
    await updateDoc(doc(db, 'supportTickets', supportId), {
      status,
      updatedAt: serverTimestamp(),
    });
    void logActivity(
      actor.uid,
      actor.displayName,
      actor.role,
      'UPDATE_SUPPORT_STATUS',
      'owner',
      supportId,
      `Support ticket status set to ${status}`
    ).catch(() => undefined);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function rejectSupportTicketRequest(
  actor: UserProfile,
  ticket: SupportTicket,
  reason = 'Declined by operator'
): Promise<void> {
  if (actor.role !== 'owner' && actor.role !== 'admin') {
    throw new Error('Only Store Admin or System Owner can reject requests.');
  }
  if (actor.role === 'admin' && actor.clientId && actor.clientId !== ticket.clientId) {
    throw new Error('Store Admin can only reject requests for their assigned branch.');
  }
  const supRef = doc(db, 'supportTickets', ticket.id);
  const cleanReason = reason.trim().slice(0, 120) || 'Rejected';
  const nextMessage = ticket.message.includes('Rejected')
    ? ticket.message
    : `${ticket.message} · Rejected (${cleanReason})`.slice(0, 800);

  await updateDoc(supRef, {
    status: 'resolved',
    message: nextMessage,
    updatedAt: serverTimestamp(),
  });

  void createNotification(
    ticket.submittedByUid,
    'user',
    'system',
    'Request Rejected',
    `${ticket.subject} was declined (${cleanReason}).`
  ).catch(() => undefined);

  void logActivity(
    actor.uid,
    actor.displayName,
    actor.role,
    'REJECT_SUPPORT_REQUEST',
    'owner',
    ticket.id,
    `Rejected request ${ticket.id} (${ticket.subject}): ${cleanReason}`
  ).catch(() => undefined);
}

function parseLocalizedWholeNumber(raw: string): number {
  const trimmed = raw.trim();
  if (!trimmed) return 0;
  const cleaned = trimmed.replace(/([.,]\d{1,2})$/, '').replace(/[^\d]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

export function parseCardsFromSupportTicket(
  ticket: Pick<SupportTicket, 'subject' | 'message'>,
  fallbackRate = 10
): number {
  const sources = [ticket.subject || '', ticket.message || ''];
  for (const text of sources) {
    const cardsInParens = text.match(/\(\s*([0-9][0-9,.\s\u00A0\u202F]*)\s*Cards?\s*\)/i);
    if (cardsInParens) {
      const parsed = parseLocalizedWholeNumber(cardsInParens[1]);
      if (parsed > 0) return parsed;
    }
  }
  for (const text of sources) {
    const cardsStandalone = text.match(/\+?\s*([0-9][0-9,.\s\u00A0\u202F]*)\s*Cards?\b/i);
    if (cardsStandalone) {
      const parsed = parseLocalizedWholeNumber(cardsStandalone[1]);
      if (parsed > 0) return parsed;
    }
  }
  const safeRate = Number.isFinite(fallbackRate) && fallbackRate > 0 ? fallbackRate : 10;
  for (const text of sources) {
    const etbMatch = text.match(/([0-9][0-9,.\s\u00A0\u202F]*)\s*ETB\b/i);
    if (etbMatch) {
      const etb = parseLocalizedWholeNumber(etbMatch[1]);
      if (etb > 0) return Math.round(etb * safeRate);
    }
  }
  return 0;
}

export function parseEtbFromSupportTicket(
  ticket: Pick<SupportTicket, 'subject' | 'message'>,
  fallbackRate = 10
): number {
  const sources = [ticket.subject || '', ticket.message || ''];
  for (const text of sources) {
    const etbMatch = text.match(/([0-9][0-9,.\s\u00A0\u202F]*)\s*ETB\b/i);
    if (etbMatch) {
      const parsed = parseLocalizedWholeNumber(etbMatch[1]);
      if (parsed > 0) return parsed;
    }
  }
  const cards = parseCardsFromSupportTicket(ticket, fallbackRate);
  const safeRate = Number.isFinite(fallbackRate) && fallbackRate > 0 ? fallbackRate : 10;
  return cards > 0 ? Math.max(0, Math.round(cards / safeRate)) : 0;
}

export async function submitPlayerDepositNotice(
  actor: UserProfile,
  client: ClientPlatform,
  cashEtb: number,
  channelLabel: string,
  txRef: string,
  verifiedScreenshotTag?: string
): Promise<string> {
  if (actor.status !== 'active' && actor.role !== 'owner') {
    throw new Error('Your account is currently suspended or pending approval.');
  }
  const cleanCash = Math.min(1_000_000, Math.max(10, Math.round(Number(cashEtb) || 0)));
  const refCheck = validateBankTransactionRef(txRef, channelLabel);
  if (!refCheck.valid) {
    throw new Error(
      refCheck.error || 'Enter a valid bank FT or Telebirr transaction reference code.'
    );
  }
  const cleanRef = refCheck.normalizedRef;
  const ratePerEtb = client.cardRatePerEtb && client.cardRatePerEtb > 0 ? client.cardRatePerEtb : 10;
  const requestedCards = cleanCash * ratePerEtb;

  const recentSnap = await getDocs(
    query(collection(db, 'supportTickets'), where('submittedByUid', '==', actor.uid), limit(30))
  ).catch(() => null);

  if (recentSnap) {
    const normalizedRef = cleanRef.toUpperCase();
    let openDepositsCount = 0;
    for (const d of recentSnap.docs) {
      const existing = d.data() as SupportTicket;
      if (!existing.subject.startsWith('Player Deposit')) continue;
      if (existing.status === 'open') openDepositsCount += 1;
      const isRejected = existing.message.includes('Rejected');
      const txMatch = existing.message.match(/\|\s*Tx:\s*([^|]+)/i);
      const existingRef = txMatch?.[1]?.trim().toUpperCase();
      if (!isRejected && existingRef && existingRef === normalizedRef) {
        throw new Error('Duplicate Transaction reference. This deposit notice was already submitted.');
      }
    }
    if (openDepositsCount >= 5) {
      throw new Error('Maximum 5 pending deposit requests allowed at once. Wait for approval.');
    }
  }

  const safeVerifyTag =
    typeof verifiedScreenshotTag === 'string' &&
    /^Verified:\s*Screenshot OK\s*\([^)]{1,100}\)$/i.test(verifiedScreenshotTag.trim())
      ? verifiedScreenshotTag.trim()
      : '';

  const supId = generateUniqueId('DEP');
  const path = `supportTickets/${supId}`;
  const messageSegments = [
    channelLabel,
    `Tx: ${cleanRef}`,
    ...(safeVerifyTag ? [safeVerifyTag] : []),
    `${actor.displayName} (${actor.userCode}) · ${cleanCash.toLocaleString('en-US')} ETB (${requestedCards.toLocaleString('en-US')} Cards)`,
  ];
  try {
    await setDoc(doc(db, 'supportTickets', supId), {
      id: supId,
      clientId: client.id,
      clientName: client.name.slice(0, 100),
      submittedByUid: actor.uid,
      submittedByName: actor.displayName.slice(0, 80),
      subject: `Player Deposit · ${cleanCash.toLocaleString('en-US')} ETB (${requestedCards.toLocaleString('en-US')} Cards)`.slice(0, 140),
      message: messageSegments.join(' | ').slice(0, 800),
      priority: 'high',
      status: 'open',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    void logActivity(
      actor.uid,
      actor.displayName,
      actor.role,
      'SUBMIT_PLAYER_DEPOSIT',
      'wallet',
      supId,
      `Submitted deposit notice ${cleanCash.toLocaleString('en-US')} ETB (${requestedCards.toLocaleString('en-US')} Cards) via ${channelLabel}`
    ).catch(() => undefined);
    return supId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function submitWalletWithdrawRequest(
  actor: UserProfile,
  client: ClientPlatform,
  withdrawEtb: number,
  channel: 'Telebirr' | 'CBE Bank' | 'Awash Bank',
  accountNumber: string
): Promise<number> {
  const cleanEtb = Math.round(Number(withdrawEtb) || 0);
  if (cleanEtb < 10) {
    throw new Error('Minimum withdraw is 10 ETB.');
  }
  const cleanAcc = accountNumber.trim().slice(0, 60);
  if (cleanAcc.length < 4) {
    throw new Error('Enter a valid Telebirr or bank account number.');
  }
  const ratePerEtb = client.cardRatePerEtb && client.cardRatePerEtb > 0 ? client.cardRatePerEtb : 10;
  const withdrawCards = cleanEtb * ratePerEtb;
  const userRef = doc(db, 'users', actor.uid);
  const supId = generateUniqueId('WDR');
  const supRef = doc(db, 'supportTickets', supId);

  const nextBalance = await runTransaction(db, async (tx) => {
    const userSnap = await tx.get(userRef);
    if (!userSnap.exists()) throw new Error('Account profile not found.');
    const uData = userSnap.data() as UserProfile;
    if (uData.status !== 'active' && uData.role !== 'owner') {
      throw new Error('Account is pending approval or suspended.');
    }
    const prevBal = typeof uData.rewardBalance === 'number' ? uData.rewardBalance : 0;
    if (prevBal < withdrawCards) {
      throw new Error(`Insufficient balance (${(prevBal / ratePerEtb).toFixed(2)} ETB available).`);
    }
    const updatedBal = prevBal - withdrawCards;
    tx.update(userRef, {
      rewardBalance: updatedBal,
      lastActiveAt: serverTimestamp(),
    });
    tx.set(supRef, {
      id: supId,
      clientId: client.id,
      clientName: client.name.slice(0, 100),
      submittedByUid: actor.uid,
      submittedByName: actor.displayName.slice(0, 80),
      subject: `Player Withdraw · ${cleanEtb.toLocaleString('en-US')} ETB (${withdrawCards.toLocaleString('en-US')} Cards)`.slice(0, 140),
      message: `${channel} | Acc: ${cleanAcc} | ${actor.displayName} (${actor.userCode}) | Payout pending`.slice(0, 800),
      priority: 'high',
      status: 'open',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return updatedBal;
  });

  void logActivity(
    actor.uid,
    actor.displayName,
    actor.role,
    'SUBMIT_WITHDRAW_REQUEST',
    'wallet',
    supId,
    `Withdraw ${cleanEtb.toLocaleString('en-US')} ETB (${withdrawCards.toLocaleString('en-US')} Cards) via ${channel} (${cleanAcc}); bal left=${nextBalance}`
  ).catch(() => undefined);

  return nextBalance;
}

export async function approvePlayerDepositRequest(
  actor: UserProfile,
  ticket: SupportTicket,
  expectedCards?: number
): Promise<number> {
  if (actor.role !== 'owner' && actor.role !== 'admin') {
    throw new Error('Only Store Admin or System Owner can approve deposits.');
  }
  if (actor.role === 'admin' && actor.clientId && actor.clientId !== ticket.clientId) {
    throw new Error('Store Admin can only approve deposits for their assigned branch.');
  }

  const supRef = doc(db, 'supportTickets', ticket.id);
  const userRef = doc(db, 'users', ticket.submittedByUid);
  const clientRef = doc(db, 'clients', ticket.clientId);

  let result: { nextBal: number; creditCards: number; displayName: string };
  try {
    result = await runTransaction(db, async (tx) => {
      const supSnap = await tx.get(supRef);
      const userSnap = await tx.get(userRef);
      const clientSnap = await tx.get(clientRef);

      if (!supSnap.exists()) throw new Error('Deposit request record not found.');
      const freshSup = supSnap.data() as SupportTicket;
      if (!freshSup.subject.startsWith('Player Deposit')) {
        throw new Error('Ticket is not a player deposit request.');
      }
      if (freshSup.message.includes('Credited')) {
        throw new Error('This deposit request was already approved and credited.');
      }
      if (freshSup.message.includes('Rejected')) {
        throw new Error('This deposit request was already rejected.');
      }

      const clientData = clientSnap.exists() ? (clientSnap.data() as ClientPlatform) : null;
      const branchRate =
        clientData?.cardRatePerEtb && clientData.cardRatePerEtb > 0
          ? clientData.cardRatePerEtb
          : 10;
      const parsedCards = parseCardsFromSupportTicket(freshSup, branchRate);
      const creditCards = Math.round(expectedCards && expectedCards > 0 ? expectedCards : parsedCards);
      if (!Number.isFinite(creditCards) || creditCards <= 0) {
        throw new Error('Invalid deposit Card amount.');
      }

      if (!userSnap.exists()) throw new Error('Player account not found.');
      const target = userSnap.data() as UserProfile;
      if (target.role === 'owner' && actor.role !== 'owner') {
        throw new Error('Store Admin cannot adjust System Owner balances.');
      }

      const prevBal =
        typeof target.rewardBalance === 'number' && Number.isFinite(target.rewardBalance)
          ? Math.max(0, Math.round(target.rewardBalance))
          : 0;
      const nextBal = Math.min(1_000_000_000, prevBal + creditCards);
      const creditSuffix = ` · Credited +${creditCards.toLocaleString('en-US')} Cards`;
      const nextMessage = `${freshSup.message.slice(0, Math.max(0, 800 - creditSuffix.length))}${creditSuffix}`;

      const userUpdates: Record<string, unknown> = {
        rewardBalance: nextBal,
        lastActiveAt: serverTimestamp(),
      };
      if ((!target.displayName || target.displayName.length < 2) && (actor.role === 'owner' || target.role !== 'owner')) {
        userUpdates.displayName = ((target.displayName || 'Member') + '__').slice(0, 80);
      }
      if ((!target.username || target.username.length < 2) && (actor.role === 'owner' || target.role !== 'owner')) {
        userUpdates.username = `user_${target.uid.slice(0, 6)}`;
      }

      tx.update(userRef, userUpdates);
      tx.update(supRef, {
        status: 'resolved',
        message: nextMessage,
        updatedAt: serverTimestamp(),
      });

      return { nextBal, creditCards, displayName: target.displayName };
    });
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error) {
      handleFirestoreError(error, OperationType.WRITE, `users/${ticket.submittedByUid}`);
    }
    throw error;
  }

  void createNotification(
    ticket.submittedByUid,
    'user',
    'system',
    'Deposit Approved',
    `+${result.creditCards.toLocaleString('en-US')} Cards credited to your wallet (Balance: ${result.nextBal.toLocaleString('en-US')} Cards).`
  ).catch(() => undefined);

  void logActivity(
    actor.uid,
    actor.displayName,
    actor.role,
    'APPROVE_PLAYER_DEPOSIT',
    'wallet',
    ticket.id,
    `Approved +${result.creditCards.toLocaleString('en-US')} Cards deposit for ${result.displayName} (new bal: ${result.nextBal.toLocaleString('en-US')})`
  ).catch(() => undefined);

  return result.nextBal;
}

export async function rejectPlayerDepositRequest(
  actor: UserProfile,
  ticket: SupportTicket,
  reason = 'Payment not verified'
): Promise<void> {
  if (actor.role !== 'owner' && actor.role !== 'admin') {
    throw new Error('Only Store Admin or System Owner can reject deposits.');
  }
  if (actor.role === 'admin' && actor.clientId && actor.clientId !== ticket.clientId) {
    throw new Error('Store Admin can only reject deposits for their assigned branch.');
  }

  const supRef = doc(db, 'supportTickets', ticket.id);
  const cleanReason = reason.trim().slice(0, 120) || 'Rejected';

  try {
    await runTransaction(db, async (tx) => {
      const supSnap = await tx.get(supRef);
      if (!supSnap.exists()) throw new Error('Deposit request record not found.');
      const freshSup = supSnap.data() as SupportTicket;
      if (!freshSup.subject.startsWith('Player Deposit')) {
        throw new Error('Ticket is not a player deposit request.');
      }
      if (freshSup.message.includes('Credited')) {
        throw new Error('This deposit request was already approved and credited.');
      }
      if (freshSup.message.includes('Rejected')) {
        throw new Error('This deposit request was already rejected.');
      }

      const rejectSuffix = ` · Rejected (${cleanReason})`;
      const nextMessage = `${freshSup.message.slice(0, Math.max(0, 800 - rejectSuffix.length))}${rejectSuffix}`;

      tx.update(supRef, {
        status: 'resolved',
        message: nextMessage,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error) {
      handleFirestoreError(error, OperationType.WRITE, `supportTickets/${ticket.id}`);
    }
    throw error;
  }

  void createNotification(
    ticket.submittedByUid,
    'user',
    'system',
    'Deposit Rejected',
    `${ticket.subject} was rejected (${cleanReason}).`
  ).catch(() => undefined);

  void logActivity(
    actor.uid,
    actor.displayName,
    actor.role,
    'REJECT_PLAYER_DEPOSIT',
    'wallet',
    ticket.id,
    `Rejected deposit request ${ticket.id} from ${ticket.submittedByName}: ${cleanReason}`
  ).catch(() => undefined);
}

export async function sendAdminPaymentReply(
  actor: UserProfile,
  ticket: SupportTicket,
  replyText: string
): Promise<void> {
  if (actor.role !== 'owner' && actor.role !== 'admin') {
    throw new Error('Only Store Admin or System Owner can send payment replies.');
  }
  const cleanReply = replyText.trim().slice(0, 260);
  if (cleanReply.length < 2) {
    throw new Error('Enter a reply message first.');
  }

  await createNotification(
    ticket.submittedByUid,
    'user',
    'system',
    `Admin Reply · ${ticket.subject.slice(0, 60)}`,
    cleanReply
  );

  void logActivity(
    actor.uid,
    actor.displayName,
    actor.role,
    'ADMIN_PAYMENT_REPLY',
    'wallet',
    ticket.id,
    `Sent payment reply to ${ticket.submittedByName}: ${cleanReply}`
  ).catch(() => undefined);
}

export async function resolveWithdrawRequest(
  actor: UserProfile,
  ticket: SupportTicket,
  decision: 'approve' | 'reject',
  reason = ''
): Promise<void> {
  if (actor.role !== 'owner' && actor.role !== 'admin') {
    throw new Error('Only Store Admin or System Owner can process withdraw requests.');
  }
  if (actor.role === 'admin' && actor.clientId && actor.clientId !== ticket.clientId) {
    throw new Error('Store Admin can only process withdraw requests for their assigned branch.');
  }

  const supRef = doc(db, 'supportTickets', ticket.id);
  const userRef = doc(db, 'users', ticket.submittedByUid);
  const clientRef = doc(db, 'clients', ticket.clientId);
  const cleanReason = reason.trim().slice(0, 120);

  let resolvedCards = 0;
  try {
    resolvedCards = await runTransaction(db, async (tx) => {
      const supSnap = await tx.get(supRef);
      const clientSnap = await tx.get(clientRef);
      const userSnap = decision === 'reject' ? await tx.get(userRef) : null;

      if (!supSnap.exists()) throw new Error('Withdraw request not found.');
      const freshSup = supSnap.data() as SupportTicket;
      if (freshSup.message.includes('Paid') || freshSup.message.includes('Refunded')) {
        throw new Error('This withdraw request was already resolved.');
      }
      if (freshSup.status === 'resolved' && decision === 'reject') {
        throw new Error('This withdraw request was already resolved.');
      }

      const clientData = clientSnap.exists() ? (clientSnap.data() as ClientPlatform) : null;
      const branchRate =
        clientData?.cardRatePerEtb && clientData.cardRatePerEtb > 0
          ? clientData.cardRatePerEtb
          : 10;
      const heldCards = parseCardsFromSupportTicket(freshSup, branchRate);

      if (decision === 'reject' && Number.isFinite(heldCards) && heldCards > 0) {
        if (!userSnap || !userSnap.exists()) {
          throw new Error('Player account not found for withdraw refund.');
        }
        const target = userSnap.data() as UserProfile;
        if (target.role === 'owner' && actor.role !== 'owner') {
          throw new Error('Store Admin cannot refund System Owner balances.');
        }
        const prevBal =
          typeof target.rewardBalance === 'number' && Number.isFinite(target.rewardBalance)
            ? Math.max(0, Math.round(target.rewardBalance))
            : 0;
        tx.update(userRef, {
          rewardBalance: Math.min(1_000_000_000, prevBal + heldCards),
          lastActiveAt: serverTimestamp(),
        });
      }

      const noteSuffix =
        decision === 'approve'
          ? ' · Paid'
          : cleanReason
            ? ` · Rejected & Refunded (${cleanReason})`
            : ' · Rejected & Refunded';
      const nextMessage = `${freshSup.message.slice(0, Math.max(0, 800 - noteSuffix.length))}${noteSuffix}`;

      tx.update(supRef, {
        status: 'resolved',
        message: nextMessage,
        updatedAt: serverTimestamp(),
      });

      return heldCards;
    });
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error) {
      handleFirestoreError(error, OperationType.WRITE, `supportTickets/${ticket.id}`);
    }
    throw error;
  }

  void createNotification(
    ticket.submittedByUid,
    'user',
    'system',
    decision === 'approve' ? 'Withdraw Paid' : 'Withdraw Rejected & Refunded',
    decision === 'approve'
      ? `${ticket.subject} payout completed.`
      : `${ticket.subject} rejected${cleanReason ? ` (${cleanReason})` : ''} and ${resolvedCards.toLocaleString('en-US')} Cards refunded to your wallet.`
  ).catch(() => undefined);

  void logActivity(
    actor.uid,
    actor.displayName,
    actor.role,
    decision === 'approve' ? 'APPROVE_WITHDRAW' : 'REFUND_WITHDRAW',
    'wallet',
    ticket.id,
    `${decision === 'approve' ? 'Paid' : 'Refunded'} withdraw request ${ticket.id} (${resolvedCards} Cards)${cleanReason ? `: ${cleanReason}` : ''}`
  ).catch(() => undefined);
}

export async function approveBranchRefillRequest(
  actor: UserProfile,
  ticket: SupportTicket
): Promise<{ cardsAdded: number; newBalance: number; clientName: string }> {
  if (actor.role !== 'owner') {
    throw new Error('Only System Owner can approve branch Card wallet refills.');
  }

  const supRef = doc(db, 'supportTickets', ticket.id);
  const clientRef = doc(db, 'clients', ticket.clientId);
  const topupId = generateUniqueId('TOP');
  const topupRef = doc(db, 'walletTopups', topupId);

  const result = await runTransaction(db, async (tx) => {
    const supSnap = await tx.get(supRef);
    const clientSnap = await tx.get(clientRef);

    if (!supSnap.exists()) throw new Error('Branch refill request not found.');
    const freshSup = supSnap.data() as SupportTicket;
    if (!freshSup.subject.startsWith('Card Wallet Refill')) {
      throw new Error('Ticket is not a branch Card Wallet Refill request.');
    }
    if (freshSup.message.includes('Credited')) {
      throw new Error('This branch refill request was already approved and credited.');
    }
    if (freshSup.message.includes('Rejected')) {
      throw new Error('This branch refill request was already rejected.');
    }
    if (!clientSnap.exists()) {
      throw new Error('Target branch platform record not found.');
    }

    const clientData = clientSnap.data() as ClientPlatform;
    const ratePerEtb = clientData.cardRatePerEtb && clientData.cardRatePerEtb > 0 ? clientData.cardRatePerEtb : 10;
    const parsedCards = parseCardsFromSupportTicket(freshSup, ratePerEtb);
    const parsedCash = parseEtbFromSupportTicket(freshSup, ratePerEtb);

    if (!Number.isFinite(parsedCards) || parsedCards <= 0) {
      throw new Error('Invalid branch refill Card amount.');
    }

    const cleanCards = Math.round(parsedCards);
    const cleanCash = Math.max(0, Math.round(parsedCash || cleanCards / ratePerEtb));

    const prevBalance = typeof clientData.cardBalance === 'number' ? clientData.cardBalance : 0;
    const prevLoaded = typeof clientData.totalCardsLoaded === 'number' ? clientData.totalCardsLoaded : prevBalance;
    const prevUsed = typeof clientData.totalCardsUsed === 'number' ? clientData.totalCardsUsed : 0;
    const prevCash = typeof clientData.totalCashPaid === 'number' ? clientData.totalCashPaid : 0;
    const newBalance = Math.min(1_000_000_000, prevBalance + cleanCards);

    tx.update(clientRef, {
      cardBalance: newBalance,
      totalCardsLoaded: Math.min(1_000_000_000, prevLoaded + cleanCards),
      totalCardsUsed: prevUsed,
      totalCashPaid: Math.min(1_000_000_000, prevCash + cleanCash),
      cardRatePerEtb: ratePerEtb,
      commissionRatePercent: typeof clientData.commissionRatePercent === 'number' ? clientData.commissionRatePercent : 15,
      updatedAt: serverTimestamp(),
    });

    tx.set(topupRef, {
      id: topupId,
      clientId: clientData.id,
      clientName: (clientData.name || freshSup.clientName || 'Branch').slice(0, 100),
      cashPaidEtb: cleanCash,
      cardsAdded: cleanCards,
      ratePerEtb,
      previousBalance: prevBalance,
      newBalance,
      note: `Branch refill approved (${freshSup.id})`.slice(0, 200),
      loadedByUid: actor.uid,
      loadedByName: (actor.displayName || 'System Owner').slice(0, 80),
      createdAt: serverTimestamp(),
    });

    const nextMessage = `${freshSup.message} · Credited +${cleanCards.toLocaleString('en-US')} Cards`.slice(0, 800);

    tx.update(supRef, {
      status: 'resolved',
      message: nextMessage,
      updatedAt: serverTimestamp(),
    });

    return {
      cardsAdded: cleanCards,
      newBalance,
      clientName: clientData.name || freshSup.clientName,
    };
  });

  void createNotification(
    ticket.submittedByUid,
    'user',
    'system',
    'Branch Wallet Refilled',
    `+${result.cardsAdded.toLocaleString('en-US')} Cards credited to ${result.clientName} (New Balance: ${result.newBalance.toLocaleString('en-US')} Cards).`
  ).catch(() => undefined);

  void logActivity(
    actor.uid,
    actor.displayName,
    actor.role,
    'APPROVE_BRANCH_REFILL',
    'wallet',
    ticket.clientId,
    `Approved +${result.cardsAdded.toLocaleString()} Cards branch refill for ${result.clientName} (new bal: ${result.newBalance.toLocaleString()})`
  ).catch(() => undefined);

  return result;
}

export async function createSystemBackupRecord(
  actor: UserProfile,
  summary: string,
  snapshotData: Record<string, unknown>
): Promise<SystemBackup> {
  const id = generateUniqueId('BKP');
  const path = `systemBackups/${id}`;
  try {
    const serialized = JSON.stringify(snapshotData);
    let hash = 0;
    for (let i = 0; i < serialized.length; i++) {
      hash = (hash * 31 + serialized.charCodeAt(i)) >>> 0;
    }
    const checksum = `NXP-${hash.toString(16).toUpperCase().padStart(8, '0')}`;
    const recordCount = Object.values(snapshotData).reduce<number>(
      (acc, val) => acc + (Array.isArray(val) ? val.length : 0),
      0
    );

    const payload = {
      id,
      createdByUid: actor.uid,
      createdByName: actor.displayName.slice(0, 80),
      summary: summary.slice(0, 200),
      recordCount,
      checksum,
      createdAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'systemBackups', id), payload);
    await logActivity(
      actor.uid,
      actor.displayName,
      actor.role,
      'CREATE_BACKUP_SNAPSHOT',
      'backup',
      id,
      `Verified backup snapshot ${checksum} (${recordCount} records)`
    );
    const snap = await getDoc(doc(db, 'systemBackups', id));
    return snap.data() as SystemBackup;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

const LEGACY_SAMPLE_DOC_PATHS: { col: string; id: string }[] = [
  { col: 'clients', id: 'client-emerald-lounge' },
  { col: 'licenses', id: 'lic-hq-2026' },
  { col: 'licenses', id: 'lic-emr-2026' },
  { col: 'draws', id: 'DRW-20261128-001' },
  { col: 'draws', id: 'DRW-20261128-002' },
  { col: 'draws', id: 'DRW-20261128-003' },
  { col: 'results', id: 'RES-20261128-001' },
  { col: 'notifications', id: 'NTF-WELCOME-001' },
];

// --- Purge Legacy Sample Documents & Empty Zero-Ticket Rounds (System Owner Only) ---
export async function purgeLegacySampleRecords(
  actor: UserProfile
): Promise<{ removedCount: number; resetHqWallet: boolean }> {
  if (actor.role !== 'owner' || !auth.currentUser) {
    throw new Error('Only System Owner can purge sample records.');
  }

  let removedCount = 0;
  let resetHqWallet = false;
  const refsToDelete: ReturnType<typeof doc>[] = [];
  const deletedPathKeys = new Set<string>();
  const emptyDrawIds = new Set<string>();

  for (const target of LEGACY_SAMPLE_DOC_PATHS) {
    const ref = doc(db, target.col, target.id);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      refsToDelete.push(ref);
      deletedPathKeys.add(`${target.col}/${target.id}`);
      if (target.col === 'draws') emptyDrawIds.add(target.id);
    }
  }

  // Also clear any auto-created empty draws that had 0 real tickets so the board starts completely clean
  const drawsSnap = await getDocs(
    query(collection(db, 'draws'), where('visibility', '==', 'public'), limit(250))
  ).catch(() => null);
  drawsSnap?.docs.forEach((d) => {
    const data = d.data() as DrawRecord;
    if ((data.totalTickets ?? 0) === 0) {
      emptyDrawIds.add(d.id);
      const key = `draws/${d.id}`;
      if (!deletedPathKeys.has(key)) {
        deletedPathKeys.add(key);
        refsToDelete.push(d.ref);
      }
    }
  });

  if (emptyDrawIds.size > 0) {
    const resultsSnap = await getDocs(
      query(collection(db, 'results'), where('visibility', '==', 'public'), limit(250))
    ).catch(() => null);
    resultsSnap?.docs.forEach((r) => {
      const rData = r.data() as DrawResult;
      if (emptyDrawIds.has(rData.drawId)) {
        const key = `results/${r.id}`;
        if (!deletedPathKeys.has(key)) {
          deletedPathKeys.add(key);
          refsToDelete.push(r.ref);
        }
      }
    });
  }

  // Delete in batches of up to 400 documents
  for (let i = 0; i < refsToDelete.length; i += 400) {
    const chunk = refsToDelete.slice(i, i + 400);
    const delBatch = writeBatch(db);
    chunk.forEach((r) => delBatch.delete(r));
    await delBatch.commit();
    removedCount += chunk.length;
  }

  // If flagship HQ client still holds untouched fake seed balance with zero real topups, reset to 0
  const hqRef = doc(db, 'clients', 'client-nexaplay-hq');
  const hqSnap = await getDoc(hqRef);
  if (hqSnap.exists()) {
    const hq = hqSnap.data() as ClientPlatform;
    if (
      hq.cardBalance === 100000 &&
      hq.totalCardsLoaded === 100000 &&
      hq.totalCashPaid === 10000 &&
      (hq.totalCardsUsed ?? 0) === 0
    ) {
      const realTopupsSnap = await getDocs(
        query(collection(db, 'walletTopups'), where('clientId', '==', 'client-nexaplay-hq'), limit(1))
      );
      if (realTopupsSnap.empty) {
        const hqBatch = writeBatch(db);
        hqBatch.update(hqRef, {
          cardBalance: 0,
          totalCardsLoaded: 0,
          totalCardsUsed: 0,
          totalCashPaid: 0,
          updatedAt: serverTimestamp(),
        });
        await hqBatch.commit();
        resetHqWallet = true;
      }
    }
  }

  if (removedCount > 0 || resetHqWallet) {
    await logActivity(
      actor.uid,
      actor.displayName,
      actor.role,
      'PURGE_LEGACY_SAMPLES',
      'owner',
      'platform',
      `Removed ${removedCount} empty/sample record(s)${resetHqWallet ? ' and reset un-topped-up HQ wallet to 0 Cards' : ''}.`
    ).catch(() => undefined);
  }

  return { removedCount, resetHqWallet };
}

// --- Clean Production Initialization (Zero Fake Draws, Balances, or Sample Tenants) ---
let platformInitPromise: Promise<boolean> | null = null;
const LEGACY_PURGE_SESSION_KEY = 'nxp_legacy_purged_v1';

export async function ensurePlatformInitialized(actor: UserProfile, allowRetry = true): Promise<boolean> {
  if (actor.role !== 'owner' && actor.role !== 'admin') return false;
  if (!auth.currentUser) return false;
  if (allowRetry && platformInitPromise) return platformInitPromise;

  const runInit = async (): Promise<boolean> => {
    try {
      const [settingsSnap, existingClientsSnap] = await Promise.all([
        getDoc(doc(db, 'settings', 'platform')),
        actor.role === 'owner'
          ? getDocs(
              query(
                collection(db, 'clients'),
                where('status', 'in', ['active', 'maintenance', 'suspended']),
                limit(1)
              )
            )
          : Promise.resolve(null),
      ]);

      const batch = writeBatch(db);
      let hasWrites = false;

      if (!settingsSnap.exists()) {
        batch.set(doc(db, 'settings', 'platform'), {
          id: 'platform',
          scope: 'public',
          brandName: 'NexaPlayKeno',
          tagline: 'Digital Draw Entertainment Platform',
          logoVariant: 'hexagon',
          accentColor: '#10B981',
          goldColor: '#D4AF37',
          cardThemeId: 'emerald',
          requireLinkApproval: false,
          soundEnabled: true,
          chimeVolume: 65,
          tvGridSize: 80,
          autoAdvanceSeconds: 60,
          showTicker: true,
          autoPrintTicket: false,
          adminPinHash: DEFAULT_ADMIN_PIN_HASH,
          paymentAccountName: OWNER_PAYMENT_ACCOUNTS.paymentAccountName,
          paymentAccountNumber: OWNER_PAYMENT_ACCOUNTS.paymentAccountNumber,
          paymentAwashName: OWNER_PAYMENT_ACCOUNTS.paymentAwashName,
          paymentAwashNumber: OWNER_PAYMENT_ACCOUNTS.paymentAwashNumber,
          paymentTelebirrName: OWNER_PAYMENT_ACCOUNTS.paymentTelebirrName,
          paymentTelebirrNumber: OWNER_PAYMENT_ACCOUNTS.paymentTelebirrNumber,
          softwareVersion: '2.4.0',
          releaseChannel: 'Stable Production',
          maintenanceMode: false,
          updatedBy: actor.uid,
          updatedAt: serverTimestamp(),
        });
        hasWrites = true;
      } else if (actor.role === 'owner') {
        const existingSettings = settingsSnap.data() as Partial<PlatformSetting>;
        const patch: Record<string, unknown> = {};
        if (!existingSettings.adminPinHash || existingSettings.adminPinHash.length < 64) {
          patch.adminPinHash = DEFAULT_ADMIN_PIN_HASH;
        }
        if (!existingSettings.paymentAccountNumber?.trim()) {
          patch.paymentAccountName = OWNER_PAYMENT_ACCOUNTS.paymentAccountName;
          patch.paymentAccountNumber = OWNER_PAYMENT_ACCOUNTS.paymentAccountNumber;
        }
        if (!existingSettings.paymentAwashNumber?.trim()) {
          patch.paymentAwashName = OWNER_PAYMENT_ACCOUNTS.paymentAwashName;
          patch.paymentAwashNumber = OWNER_PAYMENT_ACCOUNTS.paymentAwashNumber;
        }
        if (!existingSettings.paymentTelebirrNumber?.trim()) {
          patch.paymentTelebirrName = OWNER_PAYMENT_ACCOUNTS.paymentTelebirrName;
          patch.paymentTelebirrNumber = OWNER_PAYMENT_ACCOUNTS.paymentTelebirrNumber;
        }
        if (
          !existingSettings.brandName?.trim() ||
          (existingSettings.brandName.toLowerCase().includes('nexaplay') &&
            !existingSettings.brandName.toLowerCase().includes('keno'))
        ) {
          patch.brandName = 'NexaPlayKeno';
        }
        if (Object.keys(patch).length > 0) {
          patch.updatedBy = actor.uid;
          patch.updatedAt = serverTimestamp();
          batch.update(doc(db, 'settings', 'platform'), patch);
          hasWrites = true;
        }
      }

      if (actor.role === 'owner' && existingClientsSnap && existingClientsSnap.empty) {
        batch.set(doc(db, 'clients', 'client-nexaplay-hq'), {
          id: 'client-nexaplay-hq',
          name: 'NexaPlayKeno Main Studio',
          region: 'Primary Hub',
          brandName: 'NexaPlayKeno',
          accentHex: '#10B981',
          status: 'active',
          adminEmail: BOOTSTRAPPED_OWNER_EMAIL,
          adminUid: actor.uid,
          softwareVersion: '2.4.0',
          cardBalance: 0,
          totalCardsLoaded: 0,
          totalCardsUsed: 0,
          totalCashPaid: 0,
          cardRatePerEtb: 10,
          commissionRatePercent: 15,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        hasWrites = true;
      }

      if (hasWrites) {
        await batch.commit();
        void logActivity(
          actor.uid,
          actor.displayName,
          actor.role,
          'INITIALIZE_PLATFORM',
          'settings',
          'platform',
          'Initialized clean production NEXAPLAY environment (0 fake balances/draws).'
        ).catch(() => undefined);
      }

      if (actor.role === 'owner') {
        let alreadyPurged = false;
        try {
          alreadyPurged = window.sessionStorage.getItem(LEGACY_PURGE_SESSION_KEY) === '1';
        } catch {
          alreadyPurged = false;
        }
        if (!alreadyPurged) {
          window.setTimeout(() => {
            void purgeLegacySampleRecords(actor)
              .then(() => {
                try {
                  window.sessionStorage.setItem(LEGACY_PURGE_SESSION_KEY, '1');
                } catch {
                  // Ignore storage restriction
                }
              })
              .catch(() => undefined);
          }, 2500);
        }
      }

      return hasWrites;
    } catch (error) {
      if (isFirestoreOfflineError(error)) {
        if (allowRetry) {
          await ensureFirestoreOnline();
          await new Promise((resolve) => window.setTimeout(resolve, 900));
          return ensurePlatformInitialized(actor, false);
        }
        return false;
      }
      console.warn('Platform initialization check deferred:', error);
      return false;
    }
  };

  if (allowRetry) {
    platformInitPromise = runInit().finally(() => {
      platformInitPromise = null;
    });
    return platformInitPromise;
  }
  return runInit();
}

export async function fetchAllActivityLogs(maxItems = 100): Promise<ActivityLog[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'activityLogs'), orderBy('createdAt', 'desc'), limit(maxItems))
    );
    return snap.docs.map((d) => d.data() as ActivityLog);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'activityLogs');
  }
}
