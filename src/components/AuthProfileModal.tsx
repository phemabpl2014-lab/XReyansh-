import React, { useEffect, useState } from 'react';
import {
  Award,
  Check,
  Edit3,
  Eye,
  EyeOff,
  LogOut,
  Shield,
  Sparkles,
  Trophy,
  User,
  X,
  Zap,
} from 'lucide-react';
import { signInWithGoogle, signOutGoogle, syncGoogleProfile } from '../firebase';
import { SUIT_IDS, SUIT_VARIANTS, SuitVariantId } from '../shared/multiplayer';
import {
  getHeroPerks,
  getLevelProgress,
  HERO_DEFS,
  HeroId,
  sanitizeDisplayUsername,
  UserProfile,
} from '../shared/progression';

interface AuthProfileModalProps {
  open: boolean;
  userProfile: UserProfile | null;
  authToken: string | null;
  currentName: string;
  currentHero: HeroId;
  currentSuit: SuitVariantId;
  liveXp: number;
  liveScore: number;
  liveBeaconsWon: number;
  liveBestTimeSec: number | null;
  onClose: () => void;
  onAuthSuccess: (token: string | null, profile: UserProfile) => void;
  onProfileUpdated: (profile: UserProfile, refreshedToken?: string) => void;
  onGuestNameChange: (name: string) => void;
  onSignOut: () => void;
  onSwitchHero: (hero: HeroId) => void;
  onSelectSuit: (suit: SuitVariantId) => void;
}

export const AuthProfileModal: React.FC<AuthProfileModalProps> = ({
  open,
  userProfile,
  authToken,
  currentName,
  currentHero,
  currentSuit,
  liveXp,
  liveScore,
  liveBeaconsWon,
  liveBestTimeSec,
  onClose,
  onAuthSuccess,
  onProfileUpdated,
  onGuestNameChange,
  onSignOut,
  onSwitchHero,
  onSelectSuit,
}) => {
  const [tab, setTab] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [customName, setCustomName] = useState(userProfile?.username ?? currentName);
  const [nameSaving, setNameSaving] = useState(false);
  const [nameSavedBanner, setNameSavedBanner] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);

  useEffect(() => {
    setCustomName(userProfile?.username ?? currentName);
    setNameError(null);
    setNameSavedBanner(false);
  }, [userProfile?.username, currentName, open]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const endpoint = tab === 'login' ? '/api/auth/login' : '/api/auth/register';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: username.trim(),
          password,
          hero: currentHero,
          suit: currentSuit,
        }),
      });
      const data = (await res.json()) as { token?: string; profile?: UserProfile; error?: string };
      if (!res.ok || !data.token || !data.profile) {
        setErrorMsg(data.error || 'Authentication failed.');
        return;
      }
      setPassword('');
      onAuthSuccess(data.token, { ...data.profile, authProvider: 'local' });
      onClose();
    } catch {
      setErrorMsg('Network error. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleAuth = async () => {
    setErrorMsg(null);
    setGoogleLoading(true);
    try {
      const profile = await signInWithGoogle({
        preferredName: currentName,
        hero: currentHero,
        suit: currentSuit,
        xp: liveXp,
        score: liveScore,
        beaconsWon: liveBeaconsWon,
        bestTimeSec: liveBestTimeSec,
      });
      onAuthSuccess(null, profile);
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('popup-closed-by-user')) {
        setErrorMsg('Google sign-in popup was closed before completing.');
      } else if (msg.includes('popup-blocked')) {
        setErrorMsg('Popup was blocked by your browser. Please allow popups and try again.');
      } else {
        setErrorMsg('Google sign-in failed. Please try again.');
      }
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleSaveCustomName = async (e: React.FormEvent) => {
    e.preventDefault();
    setNameError(null);
    setNameSavedBanner(false);

    const trimmed = customName.trim();
    if (!/^[a-zA-Z0-9_\- ]{3,18}$/.test(trimmed)) {
      setNameError('Username must be 3-18 characters (letters, numbers, spaces, _ or -).');
      return;
    }

    if (!userProfile) {
      const clean = sanitizeDisplayUsername(trimmed, currentName);
      onGuestNameChange(clean);
      setNameSavedBanner(true);
      return;
    }

    setNameSaving(true);
    try {
      if (userProfile.authProvider === 'google' && userProfile.uid) {
        await syncGoogleProfile(userProfile.uid, { username: trimmed });
        onProfileUpdated({ ...userProfile, username: trimmed });
        setNameSavedBanner(true);
      } else if (authToken) {
        const res = await fetch('/api/profile', {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify({ username: trimmed }),
        });
        const data = (await res.json()) as {
          profile?: UserProfile;
          token?: string;
          error?: string;
        };
        if (!res.ok || !data.profile) {
          setNameError(data.error || 'Could not update username.');
          return;
        }
        onProfileUpdated({ ...data.profile, authProvider: 'local' }, data.token);
        setNameSavedBanner(true);
      }
    } catch {
      setNameError('Could not save username. Please try again.');
    } finally {
      setNameSaving(false);
    }
  };

  const handleSignOutClick = async () => {
    if (userProfile?.authProvider === 'google') {
      try {
        await signOutGoogle();
      } catch {
        // Ignore signOut cleanup error
      }
    }
    onSignOut();
  };

  const displayXp = userProfile ? Math.max(userProfile.xp, liveXp) : liveXp;
  const lvl = getLevelProgress(displayXp);
  const perks = getHeroPerks(lvl.level);
  const zipBonusPct = Math.round((1 - perks.zipCooldownFactor) * 100);
  const boostBonusPct = Math.round((perks.boostMultiplier - 1) * 100);
  const speedBonus = perks.sprintSpeedBonus.toFixed(1);

  return (
    <div className="pointer-events-auto absolute inset-0 z-40 flex items-center justify-center bg-slate-950/82 p-3">
      <div className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-white/15 bg-slate-950 p-4 shadow-2xl sm:p-5">
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-red-600/20 text-red-400">
              <User className="h-4 w-4" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-white">
                {userProfile ? userProfile.username : 'Spider-Net Account'}
              </h2>
              <p className="text-[11px] text-slate-400">
                {userProfile
                  ? `Level ${lvl.level} · ${lvl.rankTitle}${
                      userProfile.authProvider === 'google' ? ' · Google' : ''
                    }`
                  : 'Sign In with Google or Username & Password'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close account modal"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {!userProfile ? (
          <div className="mt-3 space-y-3">
            {/* Official Sign in with Google Button */}
            <button
              type="button"
              onClick={handleGoogleAuth}
              disabled={googleLoading || submitting}
              className="flex w-full items-center justify-center gap-2.5 rounded-xl border border-white/20 bg-white px-4 py-2.5 text-sm font-semibold text-slate-900 shadow-sm transition-colors hover:bg-slate-100 disabled:opacity-60"
            >
              <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.3 0 6.08-1.09 8.1-2.96l-3.88-3.05c-1.1.74-2.51 1.18-4.22 1.18-3.24 0-5.99-2.19-6.97-5.13H1.04v3.14C3.05 21.17 7.21 24 12 24Z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.03 14.04c-.25-.74-.39-1.54-.39-2.36 0-.82.14-1.62.39-2.36V6.18H1.04C.38 7.5 0 8.99 0 11.68s.38 4.18 1.04 5.5l3.99-3.14Z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.8 0 3.41.62 4.68 1.84l3.51-3.51C18.07 1.19 15.3 0 12 0 7.21 0 3.05 2.83 1.04 6.18l3.99 3.14c.98-2.94 3.73-4.57 6.97-4.57Z"
                />
              </svg>
              <span>{googleLoading ? 'Connecting to Google...' : 'Continue with Google'}</span>
            </button>

            <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-slate-500">
              <span className="h-px flex-1 bg-white/10" />
              <span>or with Username & Password</span>
              <span className="h-px flex-1 bg-white/10" />
            </div>

            <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-900 p-1">
              <button
                type="button"
                onClick={() => {
                  setTab('login');
                  setErrorMsg(null);
                }}
                className={`rounded-md py-1.5 text-xs font-semibold transition-colors ${
                  tab === 'login' ? 'bg-red-600 text-white' : 'text-slate-300 hover:text-white'
                }`}
              >
                Sign In / Login
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('register');
                  setErrorMsg(null);
                }}
                className={`rounded-md py-1.5 text-xs font-semibold transition-colors ${
                  tab === 'register' ? 'bg-red-600 text-white' : 'text-slate-300 hover:text-white'
                }`}
              >
                Sign Up / Register
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-2.5">
              <div>
                <label className="block text-[11px] font-medium text-slate-300">Username</label>
                <input
                  type="text"
                  required
                  minLength={3}
                  maxLength={18}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="peter_parker99"
                  autoComplete="username"
                  className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-red-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-300">Password</label>
                <div className="relative mt-1">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    maxLength={72}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="At least 6 characters"
                    autoComplete={tab === 'login' ? 'current-password' : 'new-password'}
                    className="w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-2 pr-9 text-sm text-white placeholder-slate-500 focus:border-red-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {errorMsg && (
                <div className="rounded-lg border border-red-500/40 bg-red-950/60 px-3 py-2 text-xs text-red-200">
                  {errorMsg}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || googleLoading}
                className="w-full rounded-lg bg-red-600 py-2 font-display text-sm font-bold text-white transition-colors hover:bg-red-500 disabled:opacity-60"
              >
                {submitting
                  ? 'Please wait...'
                  : tab === 'login'
                  ? 'Sign In & Load Profile'
                  : 'Create Spider-Net Account'}
              </button>
            </form>

            {/* Quick Guest Callsign Customization */}
            <form
              onSubmit={handleSaveCustomName}
              className="rounded-xl border border-white/10 bg-slate-900/75 p-2.5"
            >
              <label className="flex items-center gap-1.5 text-[11px] font-medium text-slate-300">
                <Edit3 className="h-3 w-3 text-cyan-400" />
                <span>Customize Guest Callsign</span>
              </label>
              <div className="mt-1.5 flex gap-1.5">
                <input
                  type="text"
                  minLength={3}
                  maxLength={18}
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  placeholder="Your Spider Name"
                  className="w-full rounded-lg border border-white/15 bg-slate-950 px-2.5 py-1.5 text-xs text-white focus:border-cyan-400 focus:outline-none"
                />
                <button
                  type="submit"
                  className="flex shrink-0 items-center gap-1 rounded-lg bg-cyan-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-cyan-500"
                >
                  {nameSavedBanner ? <Check className="h-3.5 w-3.5" /> : null}
                  <span>{nameSavedBanner ? 'Saved' : 'Apply'}</span>
                </button>
              </div>
              {nameError && <p className="mt-1 text-[11px] text-red-300">{nameError}</p>}
            </form>
          </div>
        ) : (
          <div className="mt-3 space-y-3">
            {/* Customize Username Section */}
            <form
              onSubmit={handleSaveCustomName}
              className="rounded-xl border border-white/10 bg-slate-900/90 p-3"
            >
              <label className="flex items-center gap-1.5 text-[11px] font-medium text-slate-300">
                <Edit3 className="h-3.5 w-3.5 text-cyan-400" />
                <span>Customize Username / Callsign</span>
              </label>
              <div className="mt-1.5 flex gap-2">
                <input
                  type="text"
                  minLength={3}
                  maxLength={18}
                  value={customName}
                  onChange={(e) => {
                    setCustomName(e.target.value);
                    setNameSavedBanner(false);
                  }}
                  placeholder="Spider-Hero"
                  className="w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-1.5 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={nameSaving}
                  className="flex shrink-0 items-center gap-1 rounded-lg bg-cyan-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-60"
                >
                  {nameSavedBanner ? <Check className="h-3.5 w-3.5" /> : null}
                  <span>{nameSaving ? 'Saving...' : nameSavedBanner ? 'Saved' : 'Save Name'}</span>
                </button>
              </div>
              {nameError && <p className="mt-1.5 text-[11px] text-red-300">{nameError}</p>}
            </form>

            {/* Level & XP Bar */}
            <div className="rounded-xl border border-white/10 bg-slate-900/90 p-3">
              <div className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-1.5 font-semibold text-amber-300">
                  <Award className="h-4 w-4" />
                  <span>Level {lvl.level}</span>
                  <span className="font-normal text-slate-400">· {lvl.rankTitle}</span>
                </div>
                <span className="font-mono-hud text-[11px] text-slate-300">
                  {lvl.xpIntoLevel}/{lvl.xpForNextLevel} XP
                </span>
              </div>
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full bg-gradient-to-r from-red-500 via-amber-400 to-cyan-400 transition-all duration-300"
                  style={{ width: `${Math.round(lvl.progressRatio * 100)}%` }}
                />
              </div>
              <div className="mt-2 flex flex-wrap gap-3 text-[11px] text-slate-300">
                <span className="flex items-center gap-1">
                  <Zap className="h-3 w-3 text-cyan-400" />
                  Zip +{zipBonusPct}%
                </span>
                <span className="flex items-center gap-1">
                  <Sparkles className="h-3 w-3 text-amber-400" />
                  Launch +{boostBonusPct}%
                </span>
                <span className="flex items-center gap-1">
                  <Shield className="h-3 w-3 text-emerald-400" />
                  Sprint +{speedBonus} m/s
                </span>
              </div>
            </div>

            {/* Stats Summary */}
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-lg border border-white/10 bg-slate-900 p-2">
                <div className="text-[10px] text-slate-400">Total Score</div>
                <div className="font-mono-hud text-sm font-bold text-amber-400">
                  {Math.max(userProfile.totalScore, liveScore).toLocaleString()}
                </div>
              </div>
              <div className="rounded-lg border border-white/10 bg-slate-900 p-2">
                <div className="text-[10px] text-slate-400">Signals Won</div>
                <div className="flex items-center justify-center gap-1 font-mono-hud text-sm font-bold text-white">
                  <Trophy className="h-3.5 w-3.5 text-red-400" />
                  {Math.max(userProfile.beaconsWon, liveBeaconsWon)}
                </div>
              </div>
              <div className="rounded-lg border border-white/10 bg-slate-900 p-2">
                <div className="text-[10px] text-slate-400">Best Trial</div>
                <div className="font-mono-hud text-sm font-bold text-cyan-300">
                  {liveBestTimeSec !== null
                    ? `${liveBestTimeSec.toFixed(1)}s`
                    : userProfile.bestTimeSec !== null
                    ? `${userProfile.bestTimeSec.toFixed(1)}s`
                    : '--'}
                </div>
              </div>
            </div>

            {/* Hero Switch & All 8 Suits Picker */}
            <div className="space-y-2">
              <div className="text-[11px] font-medium text-slate-400">Active Spider-Hero</div>
              <div className="grid grid-cols-2 gap-2">
                {(['peter', 'miles'] as HeroId[]).map((hId) => {
                  const def = HERO_DEFS[hId];
                  const active = currentHero === hId;
                  return (
                    <button
                      key={hId}
                      type="button"
                      onClick={() => onSwitchHero(hId)}
                      className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-xs transition-colors ${
                        active
                          ? 'border-white bg-white/15 text-white'
                          : 'border-white/12 bg-slate-900 text-slate-300 hover:border-white/30'
                      }`}
                    >
                      <span className={`h-3 w-3 shrink-0 rounded-full border-2 ${def.badgeClass}`} />
                      <div className="truncate">
                        <div className="font-semibold">{def.name}</div>
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="text-[11px] font-medium text-slate-400 pt-1">Spider-Suit Armory (10)</div>
              <div className="flex flex-wrap gap-1.5">
                {SUIT_IDS.map((variantId) => {
                  const def = SUIT_VARIANTS[variantId];
                  const selected = currentSuit === variantId;
                  return (
                    <button
                      key={variantId}
                      type="button"
                      onClick={() => onSelectSuit(variantId)}
                      className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium ${
                        selected
                          ? 'border-white bg-white/15 text-white'
                          : 'border-white/12 bg-slate-900 text-slate-300 hover:border-white/30'
                      }`}
                    >
                      <span className={`h-2.5 w-2.5 rounded-full border ${def.swatchClass}`} />
                      <span>{def.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-white/10 pt-3">
              <button
                type="button"
                onClick={handleSignOutClick}
                className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Sign Out</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg bg-red-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-red-500"
              >
                Back to Midtown
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
