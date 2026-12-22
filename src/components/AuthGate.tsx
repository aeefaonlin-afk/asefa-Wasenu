import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, ExternalLink, Eye, EyeOff, Lock, Phone, RefreshCw } from 'lucide-react';
import firebaseConfig from '../../firebase-applet-config.json';
import { useNexaPlay } from '../context/NexaPlayContext';
import { validateAccountPassword, validateEthiopianPhone } from '../lib/phoneAuth';
import { NexaPlayLogo } from './NexaPlayLogo';

const LAST_PHONE_STORAGE_KEY = 'nxp_last_phone_v1';
const FIREBASE_AUTH_PROVIDERS_URL = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/providers`;

function readRememberedPhone(): string {
  try {
    return (window.localStorage.getItem(LAST_PHONE_STORAGE_KEY) || '').trim();
  } catch {
    return '';
  }
}

export function AuthGate() {
  const {
    signInWithGoogle,
    signInWithPhonePassword,
    registerWithPhonePassword,
    authLoading,
    authError,
    authErrorCode,
    clearAuthError,
  } = useNexaPlay();

  const isStaffRoute = useMemo(() => {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    const viewParam = (params.get('view') || params.get('mode') || '').trim().toLowerCase();
    const hash = window.location.hash.trim().toLowerCase();
    return (
      viewParam === 'admin' ||
      viewParam === 'owner' ||
      viewParam === 'approve' ||
      viewParam === 'console' ||
      params.get('admin') === '1' ||
      hash === '#approve'
    );
  }, []);

  const initialPhone = useMemo(() => (typeof window !== 'undefined' ? readRememberedPhone() : ''), []);
  const [mode, setMode] = useState<'register' | 'login'>(isStaffRoute || initialPhone ? 'login' : 'register');
  const [phone, setPhone] = useState(initialPhone);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const handleHardRefresh = () => {
    setRefreshing(true);
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('_r', String(Date.now()));
      window.location.replace(url.toString());
    } catch {
      window.location.reload();
    }
  };

  const handleSwitchMode = (nextMode: 'register' | 'login') => {
    setMode(nextMode);
    clearAuthError();
  };

  const phoneCheck = useMemo(() => validateEthiopianPhone(phone), [phone]);
  const pwdCheck = useMemo(() => validateAccountPassword(password, mode), [password, mode]);
  const showPhoneHint = phone.trim().length > 0 && !phoneCheck.valid;
  const showPwdHint = password.length > 0 && !pwdCheck.valid;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'register') {
      await registerWithPhonePassword(phone, password);
    } else {
      await signInWithPhonePassword(phone, password);
    }
  };

  const isEmailPasswordDisabled = authErrorCode === 'auth/operation-not-allowed';
  const isAlreadyRegistered = authErrorCode === 'auth/email-already-in-use';

  useEffect(() => {
    if (authErrorCode === 'auth/email-already-in-use-wrong-password') {
      setMode('login');
    }
  }, [authErrorCode]);

  return (
    <div
      className="min-h-screen text-slate-100 flex flex-col items-center justify-center p-4 sm:p-6 relative overflow-hidden"
      style={{
        background:
          'radial-gradient(circle at 50% 18%, rgba(16, 185, 129, 0.22) 0%, rgba(250, 204, 21, 0.08) 26%, #14191C 58%, #0C1013 100%)',
      }}
    >
      <div className="w-full max-w-md space-y-5 relative z-10">
        {/* Top Glowing Hero Brand */}
        <div className="flex flex-col items-center gap-3 pt-1">
          <div className="w-full flex items-center justify-between px-1">
            <div className="px-3.5 py-1.5 rounded-xl border border-emerald-400/50 bg-[#0E1316]/90 font-mono text-xs font-extrabold text-emerald-300 shadow-[0_0_16px_rgba(16,185,129,0.22)]">
              1 – 80
            </div>
            <button
              type="button"
              onClick={handleHardRefresh}
              aria-label="Refresh"
              title="Refresh"
              className="p-2 rounded-xl border border-white/15 bg-[#0E1316]/90 hover:bg-white/10 text-slate-200 cursor-pointer transition-colors"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-[#00A859]' : ''}`} />
            </button>
          </div>
          <NexaPlayLogo size="hero" layout="stacked" variant="hexagon" />
        </div>

        {/* Admin / Owner Login Card or Player Phone + Password Form */}
        <div className="rounded-2xl border border-white/10 bg-[#182024]/95 p-5 sm:p-6 space-y-4 shadow-2xl">
          {isStaffRoute && (
            <div className="pb-3.5 border-b border-white/10 space-y-2.5 text-center">
              <div className="space-y-1">
                <h1 className="text-lg font-display font-bold text-white">
                  Admin / Owner Console
                </h1>
                <p className="text-xs text-slate-300">
                  Sign in with your Admin / Owner Google account to access the full system.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void signInWithGoogle()}
                disabled={authLoading}
                className="w-full h-12 rounded-xl bg-[#00A859] hover:brightness-110 disabled:opacity-50 text-white font-display font-extrabold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer shadow-lg"
              >
                <span>{authLoading ? 'Please wait...' : 'Sign In with Google (Admin)'}</span>
              </button>
              <p className="text-[11px] text-slate-400 pt-1">
                Or sign in with staff Phone + Password
              </p>
            </div>
          )}

          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#0E1316] border border-white/10">
            <button
              type="button"
              onClick={() => handleSwitchMode('register')}
              className={`py-2 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                mode === 'register'
                  ? 'bg-[#00A859] text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Create Account
            </button>
            <button
              type="button"
              onClick={() => handleSwitchMode('login')}
              className={`py-2 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                mode === 'login'
                  ? 'bg-[#00A859] text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Sign In
            </button>
          </div>

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
            <div className="space-y-1.5">
              <label htmlFor="nxp-phone" className="block text-xs font-semibold text-slate-300">
                Phone Number
              </label>
              <div className="relative">
                <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="nxp-phone"
                  name="phone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  required
                  value={phone}
                  onChange={(e) => {
                    if (authError) clearAuthError();
                    setPhone(e.target.value);
                  }}
                  placeholder="09XX XXX XXX"
                  className={`w-full h-11 rounded-xl bg-[#0E1316] border pl-10 pr-4 text-sm font-mono text-white placeholder:text-slate-500 focus:outline-none ${
                    showPhoneHint
                      ? 'border-red-500/70 focus:border-red-400'
                      : phoneCheck.valid
                        ? 'border-[#00A859]/70 focus:border-[#00A859]'
                        : 'border-white/15 focus:border-[#00A859]'
                  }`}
                />
              </div>
              {showPhoneHint ? (
                <p className="text-[11px] text-red-300 px-1">{phoneCheck.error}</p>
              ) : (
                <p className="text-[11px] text-slate-400 px-1">
                  Ethiopian mobile: <span className="font-mono text-slate-300">09...</span>,{' '}
                  <span className="font-mono text-slate-300">07...</span>, or{' '}
                  <span className="font-mono text-slate-300">+251...</span>
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="nxp-password" className="block text-xs font-semibold text-slate-300">
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="nxp-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                  required
                  minLength={6}
                  maxLength={64}
                  value={password}
                  onChange={(e) => {
                    if (authError) clearAuthError();
                    setPassword(e.target.value);
                  }}
                  placeholder={mode === 'register' ? 'Strong password (min 6 chars)' : 'Your password'}
                  className={`w-full h-11 rounded-xl bg-[#0E1316] border pl-10 pr-11 text-sm text-white placeholder:text-slate-500 focus:outline-none ${
                    showPwdHint
                      ? 'border-red-500/70 focus:border-red-400'
                      : pwdCheck.valid
                        ? 'border-[#00A859]/70 focus:border-[#00A859]'
                        : 'border-white/15 focus:border-[#00A859]'
                  }`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {showPwdHint && (
                <p className="text-[11px] text-red-300 px-1">{pwdCheck.error}</p>
              )}
            </div>

            {authError && (
              <div
                className={`p-3 rounded-xl border text-xs space-y-2.5 ${
                  isEmailPasswordDisabled
                    ? 'border-amber-500/45 bg-amber-500/10 text-amber-100'
                    : 'border-red-500/35 bg-red-500/10 text-red-200'
                }`}
              >
                {!(isEmailPasswordDisabled && !isStaffRoute) && (
                  <p className="text-center leading-relaxed">{authError}</p>
                )}

                {isEmailPasswordDisabled && (
                  <div
                    className={`space-y-2 text-[11px] text-amber-100/90 ${
                      isStaffRoute ? 'pt-1 border-t border-amber-400/20' : ''
                    }`}
                  >
                    {!isStaffRoute ? (
                      <p className="text-center leading-relaxed">
                        Phone + Password login is not enabled yet. Please ask the admin to turn it on and try again.
                      </p>
                    ) : (
                      <>
                        <ol className="list-decimal list-inside space-y-1">
                          <li>Finish Google <strong>Turn on 2SV</strong> if prompted</li>
                          <li>Open Firebase Console → Sign-in method</li>
                          <li>Enable <strong>Email/Password</strong> and click <strong>Save</strong></li>
                        </ol>
                        <a
                          href={FIREBASE_AUTH_PROVIDERS_URL}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-xs transition-colors"
                        >
                          <span>Open Firebase Sign-in Method</span>
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      </>
                    )}
                  </div>
                )}

                {isAlreadyRegistered && (
                  <button
                    type="button"
                    onClick={() => {
                      handleSwitchMode('login');
                      void signInWithPhonePassword(phone, password);
                    }}
                    disabled={authLoading}
                    className="w-full py-2 px-3 rounded-lg bg-[#00A859] hover:brightness-110 text-white font-bold text-xs cursor-pointer"
                  >
                    Switch to Sign In
                  </button>
                )}
              </div>
            )}

            <button
              type="submit"
              disabled={authLoading}
              className="w-full h-12 rounded-xl bg-[#00A859] hover:brightness-110 disabled:opacity-50 text-white font-display font-extrabold text-sm flex items-center justify-center gap-2.5 transition-all cursor-pointer shadow-lg"
            >
              <span>
                {authLoading
                  ? 'Please wait...'
                  : mode === 'register'
                    ? 'Create Account'
                    : 'Sign In'}
              </span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
