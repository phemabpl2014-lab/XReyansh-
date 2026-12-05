import type { SuitVariantId } from './multiplayer';

export type HeroId = 'peter' | 'miles';

export interface HeroDef {
  id: HeroId;
  name: string;
  shortName: string;
  subtitle: string;
  badgeClass: string;
}

export const HERO_DEFS: Record<HeroId, HeroDef> = {
  peter: {
    id: 'peter',
    name: 'Peter Parker',
    shortName: 'Peter',
    subtitle: 'Classic Acrobat · Precision Web Tech',
    badgeClass: 'bg-red-600 border-blue-400',
  },
  miles: {
    id: 'miles',
    name: 'Miles Morales',
    shortName: 'Miles',
    subtitle: 'Brooklyn Bio-Venom · Electric Surge',
    badgeClass: 'bg-zinc-900 border-red-500',
  },
};

export interface LevelProgress {
  level: number;
  xpIntoLevel: number;
  xpForNextLevel: number;
  progressRatio: number;
  rankTitle: string;
}

export interface HeroPerks {
  zipCooldownFactor: number;
  boostMultiplier: number;
  sprintSpeedBonus: number;
}

export function xpRequiredForLevel(level: number): number {
  const lvl = Math.max(1, Math.floor(level));
  return 200 + (lvl - 1) * 120;
}

export function getRankTitle(level: number): string {
  if (level >= 15) return 'Spider-Legend';
  if (level >= 10) return 'Apex Arachnid';
  if (level >= 6) return 'Skyline Sentinel';
  if (level >= 3) return 'Midtown Slinger';
  return 'Neighborhood Hero';
}

export function getLevelProgress(totalXp: number): LevelProgress {
  let remaining = Math.max(0, Math.floor(Number.isFinite(totalXp) ? totalXp : 0));
  let level = 1;
  while (level < 99) {
    const needed = xpRequiredForLevel(level);
    if (remaining < needed) {
      return {
        level,
        xpIntoLevel: remaining,
        xpForNextLevel: needed,
        progressRatio: Math.min(1, Math.max(0, remaining / needed)),
        rankTitle: getRankTitle(level),
      };
    }
    remaining -= needed;
    level++;
  }
  const maxReq = xpRequiredForLevel(99);
  return {
    level: 99,
    xpIntoLevel: maxReq,
    xpForNextLevel: maxReq,
    progressRatio: 1,
    rankTitle: getRankTitle(99),
  };
}

export function getHeroPerks(level: number): HeroPerks {
  const lvl = Math.max(1, level);
  return {
    zipCooldownFactor: Math.max(0.65, 1 - (lvl - 1) * 0.03),
    boostMultiplier: Math.min(1.28, 1 + (lvl - 1) * 0.018),
    sprintSpeedBonus: Math.min(8, (lvl - 1) * 0.55),
  };
}

export function sanitizeDisplayUsername(raw: string, fallback = 'Spider-Hero'): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_\- ]/g, '').trim().slice(0, 18);
  return cleaned.length >= 3 ? cleaned : fallback;
}

export interface UserProfile {
  username: string;
  hero: HeroId;
  suit: SuitVariantId;
  xp: number;
  level: number;
  totalScore: number;
  beaconsWon: number;
  bestTimeSec: number | null;
  createdAt: number;
  authProvider?: 'local' | 'google';
  uid?: string;
}

export interface AuthResponse {
  token: string;
  profile: UserProfile;
}

export interface ProfileSyncPayload {
  username?: string;
  hero: HeroId;
  suit: SuitVariantId;
  xp: number;
  totalScore: number;
  beaconsWon: number;
  bestTimeSec: number | null;
}
