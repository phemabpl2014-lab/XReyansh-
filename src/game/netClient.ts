import {
  ClientNetMessage,
  PlayerNetPayload,
  RemotePlayerState,
  ServerNetMessage,
  SharedBeaconState,
  SuitVariantId,
} from '../shared/multiplayer';
import type { HeroId } from '../shared/progression';

export type ConnectionState = 'connecting' | 'connected' | 'reconnecting';

export interface NetClientCallbacks {
  onConnectionChange: (state: ConnectionState, pingMs: number | null) => void;
  onWelcome: (
    playerId: string,
    room: string,
    players: RemotePlayerState[],
    beacon: SharedBeaconState
  ) => void;
  onSnapshot: (
    room: string,
    players: RemotePlayerState[],
    beacon: SharedBeaconState
  ) => void;
  onPlayerJoined: (player: RemotePlayerState) => void;
  onPlayerLeft: (playerId: string, name: string) => void;
  onBeaconUpdate: (
    beacon: SharedBeaconState,
    winnerId?: string,
    winnerName?: string,
    bonusPoints?: number,
    banner?: string
  ) => void;
}

export class MidtownNetClient {
  private callbacks: NetClientCallbacks;
  private ws: WebSocket | null = null;
  private room: string;
  private name: string;
  private suit: SuitVariantId;
  private hero: HeroId;
  private level: number;
  private latestLocalState: PlayerNetPayload | null = null;

  private disposed = false;
  private reconnectAttempt = 0;
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private pingMs: number | null = null;

  constructor(
    room: string,
    name: string,
    suit: SuitVariantId,
    hero: HeroId,
    level: number,
    callbacks: NetClientCallbacks
  ) {
    this.room = room;
    this.name = name;
    this.suit = suit;
    this.hero = hero;
    this.level = level;
    this.callbacks = callbacks;
    this.connect();
  }

  private buildWsUrl(): string {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const params = new URLSearchParams({
      room: this.room,
      name: this.name,
      suit: this.suit,
      hero: this.hero,
      level: String(this.level),
    });
    return `${proto}//${window.location.host}/ws?${params.toString()}`;
  }

  private connect(): void {
    if (this.disposed) return;
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore close errors
      }
      this.ws = null;
    }

    this.callbacks.onConnectionChange(
      this.reconnectAttempt === 0 ? 'connecting' : 'reconnecting',
      this.pingMs
    );

    const ws = new WebSocket(this.buildWsUrl());
    this.ws = ws;

    ws.onopen = () => {
      if (this.disposed || this.ws !== ws) return;
      this.reconnectAttempt = 0;
      this.callbacks.onConnectionChange('connected', this.pingMs);
      this.send({
        type: 'join',
        room: this.room,
        name: this.name,
        suit: this.suit,
        hero: this.hero,
        level: this.level,
        state: this.latestLocalState ?? undefined,
      });
      this.sendPing();
      if (this.pingTimer !== null) window.clearInterval(this.pingTimer);
      this.pingTimer = window.setInterval(() => this.sendPing(), 4000);
    };

    ws.onmessage = (evt) => {
      if (this.disposed || this.ws !== ws) return;
      let msg: ServerNetMessage;
      try {
        msg = JSON.parse(String(evt.data)) as ServerNetMessage;
      } catch {
        return;
      }
      if (!msg || typeof msg.type !== 'string') return;

      if (msg.type === 'pong') {
        this.pingMs = Math.max(1, Math.round(performance.now() - msg.t));
        this.callbacks.onConnectionChange('connected', this.pingMs);
      } else if (msg.type === 'welcome') {
        this.callbacks.onWelcome(msg.playerId, msg.room, msg.players, msg.beacon);
      } else if (msg.type === 'room:snapshot') {
        this.callbacks.onSnapshot(msg.room, msg.players, msg.beacon);
      } else if (msg.type === 'player:joined') {
        this.callbacks.onPlayerJoined(msg.player);
      } else if (msg.type === 'player:left') {
        this.callbacks.onPlayerLeft(msg.playerId, msg.name);
      } else if (msg.type === 'beacon:update') {
        this.callbacks.onBeaconUpdate(
          msg.beacon,
          msg.winnerId,
          msg.winnerName,
          msg.bonusPoints,
          msg.banner
        );
      }
    };

    ws.onclose = () => {
      if (this.disposed || this.ws !== ws) return;
      if (this.pingTimer !== null) {
        window.clearInterval(this.pingTimer);
        this.pingTimer = null;
      }
      this.scheduleReconnect();
    };

    ws.onerror = () => {
      // onclose handles backoff reconnect
    };
  }

  private scheduleReconnect(): void {
    if (this.disposed) return;
    if (this.reconnectTimer !== null) window.clearTimeout(this.reconnectTimer);
    this.reconnectAttempt++;
    const delayMs = Math.min(8000, 900 * Math.pow(1.6, Math.min(5, this.reconnectAttempt - 1)));
    this.callbacks.onConnectionChange('reconnecting', this.pingMs);
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delayMs);
  }

  private send(msg: ClientNetMessage): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify(msg));
  }

  private sendPing(): void {
    this.send({ type: 'ping', t: performance.now() });
  }

  public updateProfileAndRoom(
    room: string,
    name: string,
    suit: SuitVariantId,
    hero: HeroId,
    level: number
  ): void {
    const cleanRoom = room.trim().toLowerCase() || 'midtown-1';
    const roomChanged = cleanRoom !== this.room;
    this.room = cleanRoom;
    this.name = name.trim() || 'Spider-1';
    this.suit = suit;
    this.hero = hero;
    this.level = level;

    if (roomChanged) {
      this.send({
        type: 'join',
        room: this.room,
        name: this.name,
        suit: this.suit,
        hero: this.hero,
        level: this.level,
        state: this.latestLocalState ?? undefined,
      });
    } else {
      this.send({
        type: 'profile',
        name: this.name,
        suit: this.suit,
        hero: this.hero,
        level: this.level,
      });
    }
  }

  public sendLocalState(payload: PlayerNetPayload): void {
    this.latestLocalState = payload;
    this.send({ type: 'state', payload });
  }

  public claimBeacon(beaconId: number, x: number, y: number, z: number): void {
    this.send({ type: 'beacon:claim', beaconId, x, y, z });
  }

  public dispose(): void {
    this.disposed = true;
    if (this.reconnectTimer !== null) window.clearTimeout(this.reconnectTimer);
    if (this.pingTimer !== null) window.clearInterval(this.pingTimer);
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
  }
}
