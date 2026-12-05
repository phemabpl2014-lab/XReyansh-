import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type Unsubscribe,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Timestamp,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import { SUIT_IDS, type SuitVariantId } from './shared/multiplayer';
import {
  getLevelProgress,
  sanitizeDisplayUsername,
  type HeroId,
  type UserProfile,
} from './shared/progression';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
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

async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

const VALID_SUITS = new Set<SuitVariantId>(SUIT_IDS);

function sanitizeSuitValue(raw: unknown): SuitVariantId {
  if (typeof raw === 'string' && VALID_SUITS.has(raw as SuitVariantId)) {
    return raw as SuitVariantId;
  }
  return 'classic';
}

function sanitizeHeroValue(raw: unknown): HeroId {
  return raw === 'miles' ? 'miles' : 'peter';
}

function docToUserProfile(uid: string, data: Record<string, unknown>): UserProfile {
  const xp = Math.min(9_999_999, Math.max(0, Math.floor(Number(data.xp) || 0)));
  const createdTs = data.createdAt as Timestamp | undefined;
  return {
    uid,
    authProvider: 'google',
    username: sanitizeDisplayUsername(String(data.username || 'Spider-Hero')),
    hero: sanitizeHeroValue(data.hero),
    suit: sanitizeSuitValue(data.suit),
    xp,
    level: getLevelProgress(xp).level,
    totalScore: Math.min(99_999_999, Math.max(0, Math.floor(Number(data.totalScore) || 0))),
    beaconsWon: Math.min(999_999, Math.max(0, Math.floor(Number(data.beaconsWon) || 0))),
    bestTimeSec:
      typeof data.bestTimeSec === 'number' && Number.isFinite(data.bestTimeSec) && data.bestTimeSec > 0
        ? Number(data.bestTimeSec.toFixed(2))
        : null,
    createdAt: createdTs && typeof createdTs.toMillis === 'function' ? createdTs.toMillis() : Date.now(),
  };
}

export async function ensureGoogleUserProfile(
  user: User,
  defaults: {
    preferredName: string;
    hero: HeroId;
    suit: SuitVariantId;
    xp: number;
    score: number;
    beaconsWon: number;
    bestTimeSec: number | null;
  }
): Promise<UserProfile> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);

  let snap;
  try {
    snap = await getDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  if (snap.exists()) {
    return docToUserProfile(user.uid, snap.data() as Record<string, unknown>);
  }

  const initialUsername = sanitizeDisplayUsername(
    user.displayName || defaults.preferredName || `Spider-${user.uid.slice(0, 4)}`,
    `Spider-${user.uid.slice(0, 4)}`
  );
  const xp = Math.min(9_999_999, Math.max(0, Math.floor(defaults.xp || 0)));
  const payload = {
    uid: user.uid,
    username: initialUsername,
    hero: sanitizeHeroValue(defaults.hero),
    suit: sanitizeSuitValue(defaults.suit),
    xp,
    level: getLevelProgress(xp).level,
    totalScore: Math.min(99_999_999, Math.max(0, Math.floor(defaults.score || 0))),
    beaconsWon: Math.min(999_999, Math.max(0, Math.floor(defaults.beaconsWon || 0))),
    bestTimeSec:
      typeof defaults.bestTimeSec === 'number' && defaults.bestTimeSec > 0
        ? Number(defaults.bestTimeSec.toFixed(2))
        : null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(ref, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  return {
    uid: user.uid,
    authProvider: 'google',
    username: initialUsername,
    hero: payload.hero,
    suit: payload.suit,
    xp: payload.xp,
    level: payload.level,
    totalScore: payload.totalScore,
    beaconsWon: payload.beaconsWon,
    bestTimeSec: payload.bestTimeSec,
    createdAt: Date.now(),
  };
}

export async function signInWithGoogle(defaults: {
  preferredName: string;
  hero: HeroId;
  suit: SuitVariantId;
  xp: number;
  score: number;
  beaconsWon: number;
  bestTimeSec: number | null;
}): Promise<UserProfile> {
  const credential = await signInWithPopup(auth, googleProvider);
  return ensureGoogleUserProfile(credential.user, defaults);
}

export async function syncGoogleProfile(
  uid: string,
  updates: Partial<{
    username: string;
    hero: HeroId;
    suit: SuitVariantId;
    xp: number;
    level: number;
    totalScore: number;
    beaconsWon: number;
    bestTimeSec: number | null;
  }>
): Promise<void> {
  if (!auth.currentUser || auth.currentUser.uid !== uid) return;
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);

  const sanitized: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };

  if (updates.username !== undefined) {
    sanitized.username = sanitizeDisplayUsername(updates.username);
  }
  if (updates.hero !== undefined) {
    sanitized.hero = sanitizeHeroValue(updates.hero);
  }
  if (updates.suit !== undefined) {
    sanitized.suit = sanitizeSuitValue(updates.suit);
  }
  if (typeof updates.xp === 'number' && Number.isFinite(updates.xp)) {
    const cleanXp = Math.min(9_999_999, Math.max(0, Math.floor(updates.xp)));
    sanitized.xp = cleanXp;
    sanitized.level = getLevelProgress(cleanXp).level;
  }
  if (typeof updates.totalScore === 'number' && Number.isFinite(updates.totalScore)) {
    sanitized.totalScore = Math.min(99_999_999, Math.max(0, Math.floor(updates.totalScore)));
  }
  if (typeof updates.beaconsWon === 'number' && Number.isFinite(updates.beaconsWon)) {
    sanitized.beaconsWon = Math.min(999_999, Math.max(0, Math.floor(updates.beaconsWon)));
  }
  if (updates.bestTimeSec !== undefined) {
    sanitized.bestTimeSec =
      typeof updates.bestTimeSec === 'number' &&
      Number.isFinite(updates.bestTimeSec) &&
      updates.bestTimeSec > 0 &&
      updates.bestTimeSec <= 9999
        ? Number(updates.bestTimeSec.toFixed(2))
        : null;
  }

  try {
    await updateDoc(ref, sanitized);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function signOutGoogle(): Promise<void> {
  await signOut(auth);
}

export function subscribeFirebaseAuth(cb: (user: User | null) => void): Unsubscribe {
  return onAuthStateChanged(auth, cb);
}
