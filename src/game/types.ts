import * as THREE from 'three';
import type { SuitVariantId, VehicleKind } from '../shared/multiplayer';
import type { HeroId } from '../shared/progression';

export type TimeOfDay = 'golden' | 'noon' | 'night';

export type ChallengeMode = 'freeroam' | 'rings' | 'timetrial';

export type GraphicsQuality = 'high' | 'balanced';

export type DistrictKind = 'midtown' | 'financial' | 'park' | 'waterfront' | 'historic';

export interface BuildingBox {
  id: number;
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  district: DistrictKind;
  hasSpire?: boolean;
  spireHeight?: number;
}

export interface AnchorCandidate {
  point: THREE.Vector3;
  buildingId: number;
  score: number;
  isZipTarget: boolean;
}

export interface RemoteNameplate {
  id: string;
  name: string;
  suit: SuitVariantId;
  hero: HeroId;
  level: number;
  x: number;
  y: number;
  distanceM: number;
  isSwinging: boolean;
  vehicle: VehicleKind;
}

export interface RosterEntry {
  id: string;
  name: string;
  suit: SuitVariantId;
  hero: HeroId;
  level: number;
  score: number;
  beaconsSecured: number;
  isLocal: boolean;
  vehicle: VehicleKind;
  inBase: boolean;
}

export interface BasePrompt {
  label: string;
  action: 'enter' | 'exit' | 'equip' | 'workbench' | 'enter_car' | 'board_jet' | 'summit_lift' | 'gate_exit';
  suit?: SuitVariantId;
}

export interface MapBuildingBlip {
  x: number;
  z: number;
  width: number;
  depth: number;
  district: DistrictKind;
}

export interface MinimapSnapshot {
  worldHalfSize: number;
  playerX: number;
  playerZ: number;
  playerYaw: number;
  secretBaseX: number;
  secretBaseZ: number;
  mountainSummitX: number;
  mountainSummitZ: number;
  carPos: { x: number; z: number } | null;
  jetPos: { x: number; z: number } | null;
  waypoint: { x: number; z: number } | null;
  waypointDistM: number;
  activeRing: { x: number; z: number } | null;
  beacon: { x: number; z: number } | null;
  tokens: { x: number; z: number }[];
  remotes: {
    id: string;
    name: string;
    x: number;
    z: number;
    hero: HeroId;
    inBase: boolean;
    vehicle: VehicleKind;
  }[];
}

export interface HudTelemetry {
  speedKmh: number;
  altitudeM: number;
  score: number;
  combo: number;
  comboTimer: number;
  stateLabel:
    | 'Swinging'
    | 'Web-Zipping'
    | 'Freefall'
    | 'Diving'
    | 'Wall Running'
    | 'Perching'
    | 'Sprinting'
    | 'Hero Pose'
    | 'Driving Spider-Car'
    | 'Flying Spider-Jet'
    | 'Grounded';
  districtName: string;
  tokensCollected: number;
  tokensTotal: number;
  zipCooldown: number; // 0..1 (0 = ready)
  hasSwingTarget: boolean;
  hasZipTarget: boolean;
  isSwinging: boolean;
  reticleScreen: { x: number; y: number; visible: boolean; isZip: boolean };
  activeChallenge: ChallengeMode;
  challengeProgress: number;
  challengeTotal: number;
  challengeTimerSec: number;
  bestTimeSec: number | null;
  beaconActive: boolean;
  beaconDistanceM: number;
  beaconTimerSec: number;
  beaconRelativeAngle: number; // radians relative to camera forward
  eventBanner: string | null;
  pointerLocked: boolean;
  // Hero & Level Progression
  hero: HeroId;
  level: number;
  xp: number;
  xpIntoLevel: number;
  xpForNextLevel: number;
  xpProgressRatio: number;
  rankTitle: string;
  // Performance & Graphics
  graphicsQuality: GraphicsQuality;
  fps: number;
  // Online multiplayer telemetry
  connectionState: 'connecting' | 'connected' | 'reconnecting';
  roomId: string;
  localPlayerId: string | null;
  pingMs: number | null;
  playersOnline: number;
  roster: RosterEntry[];
  remoteLabels: RemoteNameplate[];
  // Secret Base & Vehicle telemetry
  inBase: boolean;
  baseDistanceM: number;
  basePrompt: BasePrompt | null;
  vehicleMode: VehicleKind;
  carTeleportSec: number | null;
  // Minimap & Waypoint telemetry
  minimap: MinimapSnapshot;
}
