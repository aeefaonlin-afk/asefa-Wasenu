import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  DocumentData,
  Query,
  Timestamp,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  BOOTSTRAPPED_OWNER_EMAIL,
  OperationType,
  db,
  handleFirestoreError,
  isFirestoreTransientError,
} from '../services/db';
import { DEFAULT_ADMIN_PIN_HASH } from '../lib/adminLock';
import {
  announceBallNumber,
  announceGameStart,
  playSoundCue,
  unlockAudioContext,
} from '../lib/sound';
import {
  getRoundTargetMs,
  getSyncedNowMs,
  subscribeServerClock,
  syncServerClock,
} from '../lib/serverClock';
import { OWNER_PAYMENT_ACCOUNTS } from '../lib/paymentAccounts';
import {
  claimCompletedRoundOwnTickets,
  completeAndVerifyDraw,
  createNewDraw,
  drawNextBallForLiveDraw,
  getDrawById,
  healCompletedDrawPendingTickets,
  recordUserLinkEntry,
  triggerDrawFromSchedule,
} from '../services/nexaplayService';
import { useAuth } from './AuthContext';
import {
  ActivityLog,
  ClientPlatform,
  DigitalTicket,
  DrawRecord,
  DrawResult,
  DrawSchedule,
  NavSection,
  NotificationItem,
  PlatformSetting,
  PublicBetFeedItem,
  SoftwareLicense,
  SupportTicket,
  SystemBackup,
  UserProfile,
  UserRole,
  WalletTopup,
} from '../types/nexaplay';

interface NexaPlayContextValue {
  firebaseUser: User | null;
  profile: UserProfile | null;
  role: UserRole;
  authReady: boolean;
  authLoading: boolean;
  authError: string | null;
  authErrorCode: string | null;
  clearAuthError: () => void;
  activeSection: NavSection;
  setActiveSection: (section: NavSection) => void;
  goBack: () => void;
  canGoBack: boolean;
  homeSection: NavSection;
  selectedTicketForPrint: DigitalTicket | null;
  setSelectedTicketForPrint: (ticket: DigitalTicket | null) => void;
  signInWithGoogle: () => Promise<void>;
  signInWithPhonePassword: (phone: string, password: string) => Promise<void>;
  registerWithPhonePassword: (phone: string, password: string) => Promise<void>;
  signOutUser: () => Promise<void>;
  retryAuthSync: () => Promise<void>;
  draws: DrawRecord[];
  drawSchedules: DrawSchedule[];
  results: DrawResult[];
  tickets: DigitalTicket[];
  users: UserProfile[];
  clients: ClientPlatform[];
  activeClient: ClientPlatform | null;
  targetClientId: string | null;
  linkEntryType: 'play' | 'tv' | 'broadcast' | 'store' | 'direct';
  explicitAdminRequested: boolean;
  walletTopups: WalletTopup[];
  publicBetFeed: PublicBetFeedItem[];
  licenses: SoftwareLicense[];
  notifications: NotificationItem[];
  activityLogs: ActivityLog[];
  supportTickets: SupportTicket[];
  backups: SystemBackup[];
  settings: PlatformSetting;
  dataLoading: boolean;
  adminUnlocked: boolean;
  setAdminUnlocked: (unlocked: boolean) => void;
  playerPreviewMode: boolean;
  setPlayerPreviewMode: (enabled: boolean) => void;
  newTicketModalOpen: boolean;
  setNewTicketModalOpen: (open: boolean) => void;
  verifyTicketParam: string | null;
  setVerifyTicketParam: (code: string | null) => void;
  refreshSignal: number;
  triggerRefresh: () => void;
  autoLoopEnabled: boolean;
  autoCallOnZero: boolean;
  autoPlayDrawId: string | null;
  autoPlayIntervalSec: number;
  setAutoPlayIntervalSec: (sec: number) => void;
  startAutoPlay: (draw: DrawRecord) => void;
  stopAutoPlay: () => void;
  playOrResumeDraw: (draw?: DrawRecord | null) => Promise<void>;
  accountModalOpen: boolean;
  accountModalTab: 'deposit' | 'withdraw';
  openAccountModal: (tab?: 'deposit' | 'withdraw') => void;
  closeAccountModal: () => void;
}

const DEFAULT_SETTINGS: PlatformSetting = {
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
  softwareVersion: '2.4.0',
  releaseChannel: 'Stable Production',
  maintenanceMode: false,
  adminPinHash: DEFAULT_ADMIN_PIN_HASH,
  paymentAccountName: OWNER_PAYMENT_ACCOUNTS.paymentAccountName,
  paymentAccountNumber: OWNER_PAYMENT_ACCOUNTS.paymentAccountNumber,
  paymentAwashName: OWNER_PAYMENT_ACCOUNTS.paymentAwashName,
  paymentAwashNumber: OWNER_PAYMENT_ACCOUNTS.paymentAwashNumber,
  paymentTelebirrName: OWNER_PAYMENT_ACCOUNTS.paymentTelebirrName,
  paymentTelebirrNumber: OWNER_PAYMENT_ACCOUNTS.paymentTelebirrNumber,
  updatedBy: 'system',
  updatedAt: null,
};

const BUYER_ALLOWED_SECTIONS: NavSection[] = ['store', 'approve', 'broadcast', 'tv', 'ticket', 'print'];
const PLAYER_ALLOWED_SECTIONS: NavSection[] = ['ticket', 'tv', 'broadcast', 'print'];

const NexaPlayContext = createContext<NexaPlayContextValue | undefined>(undefined);

function normalizeBrandName(name?: string | null): string {
  const trimmed = (name || '').trim();
  if (!trimmed) return 'NexaPlayKeno';
  const lower = trimmed.toLowerCase();
  if (lower.includes('nexaplay') && !lower.includes('keno')) {
    return 'NexaPlayKeno';
  }
  return trimmed;
}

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

function toMillisSafe(val: unknown): number {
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

function sortAndTrimDocs<T>(
  docs: DocumentData[],
  sortField: string,
  sortDirection: 'asc' | 'desc',
  maxItems: number
): T[] {
  const mapped = [...docs] as T[];
  const nowFallback = Date.now();
  mapped.sort((a, b) => {
    const aRaw = (a as Record<string, unknown>)[sortField];
    const bRaw = (b as Record<string, unknown>)[sortField];
    const aMs = aRaw == null ? nowFallback : toMillisSafe(aRaw);
    const bMs = bRaw == null ? nowFallback : toMillisSafe(bRaw);
    return sortDirection === 'asc' ? aMs - bMs : bMs - aMs;
  });
  return mapped.slice(0, maxItems);
}

async function getDocsWithFallback<T>(
  primaryQuery: Query<DocumentData>,
  fallbackQuery: Query<DocumentData> | null,
  sortField: string,
  sortDirection: 'asc' | 'desc',
  maxItems: number
): Promise<T[]> {
  try {
    const snap = await getDocs(primaryQuery);
    return snap.docs.map((d) => d.data() as T);
  } catch (err) {
    if (fallbackQuery && isMissingIndexError(err)) {
      const fbSnap = await getDocs(fallbackQuery);
      return sortAndTrimDocs<T>(
        fbSnap.docs.map((d) => d.data()),
        sortField,
        sortDirection,
        maxItems
      );
    }
    throw err;
  }
}

function subscribeDocWithRecovery<T extends DocumentData>(options: {
  ref: ReturnType<typeof doc>;
  onData: (data: T | null) => void;
  onError: (err: unknown) => void;
}): () => void {
  const { ref, onData, onError } = options;
  let activeUnsub: (() => void) | null = null;
  let retryTimerId: number | undefined;
  let disposed = false;
  let transientRetries = 0;

  const attach = () => {
    if (disposed) return;
    activeUnsub = onSnapshot(
      ref,
      (snap) => {
        transientRetries = 0;
        if (!disposed) {
          onData(snap.exists() ? (snap.data() as T) : null);
        }
      },
      (err) => {
        if (disposed) return;
        if (isFirestoreTransientError(err) && transientRetries < 2) {
          transientRetries += 1;
          const oldUnsub = activeUnsub;
          activeUnsub = null;
          if (oldUnsub) {
            try {
              oldUnsub();
            } catch {
              // Ignore listener cleanup errors
            }
          }
          const backoffMs = 2000 * transientRetries + Math.floor(Math.random() * 400);
          retryTimerId = window.setTimeout(() => {
            attach();
          }, backoffMs);
          return;
        }
        onError(err);
      }
    );
  };

  attach();

  return () => {
    disposed = true;
    if (retryTimerId !== undefined) {
      window.clearTimeout(retryTimerId);
    }
    if (activeUnsub) {
      try {
        activeUnsub();
      } catch {
        // Ignore listener cleanup errors
      }
      activeUnsub = null;
    }
  };
}

function subscribeQueryWithFallback<T>(options: {
  primaryQuery: Query<DocumentData>;
  fallbackQuery: Query<DocumentData> | null;
  sortField: string;
  sortDirection: 'asc' | 'desc';
  maxItems: number;
  onData: (items: T[]) => void;
  onError: (err: unknown) => void;
}): () => void {
  const {
    primaryQuery,
    fallbackQuery,
    sortField,
    sortDirection,
    maxItems,
    onData,
    onError,
  } = options;
  let activeUnsub: (() => void) | null = null;
  let timerId: number | undefined;
  let disposed = false;
  let usingFallback = false;
  let transientRetries = 0;

  const attachQuery = (q: Query<DocumentData>, isFallback: boolean) => {
    if (disposed) return;
    activeUnsub = onSnapshot(
      q,
      (snap) => {
        transientRetries = 0;
        if (disposed) return;
        if (isFallback) {
          onData(
            sortAndTrimDocs<T>(
              snap.docs.map((d) => d.data()),
              sortField,
              sortDirection,
              maxItems
            )
          );
        } else {
          onData(snap.docs.map((d) => d.data() as T));
        }
      },
      (err) => {
        if (disposed) return;
        if (fallbackQuery && !usingFallback && isMissingIndexError(err)) {
          usingFallback = true;
          transientRetries = 0;
          const oldUnsub = activeUnsub;
          activeUnsub = null;
          // Defer teardown/re-subscribe to a fresh macrotask so Firestore WatchChangeAggregator isn't mutated re-entrantly
          timerId = window.setTimeout(() => {
            if (oldUnsub) {
              try {
                oldUnsub();
              } catch {
                // Ignore listener cleanup errors
              }
            }
            attachQuery(fallbackQuery, true);
          }, 0);
          return;
        }
        if (isFirestoreTransientError(err) && transientRetries < 2) {
          transientRetries += 1;
          const oldUnsub = activeUnsub;
          activeUnsub = null;
          if (oldUnsub) {
            try {
              oldUnsub();
            } catch {
              // Ignore listener cleanup errors
            }
          }
          const backoffMs = 2000 * transientRetries + Math.floor(Math.random() * 400);
          timerId = window.setTimeout(() => {
            attachQuery(usingFallback && fallbackQuery ? fallbackQuery : primaryQuery, usingFallback);
          }, backoffMs);
          return;
        }
        onError(err);
      }
    );
  };

  attachQuery(primaryQuery, false);

  return () => {
    disposed = true;
    if (timerId !== undefined) {
      window.clearTimeout(timerId);
    }
    if (activeUnsub) {
      try {
        activeUnsub();
      } catch {
        // Ignore listener cleanup errors
      }
      activeUnsub = null;
    }
  };
}

export function NexaPlayProvider({ children }: { children: React.ReactNode }) {
  const {
    firebaseUser,
    profile: authProfile,
    role: authRole,
    authReady,
    authLoading,
    authError,
    authErrorCode,
    clearAuthError,
    signInWithGoogle,
    signInWithPhonePassword,
    registerWithPhonePassword,
    signOutUser: authSignOut,
    refreshProfile,
    retryAuthSync,
  } = useAuth();

  const initialUrlIntent = useMemo(() => {
    if (typeof window === 'undefined') {
      return {
        section: 'ticket' as NavSection,
        playerOnly: false,
        explicitAdmin: false,
        clientId: null as string | null,
        verifyCode: null as string | null,
        entryType: 'direct' as 'play' | 'tv' | 'broadcast' | 'store' | 'direct',
      };
    }
    const params = new URLSearchParams(window.location.search);
    const viewParam = (params.get('view') || params.get('mode') || '').trim().toLowerCase();
    const rawClientParam = (params.get('client') || '').trim();
    const clientParam = /^[a-zA-Z0-9_-]{2,64}$/.test(rawClientParam) ? rawClientParam : null;
    const rawVerifyParam = (params.get('verify') || '').trim();
    const verifyParam = /^[a-zA-Z0-9_-]{4,64}$/.test(rawVerifyParam) ? rawVerifyParam : null;
    const hash = window.location.hash.trim().toLowerCase();
    if (viewParam === 'broadcast' || hash === '#broadcast') {
      return {
        section: 'broadcast' as NavSection,
        playerOnly: true,
        explicitAdmin: false,
        clientId: clientParam,
        verifyCode: verifyParam,
        entryType: 'broadcast' as const,
      };
    }
    if (viewParam === 'tv' || hash === '#tv') {
      return {
        section: 'tv' as NavSection,
        playerOnly: true,
        explicitAdmin: false,
        clientId: clientParam,
        verifyCode: verifyParam,
        entryType: 'tv' as const,
      };
    }
    if (viewParam === 'store') {
      return {
        section: 'store' as NavSection,
        playerOnly: false,
        explicitAdmin: false,
        clientId: clientParam,
        verifyCode: verifyParam,
        entryType: 'store' as const,
      };
    }
    if (
      viewParam === 'play' ||
      viewParam === 'player' ||
      viewParam === 'ticket' ||
      hash === '#play' ||
      Boolean(verifyParam)
    ) {
      return {
        section: 'ticket' as NavSection,
        playerOnly: true,
        explicitAdmin: false,
        clientId: clientParam,
        verifyCode: verifyParam,
        entryType: 'play' as const,
      };
    }
    if (viewParam === 'approve' || hash === '#approve') {
      return {
        section: 'approve' as NavSection,
        playerOnly: false,
        explicitAdmin: true,
        clientId: clientParam,
        verifyCode: null,
        entryType: 'direct' as const,
      };
    }
    if (
      viewParam === 'admin' ||
      viewParam === 'console' ||
      viewParam === 'owner' ||
      params.get('admin') === '1'
    ) {
      return {
        section: (viewParam === 'owner'
          ? 'owner'
          : viewParam === 'admin' || params.get('admin') === '1'
            ? 'admin'
            : 'dashboard') as NavSection,
        playerOnly: false,
        explicitAdmin: true,
        clientId: clientParam,
        verifyCode: null,
        entryType: 'direct' as const,
      };
    }
    return {
      section: 'ticket' as NavSection,
      playerOnly: false,
      explicitAdmin: false,
      clientId: clientParam,
      verifyCode: null,
      entryType: 'direct' as const,
    };
  }, []);

  const [activeSectionState, setActiveSectionState] = useState<NavSection>(initialUrlIntent.section);
  const [sectionHistory, setSectionHistory] = useState<NavSection[]>([]);
  const [playerPreviewMode, setPlayerPreviewMode] = useState<boolean>(initialUrlIntent.playerOnly);
  const [newTicketModalOpen, setNewTicketModalOpen] = useState<boolean>(false);
  const [selectedTicketForPrint, setSelectedTicketForPrint] = useState<DigitalTicket | null>(null);
  const [verifyTicketParam, setVerifyTicketParam] = useState<string | null>(initialUrlIntent.verifyCode);
  const [refreshSignal, setRefreshSignal] = useState<number>(0);

  const [draws, setDraws] = useState<DrawRecord[]>([]);
  const [drawSchedules, setDrawSchedules] = useState<DrawSchedule[]>([]);
  const [results, setResults] = useState<DrawResult[]>([]);
  const [tickets, setTickets] = useState<DigitalTicket[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [ownLiveProfile, setOwnLiveProfile] = useState<UserProfile | null>(null);
  const [clients, setClients] = useState<ClientPlatform[]>([]);
  const [walletTopups, setWalletTopups] = useState<WalletTopup[]>([]);
  const [publicBetFeed, setPublicBetFeed] = useState<PublicBetFeedItem[]>([]);
  const [licenses, setLicenses] = useState<SoftwareLicense[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [activityLogs, setActivityLogs] = useState<ActivityLog[]>([]);
  const [supportTickets, setSupportTickets] = useState<SupportTicket[]>([]);
  const [backups, setBackups] = useState<SystemBackup[]>([]);
  const [settings, setSettings] = useState<PlatformSetting>(DEFAULT_SETTINGS);
  const [dataLoading, setDataLoading] = useState(true);
  const [adminUnlocked, setAdminUnlocked] = useState(false);
  const ownerAutoUnlockedRef = useRef(false);
  useEffect(() => {
    if (authRole === 'owner' && !ownerAutoUnlockedRef.current) {
      ownerAutoUnlockedRef.current = true;
      setAdminUnlocked(true);
    } else if (authRole !== 'owner') {
      ownerAutoUnlockedRef.current = false;
    }
  }, [authRole]);
  const autoLoopEnabled = true;
  const autoCallOnZero = true;
  const [autoPlayDrawId, setAutoPlayDrawId] = useState<string | null>(null);
  const [autoPlayIntervalSec, setAutoPlayIntervalSec] = useState<number>(2.0);
  const [accountModalOpen, setAccountModalOpen] = useState<boolean>(false);
  const [accountModalTab, setAccountModalTab] = useState<'deposit' | 'withdraw'>('deposit');

  const openAccountModal = useCallback((tab: 'deposit' | 'withdraw' = 'deposit') => {
    setAccountModalTab(tab);
    setAccountModalOpen(true);
  }, []);

  const closeAccountModal = useCallback(() => {
    setAccountModalOpen(false);
  }, []);

  // Real-time merged profile so Owner role/status/client & balance approvals sync live without re-login
  const profile = useMemo<UserProfile | null>(() => {
    if (!firebaseUser) return authProfile;
    const liveMatch = users.find((u) => u.uid === firebaseUser.uid);
    return ownLiveProfile || liveMatch || authProfile;
  }, [firebaseUser, ownLiveProfile, users, authProfile]);

  const role = useMemo<UserRole>(() => {
    const email = (firebaseUser?.email || '').toLowerCase();
    if (email === BOOTSTRAPPED_OWNER_EMAIL) return 'owner';
    return profile?.role || authRole;
  }, [firebaseUser?.email, profile?.role, authRole]);

  const homeSection = useMemo<NavSection>(() => {
    if (initialUrlIntent.entryType === 'broadcast') return 'broadcast';
    if (initialUrlIntent.entryType === 'tv') return 'tv';
    if (initialUrlIntent.entryType === 'store') return 'store';
    if (initialUrlIntent.entryType === 'play') return 'ticket';
    if (
      (initialUrlIntent.section === 'approve' || (role === 'admin' && initialUrlIntent.section === 'admin')) &&
      (role === 'owner' || role === 'admin')
    ) {
      return 'approve';
    }
    if (role === 'owner') {
      return initialUrlIntent.explicitAdmin ? initialUrlIntent.section : 'dashboard';
    }
    if (role === 'admin') return 'store';
    return 'ticket';
  }, [role, initialUrlIntent.entryType, initialUrlIntent.explicitAdmin, initialUrlIntent.section]);

  const ownerRouteInitializedRef = useRef(false);
  useEffect(() => {
    if (!authReady || !firebaseUser) {
      ownerRouteInitializedRef.current = false;
      return;
    }
    if (role === 'owner' && initialUrlIntent.entryType === 'direct' && !ownerRouteInitializedRef.current) {
      ownerRouteInitializedRef.current = true;
      setPlayerPreviewMode(false);
      setActiveSectionState(initialUrlIntent.explicitAdmin ? initialUrlIntent.section : 'dashboard');
    }
  }, [authReady, firebaseUser, role, initialUrlIntent.entryType, initialUrlIntent.explicitAdmin, initialUrlIntent.section]);

  const isPlayerRouteLocked =
    role === 'user' ||
    initialUrlIntent.entryType === 'play' ||
    initialUrlIntent.entryType === 'tv' ||
    initialUrlIntent.entryType === 'broadcast';
  const isBuyerRouteLocked =
    !isPlayerRouteLocked && (role === 'admin' || initialUrlIntent.entryType === 'store');
  const playerFallbackSection: NavSection =
    initialUrlIntent.entryType === 'tv'
      ? 'tv'
      : initialUrlIntent.entryType === 'broadcast'
        ? 'broadcast'
        : 'ticket';
  const buyerFallbackSection: NavSection =
    initialUrlIntent.entryType !== 'store' &&
    role === 'admin' &&
    (initialUrlIntent.section === 'approve' || initialUrlIntent.section === 'admin')
      ? 'approve'
      : initialUrlIntent.entryType === 'store' || role === 'admin'
        ? 'store'
        : 'ticket';

  const activeSection = useMemo<NavSection>(() => {
    if (isPlayerRouteLocked) {
      return PLAYER_ALLOWED_SECTIONS.includes(activeSectionState)
        ? activeSectionState
        : playerFallbackSection;
    }
    if (isBuyerRouteLocked) {
      return BUYER_ALLOWED_SECTIONS.includes(activeSectionState)
        ? activeSectionState
        : buyerFallbackSection;
    }
    return activeSectionState;
  }, [
    activeSectionState,
    isPlayerRouteLocked,
    isBuyerRouteLocked,
    playerFallbackSection,
    buyerFallbackSection,
  ]);

  const setActiveSection = useCallback(
    (section: NavSection) => {
      let target: NavSection = section;
      if (isPlayerRouteLocked) {
        target = PLAYER_ALLOWED_SECTIONS.includes(section) ? section : playerFallbackSection;
      } else if (isBuyerRouteLocked) {
        target = BUYER_ALLOWED_SECTIONS.includes(section) ? section : buyerFallbackSection;
      }
      setActiveSectionState((prev) => {
        if (prev !== target) {
          setSectionHistory((hist) => [...hist.slice(-14), prev]);
        }
        return target;
      });
    },
    [isPlayerRouteLocked, isBuyerRouteLocked, playerFallbackSection, buyerFallbackSection]
  );

  const goBack = useCallback(() => {
    if (sectionHistory.length > 0) {
      const prev = sectionHistory[sectionHistory.length - 1];
      setSectionHistory((hist) => hist.slice(0, -1));
      if (isPlayerRouteLocked && !PLAYER_ALLOWED_SECTIONS.includes(prev)) {
        setActiveSectionState(playerFallbackSection);
        return;
      }
      if (isBuyerRouteLocked && !BUYER_ALLOWED_SECTIONS.includes(prev)) {
        setActiveSectionState(buyerFallbackSection);
        return;
      }
      setActiveSectionState(prev);
      return;
    }
    if (playerPreviewMode && role !== 'user' && initialUrlIntent.entryType === 'direct') {
      setPlayerPreviewMode(false);
    }
    setActiveSectionState(homeSection);
  }, [sectionHistory, isPlayerRouteLocked, isBuyerRouteLocked, playerFallbackSection, buyerFallbackSection, playerPreviewMode, role, initialUrlIntent.entryType, homeSection]);

  const canGoBack = useMemo(
    () =>
      sectionHistory.length > 0 ||
      activeSection !== homeSection ||
      (playerPreviewMode && role !== 'user'),
    [sectionHistory.length, activeSection, homeSection, playerPreviewMode, role]
  );

  const lastManualRefreshRef = useRef<number>(0);
  const appVersionRef = useRef<string | null>(null);
  const [clockSyncRevision, setClockSyncRevision] = useState(0);

  useEffect(() => {
    return subscribeServerClock(() => {
      setClockSyncRevision((prev) => prev + 1);
    });
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('_r')) {
        url.searchParams.delete('_r');
        window.history.replaceState(null, '', url.toString());
      }
    } catch {
      // Ignore URL cleanup errors
    }
  }, []);

  const checkVersionAndSyncClock = useCallback(async () => {
    const reqStartedMs = Date.now();
    try {
      const res = await fetch('/api/version', { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as { version?: string; serverTimeMs?: number } | null;
      const rttMs = Date.now() - reqStartedMs;
      if (typeof data?.serverTimeMs === 'number') {
        syncServerClock(data.serverTimeMs, rttMs);
      }
      if (!data?.version) return;
      if (!appVersionRef.current) {
        appVersionRef.current = data.version;
        return;
      }
      if (data.version !== appVersionRef.current && typeof window !== 'undefined') {
        const reloadGuardKey = 'nxp_last_ver_reload';
        let lastReloadAt = 0;
        try {
          lastReloadAt = Number(window.sessionStorage.getItem(reloadGuardKey) || '0');
        } catch {
          lastReloadAt = 0;
        }
        if (!Number.isFinite(lastReloadAt) || Date.now() - lastReloadAt > 20_000) {
          try {
            window.sessionStorage.setItem(reloadGuardKey, String(Date.now()));
          } catch {
            // Ignore storage restriction
          }
          appVersionRef.current = data.version;
          try {
            const tasks: Promise<unknown>[] = [];
            if ('caches' in window) {
              tasks.push(window.caches.delete('nxp-html-pages').catch(() => false));
            }
            if ('serviceWorker' in navigator) {
              tasks.push(
                navigator.serviceWorker
                  .getRegistration()
                  .then((reg) => (reg ? reg.update() : undefined))
                  .catch(() => undefined)
              );
            }
            await Promise.race([
              Promise.all(tasks),
              new Promise((resolve) => window.setTimeout(resolve, 400)),
            ]);
          } catch {
            // Proceed straight to clean reload
          }
          try {
            const url = new URL(window.location.href);
            url.searchParams.set('_r', String(Date.now()));
            window.location.replace(url.toString());
          } catch {
            window.location.reload();
          }
        }
      }
    } catch {
      // Ignore transient network check failure
    }
  }, []);

  useEffect(() => {
    void checkVersionAndSyncClock();
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void checkVersionAndSyncClock();
    }, 45_000);
    const onWake = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void checkVersionAndSyncClock();
    };
    window.addEventListener('focus', onWake);
    window.addEventListener('online', onWake);
    document.addEventListener('visibilitychange', onWake);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onWake);
      window.removeEventListener('online', onWake);
      document.removeEventListener('visibilitychange', onWake);
    };
  }, [checkVersionAndSyncClock]);

  // Force live server sync & check for newer app build on Refresh across ALL links
  const triggerRefresh = useCallback(() => {
    const now = Date.now();
    if (now - lastManualRefreshRef.current < 800) return;
    lastManualRefreshRef.current = now;
    setRefreshSignal((prev) => prev + 1);
    void checkVersionAndSyncClock();

    if (!firebaseUser) return;

    void refreshProfile().catch(() => undefined);
    void getDoc(doc(db, 'users', firebaseUser.uid))
      .then((snap) => {
        if (snap.exists()) {
          setOwnLiveProfile(snap.data() as UserProfile);
        }
      })
      .catch(() => undefined);

    void getDoc(doc(db, 'settings', 'platform'))
      .then((snap) => {
        if (snap.exists()) {
          const raw = snap.data() as Partial<PlatformSetting>;
          setSettings({
            ...DEFAULT_SETTINGS,
            ...raw,
            brandName: normalizeBrandName(raw.brandName),
            autoAdvanceSeconds: 60,
          });
        }
      })
      .catch(() => undefined);

    void getDocs(
      query(collection(db, 'clients'), where('status', 'in', ['active', 'maintenance', 'suspended']))
    )
      .then((snap) =>
        setClients(
          snap.docs.map((d) => {
            const c = d.data() as ClientPlatform;
            return { ...c, brandName: normalizeBrandName(c.brandName) };
          })
        )
      )
      .catch(() => undefined);

    const drawLimit = initialUrlIntent.entryType === 'direct' ? 35 : 25;
    void getDocsWithFallback<DrawRecord>(
      query(
        collection(db, 'draws'),
        where('visibility', '==', 'public'),
        orderBy('createdAt', 'desc'),
        limit(drawLimit)
      ),
      query(
        collection(db, 'draws'),
        where('visibility', '==', 'public'),
        limit(Math.max(drawLimit, 80))
      ),
      'createdAt',
      'desc',
      drawLimit
    )
      .then((list) => setDraws(list))
      .catch(() => undefined);

    void getDocsWithFallback<DrawSchedule>(
      query(
        collection(db, 'drawSchedules'),
        where('visibility', '==', 'public'),
        orderBy('nextRunAt', 'asc'),
        limit(15)
      ),
      query(collection(db, 'drawSchedules'), where('visibility', '==', 'public'), limit(40)),
      'nextRunAt',
      'asc',
      15
    )
      .then((list) => setDrawSchedules(list))
      .catch(() => undefined);

    void getDocsWithFallback<DrawResult>(
      query(
        collection(db, 'results'),
        where('visibility', '==', 'public'),
        orderBy('recordedAt', 'desc'),
        limit(15)
      ),
      query(collection(db, 'results'), where('visibility', '==', 'public'), limit(60)),
      'recordedAt',
      'desc',
      15
    )
      .then((list) => setResults(list))
      .catch(() => undefined);

    const feedLimit =
      initialUrlIntent.entryType === 'play'
        ? 60
        : initialUrlIntent.entryType === 'direct' && role === 'owner'
          ? 100
          : 80;
    void getDocsWithFallback<PublicBetFeedItem>(
      query(
        collection(db, 'publicBetFeed'),
        where('visibility', '==', 'public'),
        orderBy('createdAt', 'desc'),
        limit(feedLimit)
      ),
      query(
        collection(db, 'publicBetFeed'),
        where('visibility', '==', 'public'),
        limit(Math.max(feedLimit, 160))
      ),
      'createdAt',
      'desc',
      feedLimit
    )
      .then((list) => setPublicBetFeed(list))
      .catch(() => undefined);

    const isAdminOrOwner = (role === 'admin' || role === 'owner') && initialUrlIntent.entryType !== 'play';
    const ticketsRefreshQuery = isAdminOrOwner
      ? query(collection(db, 'tickets'), orderBy('createdAt', 'desc'), limit(80))
      : query(
          collection(db, 'tickets'),
          where('userId', '==', firebaseUser.uid),
          orderBy('createdAt', 'desc'),
          limit(40)
        );
    const ticketsRefreshFallback = isAdminOrOwner
      ? null
      : query(collection(db, 'tickets'), where('userId', '==', firebaseUser.uid), limit(80));
    void getDocsWithFallback<DigitalTicket>(
      ticketsRefreshQuery,
      ticketsRefreshFallback,
      'createdAt',
      'desc',
      isAdminOrOwner ? 80 : 40
    )
      .then((list) => {
        setTickets(list);
      })
      .catch(() => undefined);
  }, [firebaseUser, refreshProfile, role, initialUrlIntent.entryType]);

  // Enforce clean role- and link-isolated default routes and prevent Admin/System leakage
  // NOTE: Never silently rewrite ?view=admin URLs for player sessions; AppShell renders an explicit Admin/Owner Sign-In Gate instead.
  useEffect(() => {
    if (!authReady || !firebaseUser) return;
    if (isPlayerRouteLocked && !PLAYER_ALLOWED_SECTIONS.includes(activeSectionState)) {
      setActiveSectionState(playerFallbackSection);
    } else if (!isPlayerRouteLocked && isBuyerRouteLocked && !BUYER_ALLOWED_SECTIONS.includes(activeSectionState)) {
      setActiveSectionState(buyerFallbackSection);
    }
  }, [
    authReady,
    firebaseUser,
    role,
    initialUrlIntent.entryType,
    isPlayerRouteLocked,
    isBuyerRouteLocked,
    playerFallbackSection,
    buyerFallbackSection,
    activeSectionState,
  ]);

  // Record shared link arrival for Owner visibility (only when not already saved during sign-in sync)
  useEffect(() => {
    if (!authReady || !firebaseUser || !authProfile) return;
    if (initialUrlIntent.entryType === 'direct' && !initialUrlIntent.clientId) return;
    const expectedClient = (initialUrlIntent.clientId || 'client-nexaplay-hq').slice(0, 64);
    if (
      authProfile.entryLinkType === initialUrlIntent.entryType &&
      authProfile.entryLinkClientId === expectedClient
    ) {
      return;
    }
    const dedupeKey = `nxp_link_${firebaseUser.uid}_${initialUrlIntent.entryType}_${expectedClient}`;
    try {
      if (sessionStorage.getItem(dedupeKey) === '1') return;
      sessionStorage.setItem(dedupeKey, '1');
    } catch {
      // Ignore storage unavailability
    }
    void recordUserLinkEntry(
      firebaseUser.uid,
      initialUrlIntent.entryType,
      initialUrlIntent.clientId || undefined
    );
  }, [authReady, firebaseUser, authProfile, initialUrlIntent.entryType, initialUrlIntent.clientId]);

  const isOperatorConsoleSection =
    !isPlayerRouteLocked &&
    (role === 'owner' || role === 'admin') &&
    (activeSection === 'store' ||
      activeSection === 'approve' ||
      activeSection === 'dashboard' ||
      activeSection === 'draws' ||
      activeSection === 'results' ||
      activeSection === 'users' ||
      activeSection === 'admin' ||
      activeSection === 'owner' ||
      activeSection === 'settings');

  // Core live streams (lightweight on Play/TV/Broadcast views to protect mobile Chrome renderer memory)
  useEffect(() => {
    if (!authReady) return;
    if (!firebaseUser) {
      setDraws([]);
      setDrawSchedules([]);
      setResults([]);
      setTickets([]);
      setUsers([]);
      setClients([]);
      setWalletTopups([]);
      setPublicBetFeed([]);
      setLicenses([]);
      setNotifications([]);
      setActivityLogs([]);
      setSupportTickets([]);
      setBackups([]);
      setOwnLiveProfile(null);
      setAdminUnlocked(false);
      setNewTicketModalOpen(false);
      setDataLoading(false);
      return;
    }

    setDataLoading(true);
    const unsubs: (() => void)[] = [];
    const entryType = initialUrlIntent.entryType;
    const isMinimalWallView = entryType === 'tv' || entryType === 'broadcast';
    const isPlayEntry = entryType === 'play' || role === 'user';
    const isOperatorScope = (role === 'admin' || role === 'owner') && !isPlayEntry;
    const isFullConsoleScope = isOperatorScope && isOperatorConsoleSection;

    const loadingTimeout = window.setTimeout(() => {
      setDataLoading(false);
    }, 4500);

    const handleSnapshotFailure = (
      error: unknown,
      operationType: OperationType,
      path: string
    ) => {
      if (isFirestoreTransientError(error)) {
        setDataLoading(false);
        return;
      }
      try {
        handleFirestoreError(error, operationType, path);
      } catch {
        setDataLoading(false);
      }
    };

    const drawLimit = isOperatorScope ? 20 : 15;
    const feedLimit = isOperatorScope ? 30 : 20;

    // 1. Draws (public visibility, with missing-index fallback)
    unsubs.push(
      subscribeQueryWithFallback<DrawRecord>({
        primaryQuery: query(
          collection(db, 'draws'),
          where('visibility', '==', 'public'),
          orderBy('createdAt', 'desc'),
          limit(drawLimit)
        ),
        fallbackQuery: query(
          collection(db, 'draws'),
          where('visibility', '==', 'public'),
          limit(Math.max(drawLimit, 25))
        ),
        sortField: 'createdAt',
        sortDirection: 'desc',
        maxItems: drawLimit,
        onData: (list) => {
          window.clearTimeout(loadingTimeout);
          setDraws(list);
          setDataLoading(false);
        },
        onError: (error) => handleSnapshotFailure(error, OperationType.LIST, 'draws'),
      })
    );

    // 2. Platform settings
    unsubs.push(
      subscribeDocWithRecovery<Partial<PlatformSetting>>({
        ref: doc(db, 'settings', 'platform'),
        onData: (data) => {
          if (data) {
            setSettings({
              ...DEFAULT_SETTINGS,
              ...data,
              brandName: normalizeBrandName(data.brandName),
              autoAdvanceSeconds: 60,
            });
          }
        },
        onError: (error) => handleSnapshotFailure(error, OperationType.GET, 'settings/platform'),
      })
    );

    // 3. Clients
    unsubs.push(
      subscribeQueryWithFallback<ClientPlatform>({
        primaryQuery: query(
          collection(db, 'clients'),
          where('status', 'in', ['active', 'maintenance', 'suspended'])
        ),
        fallbackQuery: null,
        sortField: 'createdAt',
        sortDirection: 'desc',
        maxItems: 50,
        onData: (list) =>
          setClients(list.map((c) => ({ ...c, brandName: normalizeBrandName(c.brandName) }))),
        onError: (error) => handleSnapshotFailure(error, OperationType.LIST, 'clients'),
      })
    );

    // 4. Anonymized Public Bet Feed
    unsubs.push(
      subscribeQueryWithFallback<PublicBetFeedItem>({
        primaryQuery: query(
          collection(db, 'publicBetFeed'),
          where('visibility', '==', 'public'),
          orderBy('createdAt', 'desc'),
          limit(feedLimit)
        ),
        fallbackQuery: query(
          collection(db, 'publicBetFeed'),
          where('visibility', '==', 'public'),
          limit(Math.max(feedLimit, 35))
        ),
        sortField: 'createdAt',
        sortDirection: 'desc',
        maxItems: feedLimit,
        onData: (list) => setPublicBetFeed(list),
        onError: (error) => handleSnapshotFailure(error, OperationType.LIST, 'publicBetFeed'),
      })
    );

    // 5. Dedicated live listener on current user's own doc with transient recovery
    unsubs.push(
      subscribeDocWithRecovery<UserProfile>({
        ref: doc(db, 'users', firebaseUser.uid),
        onData: (data) => {
          if (data) {
            setOwnLiveProfile(data);
          }
        },
        onError: (error) =>
          handleSnapshotFailure(error, OperationType.GET, `users/${firebaseUser.uid}`),
      })
    );

    return () => {
      window.clearTimeout(loadingTimeout);
      unsubs.forEach((fn) => fn());
    };
  }, [authReady, firebaseUser?.uid, role, initialUrlIntent.entryType]);

  // Scoped Tickets, Users Directory & Support/Payment Requests (kept separate so core draw/wallet streams never churn on tab switch)
  useEffect(() => {
    if (!authReady || !firebaseUser) return;

    const unsubs: (() => void)[] = [];
    const entryType = initialUrlIntent.entryType;
    const isMinimalWallView = entryType === 'tv' || entryType === 'broadcast';
    const isPlayEntry = entryType === 'play' || role === 'user';
    const isOperatorScope = (role === 'admin' || role === 'owner') && !isPlayEntry;
    const isFullConsoleScope = isOperatorScope && isOperatorConsoleSection;

    const safeErr = (operationType: OperationType, path: string) => (error: unknown) => {
      if (isFirestoreTransientError(error)) {
        return;
      }
      try {
        handleFirestoreError(error, operationType, path);
      } catch {
        // Non-fatal background stream error
      }
    };

    const ticketLimit = isFullConsoleScope ? 50 : isOperatorScope ? 30 : 20;
    const ticketsQuery = isFullConsoleScope
      ? query(collection(db, 'tickets'), orderBy('createdAt', 'desc'), limit(ticketLimit))
      : query(
          collection(db, 'tickets'),
          where('userId', '==', firebaseUser.uid),
          orderBy('createdAt', 'desc'),
          limit(ticketLimit)
        );
    const ticketsFallback = isFullConsoleScope
      ? null
      : query(
          collection(db, 'tickets'),
          where('userId', '==', firebaseUser.uid),
          limit(Math.max(ticketLimit, 50))
        );
    unsubs.push(
      subscribeQueryWithFallback<DigitalTicket>({
        primaryQuery: ticketsQuery,
        fallbackQuery: ticketsFallback,
        sortField: 'createdAt',
        sortDirection: 'desc',
        maxItems: ticketLimit,
        onData: (list) => {
          setTickets(list);
          setSelectedTicketForPrint((prev) => prev || list[0] || null);
        },
        onError: safeErr(OperationType.LIST, 'tickets'),
      })
    );

    if (isOperatorScope && !isMinimalWallView) {
      const usersLimit = isFullConsoleScope ? (role === 'owner' ? 300 : 150) : 50;
      unsubs.push(
        subscribeQueryWithFallback<UserProfile>({
          primaryQuery: query(collection(db, 'users'), orderBy('registeredAt', 'desc'), limit(usersLimit)),
          fallbackQuery: query(collection(db, 'users'), limit(usersLimit)),
          sortField: 'registeredAt',
          sortDirection: 'desc',
          maxItems: usersLimit,
          onData: (list) => setUsers(list),
          onError: safeErr(OperationType.LIST, 'users'),
        })
      );
    } else {
      setUsers([]);
    }

    if (!isMinimalWallView) {
      if (isFullConsoleScope) {
        let openMap = new Map<string, SupportTicket>();
        let recentMap = new Map<string, SupportTicket>();
        const emitMergedSupport = () => {
          const merged = new Map<string, SupportTicket>();
          recentMap.forEach((v, k) => merged.set(k, v));
          openMap.forEach((v, k) => merged.set(k, v));
          const nowFallback = Date.now();
          const sorted = Array.from(merged.values()).sort((a, b) => {
            const aOpen = a.status !== 'resolved' ? 1 : 0;
            const bOpen = b.status !== 'resolved' ? 1 : 0;
            if (aOpen !== bOpen) return bOpen - aOpen;
            const aMs = a.createdAt == null ? nowFallback : toMillisSafe(a.createdAt);
            const bMs = b.createdAt == null ? nowFallback : toMillisSafe(b.createdAt);
            return bMs - aMs;
          });
          setSupportTickets(sorted);
        };

        unsubs.push(
          subscribeQueryWithFallback<SupportTicket>({
            primaryQuery: query(
              collection(db, 'supportTickets'),
              where('status', 'in', ['open', 'in_progress']),
              limit(40)
            ),
            fallbackQuery: null,
            sortField: 'createdAt',
            sortDirection: 'desc',
            maxItems: 40,
            onData: (list) => {
              openMap = new Map(list.map((item) => [item.id, item]));
              emitMergedSupport();
            },
            onError: safeErr(OperationType.LIST, 'supportTickets'),
          })
        );

        unsubs.push(
          subscribeQueryWithFallback<SupportTicket>({
            primaryQuery: query(
              collection(db, 'supportTickets'),
              orderBy('createdAt', 'desc'),
              limit(25)
            ),
            fallbackQuery: query(collection(db, 'supportTickets'), limit(25)),
            sortField: 'createdAt',
            sortDirection: 'desc',
            maxItems: 25,
            onData: (list) => {
              recentMap = new Map(list.map((item) => [item.id, item]));
              emitMergedSupport();
            },
            onError: safeErr(OperationType.LIST, 'supportTickets'),
          })
        );
      } else {
        unsubs.push(
          subscribeQueryWithFallback<SupportTicket>({
            primaryQuery: query(
              collection(db, 'supportTickets'),
              where('submittedByUid', '==', firebaseUser.uid),
              orderBy('createdAt', 'desc'),
              limit(15)
            ),
            fallbackQuery: query(
              collection(db, 'supportTickets'),
              where('submittedByUid', '==', firebaseUser.uid),
              limit(25)
            ),
            sortField: 'createdAt',
            sortDirection: 'desc',
            maxItems: 15,
            onData: (list) => setSupportTickets(list),
            onError: safeErr(OperationType.LIST, 'supportTickets'),
          })
        );
      }
    } else {
      setSupportTickets([]);
    }

    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, [authReady, firebaseUser?.uid, role, initialUrlIntent.entryType, isOperatorConsoleSection]);

  // Heavy Operator / Governance streams — attached only when navigating to Console/Store/Admin/Owner tabs (plus public results on TV/Broadcast wall views)
  useEffect(() => {
    const entryType = initialUrlIntent.entryType;
    const isMinimalWallView = entryType === 'tv' || entryType === 'broadcast' || activeSection === 'tv' || activeSection === 'broadcast';
    const isPlayEntry = entryType === 'play' || role === 'user';
    const isOperatorScope = (role === 'admin' || role === 'owner') && !isPlayEntry;
    const isOwnerDirect = role === 'owner' && entryType === 'direct';

    if (!authReady || !firebaseUser) {
      setDrawSchedules([]);
      setResults([]);
      setActivityLogs([]);
      setLicenses([]);
      setBackups([]);
      return;
    }

    if (!isMinimalWallView && (!isOperatorScope || !isOperatorConsoleSection)) {
      setDrawSchedules([]);
      setResults([]);
      setActivityLogs([]);
      setLicenses([]);
      setBackups([]);
      return;
    }

    const unsubs: (() => void)[] = [];
    const safeErr = (operationType: OperationType, path: string) => (error: unknown) => {
      if (isFirestoreTransientError(error)) {
        return;
      }
      try {
        handleFirestoreError(error, operationType, path);
      } catch {
        // Non-fatal background stream error
      }
    };

    const resultsLimit = isOwnerDirect ? 25 : 15;
    unsubs.push(
      subscribeQueryWithFallback<DrawResult>({
        primaryQuery: query(
          collection(db, 'results'),
          where('visibility', '==', 'public'),
          orderBy('recordedAt', 'desc'),
          limit(resultsLimit)
        ),
        fallbackQuery: query(
          collection(db, 'results'),
          where('visibility', '==', 'public'),
          limit(40)
        ),
        sortField: 'recordedAt',
        sortDirection: 'desc',
        maxItems: resultsLimit,
        onData: (list) => setResults(list),
        onError: safeErr(OperationType.LIST, 'results'),
      })
    );

    if (isMinimalWallView || !isOperatorScope || !isOperatorConsoleSection) {
      setDrawSchedules([]);
      setActivityLogs([]);
      setLicenses([]);
      setBackups([]);
      return () => {
        unsubs.forEach((fn) => fn());
      };
    }

    unsubs.push(
      subscribeQueryWithFallback<DrawSchedule>({
        primaryQuery: query(
          collection(db, 'drawSchedules'),
          where('visibility', '==', 'public'),
          orderBy('nextRunAt', 'asc'),
          limit(15)
        ),
        fallbackQuery: query(
          collection(db, 'drawSchedules'),
          where('visibility', '==', 'public'),
          limit(30)
        ),
        sortField: 'nextRunAt',
        sortDirection: 'asc',
        maxItems: 15,
        onData: (list) => setDrawSchedules(list),
        onError: safeErr(OperationType.LIST, 'drawSchedules'),
      })
    );

    unsubs.push(
      subscribeQueryWithFallback<NotificationItem>({
        primaryQuery: query(collection(db, 'notifications'), orderBy('createdAt', 'desc'), limit(20)),
        fallbackQuery: null,
        sortField: 'createdAt',
        sortDirection: 'desc',
        maxItems: 20,
        onData: (list) => setNotifications(list),
        onError: safeErr(OperationType.LIST, 'notifications'),
      })
    );

    if (isOwnerDirect) {
      unsubs.push(
        subscribeQueryWithFallback<ActivityLog>({
          primaryQuery: query(collection(db, 'activityLogs'), orderBy('createdAt', 'desc'), limit(35)),
          fallbackQuery: null,
          sortField: 'createdAt',
          sortDirection: 'desc',
          maxItems: 35,
          onData: (list) => setActivityLogs(list),
          onError: safeErr(OperationType.LIST, 'activityLogs'),
        })
      );
      unsubs.push(
        subscribeQueryWithFallback<SoftwareLicense>({
          primaryQuery: query(collection(db, 'licenses'), orderBy('updatedAt', 'desc'), limit(30)),
          fallbackQuery: null,
          sortField: 'updatedAt',
          sortDirection: 'desc',
          maxItems: 30,
          onData: (list) => setLicenses(list),
          onError: safeErr(OperationType.LIST, 'licenses'),
        })
      );
      unsubs.push(
        subscribeQueryWithFallback<SystemBackup>({
          primaryQuery: query(collection(db, 'systemBackups'), orderBy('createdAt', 'desc'), limit(15)),
          fallbackQuery: null,
          sortField: 'createdAt',
          sortDirection: 'desc',
          maxItems: 15,
          onData: (list) => setBackups(list),
          onError: safeErr(OperationType.LIST, 'systemBackups'),
        })
      );
    }

    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, [authReady, firebaseUser?.uid, role, initialUrlIntent.entryType, isOperatorConsoleSection]);

  // Lightweight Player & Play-View Notifications listener (own alerts + global broadcasts)
  useEffect(() => {
    const entryType = initialUrlIntent.entryType;
    const isMinimalWallView = entryType === 'tv' || entryType === 'broadcast';
    const isPlayEntry = entryType === 'play' || role === 'user';
    const isOperatorScope = (role === 'admin' || role === 'owner') && !isPlayEntry;
    const coveredByConsole = isOperatorScope && isOperatorConsoleSection;

    if (!authReady || !firebaseUser || isMinimalWallView) {
      setNotifications([]);
      return;
    }
    if (coveredByConsole) return;

    let personalMap = new Map<string, NotificationItem>();
    let broadcastMap = new Map<string, NotificationItem>();
    const emitMerged = () => {
      const merged = new Map<string, NotificationItem>();
      broadcastMap.forEach((v, k) => merged.set(k, v));
      personalMap.forEach((v, k) => merged.set(k, v));
      const nowFallback = Date.now();
      const sorted = Array.from(merged.values()).sort((a, b) => {
        const aMs = a.createdAt == null ? nowFallback : toMillisSafe(a.createdAt);
        const bMs = b.createdAt == null ? nowFallback : toMillisSafe(b.createdAt);
        return bMs - aMs;
      });
      setNotifications(sorted.slice(0, 20));
    };

    const safeErr = (operationType: OperationType, path: string) => (error: unknown) => {
      if (isFirestoreTransientError(error)) {
        return;
      }
      try {
        handleFirestoreError(error, operationType, path);
      } catch {
        // Non-fatal background stream error
      }
    };

    const unsubPersonal = subscribeQueryWithFallback<NotificationItem>({
      primaryQuery: query(
        collection(db, 'notifications'),
        where('userId', '==', firebaseUser.uid),
        orderBy('createdAt', 'desc'),
        limit(15)
      ),
      fallbackQuery: query(
        collection(db, 'notifications'),
        where('userId', '==', firebaseUser.uid),
        limit(25)
      ),
      sortField: 'createdAt',
      sortDirection: 'desc',
      maxItems: 15,
      onData: (list) => {
        personalMap = new Map(list.map((item) => [item.id, item]));
        emitMerged();
      },
      onError: safeErr(OperationType.LIST, 'notifications'),
    });

    const unsubBroadcast = subscribeQueryWithFallback<NotificationItem>({
      primaryQuery: query(
        collection(db, 'notifications'),
        where('scope', '==', 'broadcast'),
        orderBy('createdAt', 'desc'),
        limit(8)
      ),
      fallbackQuery: query(
        collection(db, 'notifications'),
        where('scope', '==', 'broadcast'),
        limit(15)
      ),
      sortField: 'createdAt',
      sortDirection: 'desc',
      maxItems: 8,
      onData: (list) => {
        broadcastMap = new Map(list.map((item) => [item.id, item]));
        emitMerged();
      },
      onError: safeErr(OperationType.LIST, 'notifications'),
    });

    return () => {
      unsubPersonal();
      unsubBroadcast();
    };
  }, [authReady, firebaseUser?.uid, role, initialUrlIntent.entryType, isOperatorConsoleSection]);

  // Isolated Wallet Topups listener (only active on Console/Store/Admin/Owner tabs)
  useEffect(() => {
    const entryType = initialUrlIntent.entryType;
    if (
      !authReady ||
      !firebaseUser ||
      !isOperatorConsoleSection ||
      entryType === 'play' ||
      entryType === 'tv' ||
      entryType === 'broadcast' ||
      (role !== 'owner' && role !== 'admin')
    ) {
      setWalletTopups([]);
      return;
    }

    const q =
      role === 'owner'
        ? query(collection(db, 'walletTopups'), orderBy('createdAt', 'desc'), limit(40))
        : profile?.clientId
          ? query(
              collection(db, 'walletTopups'),
              where('clientId', '==', profile.clientId),
              orderBy('createdAt', 'desc'),
              limit(25)
            )
          : null;

    if (!q) {
      setWalletTopups([]);
      return;
    }

    const fallbackQ =
      role !== 'owner' && profile?.clientId
        ? query(collection(db, 'walletTopups'), where('clientId', '==', profile.clientId), limit(45))
        : null;

    const unsub = subscribeQueryWithFallback<WalletTopup>({
      primaryQuery: q,
      fallbackQuery: fallbackQ,
      sortField: 'createdAt',
      sortDirection: 'desc',
      maxItems: role === 'owner' ? 40 : 25,
      onData: (list) => setWalletTopups(list),
      onError: () => undefined,
    });
    return () => unsub();
  }, [authReady, firebaseUser?.uid, role, profile?.clientId, initialUrlIntent.entryType, isOperatorConsoleSection]);

  const scheduleCooldownRef = useRef<Map<string, number>>(new Map());

  // Automatically launch enabled autoLaunch drawSchedules when nextRunAt arrives (Owner direct console only)
  useEffect(() => {
    if (
      !authReady ||
      !firebaseUser ||
      !profile ||
      dataLoading ||
      role !== 'owner' ||
      initialUrlIntent.entryType !== 'direct'
    ) {
      return;
    }

    const toMs = (val: unknown): number | null => {
      if (!val) return null;
      if (val instanceof Date) return Number.isNaN(val.getTime()) ? null : val.getTime();
      if (typeof val === 'string' || typeof val === 'number') {
        const ms = new Date(val).getTime();
        return Number.isNaN(ms) ? null : ms;
      }
      if (typeof val === 'object' && val !== null && 'toDate' in val) {
        const d = (val as { toDate: () => Date }).toDate();
        return Number.isNaN(d.getTime()) ? null : d.getTime();
      }
      if (typeof val === 'object' && val !== null && 'seconds' in val) {
        return (val as { seconds: number }).seconds * 1000;
      }
      return null;
    };

    const checkSchedules = async () => {
      const nowMs = getSyncedNowMs();
      for (const sch of drawSchedules) {
        if (!sch.isEnabled || !sch.autoLaunch) continue;
        const nextMs = toMs(sch.nextRunAt);
        if (!nextMs || nextMs > nowMs) continue;
        const lastAttempt = scheduleCooldownRef.current.get(sch.id) ?? 0;
        if (nowMs - lastAttempt < 45_000) continue;
        const lastTriggeredMs = sch.lastTriggeredAt ? Date.parse(sch.lastTriggeredAt) : NaN;
        if (!Number.isNaN(lastTriggeredMs) && nowMs - lastTriggeredMs < 45_000) continue;

        scheduleCooldownRef.current.set(sch.id, nowMs);
        try {
          const drawId = await triggerDrawFromSchedule(profile, sch, 'live');
          playSoundCue('draw_start', { dedupeKey: `auto-sched-${drawId}` });
        } catch {
          // Non-fatal: retry cleanly on next cycle
        }
      }
    };

    void checkSchedules();
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void checkSchedules();
    }, 30_000);
    const onWake = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void checkSchedules();
    };
    window.addEventListener('focus', onWake);
    window.addEventListener('online', onWake);
    document.addEventListener('visibilitychange', onWake);

    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onWake);
      window.removeEventListener('online', onWake);
      document.removeEventListener('visibilitychange', onWake);
    };
  }, [authReady, firebaseUser, profile, dataLoading, role, initialUrlIntent.entryType, drawSchedules]);

  // Let Firestore manage native stream reconnection automatically without forced enableNetwork toggles

  // Keep refs updated for active sequential ball drawing
  const drawsLatestRef = useRef(draws);
  drawsLatestRef.current = draws;
  const profileLatestRef = useRef(profile);
  profileLatestRef.current = profile;

  const toMsShared = useCallback((val: unknown): number | null => {
    if (!val) return null;
    if (val instanceof Date) return Number.isNaN(val.getTime()) ? null : val.getTime();
    if (typeof val === 'string' || typeof val === 'number') {
      const ms = new Date(val).getTime();
      return Number.isNaN(ms) ? null : ms;
    }
    if (typeof val === 'object' && val !== null && 'toDate' in val) {
      const d = (val as { toDate: () => Date }).toDate();
      return Number.isNaN(d.getTime()) ? null : d.getTime();
    }
    if (typeof val === 'object' && val !== null && 'seconds' in val) {
      return (val as { seconds: number }).seconds * 1000;
    }
    return null;
  }, []);

  const manualAutoPlayDrawIdRef = useRef<string | null>(null);

  const startAutoPlay = useCallback(
    (draw: DrawRecord) => {
      if (
        !draw ||
        draw.status === 'completed' ||
        draw.status === 'cancelled' ||
        draw.drawnNumbers.length >= 20
      ) {
        return;
      }
      const hasCommittedBets =
        (draw.totalTickets ?? 0) > 0 ||
        publicBetFeed.some(
          (f) => (f.drawId === draw.id || f.drawCode === draw.drawCode) && f.status !== 'Voided'
        ) ||
        tickets.some(
          (t) => (t.drawId === draw.id || t.drawCode === draw.drawCode) && t.status !== 'voided'
        );
      if (!hasCommittedBets && draw.drawnNumbers.length === 0) {
        return;
      }
      manualAutoPlayDrawIdRef.current = draw.id;
      setAutoPlayDrawId(draw.id);
    },
    [publicBetFeed, tickets]
  );

  const stopAutoPlay = useCallback(() => {
    manualAutoPlayDrawIdRef.current = null;
    setAutoPlayDrawId(null);
  }, []);

  const playOrResumeDraw = useCallback(
    async (explicitDraw?: DrawRecord | null) => {
      const actor = profileLatestRef.current;
      if (!actor) return;
      unlockAudioContext();

      if (autoPlayDrawId && (!explicitDraw || explicitDraw.id === autoPlayDrawId)) {
        manualAutoPlayDrawIdRef.current = null;
        setAutoPlayDrawId(null);
        return;
      }

      const targetCid =
        explicitDraw?.clientId ||
        initialUrlIntent.clientId ||
        actor.clientId ||
        clients[0]?.id ||
        'client-nexaplay-hq';

      const candidate =
        explicitDraw &&
        (explicitDraw.status === 'live' || explicitDraw.status === 'scheduled') &&
        explicitDraw.drawnNumbers.length < 20
          ? explicitDraw
          : drawsLatestRef.current.find(
              (d) =>
                d.clientId === targetCid &&
                (d.status === 'live' || d.status === 'scheduled') &&
                d.drawnNumbers.length < 20
            );

      if (candidate) {
        manualAutoPlayDrawIdRef.current = candidate.id;
        setAutoPlayDrawId(candidate.id);
        return;
      }

      const dateTag = new Date().toISOString().slice(2, 10).replace(/-/g, '');
      const randSuffix = Math.floor(100 + Math.random() * 899);
      const drawCode = `NXP-${dateTag}-${randSuffix}`;
      const createdId = await createNewDraw(actor, {
        title: 'NexaPlay Keno 1–80',
        drawCode,
        clientId: targetCid,
        countdownSeconds: 60,
        status: 'live',
        ifNoneOpen: true,
      });
      playSoundCue('draw_start', { dedupeKey: `draw-start-${createdId}` });
      announceGameStart({ drawCode, dedupeKey: `voice-start-${createdId}` });
      manualAutoPlayDrawIdRef.current = createdId;
      setAutoPlayDrawId(createdId);
    },
    [autoPlayDrawId, initialUrlIntent.clientId, clients]
  );

  // Clear autoPlayDrawId immediately once the active draw finishes or is cancelled
  useEffect(() => {
    if (!autoPlayDrawId) return;
    const tracked = draws.find((d) => d.id === autoPlayDrawId);
    if (
      tracked &&
      (tracked.status === 'completed' ||
        tracked.status === 'cancelled' ||
        tracked.drawnNumbers.length >= 20)
    ) {
      if (manualAutoPlayDrawIdRef.current === tracked.id) {
        manualAutoPlayDrawIdRef.current = null;
      }
      setAutoPlayDrawId(null);
    }
  }, [autoPlayDrawId, draws]);

  // Start countdown & sequential 20-ball system draw when real bets exist, resume stalled draws, & heal unstuck 20/20 completions
  const autoZeroDrawIdsRef = useRef<Set<string>>(new Set());
  const healedCompletionIdsRef = useRef<Map<string, number>>(new Map());
  const healedSixtyDrawIdsRef = useRef<Map<string, number>>(new Map());
  const [autoZeroRetryTick, setAutoZeroRetryTick] = useState(0);
  useEffect(() => {
    if (
      !autoLoopEnabled ||
      !autoCallOnZero ||
      !authReady ||
      !firebaseUser ||
      !profile ||
      dataLoading ||
      autoPlayDrawId ||
      settings.maintenanceMode
    ) {
      return;
    }

    const targetCid = initialUrlIntent.clientId || profile.clientId || clients[0]?.id;

    // Only self-heal draws that reached 20 balls AND actually have committed player tickets
    const stalledFullDraw = draws.find(
      (d) =>
        (!targetCid || d.clientId === targetCid) &&
        d.status !== 'completed' &&
        d.status !== 'cancelled' &&
        d.drawnNumbers.length >= 20 &&
        (d.totalTickets ?? 0) > 0
    );
    if (stalledFullDraw) {
      const nowMs = Date.now();
      const lastHealTry = healedCompletionIdsRef.current.get(stalledFullDraw.id) ?? 0;
      if (nowMs - lastHealTry > 4_000) {
        healedCompletionIdsRef.current.set(stalledFullDraw.id, nowMs);
        void completeAndVerifyDraw(profile, stalledFullDraw).catch(() => undefined);
      }
      return;
    }

    const hasActiveRoundBets = (d: DrawRecord) => {
      if ((d.totalTickets ?? 0) > 0) return true;
      const hasFeed = publicBetFeed.some(
        (f) => (f.drawId === d.id || f.drawCode === d.drawCode) && f.status !== 'Voided'
      );
      if (hasFeed) return true;
      return tickets.some(
        (t) => (t.drawId === d.id || t.drawCode === d.drawCode) && t.status !== 'voided'
      );
    };

    const candidateDraws = draws
      .filter(
        (d) =>
          (!targetCid || d.clientId === targetCid) &&
          (d.status === 'live' || d.status === 'scheduled') &&
          d.drawnNumbers.length < 20 &&
          hasActiveRoundBets(d)
      )
      .sort((a, b) => {
        const aMid = a.drawnNumbers.length > 0 ? 1 : 0;
        const bMid = b.drawnNumbers.length > 0 ? 1 : 0;
        if (aMid !== bMid) return bMid - aMid;
        const aBets = (a.totalTickets ?? 0) > 0 ? 1 : 0;
        const bBets = (b.totalTickets ?? 0) > 0 ? 1 : 0;
        if (aBets !== bBets) return bBets - aBets;
        if (a.status !== b.status) return a.status === 'live' ? -1 : 1;
        return 0;
      });

    // Strict guard: NEVER auto-start or auto-resume a 1–20 draw unless real players booked numbers 1–80
    const openDraw = candidateDraws.find((d) => (d.totalTickets ?? 0) > 0);
    if (!openDraw) return;

    if (openDraw.drawnNumbers.length > 0) {
      autoZeroDrawIdsRef.current.add(openDraw.id);
      setAutoPlayDrawId(openDraw.id);
      return;
    }

    // Strict guard: never auto-start a draw if zero players are playing or scheduledAt is missing
    if ((openDraw.totalTickets ?? 0) <= 0 || !openDraw.scheduledAt) return;

    const targetMs = getRoundTargetMs(openDraw, true);
    if (!targetMs) return;

    // Heal any legacy or stale-clock live draw back to an exact 60s countdown before drawing ball #1
    const nowBeforeHeal = getSyncedNowMs();
    const rawSchedMs = toMsShared(openDraw.scheduledAt);
    const rawUpdatedMs = toMsShared(openDraw.updatedAt);
    const isStaleFirstBetSched =
      openDraw.totalTickets === 1 &&
      rawUpdatedMs !== null &&
      (!rawSchedMs || rawSchedMs < rawUpdatedMs + 45_000);
    if (
      (profile.role === 'admin' || profile.role === 'owner') &&
      (targetMs - nowBeforeHeal > 62_000 || isStaleFirstBetSched)
    ) {
      const lastSixtyTry = healedSixtyDrawIdsRef.current.get(openDraw.id) ?? 0;
      if (Date.now() - lastSixtyTry > 10_000) {
        healedSixtyDrawIdsRef.current.set(openDraw.id, Date.now());
        const clampedTargetMs = isStaleFirstBetSched && rawUpdatedMs
          ? rawUpdatedMs + 60_000
          : nowBeforeHeal + 60_000;
        void updateDoc(doc(db, 'draws', openDraw.id), {
          countdownSeconds: 60,
          scheduledAt: Timestamp.fromDate(new Date(clampedTargetMs)),
          updatedAt: serverTimestamp(),
        }).catch(() => undefined);
      }
    }

    let retryTimerId: number | undefined;
    const triggerNowIfReady = () => {
      const now = getSyncedNowMs();
      if (now >= targetMs) {
        const alreadyTried = autoZeroDrawIdsRef.current.has(openDraw.id);
        if (!alreadyTried || now >= targetMs + 2_500) {
          autoZeroDrawIdsRef.current.add(openDraw.id);
          setAutoPlayDrawId(openDraw.id);
          return true;
        }
        // Schedule retry cleanly so a brief race right after 00:00 can never deadlock Ball #1
        if (retryTimerId !== undefined) window.clearTimeout(retryTimerId);
        retryTimerId = window.setTimeout(() => {
          setAutoZeroRetryTick((t) => t + 1);
        }, Math.max(250, targetMs + 2_550 - now));
        return true;
      }
      return false;
    };

    if (triggerNowIfReady()) {
      return () => {
        if (retryTimerId !== undefined) window.clearTimeout(retryTimerId);
      };
    }

    const delayMs = Math.max(50, targetMs - getSyncedNowMs() + 40);
    const timer = window.setTimeout(() => {
      triggerNowIfReady();
    }, delayMs);
    const onWakeCheck = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      triggerNowIfReady();
    };
    window.addEventListener('focus', onWakeCheck);
    document.addEventListener('visibilitychange', onWakeCheck);

    return () => {
      window.clearTimeout(timer);
      if (retryTimerId !== undefined) window.clearTimeout(retryTimerId);
      window.removeEventListener('focus', onWakeCheck);
      document.removeEventListener('visibilitychange', onWakeCheck);
    };
  }, [
    autoLoopEnabled,
    autoCallOnZero,
    authReady,
    firebaseUser,
    profile,
    dataLoading,
    autoPlayDrawId,
    settings.maintenanceMode,
    draws,
    publicBetFeed,
    tickets,
    initialUrlIntent.clientId,
    clients,
    clockSyncRevision,
    autoZeroRetryTick,
  ]);

  // Autonomously ensure an open round always exists on every branch (after each completed draw or initial load)
  const autoOpenAttemptRef = useRef<{ inFlight: boolean; lastAttemptAt: number; failCount: number }>({
    inFlight: false,
    lastAttemptAt: 0,
    failCount: 0,
  });
  const [autoOpenRetryTick, setAutoOpenRetryTick] = useState(0);
  useEffect(() => {
    if (
      !autoLoopEnabled ||
      !authReady ||
      !firebaseUser ||
      !profile ||
      dataLoading ||
      autoPlayDrawId ||
      settings.maintenanceMode
    ) {
      return;
    }
    const targetCid = initialUrlIntent.clientId || profile.clientId || clients[0]?.id;
    if (!targetCid) return;
    const branchNode = clients.find((c) => c.id === targetCid);
    if (!branchNode || branchNode.status !== 'active') return;

    const branchDraws = draws.filter((d) => d.clientId === targetCid);
    const hasOpenPlayableDraw = branchDraws.some(
      (d) => (d.status === 'live' || d.status === 'scheduled') && d.drawnNumbers.length < 20
    );
    if (hasOpenPlayableDraw) {
      autoOpenAttemptRef.current.failCount = 0;
      return;
    }

    if (autoOpenAttemptRef.current.inFlight) return;
    if (autoOpenAttemptRef.current.failCount >= 4) return;
    const minGapMs =
      autoOpenAttemptRef.current.failCount === 0
        ? 4_000
        : Math.min(60_000, 5_000 * Math.pow(2, autoOpenAttemptRef.current.failCount));
    const sinceLastAttempt = Date.now() - autoOpenAttemptRef.current.lastAttemptAt;
    if (sinceLastAttempt < minGapMs) {
      const retryTimer = window.setTimeout(() => {
        setAutoOpenRetryTick((t) => t + 1);
      }, minGapMs - sinceLastAttempt + 50);
      return () => window.clearTimeout(retryTimer);
    }

    const latestCompleted = branchDraws.find(
      (d) => d.status === 'completed' || d.drawnNumbers.length >= 20
    );
    const completedAtMs = toMsShared(latestCompleted?.completedAt || latestCompleted?.updatedAt);
    const elapsedSinceComplete = completedAtMs ? getSyncedNowMs() - completedAtMs : 99_999;
    const waitAfterCompleteMs =
      completedAtMs && elapsedSinceComplete >= -2_000 && elapsedSinceComplete < 7_200
        ? Math.max(150, Math.min(7_200, 7_200 - elapsedSinceComplete))
        : 150;

    const timerId = window.setTimeout(() => {
      if (autoOpenAttemptRef.current.inFlight) return;
      autoOpenAttemptRef.current.inFlight = true;
      autoOpenAttemptRef.current.lastAttemptAt = Date.now();
      const dateTag = new Date().toISOString().slice(2, 10).replace(/-/g, '');
      const randSuffix = Math.floor(100 + Math.random() * 899);
      const drawCode = `NXP-${dateTag}-${randSuffix}`;
      void createNewDraw(profile, {
        title: 'NexaPlayKeno 1–80',
        drawCode,
        clientId: targetCid,
        countdownSeconds: 60,
        status: 'live',
        ifNoneOpen: true,
      })
        .then((newId) => {
          autoOpenAttemptRef.current.failCount = 0;
          playSoundCue('draw_start', { dedupeKey: `auto-next-${newId}` });
        })
        .catch(() => {
          autoOpenAttemptRef.current.failCount += 1;
        })
        .finally(() => {
          autoOpenAttemptRef.current.inFlight = false;
          if (autoOpenAttemptRef.current.failCount > 0 && autoOpenAttemptRef.current.failCount < 4) {
            const backoff = Math.min(60_000, 5_000 * Math.pow(2, autoOpenAttemptRef.current.failCount));
            window.setTimeout(() => {
              setAutoOpenRetryTick((t) => t + 1);
            }, backoff);
          }
        });
    }, waitAfterCompleteMs);

    return () => window.clearTimeout(timerId);
  }, [
    autoLoopEnabled,
    authReady,
    firebaseUser,
    profile,
    dataLoading,
    autoPlayDrawId,
    settings.maintenanceMode,
    settings.autoAdvanceSeconds,
    draws,
    clients,
    initialUrlIntent.clientId,
    toMsShared,
    autoOpenRetryTick,
  ]);

  // Centralized sequential Auto-Play ball caller (works seamlessly on EVERY link including player & TV Play links)
  const lastSelfStepRef = useRef<{ drawId: string; completedAtMs: number }>({
    drawId: '',
    completedAtMs: 0,
  });
  const drawStartedAtRef = useRef<{ drawId: string; startedAtMs: number }>({
    drawId: '',
    startedAtMs: 0,
  });

  useEffect(() => {
    if (!autoPlayDrawId || !authReady || !firebaseUser) {
      return;
    }

    let cancelled = false;
    let timerId: number | undefined;
    let consecutiveFailures = 0;

    const scheduleNext = (delayMs: number) => {
      if (cancelled) return;
      timerId = window.setTimeout(() => {
        void step();
      }, delayMs);
    };

    const step = async () => {
      if (cancelled) return;
      const actor = profileLatestRef.current;
      const latestDraw = drawsLatestRef.current.find((d) => d.id === autoPlayDrawId);
      if (
        !actor ||
        !latestDraw ||
        latestDraw.status === 'completed' ||
        latestDraw.status === 'cancelled' ||
        latestDraw.drawnNumbers.length >= 20 ||
        (latestDraw.drawnNumbers.length === 0 &&
          (latestDraw.totalTickets ?? 0) <= 0 &&
          manualAutoPlayDrawIdRef.current !== latestDraw.id)
      ) {
        setAutoPlayDrawId(null);
        return;
      }

      // Hard server-clock lock: NEVER draw ball #1 before the full 60-second countdown hits 00:00
      if (latestDraw.drawnNumbers.length === 0 && manualAutoPlayDrawIdRef.current !== latestDraw.id) {
        const lockTargetMs = getRoundTargetMs(latestDraw, true);
        if (!lockTargetMs || getSyncedNowMs() < lockTargetMs) {
          setAutoPlayDrawId(null);
          return;
        }
      }

      // Track start timestamp of Ball #1 so 20 balls strictly span >= 40 seconds (2s x 20 = 40s)
      if (drawStartedAtRef.current.drawId !== latestDraw.id) {
        const existingDrawnCount = latestDraw.drawnNumbers.length;
        const estimatedStartMs = Date.now() - existingDrawnCount * 2000;
        drawStartedAtRef.current = {
          drawId: latestDraw.id,
          startedAtMs: estimatedStartMs,
        };
      }

      const targetCycleMs = Math.max(2000, Math.round(Math.max(2.0, autoPlayIntervalSec) * 1000));
      const paceFloorMs = targetCycleMs;
      const sameSelfTabRecent =
        lastSelfStepRef.current.drawId === latestDraw.id &&
        lastSelfStepRef.current.completedAtMs > 0;
      const lastUpdMs = toMsShared(latestDraw.updatedAt);
      const elapsedSinceUpd = lastUpdMs ? Date.now() - lastUpdMs : 9999;
      if (
        latestDraw.drawnNumbers.length > 0 &&
        !sameSelfTabRecent &&
        lastUpdMs &&
        elapsedSinceUpd >= 0 &&
        elapsedSinceUpd < paceFloorMs
      ) {
        scheduleNext(Math.max(100, targetCycleMs - elapsedSinceUpd));
        return;
      }
      if (sameSelfTabRecent && latestDraw.drawnNumbers.length > 0) {
        const elapsedSinceSelf = Date.now() - lastSelfStepRef.current.completedAtMs;
        if (elapsedSinceSelf < targetCycleMs) {
          scheduleNext(Math.max(80, targetCycleMs - elapsedSinceSelf));
          return;
        }
      }

      // Strict 40-second round floor: Ball #20 waits until >= 38s have passed so 20/20 settles at >= 40s
      if (latestDraw.drawnNumbers.length === 19) {
        const remainingTo40s = drawStartedAtRef.current.startedAtMs + 38_000 - Date.now();
        if (remainingTo40s > 50) {
          scheduleNext(remainingTo40s);
          return;
        }
      }

      const stepStartedMs = Date.now();
      try {
        const nextLen = latestDraw.drawnNumbers.length + 1;
        const res = await drawNextBallForLiveDraw(actor, latestDraw);
        if (cancelled) return;
        const completedNowMs = Date.now();
        lastSelfStepRef.current = { drawId: latestDraw.id, completedAtMs: completedNowMs };
        consecutiveFailures = 0;
        playSoundCue(res.completed ? 'winner' : 'ball', {
          dedupeKey: `cue-ball-${latestDraw.id}-${nextLen}`,
        });
        announceBallNumber(res.numberDrawn, {
          totalDrawn: nextLen,
          completed: res.completed,
          totalPayoutCards: res.totalPayoutCards,
          dedupeKey: `voice-ball-${latestDraw.id}-${nextLen}`,
        });
        if (res.completed) {
          setAutoPlayDrawId(null);
          return;
        }
        // Always hold a full 2.0s cycle per ball (subtracting at most 100ms for smooth handoff, never below 1.9s)
        const apiElapsedMs = completedNowMs - stepStartedMs;
        scheduleNext(Math.max(1900, targetCycleMs - Math.min(apiElapsedMs, 100)));
      } catch (err) {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : '';
        if (
          msg.includes('Countdown 60s still running') ||
          msg.includes('Waiting for players to bet')
        ) {
          setAutoPlayDrawId(null);
          if (msg.includes('Countdown 60s still running')) {
            window.setTimeout(() => {
              setAutoZeroRetryTick((t) => t + 1);
            }, 2000);
          }
          return;
        }
        consecutiveFailures += 1;
        if (consecutiveFailures <= 4) {
          scheduleNext(750);
          return;
        }
        autoZeroDrawIdsRef.current.delete(latestDraw.id);
        setAutoPlayDrawId(null);
        // Self-heal stalled rounds automatically after brief mobile/network hiccups
        window.setTimeout(() => {
          setAutoZeroRetryTick((t) => t + 1);
        }, 3000);
      }
    };

    void step();

    return () => {
      cancelled = true;
      if (timerId !== undefined) window.clearTimeout(timerId);
    };
  }, [autoPlayDrawId, autoPlayIntervalSec, authReady, firebaseUser, toMsShared]);

  // Auto-claim own pending tickets & self-heal any orphaned active tickets on completed draws
  const claimedDrawIdsRef = useRef<Set<string>>(new Set());
  const healedOperatorDrawIdsRef = useRef<Set<string>>(new Set());
  const claimRetryAttemptsRef = useRef<Record<string, number>>({});
  const healRetryAttemptsRef = useRef<Record<string, number>>({});
  const claimRetryTimersRef = useRef<Record<string, number>>({});
  const [claimRetryTick, setClaimRetryTick] = useState(0);

  const missingDrawFetchRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const triggerReconnectClaim = () => {
      claimRetryAttemptsRef.current = {};
      healRetryAttemptsRef.current = {};
      claimedDrawIdsRef.current.clear();
      healedOperatorDrawIdsRef.current.clear();
      missingDrawFetchRef.current.clear();
      setClaimRetryTick((t) => t + 1);
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') triggerReconnectClaim();
    };
    window.addEventListener('online', triggerReconnectClaim);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('online', triggerReconnectClaim);
      document.removeEventListener('visibilitychange', handleVisibility);
      Object.values(claimRetryTimersRef.current).forEach((tid) => window.clearTimeout(tid));
      claimRetryTimersRef.current = {};
    };
  }, []);

  useEffect(() => {
    if (!authReady || !firebaseUser || !profile) return;
    const completedByDrawId = new Map<string, DrawRecord>();
    const knownDrawIds = new Set<string>();
    for (const d of draws) {
      knownDrawIds.add(d.id);
      if (d.status === 'completed' && d.drawnNumbers.length >= 20) {
        completedByDrawId.set(d.id, d);
      }
    }
    const pendingOwnDrawIds = new Set<string>();
    const pendingAllDrawIds = new Set<string>();
    const missingDrawIds = new Set<string>();
    for (const t of tickets) {
      const needsSettleOrCredit =
        t.status === 'active' ||
        (t.status === 'evaluated' && (t.payoutCards ?? 0) > 0 && !t.autoCredited);
      if (!needsSettleOrCredit) continue;
      if (completedByDrawId.has(t.drawId)) {
        pendingAllDrawIds.add(t.drawId);
        if (t.userId === profile.uid) {
          pendingOwnDrawIds.add(t.drawId);
        }
      } else if (!knownDrawIds.has(t.drawId) && !missingDrawFetchRef.current.has(t.drawId)) {
        missingDrawIds.add(t.drawId);
      }
    }

    const isOperatorScope =
      (role === 'owner' || role === 'admin') && initialUrlIntent.entryType !== 'play';

    // Fetch any completed draws that fell outside the live draws snapshot so no win is ever skipped
    missingDrawIds.forEach((drawId) => {
      missingDrawFetchRef.current.add(drawId);
      void getDrawById(drawId)
        .then((fetched) => {
          if (!fetched || fetched.status !== 'completed' || fetched.drawnNumbers.length < 20) {
            return;
          }
          void claimCompletedRoundOwnTickets(profile, fetched).catch(() => {
            missingDrawFetchRef.current.delete(drawId);
          });
          if (isOperatorScope) {
            void healCompletedDrawPendingTickets(profile, fetched).catch(() => {
              missingDrawFetchRef.current.delete(drawId);
            });
          }
        })
        .catch(() => {
          missingDrawFetchRef.current.delete(drawId);
        });
    });

    pendingOwnDrawIds.forEach((drawId) => {
      if (claimedDrawIdsRef.current.has(drawId)) return;
      claimedDrawIdsRef.current.add(drawId);
      const drawObj = completedByDrawId.get(drawId);
      if (!drawObj) return;
      void claimCompletedRoundOwnTickets(profile, drawObj)
        .then(() => {
          delete claimRetryAttemptsRef.current[drawId];
        })
        .catch(() => {
          claimedDrawIdsRef.current.delete(drawId);
          const attempts = (claimRetryAttemptsRef.current[drawId] ?? 0) + 1;
          claimRetryAttemptsRef.current[drawId] = attempts;
          const retryDelayMs = Math.min(30_000, 2000 * attempts);
          if (!claimRetryTimersRef.current[`own:${drawId}`]) {
            claimRetryTimersRef.current[`own:${drawId}`] = window.setTimeout(() => {
              delete claimRetryTimersRef.current[`own:${drawId}`];
              setClaimRetryTick((t) => t + 1);
            }, retryDelayMs);
          }
        });
    });

    if (isOperatorScope) {
      pendingAllDrawIds.forEach((drawId) => {
        if (healedOperatorDrawIdsRef.current.has(drawId)) return;
        healedOperatorDrawIdsRef.current.add(drawId);
        const drawObj = completedByDrawId.get(drawId);
        if (!drawObj) return;
        void healCompletedDrawPendingTickets(profile, drawObj)
          .then(() => {
            delete healRetryAttemptsRef.current[drawId];
          })
          .catch(() => {
            healedOperatorDrawIdsRef.current.delete(drawId);
            const attempts = (healRetryAttemptsRef.current[drawId] ?? 0) + 1;
            healRetryAttemptsRef.current[drawId] = attempts;
            const retryDelayMs = Math.min(30_000, 2500 * attempts);
            if (!claimRetryTimersRef.current[`heal:${drawId}`]) {
              claimRetryTimersRef.current[`heal:${drawId}`] = window.setTimeout(() => {
                delete claimRetryTimersRef.current[`heal:${drawId}`];
                setClaimRetryTick((t) => t + 1);
              }, retryDelayMs);
            }
          });
      });
    }
  }, [authReady, firebaseUser, profile, role, initialUrlIntent.entryType, draws, tickets, claimRetryTick]);

  const signOutUser = useCallback(async () => {
    setAdminUnlocked(false);
    setNewTicketModalOpen(false);
    setAccountModalOpen(false);
    setAutoPlayDrawId(null);
    setSectionHistory([]);
    await authSignOut();
    setActiveSectionState(initialUrlIntent.section);
  }, [authSignOut, initialUrlIntent.section]);

  const activeClient = useMemo(() => {
    if (initialUrlIntent.clientId) {
      return clients.find((c) => c.id === initialUrlIntent.clientId) || clients[0] || null;
    }
    if (profile?.clientId) {
      const matched = clients.find((c) => c.id === profile.clientId);
      if (matched) return matched;
    }
    return clients[0] || null;
  }, [clients, initialUrlIntent.clientId, profile?.clientId]);

  const value = useMemo<NexaPlayContextValue>(
    () => ({
      firebaseUser,
      profile,
      role,
      authReady,
      authLoading,
      authError,
      authErrorCode,
      clearAuthError,
      activeSection,
      setActiveSection,
      goBack,
      canGoBack,
      homeSection,
      selectedTicketForPrint,
      setSelectedTicketForPrint,
      signInWithGoogle,
      signInWithPhonePassword,
      registerWithPhonePassword,
      signOutUser,
      retryAuthSync,
      draws,
      drawSchedules,
      results,
      tickets,
      users,
      clients,
      activeClient,
      targetClientId: initialUrlIntent.clientId,
      linkEntryType: initialUrlIntent.entryType,
      explicitAdminRequested: initialUrlIntent.explicitAdmin,
      walletTopups,
      publicBetFeed,
      licenses,
      notifications,
      activityLogs,
      supportTickets,
      backups,
      settings,
      dataLoading,
      adminUnlocked,
      setAdminUnlocked,
      playerPreviewMode,
      setPlayerPreviewMode,
      newTicketModalOpen,
      setNewTicketModalOpen,
      verifyTicketParam,
      setVerifyTicketParam,
      refreshSignal,
      triggerRefresh,
      autoLoopEnabled,
      autoCallOnZero,
      autoPlayDrawId,
      autoPlayIntervalSec,
      setAutoPlayIntervalSec,
      startAutoPlay,
      stopAutoPlay,
      playOrResumeDraw,
      accountModalOpen,
      accountModalTab,
      openAccountModal,
      closeAccountModal,
    }),
    [
      firebaseUser,
      profile,
      role,
      authReady,
      authLoading,
      authError,
      authErrorCode,
      clearAuthError,
      activeSection,
      setActiveSection,
      goBack,
      canGoBack,
      homeSection,
      selectedTicketForPrint,
      signInWithGoogle,
      signInWithPhonePassword,
      registerWithPhonePassword,
      signOutUser,
      retryAuthSync,
      draws,
      drawSchedules,
      results,
      tickets,
      users,
      clients,
      activeClient,
      initialUrlIntent.clientId,
      initialUrlIntent.entryType,
      initialUrlIntent.explicitAdmin,
      walletTopups,
      publicBetFeed,
      licenses,
      notifications,
      activityLogs,
      supportTickets,
      backups,
      settings,
      dataLoading,
      adminUnlocked,
      playerPreviewMode,
      newTicketModalOpen,
      verifyTicketParam,
      refreshSignal,
      triggerRefresh,
      autoPlayDrawId,
      autoPlayIntervalSec,
      startAutoPlay,
      stopAutoPlay,
      playOrResumeDraw,
      accountModalOpen,
      accountModalTab,
      openAccountModal,
      closeAccountModal,
    ]
  );

  return <NexaPlayContext.Provider value={value}>{children}</NexaPlayContext.Provider>;
}

export function useNexaPlay(): NexaPlayContextValue {
  const ctx = useContext(NexaPlayContext);
  if (!ctx) throw new Error('useNexaPlay must be used inside NexaPlayProvider');
  return ctx;
}
