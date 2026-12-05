import type { HeroId } from './progression';

export type SuitVariantId =
  | 'classic'
  | 'symbiote'
  | 'scarlet'
  | 'noir'
  | 'spider2099'
  | 'mk4'
  | 'antiock'
  | 'bigtime'
  | 'miles_classic'
  | 'miles_2020';

export const SUIT_IDS: SuitVariantId[] = [
  'classic',
  'symbiote',
  'scarlet',
  'noir',
  'spider2099',
  'mk4',
  'antiock',
  'bigtime',
  'miles_classic',
  'miles_2020',
];

export const HERO_DEFAULT_SUIT: Record<HeroId, SuitVariantId> = {
  peter: 'classic',
  miles: 'miles_classic',
};

export function getDefaultSuitForHero(hero: HeroId): SuitVariantId {
  return HERO_DEFAULT_SUIT[hero] ?? 'classic';
}

export type VehicleKind = 'none' | 'car' | 'jet';

export type PlayerMotionMode =
  | 'grounded'
  | 'sprinting'
  | 'swinging'
  | 'freefall'
  | 'diving'
  | 'wallrun'
  | 'perching'
  | 'zipping'
  | 'emote';

export interface SuitVariantDef {
  id: SuitVariantId;
  label: string;
  heroTag?: HeroId;
  primaryHex: number;
  secondaryHex: number;
  accentHex: number;
  eyeHex: number;
  swatchClass: string;
}

export const SUIT_VARIANTS: Record<SuitVariantId, SuitVariantDef> = {
  classic: {
    id: 'classic',
    label: 'Classic Red',
    heroTag: 'peter',
    primaryHex: 0xffffff, // uses suitRed map natively
    secondaryHex: 0xffffff, // uses suitBlue map natively
    accentHex: 0x151821,
    eyeHex: 0xf8fafc,
    swatchClass: 'bg-red-600 border-blue-500',
  },
  symbiote: {
    id: 'symbiote',
    label: 'Symbiote',
    heroTag: 'peter',
    primaryHex: 0x181b22,
    secondaryHex: 0x0d1017,
    accentHex: 0xf8fafc,
    eyeHex: 0xffffff,
    swatchClass: 'bg-zinc-900 border-slate-200',
  },
  scarlet: {
    id: 'scarlet',
    label: 'Iron Gold',
    heroTag: 'peter',
    primaryHex: 0xd92626,
    secondaryHex: 0xefb82e,
    accentHex: 0xf59e0b,
    eyeHex: 0x38bdf8,
    swatchClass: 'bg-amber-500 border-red-600',
  },
  noir: {
    id: 'noir',
    label: 'Stealth Neon',
    heroTag: 'peter',
    primaryHex: 0x1e293b,
    secondaryHex: 0x0f172a,
    accentHex: 0x10b981,
    eyeHex: 0x34d399,
    swatchClass: 'bg-slate-800 border-emerald-400',
  },
  spider2099: {
    id: 'spider2099',
    label: '2099 Neon',
    heroTag: 'peter',
    primaryHex: 0x1d4ed8,
    secondaryHex: 0x0b1530,
    accentHex: 0xf43f5e,
    eyeHex: 0xfb7185,
    swatchClass: 'bg-blue-700 border-rose-500',
  },
  mk4: {
    id: 'mk4',
    label: 'Armor MK IV',
    heroTag: 'peter',
    primaryHex: 0x1f2937,
    secondaryHex: 0x090d16,
    accentHex: 0x10b981,
    eyeHex: 0x34d399,
    swatchClass: 'bg-zinc-800 border-emerald-400',
  },
  antiock: {
    id: 'antiock',
    label: 'Anti-Ock',
    heroTag: 'peter',
    primaryHex: 0x171717,
    secondaryHex: 0x09090b,
    accentHex: 0xfacc15,
    eyeHex: 0xfde047,
    swatchClass: 'bg-neutral-900 border-yellow-400',
  },
  bigtime: {
    id: 'bigtime',
    label: 'Future White',
    heroTag: 'peter',
    primaryHex: 0xf1f5f9,
    secondaryHex: 0x1e293b,
    accentHex: 0x06b6d4,
    eyeHex: 0x22d3ee,
    swatchClass: 'bg-slate-100 border-cyan-400',
  },
  miles_classic: {
    id: 'miles_classic',
    label: 'Miles Brooklyn',
    heroTag: 'miles',
    primaryHex: 0x111318,
    secondaryHex: 0xdc2626,
    accentHex: 0xef4444,
    eyeHex: 0xfef2f2,
    swatchClass: 'bg-neutral-950 border-red-500',
  },
  miles_2020: {
    id: 'miles_2020',
    label: 'Miles 2020',
    heroTag: 'miles',
    primaryHex: 0x0f172a,
    secondaryHex: 0x1e1b4b,
    accentHex: 0x22d3ee,
    eyeHex: 0x38bdf8,
    swatchClass: 'bg-indigo-950 border-cyan-400',
  },
};

export interface PlayerNetPayload {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  mode: PlayerMotionMode;
  swingArm: 'left' | 'right';
  swinging: boolean;
  anchorX: number;
  anchorY: number;
  anchorZ: number;
  zipping: boolean;
  zipX: number;
  zipY: number;
  zipZ: number;
  score: number;
  tokens: number;
  inBase: boolean;
  hero: HeroId;
  level: number;
  vehicle: VehicleKind;
}

export interface RemotePlayerState extends PlayerNetPayload {
  id: string;
  name: string;
  suit: SuitVariantId;
  hero: HeroId;
  level: number;
  beaconsSecured: number;
  updatedAt: number;
}

export interface SharedBeaconState {
  id: number;
  active: boolean;
  x: number;
  y: number;
  z: number;
  remainingSec: number;
  totalSec: number;
  lastWinnerId?: string;
  lastWinnerName?: string;
}

export type ClientNetMessage =
  | {
      type: 'join';
      room: string;
      name: string;
      suit: SuitVariantId;
      hero: HeroId;
      level: number;
      state?: PlayerNetPayload;
    }
  | {
      type: 'profile';
      name: string;
      suit: SuitVariantId;
      hero: HeroId;
      level: number;
    }
  | {
      type: 'state';
      payload: PlayerNetPayload;
    }
  | {
      type: 'beacon:claim';
      beaconId: number;
      x: number;
      y: number;
      z: number;
    }
  | {
      type: 'ping';
      t: number;
    };

export type ServerNetMessage =
  | {
      type: 'welcome';
      playerId: string;
      room: string;
      players: RemotePlayerState[];
      beacon: SharedBeaconState;
      serverTime: number;
    }
  | {
      type: 'room:snapshot';
      room: string;
      players: RemotePlayerState[];
      beacon: SharedBeaconState;
      serverTime: number;
    }
  | {
      type: 'player:joined';
      player: RemotePlayerState;
    }
  | {
      type: 'player:left';
      playerId: string;
      name: string;
    }
  | {
      type: 'beacon:update';
      beacon: SharedBeaconState;
      winnerId?: string;
      winnerName?: string;
      bonusPoints?: number;
      banner?: string;
    }
  | {
      type: 'pong';
      t: number;
      serverTime: number;
    };
