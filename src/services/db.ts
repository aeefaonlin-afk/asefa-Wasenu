import { getApp, getApps, initializeApp } from 'firebase/app';
import { browserLocalPersistence, getAuth, GoogleAuthProvider, setPersistence } from 'firebase/auth';
import {
  Firestore,
  collection,
  deleteDoc,
  doc,
  enableNetwork,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  initializeFirestore,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { DigitalTicket, DrawRecord, DrawSchedule, UserProfile } from '../types/nexaplay';

export const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

function createFirestoreClient(): Firestore {
  try {
    return initializeFirestore(
      app,
      {
        experimentalAutoDetectLongPolling: true,
        ignoreUndefinedProperties: true,
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}

export const db = createFirestoreClient();
export const auth = getAuth(app);
export const authPersistenceReady: Promise<void> = setPersistence(
  auth,
  browserLocalPersistence
).catch(() => undefined);
export const googleAuthProvider = new GoogleAuthProvider();
googleAuthProvider.setCustomParameters({ prompt: 'select_account' });

export const BOOTSTRAPPED_OWNER_EMAIL = 'aeefaonlin@gmail.com';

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

function timestampToMs(val: unknown): number {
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

export function isFirestoreOfflineError(error: unknown): boolean {
  if (!error) return false;
  const code = typeof error === 'object' && 'code' in error ? String((error as { code?: unknown }).code) : '';
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  return (
    code === 'unavailable' ||
    msg.includes('client is offline') ||
    msg.includes('could not reach cloud firestore backend') ||
    msg.includes("backend didn't respond") ||
    msg.includes('failed to get document because the client is offline')
  );
}

export function isFirestoreTargetIdExistsError(error: unknown): boolean {
  if (!error) return false;
  const code = typeof error === 'object' && 'code' in error ? String((error as { code?: unknown }).code).toLowerCase() : '';
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  return (
    msg.includes('target id already exists') ||
    (code === 'already-exists' && msg.includes('target id'))
  );
}

export function isFirestoreTransientError(error: unknown): boolean {
  if (isFirestoreOfflineError(error) || isFirestoreTargetIdExistsError(error)) return true;
  if (!error) return false;
  const code = typeof error === 'object' && 'code' in error ? String((error as { code?: unknown }).code) : '';
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  return (
    code === 'deadline-exceeded' ||
    code === 'aborted' ||
    msg.includes('exceeded the deadline') ||
    msg.includes('deadline-exceeded') ||
    msg.includes('deadline exceeded')
  );
}

let lastNetworkEnableAt = 0;
let networkEnablePromise: Promise<void> | null = null;

export async function ensureFirestoreOnline(): Promise<void> {
  const now = Date.now();
  if (networkEnablePromise) return networkEnablePromise;
  if (now - lastNetworkEnableAt < 15_000) return;
  lastNetworkEnableAt = now;
  networkEnablePromise = enableNetwork(db)
    .catch(() => undefined)
    .finally(() => {
      networkEnablePromise = null;
    });
  return networkEnablePromise;
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

let connectionTestedOnce = false;

export async function testConnection(): Promise<boolean> {
  if (connectionTestedOnce) return true;
  connectionTestedOnce = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (isFirestoreOfflineError(error)) {
      try {
        await ensureFirestoreOnline();
        await new Promise((resolve) => setTimeout(resolve, 900));
        await getDocFromServer(doc(db, 'test', 'connection'));
        return true;
      } catch (retryError) {
        if (isFirestoreOfflineError(retryError)) {
          connectionTestedOnce = false;
          console.warn(
            'Firestore backend temporarily unreachable. Check internet connection or VPN/firewall and retry.'
          );
          return false;
        }
        return true;
      }
    }
    return true;
  }
}

// ============================================================================
// Typed CRUD Operations: 'users' collection
// ============================================================================

export async function getUserById(uid: string): Promise<UserProfile | null> {
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    return snap.exists() ? (snap.data() as UserProfile) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function listUsers(maxCount = 100): Promise<UserProfile[]> {
  const path = 'users';
  try {
    const snap = await getDocs(
      query(collection(db, 'users'), orderBy('registeredAt', 'desc'), limit(maxCount))
    );
    return snap.docs.map((d) => d.data() as UserProfile);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createUserProfile(
  input: Omit<UserProfile, 'registeredAt' | 'lastActiveAt'>
): Promise<UserProfile> {
  const path = `users/${input.uid}`;
  try {
    const payload = {
      ...input,
      displayName: input.displayName.trim().slice(0, 80),
      username: input.username.trim().slice(0, 60),
      registeredAt: serverTimestamp(),
      lastActiveAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'users', input.uid), payload);
    const created = await getDoc(doc(db, 'users', input.uid));
    return created.data() as UserProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateUserProfile(
  uid: string,
  updates: Partial<Pick<UserProfile, 'displayName' | 'username' | 'status' | 'role' | 'clientId' | 'ticketsCount'>>
): Promise<void> {
  const path = `users/${uid}`;
  try {
    const cleanUpdates: Record<string, unknown> = {
      lastActiveAt: serverTimestamp(),
    };
    if (updates.displayName !== undefined) {
      cleanUpdates.displayName = updates.displayName.trim().slice(0, 80);
    }
    if (updates.username !== undefined) {
      cleanUpdates.username = updates.username.trim().slice(0, 60);
    }
    if (updates.status !== undefined) cleanUpdates.status = updates.status;
    if (updates.role !== undefined) cleanUpdates.role = updates.role;
    if (updates.clientId !== undefined) cleanUpdates.clientId = updates.clientId.slice(0, 64);
    if (updates.ticketsCount !== undefined) cleanUpdates.ticketsCount = updates.ticketsCount;

    await updateDoc(doc(db, 'users', uid), cleanUpdates);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteUserProfile(uid: string): Promise<void> {
  const path = `users/${uid}`;
  try {
    await deleteDoc(doc(db, 'users', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ============================================================================
// Typed CRUD Operations: 'draws' collection
// ============================================================================

export async function getDrawById(drawId: string): Promise<DrawRecord | null> {
  const path = `draws/${drawId}`;
  try {
    const snap = await getDoc(doc(db, 'draws', drawId));
    return snap.exists() ? (snap.data() as DrawRecord) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function listDraws(maxCount = 50): Promise<DrawRecord[]> {
  const path = 'draws';
  try {
    const snap = await getDocs(
      query(
        collection(db, 'draws'),
        where('visibility', '==', 'public'),
        orderBy('createdAt', 'desc'),
        limit(maxCount)
      )
    );
    return snap.docs.map((d) => d.data() as DrawRecord);
  } catch (error) {
    if (isMissingIndexError(error)) {
      try {
        const fallbackSnap = await getDocs(
          query(collection(db, 'draws'), where('visibility', '==', 'public'), limit(Math.max(maxCount, 60)))
        );
        return fallbackSnap.docs
          .map((d) => d.data() as DrawRecord)
          .sort((a, b) => timestampToMs(b.createdAt) - timestampToMs(a.createdAt))
          .slice(0, maxCount);
      } catch (fallbackErr) {
        handleFirestoreError(fallbackErr, OperationType.LIST, path);
      }
    }
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createDraw(
  input: Omit<DrawRecord, 'createdAt' | 'updatedAt'>
): Promise<DrawRecord> {
  const path = `draws/${input.id}`;
  try {
    const cleanNumbers = Array.from(
      new Set(input.drawnNumbers.filter((n) => Number.isInteger(n) && n >= 1 && n <= 80))
    ).slice(0, 20);
    await setDoc(doc(db, 'draws', input.id), {
      ...input,
      drawCode: input.drawCode.trim().slice(0, 40),
      title: input.title.trim().slice(0, 100),
      visibility: 'public',
      drawnNumbers: cleanNumbers,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const created = await getDoc(doc(db, 'draws', input.id));
    return created.data() as DrawRecord;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateDraw(
  drawId: string,
  updates: Partial<Omit<DrawRecord, 'id' | 'createdBy' | 'createdAt'>>
): Promise<void> {
  const path = `draws/${drawId}`;
  try {
    const payload: Record<string, unknown> = {
      ...updates,
      updatedAt: serverTimestamp(),
    };
    if (updates.drawnNumbers) {
      payload.drawnNumbers = Array.from(
        new Set(updates.drawnNumbers.filter((n) => Number.isInteger(n) && n >= 1 && n <= 80))
      ).slice(0, 20);
    }
    if (updates.title !== undefined) {
      payload.title = updates.title.trim().slice(0, 100);
    }
    await updateDoc(doc(db, 'draws', drawId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteDraw(drawId: string): Promise<void> {
  const path = `draws/${drawId}`;
  try {
    await deleteDoc(doc(db, 'draws', drawId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ============================================================================
// Typed CRUD Operations: 'tickets' collection
// ============================================================================

export async function getTicketById(ticketId: string): Promise<DigitalTicket | null> {
  const path = `tickets/${ticketId}`;
  try {
    const snap = await getDoc(doc(db, 'tickets', ticketId));
    return snap.exists() ? (snap.data() as DigitalTicket) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function listTicketsByUser(userId: string, maxCount = 60): Promise<DigitalTicket[]> {
  const path = 'tickets';
  try {
    const snap = await getDocs(
      query(
        collection(db, 'tickets'),
        where('userId', '==', userId),
        orderBy('createdAt', 'desc'),
        limit(maxCount)
      )
    );
    return snap.docs.map((d) => d.data() as DigitalTicket);
  } catch (error) {
    if (isMissingIndexError(error)) {
      try {
        const fallbackSnap = await getDocs(
          query(collection(db, 'tickets'), where('userId', '==', userId), limit(Math.max(maxCount, 80)))
        );
        return fallbackSnap.docs
          .map((d) => d.data() as DigitalTicket)
          .sort((a, b) => timestampToMs(b.createdAt) - timestampToMs(a.createdAt))
          .slice(0, maxCount);
      } catch (fallbackErr) {
        handleFirestoreError(fallbackErr, OperationType.LIST, path);
      }
    }
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listTicketsByDraw(drawId: string, maxCount = 100): Promise<DigitalTicket[]> {
  const path = 'tickets';
  try {
    const snap = await getDocs(
      query(
        collection(db, 'tickets'),
        where('drawId', '==', drawId),
        limit(maxCount)
      )
    );
    return snap.docs.map((d) => d.data() as DigitalTicket);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createTicket(
  input: Omit<DigitalTicket, 'createdAt' | 'updatedAt'>
): Promise<DigitalTicket> {
  const path = `tickets/${input.id}`;
  try {
    const cleanSelected = Array.from(
      new Set(input.selectedNumbers.filter((n) => Number.isInteger(n) && n >= 1 && n <= 80))
    )
      .slice(0, 10)
      .sort((a, b) => a - b);

    await setDoc(doc(db, 'tickets', input.id), {
      ...input,
      selectedNumbers: cleanSelected,
      spotCount: cleanSelected.length,
      qrPayload: input.qrPayload.slice(0, 256),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const created = await getDoc(doc(db, 'tickets', input.id));
    return created.data() as DigitalTicket;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateTicket(
  ticketId: string,
  updates: Partial<Pick<DigitalTicket, 'status' | 'matchedNumbers' | 'matchCount' | 'outcomeLabel'>>
): Promise<void> {
  const path = `tickets/${ticketId}`;
  try {
    await updateDoc(doc(db, 'tickets', ticketId), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteTicket(ticketId: string): Promise<void> {
  const path = `tickets/${ticketId}`;
  try {
    await deleteDoc(doc(db, 'tickets', ticketId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ============================================================================
// Typed CRUD Operations: 'drawSchedules' collection
// ============================================================================

function sanitizeDaysOfWeek(days: number[]): number[] {
  return Array.from(
    new Set(days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))
  )
    .sort((a, b) => a - b)
    .slice(0, 7);
}

export async function getDrawScheduleById(scheduleId: string): Promise<DrawSchedule | null> {
  const path = `drawSchedules/${scheduleId}`;
  try {
    const snap = await getDoc(doc(db, 'drawSchedules', scheduleId));
    return snap.exists() ? (snap.data() as DrawSchedule) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function listDrawSchedules(maxCount = 50): Promise<DrawSchedule[]> {
  const path = 'drawSchedules';
  try {
    const snap = await getDocs(
      query(
        collection(db, 'drawSchedules'),
        where('visibility', '==', 'public'),
        orderBy('nextRunAt', 'asc'),
        limit(maxCount)
      )
    );
    return snap.docs.map((d) => d.data() as DrawSchedule);
  } catch (error) {
    if (isMissingIndexError(error)) {
      try {
        const fallbackSnap = await getDocs(
          query(
            collection(db, 'drawSchedules'),
            where('visibility', '==', 'public'),
            limit(Math.max(maxCount, 50))
          )
        );
        return fallbackSnap.docs
          .map((d) => d.data() as DrawSchedule)
          .sort((a, b) => timestampToMs(a.nextRunAt) - timestampToMs(b.nextRunAt))
          .slice(0, maxCount);
      } catch (fallbackErr) {
        handleFirestoreError(fallbackErr, OperationType.LIST, path);
      }
    }
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createDrawSchedule(
  input: Omit<DrawSchedule, 'createdAt' | 'updatedAt'>
): Promise<DrawSchedule> {
  const path = `drawSchedules/${input.id}`;
  try {
    const payload: Record<string, unknown> = {
      id: input.id,
      title: input.title.trim().slice(0, 100),
      drawCodePrefix: input.drawCodePrefix.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 20) || 'NXP',
      clientId: input.clientId.trim().slice(0, 64),
      scheduleType: input.scheduleType,
      recurrenceFrequency: input.recurrenceFrequency,
      intervalMinutes: Math.max(0, Math.min(10080, Math.round(input.intervalMinutes))),
      daysOfWeek: sanitizeDaysOfWeek(input.daysOfWeek),
      timeOfDay: input.timeOfDay.trim().slice(0, 8) || '20:00',
      scheduledDateTime: input.scheduledDateTime,
      nextRunAt: input.nextRunAt,
      countdownSeconds: Math.max(15, Math.min(86400, Math.round(input.countdownSeconds))),
      autoLaunch: Boolean(input.autoLaunch),
      isEnabled: Boolean(input.isEnabled),
      visibility: 'public',
      createdBy: input.createdBy,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (input.lastTriggeredAt) {
      payload.lastTriggeredAt = input.lastTriggeredAt.slice(0, 64);
    }

    await setDoc(doc(db, 'drawSchedules', input.id), payload);
    const created = await getDoc(doc(db, 'drawSchedules', input.id));
    return created.data() as DrawSchedule;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateDrawSchedule(
  scheduleId: string,
  updates: Partial<Omit<DrawSchedule, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>>
): Promise<void> {
  const path = `drawSchedules/${scheduleId}`;
  try {
    const payload: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    if (updates.title !== undefined) payload.title = updates.title.trim().slice(0, 100);
    if (updates.drawCodePrefix !== undefined) {
      payload.drawCodePrefix =
        updates.drawCodePrefix.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 20) || 'NXP';
    }
    if (updates.clientId !== undefined) payload.clientId = updates.clientId.trim().slice(0, 64);
    if (updates.scheduleType !== undefined) payload.scheduleType = updates.scheduleType;
    if (updates.recurrenceFrequency !== undefined) payload.recurrenceFrequency = updates.recurrenceFrequency;
    if (updates.intervalMinutes !== undefined) {
      payload.intervalMinutes = Math.max(0, Math.min(10080, Math.round(updates.intervalMinutes)));
    }
    if (updates.daysOfWeek !== undefined) payload.daysOfWeek = sanitizeDaysOfWeek(updates.daysOfWeek);
    if (updates.timeOfDay !== undefined) payload.timeOfDay = updates.timeOfDay.trim().slice(0, 8) || '20:00';
    if (updates.scheduledDateTime !== undefined) payload.scheduledDateTime = updates.scheduledDateTime;
    if (updates.nextRunAt !== undefined) payload.nextRunAt = updates.nextRunAt;
    if (updates.countdownSeconds !== undefined) {
      payload.countdownSeconds = Math.max(15, Math.min(86400, Math.round(updates.countdownSeconds)));
    }
    if (updates.autoLaunch !== undefined) payload.autoLaunch = Boolean(updates.autoLaunch);
    if (updates.isEnabled !== undefined) payload.isEnabled = Boolean(updates.isEnabled);
    if (updates.lastTriggeredAt !== undefined) {
      payload.lastTriggeredAt = updates.lastTriggeredAt.slice(0, 64);
    }

    await updateDoc(doc(db, 'drawSchedules', scheduleId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteDrawSchedule(scheduleId: string): Promise<void> {
  const path = `drawSchedules/${scheduleId}`;
  try {
    await deleteDoc(doc(db, 'drawSchedules', scheduleId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
