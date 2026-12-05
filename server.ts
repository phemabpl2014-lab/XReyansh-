import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import {
  SUIT_IDS,
  type ClientNetMessage,
  type PlayerNetPayload,
  type RemotePlayerState,
  type ServerNetMessage,
  type SharedBeaconState,
  type SuitVariantId,
  type VehicleKind,
} from './src/shared/multiplayer.ts';
import { getLevelProgress, type HeroId, type UserProfile } from './src/shared/progression.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const SESSION_SECRET: Buffer = process.env.SESSION_SECRET
  ? Buffer.from(process.env.SESSION_SECRET, 'utf8')
  : crypto.randomBytes(32);

const DATA_DIR = path.resolve(__dirname, '.data');
const USERS_FILE = path.resolve(DATA_DIR, 'users.json');

const VALID_SUITS = new Set<SuitVariantId>(SUIT_IDS);
const VALID_HEROES = new Set<HeroId>(['peter', 'miles']);
const VALID_VEHICLES = new Set<VehicleKind>(['none', 'car', 'jet']);

interface StoredUserRecord extends UserProfile {
  usernameLower: string;
  passwordHash: string;
}

interface TokenPayload {
  sub: string;
  exp: number;
}

const usersByKey = new Map<string, StoredUserRecord>();
let persistQueue: Promise<void> = Promise.resolve();

async function loadUsersStore(): Promise<void> {
  if (!USERS_FILE.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid user store path');
  }
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    const raw = await fs.readFile(USERS_FILE, 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        if (
          item &&
          typeof item === 'object' &&
          typeof (item as StoredUserRecord).usernameLower === 'string' &&
          typeof (item as StoredUserRecord).username === 'string' &&
          typeof (item as StoredUserRecord).passwordHash === 'string'
        ) {
          const rec = item as StoredUserRecord;
          const xp = Math.max(0, Math.floor(Number(rec.xp) || 0));
          usersByKey.set(rec.usernameLower, {
            usernameLower: rec.usernameLower,
            username: rec.username,
            passwordHash: rec.passwordHash,
            hero: sanitizeHero(rec.hero),
            suit: sanitizeSuit(rec.suit),
            xp,
            level: getLevelProgress(xp).level,
            totalScore: Math.max(0, Math.floor(Number(rec.totalScore) || 0)),
            beaconsWon: Math.max(0, Math.floor(Number(rec.beaconsWon) || 0)),
            bestTimeSec:
              typeof rec.bestTimeSec === 'number' && Number.isFinite(rec.bestTimeSec) && rec.bestTimeSec > 0
                ? Number(rec.bestTimeSec.toFixed(2))
                : null,
            createdAt: Number(rec.createdAt) || Date.now(),
          });
        }
      }
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
      console.warn('Could not read users store, starting fresh:', (err as Error).message);
    }
  }
}

function schedulePersistUsers(): Promise<void> {
  const snapshot = JSON.stringify(Array.from(usersByKey.values()), null, 2);
  persistQueue = persistQueue.then(async () => {
    await fs.mkdir(DATA_DIR, { recursive: true });
    const tmpFile = path.resolve(DATA_DIR, `users.${process.pid}.tmp`);
    await fs.writeFile(tmpFile, snapshot, 'utf8');
    await fs.rename(tmpFile, USERS_FILE);
  });
  return persistQueue;
}

function hashPassword(password: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16);
    crypto.scrypt(password, salt, 64, (err, derived) => {
      if (err) {
        reject(err);
        return;
      }
      resolve(`${salt.toString('hex')}:${derived.toString('hex')}`);
    });
  });
}

function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  return new Promise((resolve) => {
    const parts = storedHash.split(':');
    if (parts.length !== 2) {
      resolve(false);
      return;
    }
    const salt = Buffer.from(parts[0], 'hex');
    const expected = Buffer.from(parts[1], 'hex');
    if (salt.length < 8 || expected.length !== 64) {
      resolve(false);
      return;
    }
    crypto.scrypt(password, salt, 64, (err, derived) => {
      if (err || derived.length !== expected.length) {
        resolve(false);
        return;
      }
      resolve(crypto.timingSafeEqual(derived, expected));
    });
  });
}

function signSessionToken(usernameLower: string): string {
  const payload: TokenPayload = {
    sub: usernameLower,
    exp: Date.now() + 1000 * 60 * 60 * 24 * 7, // 7 days
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifySessionToken(token: string): TokenPayload | null {
  if (!token || typeof token !== 'string') return null;
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;
  const encoded = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!encoded || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');

  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as TokenPayload;
    if (!parsed || typeof parsed.sub !== 'string' || typeof parsed.exp !== 'number') {
      return null;
    }
    if (Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function toPublicProfile(record: StoredUserRecord): UserProfile {
  return {
    username: record.username,
    hero: record.hero,
    suit: record.suit,
    xp: record.xp,
    level: getLevelProgress(record.xp).level,
    totalScore: record.totalScore,
    beaconsWon: record.beaconsWon,
    bestTimeSec: record.bestTimeSec,
    createdAt: record.createdAt,
  };
}

function validateUsername(raw: unknown): { ok: true; display: string; lower: string } | { ok: false; error: string } {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Username is required.' };
  }
  const trimmed = raw.trim();
  if (!/^[a-zA-Z0-9_\- ]{3,18}$/.test(trimmed)) {
    return {
      ok: false,
      error: 'Username must be 3-18 characters using letters, numbers, spaces, _ or -.',
    };
  }
  return { ok: true, display: trimmed, lower: trimmed.toLowerCase() };
}

function validatePassword(raw: unknown): { ok: true; value: string } | { ok: false; error: string } {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Password is required.' };
  }
  if (raw.length < 6 || raw.length > 72) {
    return { ok: false, error: 'Password must be 6-72 characters.' };
  }
  return { ok: true, value: raw };
}

interface AuthedRequest extends Request {
  authUser?: StoredUserRecord;
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  const payload = verifySessionToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Invalid or expired session.' });
    return;
  }
  const user = usersByKey.get(payload.sub);
  if (!user) {
    res.status(401).json({ error: 'Account not found.' });
    return;
  }
  req.authUser = user;
  next();
}

// Deterministic rooftop beacon pads aligned to Midtown 11x11 block grid (68m spacing, avoiding 0,0 spire & central park)
interface RooftopPad {
  x: number;
  y: number;
  z: number;
}

function seededRand(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

function buildRooftopBeaconPads(): RooftopPad[] {
  const pads: RooftopPad[] = [];
  const blockSpan = 68;
  const gridHalf = 5;

  for (let gx = -gridHalf; gx <= gridHalf; gx++) {
    for (let gz = -gridHalf; gz <= gridHalf; gz++) {
      // Skip Central Park blocks & central Hero Spire
      const isPark = gx >= -2 && gx <= -1 && gz >= 1 && gz <= 3;
      if (isPark || (gx === 0 && gz === 0)) continue;

      const cx = gx * blockSpan;
      const cz = gz * blockSpan;
      const distFromCenter = Math.hypot(cx, cz);
      const seedBase = (gx + 20) * 131 + (gz + 20) * 977;

      const subCount = distFromCenter < 220 ? 1 : 2;
      if (subCount !== 1) continue; // Single clean rooftop blocks are best for beacons

      const r1 = seededRand(seedBase + 1);
      const r2 = seededRand(seedBase + 2);
      const r3 = seededRand(seedBase + 3);
      let height = 24;
      if (distFromCenter < 130) {
        height = 58 + r1 * 64;
      } else if (distFromCenter < 250) {
        height = 36 + r1 * 48;
      } else {
        height = 18 + r1 * 28;
      }
      if (r2 > 0.72 && distFromCenter < 220) {
        height += 18;
      }
      // Match city.ts tiered rooftop setback cap height when present
      const tiers = height > 52 ? (r3 > 0.45 ? 2 : 1) : 1;
      const topHeight = tiers === 2 ? height + Math.max(8, height * 0.22) : height;
      pads.push({ x: cx, y: topHeight, z: cz });
    }
  }
  return pads;
}

const ROOFTOP_PADS = buildRooftopBeaconPads();

interface ConnectedClient {
  id: string;
  ws: WebSocket;
  roomId: string;
  alive: boolean;
  state: RemotePlayerState;
}

interface RoomState {
  id: string;
  clients: Map<string, ConnectedClient>;
  beacon: SharedBeaconState;
  nextBeaconId: number;
  beaconCooldownSec: number;
  dirty: boolean;
}

const rooms = new Map<string, RoomState>();
let playerSeq = 1;

function sanitizeRoomId(raw: unknown): string {
  if (typeof raw !== 'string') return 'midtown-1';
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, 24);
  return cleaned || 'midtown-1';
}

function sanitizePlayerName(raw: unknown, fallbackNum: number): string {
  if (typeof raw !== 'string') return `Spider-${fallbackNum}`;
  const cleaned = raw.replace(/[^\w\s-]/g, '').trim().slice(0, 18);
  return cleaned || `Spider-${fallbackNum}`;
}

function sanitizeSuit(raw: unknown): SuitVariantId {
  if (typeof raw === 'string' && VALID_SUITS.has(raw as SuitVariantId)) {
    return raw as SuitVariantId;
  }
  return 'classic';
}

function sanitizeHero(raw: unknown): HeroId {
  if (typeof raw === 'string' && VALID_HEROES.has(raw as HeroId)) {
    return raw as HeroId;
  }
  return 'peter';
}

function sanitizeLevel(raw: unknown): number {
  return Math.max(1, Math.min(99, Math.round(clampNum(raw, 1, 99, 1))));
}

function clampNum(v: unknown, min: number, max: number, fallback = 0): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.max(min, Math.min(max, v));
}

function sanitizePayload(raw: Partial<PlayerNetPayload> | undefined): PlayerNetPayload {
  const modeList = new Set([
    'grounded',
    'sprinting',
    'swinging',
    'freefall',
    'diving',
    'wallrun',
    'perching',
    'zipping',
    'emote',
  ]);
  const mode =
    typeof raw?.mode === 'string' && modeList.has(raw.mode)
      ? (raw.mode as PlayerNetPayload['mode'])
      : 'perching';

  return {
    x: clampNum(raw?.x, -1200, 1200, 68),
    y: clampNum(raw?.y, -200, 600, 80),
    z: clampNum(raw?.z, -1200, 1200, 68),
    vx: clampNum(raw?.vx, -200, 200, 0),
    vy: clampNum(raw?.vy, -200, 200, 0),
    vz: clampNum(raw?.vz, -200, 200, 0),
    yaw: clampNum(raw?.yaw, -100, 100, 0),
    mode,
    swingArm: raw?.swingArm === 'left' ? 'left' : 'right',
    swinging: Boolean(raw?.swinging),
    anchorX: clampNum(raw?.anchorX, -1400, 1400, 0),
    anchorY: clampNum(raw?.anchorY, -20, 700, 0),
    anchorZ: clampNum(raw?.anchorZ, -1400, 1400, 0),
    zipping: Boolean(raw?.zipping),
    zipX: clampNum(raw?.zipX, -1400, 1400, 0),
    zipY: clampNum(raw?.zipY, -20, 700, 0),
    zipZ: clampNum(raw?.zipZ, -1400, 1400, 0),
    score: Math.max(0, Math.min(9999999, Math.round(clampNum(raw?.score, 0, 9999999, 0)))),
    tokens: Math.max(0, Math.min(99, Math.round(clampNum(raw?.tokens, 0, 99, 0)))),
    inBase: Boolean(raw?.inBase),
    hero: sanitizeHero(raw?.hero),
    level: sanitizeLevel(raw?.level),
    vehicle:
      typeof raw?.vehicle === 'string' && VALID_VEHICLES.has(raw.vehicle as VehicleKind)
        ? (raw.vehicle as VehicleKind)
        : 'none',
  };
}

function pickNextBeaconPad(prevX: number, prevZ: number): RooftopPad {
  const candidates = ROOFTOP_PADS.filter(
    (p) => Math.hypot(p.x - prevX, p.z - prevZ) > 120
  );
  const pool = candidates.length > 0 ? candidates : ROOFTOP_PADS;
  return pool[Math.floor(Math.random() * pool.length)] ?? { x: 68, y: 70, z: -68 };
}

function getOrCreateRoom(roomId: string): RoomState {
  let room = rooms.get(roomId);
  if (!room) {
    const pad = pickNextBeaconPad(0, 0);
    room = {
      id: roomId,
      clients: new Map(),
      beacon: {
        id: 1,
        active: true,
        x: pad.x,
        y: pad.y,
        z: pad.z,
        remainingSec: 45,
        totalSec: 45,
      },
      nextBeaconId: 2,
      beaconCooldownSec: 0,
      dirty: false,
    };
    rooms.set(roomId, room);
  }
  return room;
}

function sendJson(ws: WebSocket, msg: ServerNetMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function broadcastRoom(room: RoomState, msg: ServerNetMessage, excludeId?: string): void {
  const encoded = JSON.stringify(msg);
  for (const [id, client] of room.clients) {
    if (id === excludeId) continue;
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(encoded);
    }
  }
}

function removeClientFromRoom(client: ConnectedClient): void {
  const room = rooms.get(client.roomId);
  if (!room) return;
  if (room.clients.delete(client.id)) {
    broadcastRoom(room, {
      type: 'player:left',
      playerId: client.id,
      name: client.state.name,
    });
    room.dirty = true;
  }
  if (room.clients.size === 0) {
    rooms.delete(room.id);
  }
}

async function startServer(): Promise<void> {
  await loadUsersStore();

  const app = express();
  app.use(express.json({ limit: '16kb' }));

  app.get('/api/health', (_req, res) => {
    let totalPlayers = 0;
    for (const r of rooms.values()) totalPlayers += r.clients.size;
    res.json({ ok: true, rooms: rooms.size, players: totalPlayers });
  });

  app.post('/api/auth/register', async (req, res) => {
    try {
      const userCheck = validateUsername(req.body?.username);
      if (!userCheck.ok) {
        res.status(400).json({ error: userCheck.error });
        return;
      }
      const passCheck = validatePassword(req.body?.password);
      if (!passCheck.ok) {
        res.status(400).json({ error: passCheck.error });
        return;
      }
      if (usersByKey.has(userCheck.lower)) {
        res.status(409).json({ error: 'Username is already registered. Please Sign In.' });
        return;
      }

      const passwordHash = await hashPassword(passCheck.value);
      const record: StoredUserRecord = {
        usernameLower: userCheck.lower,
        username: userCheck.display,
        passwordHash,
        hero: sanitizeHero(req.body?.hero),
        suit: sanitizeSuit(req.body?.suit),
        xp: 0,
        level: 1,
        totalScore: 0,
        beaconsWon: 0,
        bestTimeSec: null,
        createdAt: Date.now(),
      };
      usersByKey.set(record.usernameLower, record);
      await schedulePersistUsers();

      const token = signSessionToken(record.usernameLower);
      res.status(201).json({ token, profile: toPublicProfile(record) });
    } catch (err) {
      console.error('Register error:', err);
      res.status(500).json({ error: 'Registration failed. Please try again.' });
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    try {
      const userCheck = validateUsername(req.body?.username);
      if (!userCheck.ok) {
        res.status(400).json({ error: 'Invalid username or password.' });
        return;
      }
      const passCheck = validatePassword(req.body?.password);
      if (!passCheck.ok) {
        res.status(400).json({ error: 'Invalid username or password.' });
        return;
      }

      const record = usersByKey.get(userCheck.lower);
      if (!record) {
        res.status(401).json({ error: 'Invalid username or password.' });
        return;
      }
      const matched = await verifyPassword(passCheck.value, record.passwordHash);
      if (!matched) {
        res.status(401).json({ error: 'Invalid username or password.' });
        return;
      }

      const token = signSessionToken(record.usernameLower);
      res.json({ token, profile: toPublicProfile(record) });
    } catch (err) {
      console.error('Login error:', err);
      res.status(500).json({ error: 'Sign in failed. Please try again.' });
    }
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    res.json({ profile: toPublicProfile(req.authUser) });
  });

  app.put('/api/profile', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const user = req.authUser;
      if (!user) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }

      let refreshedToken: string | undefined;
      if (req.body?.username !== undefined) {
        const nameCheck = validateUsername(req.body.username);
        if (!nameCheck.ok) {
          res.status(400).json({ error: nameCheck.error });
          return;
        }
        if (nameCheck.lower !== user.usernameLower) {
          if (usersByKey.has(nameCheck.lower)) {
            res.status(409).json({ error: 'That username is already taken by another hero.' });
            return;
          }
          usersByKey.delete(user.usernameLower);
          user.usernameLower = nameCheck.lower;
          user.username = nameCheck.display;
          usersByKey.set(user.usernameLower, user);
          refreshedToken = signSessionToken(user.usernameLower);
        } else {
          user.username = nameCheck.display;
        }
      }
      if (req.body?.hero !== undefined) {
        user.hero = sanitizeHero(req.body.hero);
      }
      if (req.body?.suit !== undefined) {
        user.suit = sanitizeSuit(req.body.suit);
      }
      if (typeof req.body?.xp === 'number' && Number.isFinite(req.body.xp)) {
        // Monotonic progression capped to sane increment per sync
        const requestedXp = Math.floor(req.body.xp);
        const clampedXp = Math.min(user.xp + 25000, Math.max(user.xp, requestedXp));
        user.xp = Math.min(9_999_999, clampedXp);
        user.level = getLevelProgress(user.xp).level;
      }
      if (typeof req.body?.totalScore === 'number' && Number.isFinite(req.body.totalScore)) {
        const reqScore = Math.floor(req.body.totalScore);
        user.totalScore = Math.min(99_999_999, Math.max(user.totalScore, reqScore));
      }
      if (typeof req.body?.beaconsWon === 'number' && Number.isFinite(req.body.beaconsWon)) {
        const reqBeacons = Math.floor(req.body.beaconsWon);
        user.beaconsWon = Math.min(user.beaconsWon + 10, Math.max(user.beaconsWon, reqBeacons));
      }
      if (typeof req.body?.bestTimeSec === 'number' && Number.isFinite(req.body.bestTimeSec) && req.body.bestTimeSec > 3) {
        const candidate = Number(req.body.bestTimeSec.toFixed(2));
        if (user.bestTimeSec === null || candidate < user.bestTimeSec) {
          user.bestTimeSec = candidate;
        }
      }

      await schedulePersistUsers();
      res.json({
        profile: toPublicProfile(user),
        ...(refreshedToken ? { token: refreshedToken } : {}),
      });
    } catch (err) {
      console.error('Profile update error:', err);
      res.status(500).json({ error: 'Could not save profile.' });
    }
  });

  app.get('/api/rooms', (_req, res) => {
    const list = Array.from(rooms.values())
      .map((r) => ({
        id: r.id,
        players: r.clients.size,
      }))
      .sort((a, b) => b.players - a.players)
      .slice(0, 12);
    res.json({ rooms: list });
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ server: httpServer, path: '/ws' });

  wss.on('connection', (ws, req) => {
    const url = new URL(req.url || '/ws', `http://${req.headers.host || 'localhost'}`);
    const initialRoomId = sanitizeRoomId(url.searchParams.get('room'));
    const fallbackNum = playerSeq++;
    const playerId = `spidey_${fallbackNum}_${Math.random().toString(36).slice(2, 6)}`;
    const initialName = sanitizePlayerName(url.searchParams.get('name'), fallbackNum);
    const initialSuit = sanitizeSuit(url.searchParams.get('suit'));
    const initialHero = sanitizeHero(url.searchParams.get('hero'));
    const initialLevel = sanitizeLevel(Number(url.searchParams.get('level') || 1));

    const room = getOrCreateRoom(initialRoomId);
    const client: ConnectedClient = {
      id: playerId,
      ws,
      roomId: room.id,
      alive: true,
      state: {
        id: playerId,
        name: initialName,
        suit: initialSuit,
        hero: initialHero,
        level: initialLevel,
        x: 68,
        y: 80,
        z: 68,
        vx: 0,
        vy: 0,
        vz: 0,
        yaw: 0,
        mode: 'perching',
        swingArm: 'right',
        swinging: false,
        anchorX: 0,
        anchorY: 0,
        anchorZ: 0,
        zipping: false,
        zipX: 0,
        zipY: 0,
        zipZ: 0,
        score: 0,
        tokens: 0,
        inBase: false,
        vehicle: 'none',
        beaconsSecured: 0,
        updatedAt: Date.now(),
      },
    };

    room.clients.set(playerId, client);

    sendJson(ws, {
      type: 'welcome',
      playerId,
      room: room.id,
      players: Array.from(room.clients.values()).map((c) => c.state),
      beacon: room.beacon,
      serverTime: Date.now(),
    });

    broadcastRoom(
      room,
      {
        type: 'player:joined',
        player: client.state,
      },
      playerId
    );

    ws.on('pong', () => {
      client.alive = true;
    });

    ws.on('message', (raw) => {
      let msg: ClientNetMessage;
      try {
        msg = JSON.parse(raw.toString()) as ClientNetMessage;
      } catch {
        return;
      }
      if (!msg || typeof msg.type !== 'string') return;

      if (msg.type === 'ping') {
        sendJson(ws, { type: 'pong', t: msg.t, serverTime: Date.now() });
        return;
      }

      if (msg.type === 'join') {
        const nextRoomId = sanitizeRoomId(msg.room);
        const nextName = sanitizePlayerName(msg.name, fallbackNum);
        const nextSuit = sanitizeSuit(msg.suit);
        const nextHero = sanitizeHero(msg.hero);
        const nextLevel = sanitizeLevel(msg.level);

        client.state.name = nextName;
        client.state.suit = nextSuit;
        client.state.hero = nextHero;
        client.state.level = nextLevel;
        if (msg.state) {
          Object.assign(client.state, sanitizePayload(msg.state));
        }
        client.state.updatedAt = Date.now();

        if (nextRoomId !== client.roomId) {
          removeClientFromRoom(client);
          client.roomId = nextRoomId;
          const targetRoom = getOrCreateRoom(nextRoomId);
          targetRoom.clients.set(client.id, client);

          sendJson(ws, {
            type: 'welcome',
            playerId: client.id,
            room: targetRoom.id,
            players: Array.from(targetRoom.clients.values()).map((c) => c.state),
            beacon: targetRoom.beacon,
            serverTime: Date.now(),
          });

          broadcastRoom(
            targetRoom,
            {
              type: 'player:joined',
              player: client.state,
            },
            client.id
          );
          targetRoom.dirty = true;
        } else {
          const currentRoom = getOrCreateRoom(client.roomId);
          currentRoom.dirty = true;
        }
        return;
      }

      if (msg.type === 'profile') {
        client.state.name = sanitizePlayerName(msg.name, fallbackNum);
        client.state.suit = sanitizeSuit(msg.suit);
        client.state.hero = sanitizeHero(msg.hero);
        client.state.level = sanitizeLevel(msg.level);
        client.state.updatedAt = Date.now();
        const currentRoom = rooms.get(client.roomId);
        if (currentRoom) currentRoom.dirty = true;
        return;
      }

      if (msg.type === 'state') {
        const clean = sanitizePayload(msg.payload);
        Object.assign(client.state, clean);
        client.state.updatedAt = Date.now();
        const currentRoom = rooms.get(client.roomId);
        if (currentRoom) currentRoom.dirty = true;
        return;
      }

      if (msg.type === 'beacon:claim') {
        const currentRoom = rooms.get(client.roomId);
        if (!currentRoom || !currentRoom.beacon.active) return;
        if (msg.beaconId !== currentRoom.beacon.id) return;

        // Server validates proximity using client claim coordinates + latest state
        const distClaim = Math.hypot(
          msg.x - currentRoom.beacon.x,
          msg.y - currentRoom.beacon.y,
          msg.z - currentRoom.beacon.z
        );
        const distState = Math.hypot(
          client.state.x - currentRoom.beacon.x,
          client.state.y - currentRoom.beacon.y,
          client.state.z - currentRoom.beacon.z
        );
        if (distClaim > 16 && distState > 26) return;

        currentRoom.beacon.active = false;
        currentRoom.beacon.lastWinnerId = client.id;
        currentRoom.beacon.lastWinnerName = client.state.name;
        currentRoom.beaconCooldownSec = 6;
        client.state.beaconsSecured += 1;
        client.state.score += 500;
        currentRoom.dirty = true;

        broadcastRoom(currentRoom, {
          type: 'beacon:update',
          beacon: currentRoom.beacon,
          winnerId: client.id,
          winnerName: client.state.name,
          bonusPoints: 500,
          banner: `${client.state.name} secured the Signal Alert! +500`,
        });
      }
    });

    ws.on('close', () => {
      removeClientFromRoom(client);
    });

    ws.on('error', () => {
      removeClientFromRoom(client);
    });
  });

  // 20 Hz Server Snapshot Broadcast & Shared Beacon Timer Loop
  let lastTick = Date.now();
  setInterval(() => {
    const now = Date.now();
    const dt = Math.min(0.25, (now - lastTick) / 1000);
    lastTick = now;

    for (const room of rooms.values()) {
      if (room.clients.size === 0) continue;

      if (room.beacon.active) {
        room.beacon.remainingSec = Math.max(0, room.beacon.remainingSec - dt);
        if (room.beacon.remainingSec <= 0) {
          room.beacon.active = false;
          room.beaconCooldownSec = 5;
          broadcastRoom(room, {
            type: 'beacon:update',
            beacon: room.beacon,
            banner: 'Signal Alert Expired — Scanning Midtown...',
          });
        }
      } else {
        room.beaconCooldownSec -= dt;
        if (room.beaconCooldownSec <= 0) {
          const pad = pickNextBeaconPad(room.beacon.x, room.beacon.z);
          room.beacon = {
            id: room.nextBeaconId++,
            active: true,
            x: pad.x,
            y: pad.y,
            z: pad.z,
            remainingSec: 45,
            totalSec: 45,
          };
          broadcastRoom(room, {
            type: 'beacon:update',
            beacon: room.beacon,
            banner: 'New Midtown Signal Alert — First Spider-Man Wins!',
          });
        }
      }

      if (room.dirty || room.clients.size > 1) {
        room.dirty = false;
        broadcastRoom(room, {
          type: 'room:snapshot',
          room: room.id,
          players: Array.from(room.clients.values()).map((c) => c.state),
          beacon: room.beacon,
          serverTime: now,
        });
      }
    }
  }, 50);

  // WebSocket heartbeat cleanup every 15s
  setInterval(() => {
    for (const room of rooms.values()) {
      for (const client of room.clients.values()) {
        if (!client.alive) {
          client.ws.terminate();
          removeClientFromRoom(client);
          continue;
        }
        client.alive = false;
        if (client.ws.readyState === WebSocket.OPEN) {
          client.ws.ping();
        }
      }
    }
  }, 15000);

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Midtown Web-Slinger 3D server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
