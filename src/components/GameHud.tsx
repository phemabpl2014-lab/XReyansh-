import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Car,
  Check,
  ChevronDown,
  ChevronUp,
  Compass,
  Copy,
  Flag,
  Gauge,
  Hand,
  Maximize2,
  Minimize2,
  Moon,
  MousePointerClick,
  Navigation,
  Plane,
  RefreshCw,
  RotateCw,
  Shield,
  Shirt,
  Sparkles,
  Sun,
  Sunset,
  Timer,
  User,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  ChallengeMode,
  GraphicsQuality,
  HudTelemetry,
  MapBuildingBlip,
  TimeOfDay,
} from '../game/types';
import { SUIT_IDS, SUIT_VARIANTS, SuitVariantId } from '../shared/multiplayer';
import { HERO_DEFS, HeroId, UserProfile } from '../shared/progression';
import { Minimap } from './Minimap';

interface ActiveRoomSummary {
  id: string;
  players: number;
}

interface GameHudProps {
  started: boolean;
  webglError: boolean;
  telemetry: HudTelemetry;
  mapBuildings: MapBuildingBlip[];
  mapExpanded: boolean;
  timeOfDay: TimeOfDay;
  muted: boolean;
  dockCollapsed: boolean;
  isFullscreen: boolean;
  isPortraitViewport: boolean;
  rotatedLandscape: boolean;
  roomId: string;
  playerName: string;
  suit: SuitVariantId;
  hero: HeroId;
  userProfile: UserProfile | null;
  onUpdateProfile: (room: string, name: string, suit: SuitVariantId, hero: HeroId) => void;
  onCustomizeUsername: (name: string) => Promise<{ ok: boolean; username?: string; error?: string }>;
  onSwitchHero: (nextHero?: HeroId) => void;
  onChangeGraphicsQuality: (quality: GraphicsQuality) => void;
  onOpenAuthModal: () => void;
  onStart: (pendingName?: string, pendingRoom?: string) => void;
  onChangeTimeOfDay: (tod: TimeOfDay) => void;
  onChangeChallenge: (mode: ChallengeMode) => void;
  onToggleMute: () => void;
  onToggleDock: () => void;
  onToggleLandscape: () => void;
  onToggleFullscreen: () => void;
  onTogglePointerLock: () => void;
  onVirtualMove: (x: number, y: number) => void;
  onSwingHold: (held: boolean) => void;
  onWebZip: () => void;
  onJumpBoost: () => void;
  onDiveHold: (held: boolean) => void;
  onUseAction: () => void;
  onTriggerEmote: () => void;
  onToggleSecretBase: () => void;
  onInteractSecretBase: () => void;
  onToggleMapExpand: (open?: boolean) => void;
  onSetWaypoint: (x: number, z: number) => void;
  onClearWaypoint: () => void;
  onFastTravel: (x: number, z: number) => void;
}

export const GameHud: React.FC<GameHudProps> = ({
  started,
  webglError,
  telemetry,
  mapBuildings,
  mapExpanded,
  timeOfDay,
  muted,
  dockCollapsed,
  isFullscreen,
  isPortraitViewport,
  rotatedLandscape,
  roomId,
  playerName,
  suit,
  hero,
  userProfile,
  onUpdateProfile,
  onCustomizeUsername,
  onSwitchHero,
  onChangeGraphicsQuality,
  onOpenAuthModal,
  onStart,
  onChangeTimeOfDay,
  onChangeChallenge,
  onToggleMute,
  onToggleDock,
  onToggleLandscape,
  onToggleFullscreen,
  onTogglePointerLock,
  onVirtualMove,
  onSwingHold,
  onWebZip,
  onJumpBoost,
  onDiveHold,
  onUseAction,
  onTriggerEmote,
  onToggleSecretBase,
  onInteractSecretBase,
  onToggleMapExpand,
  onSetWaypoint,
  onClearWaypoint,
  onFastTravel,
}) => {
  const joyBaseRef = useRef<HTMLDivElement | null>(null);
  const joyPointerId = useRef<number | null>(null);
  const swingPointerId = useRef<number | null>(null);
  const [knobOffset, setKnobOffset] = useState({ x: 0, y: 0 });
  const [swingPressed, setSwingPressed] = useState(false);
  const [divePressed, setDivePressed] = useState(false);

  const [draftName, setDraftName] = useState(playerName);
  const [nameFocused, setNameFocused] = useState(false);
  const [nameSaving, setNameSaving] = useState(false);
  const [nameFeedback, setNameFeedback] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  const [draftRoom, setDraftRoom] = useState(roomId);
  const [roomFocused, setRoomFocused] = useState(false);
  const [squadOpen, setSquadOpen] = useState(false);
  const [suitDrawerOpen, setSuitDrawerOpen] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);

  const [activeRooms, setActiveRooms] = useState<ActiveRoomSummary[]>([]);
  const [roomsLoading, setRoomsLoading] = useState(false);

  useEffect(() => {
    if (!nameFocused) {
      setDraftName(playerName);
    }
  }, [nameFocused, playerName]);

  useEffect(() => {
    if (!roomFocused) {
      setDraftRoom(roomId);
    }
  }, [roomFocused, roomId]);

  const refreshActiveRooms = useCallback(async () => {
    setRoomsLoading(true);
    try {
      const res = await fetch('/api/rooms');
      if (!res.ok) return;
      const data = (await res.json()) as { rooms?: ActiveRoomSummary[] };
      if (Array.isArray(data.rooms)) {
        setActiveRooms(data.rooms);
      }
    } catch {
      // Ignore transient network errors
    } finally {
      setRoomsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!started || squadOpen) {
      void refreshActiveRooms();
    }
  }, [refreshActiveRooms, squadOpen, started]);

  const safeSetPointerCapture = (el: HTMLElement, pointerId: number) => {
    try {
      if (typeof el.setPointerCapture === 'function') {
        el.setPointerCapture(pointerId);
      }
    } catch {
      // Synthetic or inactive pointer events may throw InvalidStateError; window fallback handles release
    }
  };

  useEffect(() => {
    const onGlobalRelease = (e: PointerEvent) => {
      if (joyPointerId.current === e.pointerId) {
        joyPointerId.current = null;
        setKnobOffset({ x: 0, y: 0 });
        onVirtualMove(0, 0);
      }
      if (swingPointerId.current === e.pointerId) {
        swingPointerId.current = null;
        setSwingPressed(false);
        onSwingHold(false);
      }
    };
    window.addEventListener('pointerup', onGlobalRelease);
    window.addEventListener('pointercancel', onGlobalRelease);
    return () => {
      window.removeEventListener('pointerup', onGlobalRelease);
      window.removeEventListener('pointercancel', onGlobalRelease);
    };
  }, [onSwingHold, onVirtualMove]);

  const updateJoystick = (clientX: number, clientY: number) => {
    const base = joyBaseRef.current;
    if (!base) return;
    const rect = base.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;

    const rawDx = clientX - cx;
    const rawDy = clientY - cy;

    // Map physical screen delta into rotated horizontal frame if CSS rotated 90deg
    const localX = rotatedLandscape ? rawDy : rawDx;
    const localY = rotatedLandscape ? -rawDx : rawDy;

    const maxR = 40;
    const dist = Math.hypot(localX, localY);
    const clampedDist = Math.min(maxR, dist);
    const angle = Math.atan2(localY, localX);
    const kx = dist > 0.01 ? Math.cos(angle) * clampedDist : 0;
    const ky = dist > 0.01 ? Math.sin(angle) * clampedDist : 0;

    setKnobOffset({ x: kx, y: ky });
    onVirtualMove(kx / maxR, -ky / maxR);
  };

  const resetJoystick = () => {
    joyPointerId.current = null;
    setKnobOffset({ x: 0, y: 0 });
    onVirtualMove(0, 0);
  };

  const handleCopyInvite = async () => {
    const url = new URL(window.location.href);
    url.searchParams.set('room', draftRoom.trim().toLowerCase() || roomId);
    try {
      await navigator.clipboard.writeText(url.toString());
      setCopiedInvite(true);
      window.setTimeout(() => setCopiedInvite(false), 1800);
    } catch {
      // Clipboard blocked in restricted iframe
    }
  };

  const commitUsername = async (candidateName: string): Promise<string | null> => {
    setNameFeedback(null);
    setNameSaving(true);
    try {
      const res = await onCustomizeUsername(candidateName);
      if (!res.ok) {
        setNameFeedback({ type: 'error', text: res.error || 'Could not update username.' });
        return null;
      }
      const savedName = res.username ?? candidateName.trim();
      setDraftName(savedName);
      setNameFeedback({ type: 'ok', text: `Callsign saved as "${savedName}"` });
      window.setTimeout(() => {
        setNameFeedback((prev) => (prev?.type === 'ok' ? null : prev));
      }, 2400);
      return savedName;
    } finally {
      setNameSaving(false);
    }
  };

  const handleApplyRoomAndName = async (e: React.FormEvent) => {
    e.preventDefault();
    let finalName = playerName;
    if (draftName.trim() !== playerName) {
      const saved = await commitUsername(draftName);
      if (saved === null) return;
      finalName = saved;
    }
    const cleanTargetRoom = draftRoom.trim() || roomId;
    setDraftRoom(cleanTargetRoom);
    onUpdateProfile(cleanTargetRoom, finalName, suit, hero);
    void refreshActiveRooms();
  };

  const handleJoinRoomChip = (targetRoomId: string) => {
    setDraftRoom(targetRoomId);
    onUpdateProfile(targetRoomId, playerName, suit, hero);
    void refreshActiveRooms();
  };

  const useButtonShortLabel = telemetry.basePrompt
    ? telemetry.basePrompt.action === 'enter'
      ? 'Mt. Base'
      : telemetry.basePrompt.action === 'exit' || telemetry.basePrompt.action === 'summit_lift'
      ? 'Mt. Top'
      : telemetry.basePrompt.action === 'gate_exit'
      ? 'Base Gate'
      : telemetry.basePrompt.action === 'enter_car'
      ? telemetry.vehicleMode === 'car'
        ? 'Exit Car'
        : 'Spider-Car'
      : telemetry.basePrompt.action === 'board_jet'
      ? telemetry.vehicleMode === 'jet'
        ? 'Eject Jet'
        : 'Spider-Jet'
      : telemetry.basePrompt.action === 'equip'
      ? 'Equip'
      : 'Charge'
    : 'Action (E)';

  if (webglError) {
    return (
      <div className="absolute inset-0 z-30 flex items-center justify-center bg-slate-950 p-6">
        <div className="max-w-md rounded-xl border border-white/10 bg-slate-900 p-8 text-center">
          <h1 className="font-display text-2xl font-bold text-white">WebGL Unavailable</h1>
          <p className="mt-3 text-sm leading-relaxed text-slate-300">
            This browser session does not support hardware or WebGL 3D rendering. Please enable graphics acceleration and reload to swing through Midtown.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
      {/* Projected 3D Remote Spider-Man Nameplates */}
      {started &&
        telemetry.remoteLabels.map((label) => (
          <div
            key={label.id}
            className="pointer-events-none absolute -translate-x-1/2 -translate-y-full whitespace-nowrap"
            style={{
              left: `${label.x}px`,
              top: `${label.y}px`,
            }}
          >
            <div className="flex items-center gap-1.5 rounded border border-white/20 bg-slate-950/88 px-2 py-0.5 text-[11px] font-medium text-white">
              <span
                className={`h-2 w-2 rounded-full border ${
                  label.hero === 'miles'
                    ? HERO_DEFS.miles.badgeClass
                    : SUIT_VARIANTS[label.suit]?.swatchClass || SUIT_VARIANTS.classic.swatchClass
                }`}
              />
              <span>{label.name}</span>
              {label.vehicle === 'jet' && (
                <span className="rounded bg-sky-500/25 px-1 text-[9px] font-bold text-sky-300">
                  JET
                </span>
              )}
              {label.vehicle === 'car' && (
                <span className="rounded bg-orange-500/25 px-1 text-[9px] font-bold text-orange-300">
                  CAR
                </span>
              )}
              <span className="font-mono-hud text-[10px] text-amber-300">Lv.{label.level}</span>
              <span className="font-mono-hud text-[10px] text-slate-400">
                {label.distanceM}m
              </span>
            </div>
          </div>
        ))}

      {/* Projected 3D Grapple / Zip Reticle */}
      {started && telemetry.vehicleMode === 'none' && telemetry.reticleScreen.visible && (
        <div
          className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
          style={{
            left: `${telemetry.reticleScreen.x}px`,
            top: `${telemetry.reticleScreen.y}px`,
          }}
        >
          <div
            className={`h-6 w-6 rotate-45 border-2 ${
              telemetry.reticleScreen.isZip
                ? 'border-cyan-400 shadow-[0_0_12px_rgba(34,211,238,0.7)]'
                : 'border-white/90 shadow-[0_0_10px_rgba(255,255,255,0.45)]'
            }`}
          />
        </div>
      )}

      {/* Center Aim Dot */}
      {started && (
        <div className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
          <div className="h-1.5 w-1.5 rounded-full bg-white/80" />
        </div>
      )}

      {/* Top HUD Bar */}
      <header className="pointer-events-none flex items-start justify-between gap-3 px-4 pt-3">
        {/* Top-Left: Primary Telemetry, Level XP & FPS */}
        <div className="pointer-events-auto rounded-lg border border-white/12 bg-slate-950/88 px-3.5 py-2">
          <div className="flex items-baseline gap-3">
            <div>
              <span className="font-display text-xl font-bold tracking-tight text-white font-mono-hud sm:text-2xl">
                {telemetry.speedKmh}
              </span>
              <span className="ml-1 text-[11px] font-medium text-slate-400">km/h</span>
            </div>
            <span className="text-slate-600" aria-hidden="true">/</span>
            <div>
              <span className="font-display text-base font-semibold text-slate-100 font-mono-hud sm:text-lg">
                {telemetry.altitudeM}
              </span>
              <span className="ml-1 text-[11px] text-slate-400">m</span>
            </div>
            <span className="text-slate-600" aria-hidden="true">/</span>
            <div>
              <span className="font-display text-base font-semibold text-amber-400 font-mono-hud sm:text-lg">
                {telemetry.score.toLocaleString()}
              </span>
              <span className="ml-1 text-[11px] text-slate-400">pts</span>
            </div>
            <span className="text-slate-600" aria-hidden="true">/</span>
            <div className="flex items-center gap-1.5">
              <span className="font-mono-hud text-xs font-bold text-cyan-300">
                Lv.{telemetry.level}
              </span>
              <span className="hidden text-[11px] text-slate-300 sm:inline">
                {HERO_DEFS[telemetry.hero].shortName}
              </span>
            </div>
          </div>

          {/* Slim Level XP Progress Bar */}
          <div className="mt-1 flex items-center gap-2">
            <div className="h-1.5 w-28 overflow-hidden rounded-full bg-slate-800 sm:w-36">
              <div
                className="h-full bg-gradient-to-r from-red-500 via-amber-400 to-cyan-400 transition-all duration-200"
                style={{ width: `${Math.round(telemetry.xpProgressRatio * 100)}%` }}
              />
            </div>
            <span className="font-mono-hud text-[10px] text-slate-400">
              {telemetry.xpIntoLevel}/{telemetry.xpForNextLevel} XP · {telemetry.rankTitle}
            </span>
          </div>

          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
            <span className="font-medium text-slate-200">{telemetry.districtName}</span>
            <span aria-hidden="true">·</span>
            <span>{telemetry.stateLabel}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-hud text-cyan-300">{telemetry.fps} FPS</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-hud">
              Emblems {telemetry.tokensCollected}/{telemetry.tokensTotal}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-hud text-emerald-300">
              {telemetry.connectionState === 'connected'
                ? `Room ${telemetry.roomId} (${telemetry.playersOnline})`
                : telemetry.connectionState === 'connecting'
                ? 'Connecting...'
                : 'Reconnecting...'}
            </span>
            {telemetry.pingMs !== null && telemetry.connectionState === 'connected' && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono-hud text-slate-400">{telemetry.pingMs}ms</span>
              </>
            )}
            {telemetry.combo > 1 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-red-400 font-mono-hud">
                  {telemetry.combo}x Combo
                </span>
              </>
            )}
          </div>
        </div>

        {/* Top-Right: Objectives, Profile, MCP Squad, Graphics, Orientation, Aim Lock, Fullscreen & Audio */}
        <div className="pointer-events-auto flex items-start gap-2">
          {started && telemetry.activeChallenge !== 'freeroam' && (
            <div className="rounded-lg border border-cyan-400/35 bg-slate-950/90 px-3 py-2 text-right">
              <div className="text-[11px] font-medium text-cyan-300">
                {telemetry.activeChallenge === 'rings' ? 'Midtown Sky Slalom' : 'Skyline Express'}
              </div>
              <div className="mt-0.5 flex items-baseline justify-end gap-2.5 font-mono-hud">
                <span className="text-sm font-bold text-white">
                  {telemetry.challengeProgress}/{telemetry.challengeTotal}
                </span>
                <span className="text-xs text-slate-300">
                  {telemetry.challengeTimerSec.toFixed(1)}s
                </span>
              </div>
            </div>
          )}

          {started && telemetry.activeChallenge === 'freeroam' && telemetry.beaconActive && (
            <div className="flex items-center gap-2.5 rounded-lg border border-red-500/40 bg-slate-950/90 px-3 py-2">
              <div
                className="flex h-7 w-7 items-center justify-center rounded-full bg-red-600/20 text-red-400"
                style={{ transform: `rotate(${-telemetry.beaconRelativeAngle}rad)` }}
                title="Signal Direction"
              >
                <Navigation className="h-4 w-4" />
              </div>
              <div className="text-right">
                <div className="text-[11px] font-medium text-red-400">Shared Signal</div>
                <div className="font-mono-hud text-xs font-semibold text-white">
                  {telemetry.beaconDistanceM}m · {telemetry.beaconTimerSec}s
                </div>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={onOpenAuthModal}
            className="flex h-9 items-center gap-1.5 rounded-lg border border-white/15 bg-slate-950/90 px-2.5 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-900 hover:text-white whitespace-nowrap"
          >
            <User className="h-3.5 w-3.5 text-red-400" />
            <span>{userProfile ? userProfile.username : playerName}</span>
          </button>

          {started && (
            <button
              type="button"
              onClick={() => {
                setSuitDrawerOpen(false);
                setSquadOpen((prev) => !prev);
              }}
              className={`flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                squadOpen
                  ? 'border-emerald-400/60 bg-emerald-600/25 text-white'
                  : 'border-white/15 bg-slate-950/90 text-slate-200 hover:bg-slate-900'
              }`}
            >
              <Users className="h-3.5 w-3.5 text-emerald-400" />
              <span className="font-mono-hud">MCP ({telemetry.playersOnline})</span>
            </button>
          )}

          <button
            type="button"
            onClick={() =>
              onChangeGraphicsQuality(telemetry.graphicsQuality === 'high' ? 'balanced' : 'high')
            }
            title="Toggle Graphics Quality (High Shaders vs High FPS)"
            className="hidden h-9 items-center gap-1.5 rounded-lg border border-white/15 bg-slate-950/90 px-2.5 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-900 hover:text-white sm:flex whitespace-nowrap"
          >
            <Gauge className="h-3.5 w-3.5 text-cyan-400" />
            <span>{telemetry.graphicsQuality === 'high' ? 'Ultra Shaders' : 'Max FPS'}</span>
          </button>

          {isPortraitViewport && (
            <button
              type="button"
              onClick={onToggleLandscape}
              title={rotatedLandscape ? 'Switch to Vertical View' : 'Switch to Horizontal View'}
              className="flex h-9 items-center gap-1.5 rounded-lg border border-white/15 bg-slate-950/90 px-2.5 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-900 hover:text-white whitespace-nowrap"
            >
              <RotateCw className="h-3.5 w-3.5" />
              <span>{rotatedLandscape ? 'Horizontal' : 'Vertical'}</span>
            </button>
          )}

          {started && (
            <button
              type="button"
              onClick={onTogglePointerLock}
              title="Toggle Mouse Aim Lock (L)"
              className={`hidden h-9 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors sm:flex whitespace-nowrap ${
                telemetry.pointerLocked
                  ? 'border-red-500/60 bg-red-600/25 text-white'
                  : 'border-white/15 bg-slate-950/90 text-slate-200 hover:bg-slate-900'
              }`}
            >
              <MousePointerClick className="h-3.5 w-3.5" />
              <span>{telemetry.pointerLocked ? 'Aim Locked (Esc)' : 'Lock Aim (L)'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onToggleFullscreen}
            title="Toggle Full Screen (V)"
            aria-label={isFullscreen ? 'Exit Full Screen' : 'Enter Full Screen'}
            className={`flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
              isFullscreen
                ? 'border-cyan-400/60 bg-cyan-600/25 text-cyan-200 hover:bg-cyan-600/40 hover:text-white'
                : 'border-white/15 bg-slate-950/90 text-slate-200 hover:bg-slate-900 hover:text-white'
            }`}
          >
            {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">{isFullscreen ? 'Exit Full' : 'Full Screen'}</span>
          </button>

          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? 'Unmute audio' : 'Mute audio'}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/15 bg-slate-950/90 text-slate-200 transition-colors hover:bg-slate-900 hover:text-white"
          >
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>
        </div>
      </header>

      {/* Usable Interactive Minimap & Expandable Tactical Map Modal */}
      {started && (
        <Minimap
          buildings={mapBuildings}
          data={telemetry.minimap}
          inBase={telemetry.inBase}
          expanded={mapExpanded}
          rotatedLandscape={rotatedLandscape}
          onToggleExpand={onToggleMapExpand}
          onSetWaypoint={onSetWaypoint}
          onClearWaypoint={onClearWaypoint}
          onFastTravel={onFastTravel}
          onToggleSecretBase={onToggleSecretBase}
        />
      )}

      {/* Upgraded Multiplayer Control Panel (MCP) & Squad Drawer */}
      {started && squadOpen && (
        <aside className="pointer-events-auto absolute right-4 top-14 z-30 max-h-[82dvh] w-80 overflow-y-auto rounded-xl border border-white/15 bg-slate-950/95 p-3.5 shadow-2xl">
          <div className="flex items-center justify-between border-b border-white/10 pb-2">
            <div>
              <h2 className="font-display text-sm font-bold text-white">
                Multiplayer Control Panel
              </h2>
              <p className="text-[11px] text-slate-400 font-mono-hud">
                Room {telemetry.roomId} · {telemetry.playersOnline} online
                {telemetry.pingMs !== null ? ` · ${telemetry.pingMs}ms` : ''}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSquadOpen(false)}
              className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              aria-label="Close multiplayer panel"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Squad Roster with Hero & Vehicle/Base Badges */}
          <div className="mt-2.5 max-h-36 space-y-1.5 overflow-y-auto pr-1">
            {telemetry.roster.map((entry, idx) => (
              <div
                key={entry.id}
                className={`flex items-center justify-between rounded-md px-2 py-1.5 text-xs ${
                  entry.isLocal ? 'border border-red-500/35 bg-red-600/20' : 'bg-slate-900/90'
                }`}
              >
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className="font-mono-hud text-[11px] text-slate-500">#{idx + 1}</span>
                  <span
                    className={`h-2.5 w-2.5 shrink-0 rounded-full border ${
                      SUIT_VARIANTS[entry.suit]?.swatchClass || SUIT_VARIANTS.classic.swatchClass
                    }`}
                  />
                  <span className="truncate font-medium text-white">
                    {entry.name}
                    {entry.isLocal ? ' (You)' : ''}
                  </span>
                  {entry.vehicle === 'jet' && (
                    <span className="shrink-0 rounded bg-sky-500/20 px-1 py-0.2 text-[9px] font-bold text-sky-300">
                      Jet
                    </span>
                  )}
                  {entry.vehicle === 'car' && (
                    <span className="shrink-0 rounded bg-orange-500/20 px-1 py-0.2 text-[9px] font-bold text-orange-300">
                      Car
                    </span>
                  )}
                  {entry.inBase && entry.vehicle === 'none' && (
                    <span className="shrink-0 rounded bg-cyan-500/20 px-1 py-0.2 text-[9px] font-bold text-cyan-300">
                      Base
                    </span>
                  )}
                  <span className="shrink-0 font-mono-hud text-[10px] text-cyan-300">
                    Lv.{entry.level}
                  </span>
                </div>
                <span className="ml-2 shrink-0 font-mono-hud font-semibold text-amber-400">
                  {entry.score.toLocaleString()}
                </span>
              </div>
            ))}
          </div>

          {/* Active Rooms Discovery */}
          <div className="mt-3 border-t border-white/10 pt-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Live Midtown Rooms
              </span>
              <button
                type="button"
                onClick={() => void refreshActiveRooms()}
                className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-cyan-300 hover:bg-slate-800"
              >
                <RefreshCw className={`h-3 w-3 ${roomsLoading ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            </div>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {activeRooms.length === 0 ? (
                <span className="text-[11px] text-slate-500">Only your room active</span>
              ) : (
                activeRooms.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => handleJoinRoomChip(r.id)}
                    className={`rounded-md border px-2 py-1 font-mono-hud text-[10px] transition-colors ${
                      r.id === telemetry.roomId
                        ? 'border-emerald-400/60 bg-emerald-600/25 text-emerald-200'
                        : 'border-white/15 bg-slate-900 text-slate-300 hover:border-cyan-400/50 hover:text-white'
                    }`}
                  >
                    {r.id} ({r.players})
                  </button>
                ))
              )}
            </div>
          </div>

          {/* Customize Username & Room Code Form */}
          <form onSubmit={handleApplyRoomAndName} className="mt-3 space-y-2 border-t border-white/10 pt-2.5">
            <div>
              <label className="block text-[10px] font-medium text-slate-400">
                Customize Username / Callsign
              </label>
              <div className="mt-1 flex gap-1.5">
                <input
                  type="text"
                  value={draftName}
                  onFocus={() => setNameFocused(true)}
                  onBlur={() => setNameFocused(false)}
                  onChange={(e) => {
                    setDraftName(e.target.value);
                    setNameFeedback(null);
                  }}
                  maxLength={18}
                  placeholder="Your Spider Name"
                  className="w-full rounded-md border border-white/15 bg-slate-900 px-2.5 py-1.5 text-xs text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={nameSaving}
                  onClick={() => void commitUsername(draftName)}
                  className="shrink-0 rounded-md bg-cyan-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-60"
                >
                  {nameSaving ? '...' : 'Save'}
                </button>
              </div>
              {nameFeedback && (
                <p
                  className={`mt-1 text-[10px] ${
                    nameFeedback.type === 'error' ? 'text-red-300' : 'text-emerald-300'
                  }`}
                >
                  {nameFeedback.text}
                </p>
              )}
            </div>

            <div className="flex gap-1.5">
              <input
                type="text"
                value={draftRoom}
                onFocus={() => setRoomFocused(true)}
                onBlur={() => setRoomFocused(false)}
                onChange={(e) => setDraftRoom(e.target.value)}
                maxLength={24}
                placeholder="Room code"
                className="w-full rounded-md border border-white/15 bg-slate-900 px-2.5 py-1.5 font-mono-hud text-xs text-white placeholder-slate-500 focus:border-red-500 focus:outline-none"
              />
              <button
                type="submit"
                className="rounded-md bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-500 whitespace-nowrap"
              >
                Join Room
              </button>
            </div>
            <button
              type="button"
              onClick={handleCopyInvite}
              className="flex w-full items-center justify-center gap-1.5 rounded-md border border-white/15 bg-slate-900 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
            >
              {copiedInvite ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copiedInvite ? 'Invite Link Copied' : 'Copy Room Invite Link'}</span>
            </button>
          </form>
        </aside>
      )}

      {/* Quick Suit Selector Drawer in Active Gameplay */}
      {started && suitDrawerOpen && (
        <aside className="pointer-events-auto absolute bottom-20 left-1/2 z-30 w-80 -translate-x-1/2 rounded-xl border border-white/15 bg-slate-950/95 p-3 shadow-2xl">
          <div className="flex items-center justify-between border-b border-white/10 pb-2">
            <span className="font-display text-xs font-bold text-white">Spider-Suit Armory (10)</span>
            <button
              type="button"
              onClick={() => setSuitDrawerOpen(false)}
              className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              aria-label="Close suit drawer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="mt-2.5 grid grid-cols-2 gap-1.5">
            {SUIT_IDS.map((variantId) => {
              const def = SUIT_VARIANTS[variantId];
              const selected = suit === variantId;
              return (
                <button
                  key={variantId}
                  type="button"
                  onClick={() => {
                    onUpdateProfile(roomId, playerName, variantId, hero);
                    setSuitDrawerOpen(false);
                  }}
                  className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left text-xs font-medium transition-colors ${
                    selected
                      ? 'border-white bg-white/15 text-white'
                      : 'border-white/12 bg-slate-900 text-slate-300 hover:border-white/30 hover:text-white'
                  }`}
                >
                  <span className={`h-3 w-3 shrink-0 rounded-full border-2 ${def.swatchClass}`} />
                  <span className="truncate">{def.label}</span>
                </button>
              );
            })}
          </div>
        </aside>
      )}

      {/* 3-Second Spider-Car NYC Teleport Countdown Overlay */}
      {started && telemetry.carTeleportSec !== null && (
        <div className="pointer-events-auto absolute left-1/2 top-24 z-30 w-80 -translate-x-1/2 rounded-xl border border-cyan-400/70 bg-slate-950/95 p-3.5 text-center shadow-2xl">
          <div className="flex items-center justify-center gap-2 font-display text-xs font-bold tracking-wider text-cyan-300">
            <Car className="h-4 w-4" />
            <span>SPIDER-CAR NYC TELEPORT</span>
          </div>
          <div className="mt-1 font-mono-hud text-3xl font-extrabold text-white">
            {telemetry.carTeleportSec.toFixed(1)}s
          </div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className="h-full bg-gradient-to-r from-red-500 via-amber-400 to-cyan-400 transition-all duration-100"
              style={{
                width: `${Math.min(100, Math.max(0, ((3 - telemetry.carTeleportSec) / 3) * 100))}%`,
              }}
            />
          </div>
          <p className="mt-1.5 text-[11px] text-slate-300">
            Teleporting Spider-Car & Hero to Midtown Avenue...
          </p>
          <button
            type="button"
            onClick={onUseAction}
            className="mt-2 rounded-md border border-white/20 bg-slate-900 px-3 py-1 text-[11px] font-semibold text-slate-200 hover:bg-slate-800 hover:text-white"
          >
            Cancel & Exit (E)
          </button>
        </div>
      )}

      {/* Transient Event Banner */}
      {started && telemetry.eventBanner && telemetry.carTeleportSec === null && (
        <div className="pointer-events-none absolute left-1/2 top-16 -translate-x-1/2">
          <div className="rounded-lg border border-white/15 bg-slate-950/90 px-4 py-1.5 font-display text-sm font-semibold tracking-wide text-white">
            {telemetry.eventBanner}
          </div>
        </div>
      )}

      {/* Initial Start & Online Lobby / MCP Overlay */}
      {!started && (
        <div className="pointer-events-auto absolute inset-0 z-20 flex items-center justify-center bg-gradient-to-t from-slate-950/92 via-slate-950/55 to-slate-950/35 p-3">
          <div className="max-h-[94dvh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-white/12 bg-slate-950/92 p-4 text-center sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2.5 text-left">
              <p className="text-[11px] font-medium tracking-wide text-red-400">
                Online Midtown · {telemetry.playersOnline} Online in{' '}
                <span className="font-mono-hud text-emerald-300">{telemetry.roomId}</span>
              </p>
              <button
                type="button"
                onClick={onOpenAuthModal}
                className="flex items-center gap-1.5 rounded-lg border border-white/20 bg-slate-900 px-2.5 py-1 text-xs font-semibold text-white hover:bg-slate-800"
              >
                <User className="h-3.5 w-3.5 text-red-400" />
                <span>
                  {userProfile
                    ? `${userProfile.username} (Lv.${telemetry.level})`
                    : 'Google / Sign In / Sign Up'}
                </span>
              </button>
            </div>

            <h1 className="mt-2 font-display text-2xl font-bold tracking-tight text-white sm:text-3xl text-balance">
              Midtown Web-Slinger 3D
            </h1>
            <p className="mx-auto mt-1 max-w-lg text-xs leading-relaxed text-slate-300">
              Switch Peter Parker & Miles Morales with auto-matching suits, fly the Mountain Top Spider-Jet, or board the Base Spider-Car to teleport straight to NYC.
            </p>

            {/* Peter Parker vs Miles Morales Switcher */}
            <div className="mt-2.5 grid grid-cols-2 gap-2 text-left">
              {(['peter', 'miles'] as HeroId[]).map((hId) => {
                const def = HERO_DEFS[hId];
                const selected = hero === hId;
                return (
                  <button
                    key={hId}
                    type="button"
                    onClick={() => onSwitchHero(hId)}
                    className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 transition-colors ${
                      selected
                        ? 'border-red-500 bg-red-600/20 text-white'
                        : 'border-white/12 bg-slate-900/90 text-slate-300 hover:border-white/30'
                    }`}
                  >
                    <span className={`h-4 w-4 shrink-0 rounded-full border-2 ${def.badgeClass}`} />
                    <div className="min-w-0">
                      <div className="font-display text-xs font-bold sm:text-sm">{def.name}</div>
                      <div className="truncate text-[10px] text-slate-400">{def.subtitle}</div>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Compact Horizontal Multiplayer Setup Row (Customizable Username + Room) */}
            <div className="mt-2.5 grid grid-cols-1 gap-2.5 text-left sm:grid-cols-2">
              <div>
                <label className="block text-[11px] font-medium text-slate-400">
                  Customize Username / Callsign
                </label>
                <div className="mt-1 flex gap-1.5">
                  <input
                    type="text"
                    value={draftName}
                    maxLength={18}
                    onFocus={() => setNameFocused(true)}
                    onBlur={() => setNameFocused(false)}
                    onChange={(e) => {
                      setDraftName(e.target.value);
                      setNameFeedback(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void commitUsername(draftName);
                      }
                    }}
                    placeholder="Spider-101"
                    className="w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-1.5 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={nameSaving}
                    onClick={() => void commitUsername(draftName)}
                    className="shrink-0 rounded-lg bg-cyan-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-60"
                  >
                    {nameSaving ? '...' : 'Save'}
                  </button>
                </div>
                {nameFeedback && (
                  <p
                    className={`mt-1 text-[11px] ${
                      nameFeedback.type === 'error' ? 'text-red-300' : 'text-emerald-300'
                    }`}
                  >
                    {nameFeedback.text}
                  </p>
                )}
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-400">
                  Room Code (Share to play together)
                </label>
                <div className="mt-1 flex gap-1.5">
                  <input
                    type="text"
                    value={draftRoom}
                    maxLength={24}
                    onFocus={() => setRoomFocused(true)}
                    onBlur={() => setRoomFocused(false)}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDraftRoom(val);
                      onUpdateProfile(val, playerName, suit, hero);
                    }}
                    placeholder="midtown-1"
                    className="w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-1.5 font-mono-hud text-sm text-white placeholder-slate-500 focus:border-red-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleCopyInvite}
                    title="Copy Room Invite Link"
                    className="flex shrink-0 items-center gap-1 rounded-lg border border-white/15 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
                  >
                    {copiedInvite ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copiedInvite ? 'Copied' : 'Invite'}</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Live Multiplayer Rooms Strip */}
            {activeRooms.length > 0 && (
              <div className="mt-2 flex flex-wrap items-center justify-center gap-1.5">
                <span className="text-[10px] font-medium text-slate-400">Active Rooms:</span>
                {activeRooms.slice(0, 5).map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => handleJoinRoomChip(r.id)}
                    className={`rounded-md border px-2 py-0.5 font-mono-hud text-[10px] transition-colors ${
                      r.id === telemetry.roomId
                        ? 'border-emerald-400/60 bg-emerald-600/20 text-emerald-200'
                        : 'border-white/15 bg-slate-900 text-slate-300 hover:border-cyan-400/50 hover:text-white'
                    }`}
                  >
                    {r.id} ({r.players})
                  </button>
                ))}
              </div>
            )}

            {/* 10-Suit Selector */}
            <div className="mt-2.5 flex flex-wrap items-center justify-center gap-1.5">
              {SUIT_IDS.map((variantId) => {
                const def = SUIT_VARIANTS[variantId];
                const selected = suit === variantId;
                return (
                  <button
                    key={variantId}
                    type="button"
                    onClick={() => onUpdateProfile(draftRoom, playerName, variantId, hero)}
                    className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      selected
                        ? 'border-white bg-white/15 text-white'
                        : 'border-white/12 bg-slate-900/90 text-slate-300 hover:border-white/30 hover:text-white'
                    }`}
                  >
                    <span className={`h-2.5 w-2.5 rounded-full border-2 ${def.swatchClass}`} />
                    <span>{def.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="mt-2 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[11px] text-slate-400">
              <span>WASD / Stick · Move</span>
              <span aria-hidden="true">·</span>
              <span>F / Hold · Swing</span>
              <span aria-hidden="true">·</span>
              <span>E · Use / Enter Vehicle</span>
              <span aria-hidden="true">·</span>
              <span>B · Mountain Base</span>
              <span aria-hidden="true">·</span>
              <span>M · Map</span>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => onStart(draftName, draftRoom)}
                className="rounded-lg bg-red-600 px-8 py-2 font-display text-base font-bold tracking-wide text-white transition-colors hover:bg-red-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-400 whitespace-nowrap"
              >
                Enter Online Midtown
              </button>
              <button
                type="button"
                onClick={onToggleFullscreen}
                className={`flex items-center gap-1.5 rounded-lg border px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                  isFullscreen
                    ? 'border-cyan-400/60 bg-cyan-600/25 text-cyan-200 hover:bg-cyan-600/35'
                    : 'border-white/20 bg-slate-900 text-white hover:bg-slate-800'
                }`}
              >
                {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
                <span>{isFullscreen ? 'Exit Full Screen' : 'Full Screen'}</span>
              </button>
              {!userProfile && (
                <button
                  type="button"
                  onClick={onOpenAuthModal}
                  className="rounded-lg border border-white/20 bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
                >
                  Sign in with Google
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ACTIVE GAMEPLAY UI: Left Virtual Joystick + Right Action Cluster (with USE & POSE) */}
      {started && (
        <>
          {/* Left Thumb Virtual Analog Joystick */}
          <div className="pointer-events-auto absolute bottom-5 left-5 z-20 flex flex-col items-center gap-1.5">
            <div
              ref={joyBaseRef}
              onPointerDown={(e) => {
                e.stopPropagation();
                joyPointerId.current = e.pointerId;
                safeSetPointerCapture(e.currentTarget, e.pointerId);
                updateJoystick(e.clientX, e.clientY);
              }}
              onPointerMove={(e) => {
                if (joyPointerId.current === e.pointerId) {
                  e.stopPropagation();
                  updateJoystick(e.clientX, e.clientY);
                }
              }}
              onPointerUp={(e) => {
                if (joyPointerId.current === e.pointerId) {
                  e.stopPropagation();
                  resetJoystick();
                }
              }}
              onPointerCancel={resetJoystick}
              className="relative flex h-26 w-26 touch-none items-center justify-center rounded-full border-2 border-white/25 bg-slate-950/65 sm:h-28 sm:w-28"
            >
              <div className="pointer-events-none absolute h-16 w-px bg-white/12" />
              <div className="pointer-events-none absolute h-px w-16 bg-white/12" />
              <div
                className="pointer-events-none h-10 w-10 rounded-full border border-white/40 bg-red-600/90 shadow-lg sm:h-11 sm:w-11"
                style={{
                  transform: `translate(${knobOffset.x}px, ${knobOffset.y}px)`,
                }}
              />
            </div>
            <span className="text-[10px] font-medium tracking-wide text-slate-300">
              {telemetry.vehicleMode === 'jet'
                ? 'Steer / Bank'
                : telemetry.vehicleMode === 'car'
                ? 'Drive / Steer'
                : 'Move / Steer'}
            </span>
          </div>

          {/* Right Thumb Spider-Man Action Buttons */}
          <div className="pointer-events-auto absolute bottom-5 right-5 z-20 flex items-end gap-2.5 sm:gap-3">
            <div className="flex flex-col items-end gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    onTriggerEmote();
                  }}
                  title="Hero Pose / Aerial Trick (G)"
                  className="flex h-11 w-11 touch-none flex-col items-center justify-center rounded-full border-2 border-purple-400/50 bg-slate-950/85 font-display text-[10px] font-bold text-purple-200 transition-transform hover:bg-purple-600/30 active:scale-95"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>POSE</span>
                </button>

                <button
                  type="button"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setDivePressed(true);
                    onDiveHold(true);
                  }}
                  onPointerUp={(e) => {
                    e.stopPropagation();
                    setDivePressed(false);
                    onDiveHold(false);
                  }}
                  onPointerLeave={() => {
                    if (divePressed) {
                      setDivePressed(false);
                      onDiveHold(false);
                    }
                  }}
                  onPointerCancel={() => {
                    setDivePressed(false);
                    onDiveHold(false);
                  }}
                  className={`flex h-12 w-12 touch-none flex-col items-center justify-center rounded-full border-2 font-display text-[11px] font-bold transition-transform active:scale-95 sm:h-13 sm:w-13 sm:text-xs ${
                    divePressed
                      ? 'border-amber-300 bg-amber-500 text-slate-950'
                      : 'border-white/25 bg-slate-950/80 text-slate-100 hover:bg-slate-900'
                  }`}
                >
                  {telemetry.vehicleMode !== 'none' ? 'BOOST' : 'DIVE'}
                </button>

                <button
                  type="button"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    onWebZip();
                  }}
                  className={`relative flex h-13 w-13 touch-none flex-col items-center justify-center overflow-hidden rounded-full border-2 font-display text-xs font-bold transition-transform active:scale-95 sm:h-14 sm:w-14 ${
                    telemetry.zipCooldown > 0 || telemetry.vehicleMode !== 'none'
                      ? 'border-slate-600 bg-slate-900/80 text-slate-400'
                      : 'border-cyan-400 bg-cyan-600/85 text-white hover:bg-cyan-500'
                  }`}
                >
                  <span>ZIP</span>
                  {telemetry.zipCooldown > 0 && telemetry.vehicleMode === 'none' && (
                    <span
                      className="absolute bottom-0 left-0 right-0 bg-cyan-400/25"
                      style={{ height: `${Math.round((1 - telemetry.zipCooldown) * 100)}%` }}
                    />
                  )}
                </button>
              </div>

              {/* USE (E) + JUMP / CLIMB Row */}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    onUseAction();
                  }}
                  title="Use / Interact (E)"
                  className={`flex h-12 min-w-18 touch-none flex-col items-center justify-center rounded-full border-2 px-3 font-display font-bold tracking-wide shadow-lg transition-transform active:scale-95 sm:h-13 ${
                    telemetry.basePrompt
                      ? 'border-cyan-300 bg-cyan-500 text-slate-950'
                      : 'border-emerald-400/70 bg-emerald-600/85 text-white hover:bg-emerald-500'
                  }`}
                >
                  <span className="flex items-center gap-1 text-xs">
                    <Hand className="h-3 w-3" />
                    <span>USE</span>
                  </span>
                  <span className="text-[9px] font-medium opacity-90">{useButtonShortLabel}</span>
                </button>

                <button
                  type="button"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    onJumpBoost();
                  }}
                  className="flex h-12 w-20 touch-none items-center justify-center rounded-full border-2 border-white/25 bg-slate-950/82 font-display text-xs font-bold tracking-wide text-white transition-transform hover:bg-slate-900 active:scale-95 sm:h-13"
                >
                  {telemetry.vehicleMode === 'jet'
                    ? 'CLIMB'
                    : telemetry.isSwinging
                    ? 'LAUNCH'
                    : 'JUMP'}
                </button>
              </div>
            </div>

            <button
              type="button"
              onPointerDown={(e) => {
                e.stopPropagation();
                swingPointerId.current = e.pointerId;
                safeSetPointerCapture(e.currentTarget, e.pointerId);
                setSwingPressed(true);
                onSwingHold(true);
              }}
              onPointerUp={(e) => {
                e.stopPropagation();
                swingPointerId.current = null;
                setSwingPressed(false);
                onSwingHold(false);
              }}
              onPointerCancel={() => {
                swingPointerId.current = null;
                setSwingPressed(false);
                onSwingHold(false);
              }}
              className={`flex h-20 w-20 touch-none flex-col items-center justify-center rounded-full border-2 font-display text-sm font-bold tracking-wide shadow-xl transition-transform active:scale-95 sm:h-22 sm:w-22 ${
                swingPressed || telemetry.isSwinging
                  ? 'border-white bg-red-500 text-white'
                  : 'border-red-400/80 bg-red-600/90 text-white hover:bg-red-500'
              }`}
            >
              <span>{telemetry.isSwinging ? 'RELEASE' : 'SWING'}</span>
              <span className="text-[10px] font-normal text-red-100">Hold</span>
            </button>
          </div>

          {/* Active Vehicle HUD Controls Strip */}
          {telemetry.vehicleMode !== 'none' && telemetry.carTeleportSec === null && (
            <div className="pointer-events-auto absolute bottom-20 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2.5 rounded-lg border border-sky-400/45 bg-slate-950/92 px-3 py-1.5 text-xs text-slate-200 shadow-xl whitespace-nowrap">
              {telemetry.vehicleMode === 'car' ? (
                <>
                  <Car className="h-4 w-4 text-orange-400" />
                  <span>W/S Drive · A/D Steer · Shift Boost</span>
                  <button
                    type="button"
                    onClick={onUseAction}
                    className="rounded bg-red-600 px-2.5 py-0.5 text-[11px] font-semibold text-white hover:bg-red-500"
                  >
                    Exit Car (E)
                  </button>
                </>
              ) : (
                <>
                  <Plane className="h-4 w-4 text-sky-400" />
                  <span>W/Shift Afterburner · A/D Bank · Space Climb</span>
                  <button
                    type="button"
                    onClick={onUseAction}
                    className="rounded bg-red-600 px-2.5 py-0.5 text-[11px] font-semibold text-white hover:bg-red-500"
                  >
                    Eject (E)
                  </button>
                </>
              )}
            </div>
          )}

          {/* Contextual Secret Base / Vehicle Prompt Banner */}
          {telemetry.basePrompt && telemetry.vehicleMode === 'none' && (
            <div className="pointer-events-auto absolute bottom-20 left-1/2 z-20 -translate-x-1/2">
              <button
                type="button"
                onClick={onInteractSecretBase}
                className="flex items-center gap-2 rounded-lg border border-cyan-400/60 bg-slate-950/94 px-4 py-2 font-display text-xs font-bold tracking-wide text-cyan-200 shadow-lg transition-colors hover:bg-cyan-600/25 hover:text-white whitespace-nowrap"
              >
                <Shield className="h-3.5 w-3.5 text-cyan-400" />
                <span>{telemetry.basePrompt.label}</span>
              </button>
            </div>
          )}

          {/* Bottom-Center Compact Mode, Hero, Suits, Secret Base & Lighting Bar */}
          <div
            className={`pointer-events-none absolute bottom-3 left-1/2 z-20 -translate-x-1/2 transition-transform duration-200 ease-out ${
              dockCollapsed ? 'translate-y-[calc(100%+16px)]' : 'translate-y-0'
            }`}
          >
            <div className="pointer-events-auto flex justify-center">
              <button
                type="button"
                onClick={onToggleDock}
                className="mb-1 flex items-center gap-1 rounded-md border border-white/12 bg-slate-950/88 px-2.5 py-0.5 text-[11px] font-medium text-slate-300 transition-colors hover:text-white"
              >
                {dockCollapsed ? (
                  <>
                    <ChevronUp className="h-3 w-3" />
                    <span>Modes (H)</span>
                  </>
                ) : (
                  <>
                    <ChevronDown className="h-3 w-3" />
                    <span>Hide (H)</span>
                  </>
                )}
              </button>
            </div>

            <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-1.5 rounded-xl border border-white/12 bg-slate-950/90 px-2.5 py-1.5">
              {/* Challenge Modes */}
              <div className="flex items-center gap-1 rounded-lg bg-slate-900 p-0.5">
                <button
                  type="button"
                  onClick={() => onChangeChallenge('freeroam')}
                  className={`flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                    telemetry.activeChallenge === 'freeroam'
                      ? 'bg-red-600 text-white'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <Compass className="h-3 w-3" />
                  <span>Free Roam</span>
                </button>
                <button
                  type="button"
                  onClick={() => onChangeChallenge('rings')}
                  className={`flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                    telemetry.activeChallenge === 'rings'
                      ? 'bg-red-600 text-white'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <Flag className="h-3 w-3" />
                  <span>Slalom</span>
                </button>
                <button
                  type="button"
                  onClick={() => onChangeChallenge('timetrial')}
                  className={`flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                    telemetry.activeChallenge === 'timetrial'
                      ? 'bg-red-600 text-white'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <Timer className="h-3 w-3" />
                  <span>Time Trial</span>
                </button>
              </div>

              {/* Hero Switch Button (Peter Parker <-> Miles Morales) */}
              <button
                type="button"
                onClick={() => onSwitchHero()}
                title="Switch between Peter Parker and Miles Morales (C)"
                className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  telemetry.hero === 'miles'
                    ? 'border-red-500/70 bg-zinc-900 text-red-200 hover:bg-zinc-800'
                    : 'border-blue-400/50 bg-red-600/25 text-white hover:bg-red-600/40'
                }`}
              >
                <RefreshCw className="h-3 w-3" />
                <span>{telemetry.hero === 'peter' ? 'Peter → Miles' : 'Miles → Peter'}</span>
              </button>

              {/* Quick Suit Picker Button */}
              <button
                type="button"
                onClick={() => {
                  setSquadOpen(false);
                  setSuitDrawerOpen((prev) => !prev);
                }}
                className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                  suitDrawerOpen
                    ? 'border-white bg-white/15 text-white'
                    : 'border-white/15 bg-slate-900 text-slate-200 hover:border-white/30'
                }`}
              >
                <Shirt className="h-3 w-3" />
                <span>{SUIT_VARIANTS[suit]?.label || 'Suit'}</span>
              </button>

              {/* Mountain Secret Base / Summit Toggle */}
              <button
                type="button"
                onClick={onToggleSecretBase}
                className={`flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                  telemetry.inBase
                    ? 'border-red-400/60 bg-red-600 text-white hover:bg-red-500'
                    : 'border-cyan-400/40 bg-cyan-600/25 text-cyan-200 hover:bg-cyan-600/40 hover:text-white'
                }`}
              >
                <Shield className="h-3 w-3" />
                <span>{telemetry.inBase ? 'Mt. Top (B)' : 'Mt. Base (B)'}</span>
              </button>

              {/* Time of Day */}
              <div className="flex items-center gap-1 rounded-lg bg-slate-900 p-0.5">
                <button
                  type="button"
                  onClick={() => onChangeTimeOfDay('golden')}
                  className={`flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                    timeOfDay === 'golden'
                      ? 'bg-amber-500 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <Sunset className="h-3 w-3" />
                  <span>Sunset</span>
                </button>
                <button
                  type="button"
                  onClick={() => onChangeTimeOfDay('noon')}
                  className={`flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                    timeOfDay === 'noon'
                      ? 'bg-sky-400 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <Sun className="h-3 w-3" />
                  <span>Day</span>
                </button>
                <button
                  type="button"
                  onClick={() => onChangeTimeOfDay('night')}
                  className={`flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                    timeOfDay === 'night'
                      ? 'bg-indigo-500 text-white'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <Moon className="h-3 w-3" />
                  <span>Night</span>
                </button>
              </div>
            </div>
          </div>

          {dockCollapsed && (
            <div className="pointer-events-auto absolute bottom-3 left-1/2 z-20 -translate-x-1/2">
              <button
                type="button"
                onClick={onToggleDock}
                className="flex items-center gap-1 rounded-md border border-white/12 bg-slate-950/88 px-2.5 py-1 text-[11px] font-medium text-slate-300 transition-colors hover:text-white"
              >
                <ChevronUp className="h-3 w-3" />
                <span>Modes (H)</span>
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
};
