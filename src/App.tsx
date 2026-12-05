import { useCallback, useEffect, useRef, useState } from 'react';
import { AuthProfileModal } from './components/AuthProfileModal';
import { GameHud } from './components/GameHud';
import { ensureGoogleUserProfile, subscribeFirebaseAuth, syncGoogleProfile } from './firebase';
import {
  ChallengeMode,
  GraphicsQuality,
  HudTelemetry,
  MapBuildingBlip,
  TimeOfDay,
} from './game/types';
import { ProgressionSnapshot, SpiderManWorldEngine } from './game/worldEngine';
import { SUIT_IDS, SuitVariantId } from './shared/multiplayer';
import { HeroId, sanitizeDisplayUsername, UserProfile } from './shared/progression';

const VALID_SUIT_SET = new Set<SuitVariantId>(SUIT_IDS);

function getInitialRoom(): string {
  if (typeof window === 'undefined') return 'midtown-1';
  const param = new URLSearchParams(window.location.search).get('room');
  const clean = (param || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 24);
  return clean || 'midtown-1';
}

function getInitialName(): string {
  if (typeof window === 'undefined') return 'Spider-101';
  const saved = localStorage.getItem('midtown_ws_name');
  if (saved && saved.trim()) return saved.trim().slice(0, 18);
  const generated = `Spider-${Math.floor(100 + Math.random() * 899)}`;
  localStorage.setItem('midtown_ws_name', generated);
  return generated;
}

function getInitialSuit(): SuitVariantId {
  if (typeof window === 'undefined') return 'classic';
  const saved = localStorage.getItem('midtown_ws_suit') as SuitVariantId | null;
  if (saved && VALID_SUIT_SET.has(saved)) {
    return saved;
  }
  return 'classic';
}

function getInitialHero(): HeroId {
  if (typeof window === 'undefined') return 'peter';
  const saved = localStorage.getItem('midtown_ws_hero');
  return saved === 'miles' ? 'miles' : 'peter';
}

const INITIAL_TELEMETRY: HudTelemetry = {
  speedKmh: 0,
  altitudeM: 96,
  score: 0,
  combo: 0,
  comboTimer: 0,
  stateLabel: 'Perching',
  districtName: 'Midtown Core',
  tokensCollected: 0,
  tokensTotal: 24,
  zipCooldown: 0,
  hasSwingTarget: false,
  hasZipTarget: false,
  isSwinging: false,
  reticleScreen: { x: 0, y: 0, visible: false, isZip: false },
  activeChallenge: 'freeroam',
  challengeProgress: 0,
  challengeTotal: 0,
  challengeTimerSec: 0,
  bestTimeSec: null,
  beaconActive: false,
  beaconDistanceM: 0,
  beaconTimerSec: 0,
  beaconRelativeAngle: 0,
  eventBanner: null,
  pointerLocked: false,
  hero: 'peter',
  level: 1,
  xp: 0,
  xpIntoLevel: 0,
  xpForNextLevel: 200,
  xpProgressRatio: 0,
  rankTitle: 'Neighborhood Hero',
  graphicsQuality: 'high',
  fps: 60,
  connectionState: 'connecting',
  roomId: 'midtown-1',
  localPlayerId: null,
  pingMs: null,
  playersOnline: 1,
  roster: [],
  remoteLabels: [],
  inBase: false,
  baseDistanceM: 522,
  basePrompt: null,
  vehicleMode: 'none',
  carTeleportSec: null,
  minimap: {
    worldHalfSize: 408,
    playerX: 68,
    playerZ: 68,
    playerYaw: 0,
    secretBaseX: 0,
    secretBaseZ: -454,
    mountainSummitX: 0,
    mountainSummitZ: -530,
    carPos: null,
    jetPos: { x: 0, z: -530 },
    waypoint: null,
    waypointDistM: 0,
    activeRing: null,
    beacon: null,
    tokens: [],
    remotes: [],
  },
};

export default function App() {
  const gameRootRef = useRef<HTMLElement | null>(null);
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<SpiderManWorldEngine | null>(null);

  const [started, setStarted] = useState(false);
  const [webglError, setWebglError] = useState(false);
  const [telemetry, setTelemetry] = useState<HudTelemetry>(INITIAL_TELEMETRY);
  const [mapBuildings, setMapBuildings] = useState<MapBuildingBlip[]>([]);
  const [mapExpanded, setMapExpanded] = useState(false);
  const [timeOfDay, setTimeOfDay] = useState<TimeOfDay>('golden');
  const [muted, setMuted] = useState(false);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [immersiveFullscreen, setImmersiveFullscreen] = useState(false);

  const [roomId, setRoomId] = useState<string>(getInitialRoom);
  const [playerName, setPlayerName] = useState<string>(getInitialName);
  const [suit, setSuit] = useState<SuitVariantId>(getInitialSuit);
  const [hero, setHero] = useState<HeroId>(getInitialHero);

  // Auth bearer token stays strictly in React memory (never persisted to localStorage)
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const authTokenRef = useRef<string | null>(null);
  authTokenRef.current = authToken;
  const userProfileRef = useRef<UserProfile | null>(null);
  userProfileRef.current = userProfile;

  const [isPortraitViewport, setIsPortraitViewport] = useState(() =>
    typeof window !== 'undefined' ? window.innerHeight > window.innerWidth : false
  );
  const [preferHorizontal, setPreferHorizontal] = useState(true);
  const rotatedLandscape = isPortraitViewport && preferHorizontal;

  useEffect(() => {
    const checkViewport = () => {
      setIsPortraitViewport(window.innerHeight > window.innerWidth);
    };
    const syncFullscreenState = () => {
      const doc = document as Document & { webkitFullscreenElement?: Element | null };
      const nativeFull = Boolean(document.fullscreenElement || doc.webkitFullscreenElement);
      setIsFullscreen(nativeFull);
      if (nativeFull) {
        setImmersiveFullscreen(false);
      }
      window.dispatchEvent(new Event('resize'));
    };
    window.addEventListener('resize', checkViewport);
    document.addEventListener('fullscreenchange', syncFullscreenState);
    document.addEventListener('webkitfullscreenchange', syncFullscreenState);
    return () => {
      window.removeEventListener('resize', checkViewport);
      document.removeEventListener('fullscreenchange', syncFullscreenState);
      document.removeEventListener('webkitfullscreenchange', syncFullscreenState);
    };
  }, []);

  const syncProfileToBackend = useCallback((snapshot: ProgressionSnapshot) => {
    const profile = userProfileRef.current;
    if (profile?.authProvider === 'google' && profile.uid) {
      void syncGoogleProfile(profile.uid, snapshot).catch(() => {
        // Ignore transient Firestore sync error; next tick will retry
      });
      return;
    }

    const token = authTokenRef.current;
    if (!token) return;
    fetch('/api/profile', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(snapshot),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { profile?: UserProfile } | null) => {
        if (data?.profile) {
          setUserProfile({ ...data.profile, authProvider: 'local' });
        }
      })
      .catch(() => {
        // Ignore transient sync error; next tick will retry
      });
  }, []);

  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    const engine = new SpiderManWorldEngine(
      mount,
      {
        room: getInitialRoom(),
        name: getInitialName(),
        suit: getInitialSuit(),
        hero: getInitialHero(),
        xp: 0,
      },
      (nextTelemetry) => {
        setTelemetry(nextTelemetry);
        setHero((prev) => (prev === nextTelemetry.hero ? prev : nextTelemetry.hero));
      },
      (equippedSuit) => {
        setSuit(equippedSuit);
        localStorage.setItem('midtown_ws_suit', equippedSuit);
      },
      (snapshot) => {
        syncProfileToBackend(snapshot);
      },
      () => setWebglError(true)
    );
    engineRef.current = engine;
    setMapBuildings(engine.getMapBuildings());

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, [syncProfileToBackend]);

  // Restore Google Sign-In session automatically when Firebase Auth already has an active user
  useEffect(() => {
    const unsub = subscribeFirebaseAuth((fbUser) => {
      if (!fbUser || userProfileRef.current) return;
      void ensureGoogleUserProfile(fbUser, {
        preferredName: getInitialName(),
        hero: getInitialHero(),
        suit: getInitialSuit(),
        xp: 0,
        score: 0,
        beaconsWon: 0,
        bestTimeSec: null,
      })
        .then((profile) => {
          setUserProfile(profile);
          setPlayerName(profile.username);
          setHero(profile.hero);
          setSuit(profile.suit);
          localStorage.setItem('midtown_ws_name', profile.username);
          localStorage.setItem('midtown_ws_suit', profile.suit);
          localStorage.setItem('midtown_ws_hero', profile.hero);
          engineRef.current?.applyAccountProfile(profile);
        })
        .catch(() => {
          // User may sign in manually via modal
        });
    });
    return unsub;
  }, []);

  useEffect(() => {
    engineRef.current?.setRotatedLandscape(rotatedLandscape);
  }, [rotatedLandscape]);

  const applyOnlineProfile = useCallback(
    (nextRoom: string, nextName: string, nextSuit: SuitVariantId, nextHero: HeroId = hero) => {
      const cleanRoom =
        nextRoom.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 24) || 'midtown-1';
      const cleanName = nextName.replace(/[^a-zA-Z0-9_\- ]/g, '').trim().slice(0, 18) || 'Spider-1';

      setRoomId(cleanRoom);
      setPlayerName(cleanName);
      setSuit(nextSuit);
      setHero(nextHero);

      localStorage.setItem('midtown_ws_name', cleanName);
      localStorage.setItem('midtown_ws_suit', nextSuit);
      localStorage.setItem('midtown_ws_hero', nextHero);

      const url = new URL(window.location.href);
      url.searchParams.set('room', cleanRoom);
      window.history.replaceState({}, '', url.toString());

      engineRef.current?.setOnlineProfile(cleanRoom, cleanName, nextSuit, nextHero);
    },
    [hero]
  );

  const handleAuthSuccess = useCallback((token: string | null, profile: UserProfile) => {
    setAuthToken(token);
    setUserProfile(profile);
    setPlayerName(profile.username);
    setHero(profile.hero);
    setSuit(profile.suit);
    localStorage.setItem('midtown_ws_name', profile.username);
    localStorage.setItem('midtown_ws_suit', profile.suit);
    localStorage.setItem('midtown_ws_hero', profile.hero);
    engineRef.current?.applyAccountProfile(profile);
  }, []);

  const handleProfileUpdated = useCallback(
    (updated: UserProfile, refreshedToken?: string) => {
      if (refreshedToken) {
        setAuthToken(refreshedToken);
      }
      setUserProfile(updated);
      setPlayerName(updated.username);
      localStorage.setItem('midtown_ws_name', updated.username);
      engineRef.current?.setOnlineProfile(roomId, updated.username, suit, hero);
    },
    [hero, roomId, suit]
  );

  const handleCustomizeUsername = useCallback(
    async (rawName: string): Promise<{ ok: boolean; username?: string; error?: string }> => {
      const trimmed = rawName.trim();
      if (!/^[a-zA-Z0-9_\- ]{3,18}$/.test(trimmed)) {
        return {
          ok: false,
          error: 'Username must be 3-18 characters (letters, numbers, spaces, _ or -).',
        };
      }
      const clean = sanitizeDisplayUsername(trimmed, trimmed);
      const profile = userProfileRef.current;

      if (!profile) {
        applyOnlineProfile(roomId, clean, suit, hero);
        return { ok: true, username: clean };
      }

      if (profile.authProvider === 'google' && profile.uid) {
        try {
          await syncGoogleProfile(profile.uid, { username: clean });
          handleProfileUpdated({ ...profile, username: clean });
          return { ok: true, username: clean };
        } catch {
          return { ok: false, error: 'Could not save Google username. Please try again.' };
        }
      }

      const token = authTokenRef.current;
      if (!token) {
        return { ok: false, error: 'Session expired. Please sign in again to rename.' };
      }

      try {
        const res = await fetch('/api/profile', {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ username: clean }),
        });
        const data = (await res.json()) as {
          profile?: UserProfile;
          token?: string;
          error?: string;
        };
        if (!res.ok || !data.profile) {
          return { ok: false, error: data.error || 'Could not update username.' };
        }
        handleProfileUpdated({ ...data.profile, authProvider: 'local' }, data.token);
        return { ok: true, username: data.profile.username };
      } catch {
        return { ok: false, error: 'Network error saving username.' };
      }
    },
    [applyOnlineProfile, handleProfileUpdated, hero, roomId, suit]
  );

  const handleSignOut = useCallback(() => {
    setAuthToken(null);
    setUserProfile(null);
    setAuthModalOpen(false);
  }, []);

  const handleSwitchHero = useCallback((nextHero?: HeroId) => {
    setHero((prev) => {
      const target = nextHero ?? (prev === 'peter' ? 'miles' : 'peter');
      localStorage.setItem('midtown_ws_hero', target);
      engineRef.current?.switchHero(target);
      return target;
    });
  }, []);

  const handleChangeGraphicsQuality = useCallback((quality: GraphicsQuality) => {
    engineRef.current?.setGraphicsQuality(quality);
  }, []);

  const tryLockLandscapeFullscreen = useCallback(async () => {
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void>;
    };
    const target = (gameRootRef.current ?? document.documentElement) as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void>;
    };
    let enteredNative = Boolean(document.fullscreenElement || doc.webkitFullscreenElement);
    if (!enteredNative) {
      try {
        if (target.requestFullscreen) {
          await target.requestFullscreen({ navigationUI: 'hide' } as FullscreenOptions);
          enteredNative = true;
        } else if (target.webkitRequestFullscreen) {
          await target.webkitRequestFullscreen();
          enteredNative = true;
        }
      } catch {
        enteredNative = false;
      }
    }
    try {
      const orientation = screen.orientation as unknown as { lock?: (o: string) => Promise<void> };
      if (orientation?.lock) {
        await orientation.lock('landscape');
      }
    } catch {
      // CSS rotatedLandscape fallback automatically handles locked portrait devices/iframes
    }
    return enteredNative;
  }, []);

  const handleToggleFullscreen = useCallback(async () => {
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void>;
    };
    const nativeActive = Boolean(document.fullscreenElement || doc.webkitFullscreenElement);

    if (nativeActive) {
      try {
        if (document.exitFullscreen) {
          await document.exitFullscreen();
        } else if (doc.webkitExitFullscreen) {
          await doc.webkitExitFullscreen();
        }
      } catch {
        // Ignore exit failure
      }
      setImmersiveFullscreen(false);
      setDockCollapsed(false);
      return;
    }

    if (immersiveFullscreen) {
      setImmersiveFullscreen(false);
      setDockCollapsed(false);
      return;
    }

    const enteredNative = await tryLockLandscapeFullscreen();
    if (!enteredNative) {
      // Iframe / iOS Safari fallback: expand viewport edge-to-edge and hide bottom dock for clean immersive view
      setImmersiveFullscreen(true);
      if (started) setDockCollapsed(true);
    }
  }, [immersiveFullscreen, started, tryLockLandscapeFullscreen]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        return;
      }
      if (e.code === 'KeyH' && !e.repeat) {
        setDockCollapsed((prev) => !prev);
      } else if (e.code === 'KeyM' && !e.repeat && started) {
        setMapExpanded((prev) => !prev);
      } else if (e.code === 'KeyV' && !e.repeat) {
        void handleToggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleToggleFullscreen, started]);

  const handleStart = useCallback(
    async (pendingName?: string, pendingRoom?: string) => {
      const targetRoom = pendingRoom !== undefined ? pendingRoom : roomId;
      let targetName = playerName;

      if (pendingName !== undefined && pendingName.trim() !== playerName) {
        const res = await handleCustomizeUsername(pendingName);
        if (res.ok && res.username) {
          targetName = res.username;
        }
      }

      applyOnlineProfile(targetRoom, targetName, suit, hero);
      setStarted(true);
      engineRef.current?.startGame();
      if (window.innerHeight > window.innerWidth) {
        void tryLockLandscapeFullscreen();
      }
    },
    [applyOnlineProfile, handleCustomizeUsername, hero, playerName, roomId, suit, tryLockLandscapeFullscreen]
  );

  const handleToggleLandscape = useCallback(() => {
    setPreferHorizontal((prev) => !prev);
  }, []);

  const handleChangeTimeOfDay = useCallback((tod: TimeOfDay) => {
    setTimeOfDay(tod);
    engineRef.current?.setTimeOfDay(tod);
  }, []);

  const handleChangeChallenge = useCallback((mode: ChallengeMode) => {
    engineRef.current?.setChallengeMode(mode);
  }, []);

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      engineRef.current?.setMuted(next);
      return next;
    });
  }, []);

  const handleToggleDock = useCallback(() => {
    setDockCollapsed((prev) => !prev);
  }, []);

  const handleTogglePointerLock = useCallback(() => {
    engineRef.current?.togglePointerLock();
  }, []);

  const handleVirtualMove = useCallback((x: number, y: number) => {
    engineRef.current?.setVirtualMove(x, y);
  }, []);

  const handleSwingHold = useCallback((held: boolean) => {
    engineRef.current?.setSwingHeld(held);
  }, []);

  const handleWebZip = useCallback(() => {
    engineRef.current?.triggerWebZip();
  }, []);

  const handleJumpBoost = useCallback(() => {
    engineRef.current?.triggerJumpOrBoost();
  }, []);

  const handleDiveHold = useCallback((held: boolean) => {
    engineRef.current?.setDiveHeld(held);
  }, []);

  const handleUseAction = useCallback(() => {
    engineRef.current?.triggerUseAction();
  }, []);

  const handleTriggerEmote = useCallback(() => {
    engineRef.current?.triggerEmote();
  }, []);

  const handleToggleSecretBase = useCallback(() => {
    engineRef.current?.toggleSecretBase();
  }, []);

  const handleInteractSecretBase = useCallback(() => {
    engineRef.current?.interactSecretBase();
  }, []);

  const handleToggleMapExpand = useCallback((open?: boolean) => {
    setMapExpanded((prev) => (open !== undefined ? open : !prev));
  }, []);

  const handleSetWaypoint = useCallback((x: number, z: number) => {
    engineRef.current?.setWaypoint(x, z);
  }, []);

  const handleClearWaypoint = useCallback(() => {
    engineRef.current?.clearWaypoint();
  }, []);

  const handleFastTravel = useCallback((x: number, z: number) => {
    engineRef.current?.fastTravelTo(x, z);
  }, []);

  const fullScreenActive = isFullscreen || immersiveFullscreen;

  return (
    <main
      ref={gameRootRef}
      className={`${
        fullScreenActive ? 'fixed inset-0 z-50 h-dvh w-dvw' : 'relative h-dvh w-dvw'
      } overflow-hidden bg-slate-950`}
    >
      <div
        className="relative overflow-hidden bg-slate-950"
        style={
          rotatedLandscape
            ? {
                width: '100dvh',
                height: '100dvw',
                transform: 'rotate(90deg) translateY(-100%)',
                transformOrigin: 'top left',
              }
            : {
                width: '100%',
                height: '100%',
              }
        }
      >
        {/* Isolated WebGL Canvas Container */}
        <div ref={canvasMountRef} className="h-full w-full" />

        {/* Semantic DOM Game HUD & Controls */}
        <GameHud
          started={started}
          webglError={webglError}
          telemetry={telemetry}
          mapBuildings={mapBuildings}
          mapExpanded={mapExpanded}
          timeOfDay={timeOfDay}
          muted={muted}
          dockCollapsed={dockCollapsed}
          isFullscreen={fullScreenActive}
          isPortraitViewport={isPortraitViewport}
          rotatedLandscape={rotatedLandscape}
          roomId={roomId}
          playerName={playerName}
          suit={suit}
          hero={hero}
          userProfile={userProfile}
          onUpdateProfile={applyOnlineProfile}
          onCustomizeUsername={handleCustomizeUsername}
          onSwitchHero={handleSwitchHero}
          onChangeGraphicsQuality={handleChangeGraphicsQuality}
          onOpenAuthModal={() => setAuthModalOpen(true)}
          onStart={handleStart}
          onChangeTimeOfDay={handleChangeTimeOfDay}
          onChangeChallenge={handleChangeChallenge}
          onToggleMute={handleToggleMute}
          onToggleDock={handleToggleDock}
          onToggleLandscape={handleToggleLandscape}
          onToggleFullscreen={handleToggleFullscreen}
          onTogglePointerLock={handleTogglePointerLock}
          onVirtualMove={handleVirtualMove}
          onSwingHold={handleSwingHold}
          onWebZip={handleWebZip}
          onJumpBoost={handleJumpBoost}
          onDiveHold={handleDiveHold}
          onUseAction={handleUseAction}
          onTriggerEmote={handleTriggerEmote}
          onToggleSecretBase={handleToggleSecretBase}
          onInteractSecretBase={handleInteractSecretBase}
          onToggleMapExpand={handleToggleMapExpand}
          onSetWaypoint={handleSetWaypoint}
          onClearWaypoint={handleClearWaypoint}
          onFastTravel={handleFastTravel}
        />

        {/* Login / Sign-Up (Google & Username/Password) & Profile Modal */}
        <AuthProfileModal
          open={authModalOpen}
          userProfile={userProfile}
          authToken={authToken}
          currentName={playerName}
          currentHero={hero}
          currentSuit={suit}
          liveXp={telemetry.xp}
          liveScore={telemetry.score}
          liveBeaconsWon={userProfile?.beaconsWon ?? 0}
          liveBestTimeSec={telemetry.bestTimeSec}
          onClose={() => setAuthModalOpen(false)}
          onAuthSuccess={handleAuthSuccess}
          onProfileUpdated={handleProfileUpdated}
          onGuestNameChange={(newName) => applyOnlineProfile(roomId, newName, suit, hero)}
          onSignOut={handleSignOut}
          onSwitchHero={(h) => handleSwitchHero(h)}
          onSelectSuit={(s) => applyOnlineProfile(roomId, playerName, s, hero)}
        />
      </div>
    </main>
  );
}
