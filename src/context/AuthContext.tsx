import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  User,
  createUserWithEmailAndPassword,
  getRedirectResult,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updateProfile,
} from 'firebase/auth';
import {
  extractPhoneFromAuthEmail,
  formatEthiopianLocalPhone,
  formatPhoneDisplay,
  isSyntheticPhoneEmail,
  phoneToAuthEmail,
  validateAccountPassword,
  validateEthiopianPhone,
} from '../lib/phoneAuth';
import {
  BOOTSTRAPPED_OWNER_EMAIL,
  auth,
  authPersistenceReady,
  getUserById,
  googleAuthProvider,
  isFirestoreOfflineError,
  isFirestoreTransientError,
  testConnection,
} from '../services/db';
import {
  ensurePlatformInitialized,
  logActivity,
  syncUserOnSignIn,
} from '../services/nexaplayService';
import { UserProfile, UserRole } from '../types/nexaplay';

interface AuthContextValue {
  user: User | null;
  firebaseUser: User | null;
  profile: UserProfile | null;
  role: UserRole;
  authReady: boolean;
  authLoading: boolean;
  authError: string | null;
  authErrorCode: string | null;
  clearAuthError: () => void;
  signInWithGoogle: () => Promise<void>;
  signInWithPhonePassword: (phone: string, password: string) => Promise<void>;
  registerWithPhonePassword: (phone: string, password: string) => Promise<void>;
  signOutUser: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  retryAuthSync: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

const PROFILE_CACHE_KEY = 'nxp_profile_cache_v1';
const PROFILE_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const LAST_PHONE_STORAGE_KEY = 'nxp_last_phone_v1';

function saveRememberedPhone(rawPhone: string): void {
  try {
    const local = formatEthiopianLocalPhone(rawPhone);
    if (/^0[79]\d{8}$/.test(local)) {
      window.localStorage.setItem(LAST_PHONE_STORAGE_KEY, local);
    }
  } catch {
    // Ignore storage unavailability
  }
}

interface CachedProfileEntry {
  uid: string;
  profile: UserProfile;
  resolvedRole: UserRole;
  savedAt: number;
}

function readCachedActiveProfile(uid: string): CachedProfileEntry | null {
  try {
    const raw = window.localStorage.getItem(PROFILE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedProfileEntry>;
    if (
      parsed.uid !== uid ||
      !parsed.profile ||
      parsed.profile.uid !== uid ||
      parsed.profile.status !== 'active' ||
      typeof parsed.savedAt !== 'number' ||
      Date.now() - parsed.savedAt > PROFILE_CACHE_TTL_MS
    ) {
      return null;
    }
    return parsed as CachedProfileEntry;
  } catch {
    return null;
  }
}

function writeCachedActiveProfile(uid: string, profile: UserProfile, resolvedRole: UserRole): void {
  try {
    if (profile.status !== 'active') {
      window.localStorage.removeItem(PROFILE_CACHE_KEY);
      return;
    }
    const payload: CachedProfileEntry = {
      uid,
      profile: { ...profile, registeredAt: null, lastActiveAt: null },
      resolvedRole,
      savedAt: Date.now(),
    };
    window.localStorage.setItem(PROFILE_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage unavailability
  }
}

function clearCachedActiveProfile(): void {
  try {
    window.localStorage.removeItem(PROFILE_CACHE_KEY);
  } catch {
    // Ignore storage unavailability
  }
}

function getEntryLinkContext(): {
  linkType: 'play' | 'tv' | 'broadcast' | 'store' | 'direct';
  linkClientId: string;
} {
  let linkType: 'play' | 'tv' | 'broadcast' | 'store' | 'direct' = 'direct';
  let linkClientId = 'client-nexaplay-hq';
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    const viewParam = (params.get('view') || params.get('mode') || '').trim().toLowerCase();
    const hash = window.location.hash.trim().toLowerCase();
    if (viewParam === 'broadcast' || hash === '#broadcast') linkType = 'broadcast';
    else if (viewParam === 'tv' || hash === '#tv') linkType = 'tv';
    else if (viewParam === 'store') linkType = 'store';
    else if (
      viewParam === 'play' ||
      viewParam === 'player' ||
      viewParam === 'ticket' ||
      hash === '#play' ||
      Boolean(params.get('verify')?.trim())
    ) {
      linkType = 'play';
    }
    linkClientId = (params.get('client') || '').trim() || 'client-nexaplay-hq';
  }
  return { linkType, linkClientId };
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [role, setRole] = useState<UserRole>('user');
  const [authReady, setAuthReady] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authErrorCode, setAuthErrorCode] = useState<string | null>(null);

  const clearAuthError = useCallback(() => {
    setAuthError(null);
    setAuthErrorCode(null);
  }, []);

  const synchronizeUser = useCallback(async (currentUser: User) => {
    const email = currentUser.email || '';
    const phoneDigits = extractPhoneFromAuthEmail(email);
    const { linkType, linkClientId } = getEntryLinkContext();
    const displayLabel = phoneDigits
      ? currentUser.displayName || formatPhoneDisplay(phoneDigits) || phoneDigits
      : currentUser.displayName || email.split('@')[0] || 'Member';
    let syncResult: { profile: UserProfile; resolvedRole: UserRole };

    const syncMeta = {
      entryLinkType: linkType,
      entryLinkClientId: linkClientId,
      ...(phoneDigits ? { phone: phoneDigits } : {}),
    };

    try {
      syncResult = await syncUserOnSignIn(
        currentUser.uid,
        email,
        displayLabel,
        syncMeta
      );
    } catch (syncErr) {
      if (!isFirestoreTransientError(syncErr)) throw syncErr;
      await new Promise((resolve) => window.setTimeout(resolve, 1500));
      syncResult = await syncUserOnSignIn(
        currentUser.uid,
        email,
        displayLabel,
        syncMeta
      );
    }

    const { profile: synced, resolvedRole } = syncResult;
    const effectiveRole: UserRole =
      email.toLowerCase() === BOOTSTRAPPED_OWNER_EMAIL ? 'owner' : resolvedRole;

    setProfile(synced);
    setRole(effectiveRole);
    setAuthError(null);
    setAuthErrorCode(null);
    if (phoneDigits) {
      saveRememberedPhone(
        phoneDigits.startsWith('251') && phoneDigits.length === 12
          ? `0${phoneDigits.slice(3)}`
          : phoneDigits
      );
    }
    writeCachedActiveProfile(currentUser.uid, synced, effectiveRole);
    void testConnection();

    if (effectiveRole === 'owner' || effectiveRole === 'admin') {
      void ensurePlatformInitialized({ ...synced, role: effectiveRole });
    }

    try {
      if (sessionStorage.getItem('nxp_auth_logged_uid') !== currentUser.uid) {
        sessionStorage.setItem('nxp_auth_logged_uid', currentUser.uid);
        void logActivity(
          synced.uid,
          synced.displayName,
          effectiveRole,
          'USER_LOGIN',
          'auth',
          synced.uid,
          `Authenticated session started (${email || synced.username})`
        ).catch(() => undefined);
      }
    } catch {
      // Non-fatal if initial permission timing retries
    }
  }, []);

  useEffect(() => {
    let settled = false;
    const authInitTimer = window.setTimeout(() => {
      if (!settled) {
        setAuthReady(true);
      }
    }, 4_000);

    void getRedirectResult(auth).catch((err) => {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (code && code !== 'auth/no-current-user') {
        setAuthError(err instanceof Error ? err.message : 'Google sign-in redirect failed.');
      }
    });

    const unsub = onAuthStateChanged(auth, async (currentUser) => {
      settled = true;
      window.clearTimeout(authInitTimer);
      setUser(currentUser);
      if (!currentUser) {
        clearCachedActiveProfile();
        setProfile(null);
        setRole('user');
        setAuthReady(true);
        return;
      }

      const cached = readCachedActiveProfile(currentUser.uid);
      if (cached) {
        const cachedRole: UserRole =
          (currentUser.email || '').toLowerCase() === BOOTSTRAPPED_OWNER_EMAIL
            ? 'owner'
            : cached.resolvedRole;
        setProfile(cached.profile);
        setRole(cachedRole);
        setAuthError(null);
        setAuthReady(true);
        void synchronizeUser(currentUser).catch((err) => {
          console.warn('Background auth refresh warning:', err);
        });
        return;
      }

      try {
        await Promise.race([
          synchronizeUser(currentUser),
          new Promise<never>((_, reject) =>
            window.setTimeout(() => reject(new Error('Profile sync timed out. Tap Retry.')), 20_000)
          ),
        ]);
      } catch (err) {
        console.warn('Auth sync warning:', err);
        setAuthError(
          isFirestoreOfflineError(err)
            ? 'Unable to reach Cloud Firestore. Check your internet connection or VPN/firewall and tap Retry.'
            : err instanceof Error
              ? err.message
              : 'Unable to synchronize user profile.'
        );
      } finally {
        setAuthReady(true);
      }
    });

    const handleOnline = () => {
      const current = auth.currentUser;
      if (current) {
        void synchronizeUser(current).catch(() => undefined);
      }
    };
    window.addEventListener('online', handleOnline);

    return () => {
      window.clearTimeout(authInitTimer);
      window.removeEventListener('online', handleOnline);
      unsub();
    };
  }, [synchronizeUser]);

  const signInWithGoogle = useCallback(async () => {
    setAuthLoading(true);
    setAuthError(null);
    setAuthErrorCode(null);
    try {
      try {
        sessionStorage.removeItem('nxp_auth_logged_uid');
      } catch {
        // Ignore restricted third-party iframe storage
      }
      await signInWithPopup(auth, googleAuthProvider);
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment'
      ) {
        const insideIframe =
          typeof window !== 'undefined' && window.self !== window.top;
        if (!insideIframe) {
          try {
            await signInWithRedirect(auth, googleAuthProvider);
            return;
          } catch (redirectErr) {
            setAuthError(
              redirectErr instanceof Error
                ? redirectErr.message
                : 'Redirect sign-in failed.'
            );
          }
        } else {
          setAuthError('Browser blocked the sign-in popup. Allow popups and try again.');
        }
      } else if (code === 'auth/unauthorized-domain') {
        const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
        setAuthErrorCode(code);
        setAuthError(
          `Add "${host}" in Firebase Console → Authentication → Settings → Authorized domains, then refresh and try Google Sign-In again.`
        );
      } else {
        setAuthErrorCode(code || null);
        setAuthError(err instanceof Error ? err.message : 'Sign-in was cancelled or failed.');
      }
    } finally {
      setAuthLoading(false);
    }
  }, []);

  const extractAuthCode = (err: unknown): string =>
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code)
      : '';

  const mapPhoneAuthError = (err: unknown): { code: string; message: string } => {
    const code = extractAuthCode(err);
    if (code === 'auth/operation-not-allowed') {
      return {
        code,
        message:
          'Phone + Password login needs Email/Password turned ON in Firebase Console (Authentication → Sign-in method → Email/Password → Enable → Save).',
      };
    }
    if (code === 'auth/email-already-in-use') {
      return {
        code,
        message: 'This phone number already has an account. Tap "Switch to Sign In" below.',
      };
    }
    if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
      return { code, message: 'Wrong phone number or password.' };
    }
    if (code === 'auth/weak-password') {
      return { code, message: 'Password must be at least 6 characters.' };
    }
    if (code === 'auth/too-many-requests') {
      return { code, message: 'Too many attempts. Please wait a moment and try again.' };
    }
    if (code === 'auth/invalid-email') {
      return { code, message: 'Enter a valid phone number.' };
    }
    if (code === 'auth/network-request-failed') {
      return { code, message: 'Network error. Check your internet connection and try again.' };
    }
    return {
      code,
      message: err instanceof Error ? err.message : 'Unable to sign in. Please try again.',
    };
  };

  const signInWithPhonePassword = useCallback(async (phone: string, password: string) => {
    setAuthError(null);
    setAuthErrorCode(null);
    const phoneCheck = validateEthiopianPhone(phone);
    if (!phoneCheck.valid) {
      setAuthError(phoneCheck.error || 'Enter a valid Ethiopian phone number (09... or 07...).');
      return;
    }
    const pwdCheck = validateAccountPassword(password, 'login');
    if (!pwdCheck.valid) {
      setAuthError(pwdCheck.error || 'Password must be at least 6 characters.');
      return;
    }
    setAuthLoading(true);
    try {
      await authPersistenceReady;
      try {
        sessionStorage.removeItem('nxp_auth_logged_uid');
      } catch {
        // Ignore restricted storage
      }
      saveRememberedPhone(phoneCheck.localFormat);
      await signInWithEmailAndPassword(auth, phoneToAuthEmail(phoneCheck.canonicalDigits), password);
    } catch (err) {
      const mapped = mapPhoneAuthError(err);
      setAuthErrorCode(mapped.code || null);
      setAuthError(mapped.message);
    } finally {
      setAuthLoading(false);
    }
  }, []);

  const registerWithPhonePassword = useCallback(async (phone: string, password: string) => {
    setAuthError(null);
    setAuthErrorCode(null);
    const phoneCheck = validateEthiopianPhone(phone);
    if (!phoneCheck.valid) {
      setAuthError(phoneCheck.error || 'Enter a valid Ethiopian phone number (09... or 07...).');
      return;
    }
    const pwdCheck = validateAccountPassword(password, 'register');
    if (!pwdCheck.valid) {
      setAuthError(pwdCheck.error || 'Choose a stronger password (min 6 characters).');
      return;
    }
    setAuthLoading(true);
    try {
      await authPersistenceReady;
      try {
        sessionStorage.removeItem('nxp_auth_logged_uid');
      } catch {
        // Ignore restricted storage
      }
      saveRememberedPhone(phoneCheck.localFormat);
      const authEmail = phoneToAuthEmail(phoneCheck.canonicalDigits);
      try {
        const cred = await createUserWithEmailAndPassword(auth, authEmail, password);
        if (cred.user && isSyntheticPhoneEmail(cred.user.email)) {
          await updateProfile(cred.user, {
            displayName: formatPhoneDisplay(phoneCheck.canonicalDigits),
          }).catch(() => undefined);
        }
      } catch (createErr) {
        if (extractAuthCode(createErr) === 'auth/email-already-in-use') {
          try {
            await signInWithEmailAndPassword(auth, authEmail, password);
            return;
          } catch (signInErr) {
            const signInCode = extractAuthCode(signInErr);
            if (
              signInCode === 'auth/invalid-credential' ||
              signInCode === 'auth/wrong-password'
            ) {
              setAuthErrorCode('auth/email-already-in-use-wrong-password');
              setAuthError(
                'This phone number already has an account, and the password does not match. Enter your correct password to sign in.'
              );
              return;
            }
            const mappedSignIn = mapPhoneAuthError(signInErr);
            setAuthErrorCode(mappedSignIn.code || null);
            setAuthError(mappedSignIn.message);
            return;
          }
        }
        throw createErr;
      }
    } catch (err) {
      const mapped = mapPhoneAuthError(err);
      setAuthErrorCode(mapped.code || null);
      setAuthError(mapped.message);
    } finally {
      setAuthLoading(false);
    }
  }, []);

  const signOutUser = useCallback(async () => {
    clearCachedActiveProfile();
    if (profile) {
      void logActivity(
        profile.uid,
        profile.displayName,
        role,
        'USER_LOGOUT',
        'auth',
        profile.uid,
        'User signed out of NEXAPLAY terminal'
      ).catch(() => undefined);
    }
    try {
      sessionStorage.removeItem('nxp_auth_logged_uid');
    } catch {
      // Ignore restricted third-party iframe storage
    }
    await signOut(auth);
  }, [profile, role]);

  const refreshProfile = useCallback(async () => {
    if (!user) return;
    const latest = await getUserById(user.uid);
    if (latest) {
      setProfile(latest);
      setRole(
        (user.email || '').toLowerCase() === BOOTSTRAPPED_OWNER_EMAIL ? 'owner' : latest.role
      );
    }
  }, [user]);

  const retryAuthSync = useCallback(async () => {
    if (!user) return;
    setAuthLoading(true);
    setAuthError(null);
    try {
      await synchronizeUser(user);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to synchronize user profile.');
    } finally {
      setAuthLoading(false);
    }
  }, [synchronizeUser, user]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      firebaseUser: user,
      profile,
      role,
      authReady,
      authLoading,
      authError,
      authErrorCode,
      clearAuthError,
      signInWithGoogle,
      signInWithPhonePassword,
      registerWithPhonePassword,
      signOutUser,
      refreshProfile,
      retryAuthSync,
    }),
    [
      user,
      profile,
      role,
      authReady,
      authLoading,
      authError,
      authErrorCode,
      clearAuthError,
      signInWithGoogle,
      signInWithPhonePassword,
      registerWithPhonePassword,
      signOutUser,
      refreshProfile,
      retryAuthSync,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
