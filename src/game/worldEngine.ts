import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  getDefaultSuitForHero,
  PlayerMotionMode,
  PlayerNetPayload,
  RemotePlayerState,
  SharedBeaconState,
  SUIT_VARIANTS,
  SuitVariantId,
  VehicleKind,
} from '../shared/multiplayer';
import {
  getHeroPerks,
  getLevelProgress,
  HERO_DEFS,
  type HeroId,
  type UserProfile,
} from '../shared/progression';
import { GameAudio } from './audio';
import { CityWorld, createOpenWorldCity } from './city';
import { ConnectionState, MidtownNetClient } from './netClient';
import {
  CAR_TELEPORT_NYC_POS,
  createSecretBase,
  getMountainHeightAt,
  HoloBlipInput,
  MOUNTAIN_CENTER_Z,
  MOUNTAIN_SUMMIT_POS,
  SecretBaseWorld,
} from './secretBase';
import { SpiderManRig } from './spiderman';
import { CityTextures, createCityTextures, disposeCityTextures } from './textures';
import {
  AnchorCandidate,
  BasePrompt,
  ChallengeMode,
  GraphicsQuality,
  HudTelemetry,
  MapBuildingBlip,
  RemoteNameplate,
  RosterEntry,
  TimeOfDay,
} from './types';
import { SpiderCarRig, SpiderJetRig } from './vehicles';

// Pre-allocated scratch math helpers to avoid per-frame GC
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _camForward = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _anchorLocal = new THREE.Vector3();
const _projVec = new THREE.Vector3();
const _quat = new THREE.Quaternion();

interface RemoteAvatar {
  state: RemotePlayerState;
  rig: SpiderManRig;
  carRig?: SpiderCarRig;
  jetRig?: SpiderJetRig;
  webMesh: THREE.Mesh;
  smoothPos: THREE.Vector3;
  smoothYaw: number;
  lastSnapshotMs: number;
}

interface TokenItem {
  mesh: THREE.Group;
  position: THREE.Vector3;
  collected: boolean;
}

interface RingDef {
  position: THREE.Vector3;
  lookAt: THREE.Vector3;
}

const MIDTOWN_RING_COURSE: RingDef[] = [
  { position: new THREE.Vector3(34, 48, 34), lookAt: new THREE.Vector3(34, 52, -34) },
  { position: new THREE.Vector3(34, 54, -34), lookAt: new THREE.Vector3(34, 46, -102) },
  { position: new THREE.Vector3(34, 44, -102), lookAt: new THREE.Vector3(-34, 38, -136) },
  { position: new THREE.Vector3(-34, 36, -136), lookAt: new THREE.Vector3(-34, 34, -204) },
  { position: new THREE.Vector3(-34, 32, -204), lookAt: new THREE.Vector3(-102, 42, -170) },
  { position: new THREE.Vector3(-102, 46, -136), lookAt: new THREE.Vector3(-102, 58, -34) },
  { position: new THREE.Vector3(-102, 60, -34), lookAt: new THREE.Vector3(-102, 68, 68) },
  { position: new THREE.Vector3(-102, 68, 68), lookAt: new THREE.Vector3(-34, 72, 136) },
  { position: new THREE.Vector3(-34, 72, 136), lookAt: new THREE.Vector3(34, 78, 170) },
  { position: new THREE.Vector3(34, 78, 170), lookAt: new THREE.Vector3(102, 68, 102) },
  { position: new THREE.Vector3(102, 66, 102), lookAt: new THREE.Vector3(102, 74, 0) },
  { position: new THREE.Vector3(102, 78, 0), lookAt: new THREE.Vector3(34, 96, 0) },
];

const TIMETRIAL_COURSE: RingDef[] = [
  { position: new THREE.Vector3(0, 115, 42), lookAt: new THREE.Vector3(34, 100, 102) },
  { position: new THREE.Vector3(34, 96, 102), lookAt: new THREE.Vector3(102, 84, 170) },
  { position: new THREE.Vector3(102, 82, 170), lookAt: new THREE.Vector3(170, 72, 102) },
  { position: new THREE.Vector3(170, 70, 102), lookAt: new THREE.Vector3(170, 66, -34) },
  { position: new THREE.Vector3(170, 64, -34), lookAt: new THREE.Vector3(102, 58, -136) },
  { position: new THREE.Vector3(102, 56, -136), lookAt: new THREE.Vector3(0, 48, -170) },
  { position: new THREE.Vector3(0, 44, -170), lookAt: new THREE.Vector3(-102, 56, -136) },
  { position: new THREE.Vector3(-102, 58, -136), lookAt: new THREE.Vector3(-170, 72, -34) },
  { position: new THREE.Vector3(-170, 74, -34), lookAt: new THREE.Vector3(-170, 82, 102) },
  { position: new THREE.Vector3(-170, 86, 102), lookAt: new THREE.Vector3(-68, 102, 102) },
  { position: new THREE.Vector3(-68, 108, 102), lookAt: new THREE.Vector3(0, 130, 0) },
];

function detectSoftwareWebGL(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe/i.test(gpu);
  } catch {
    return false;
  }
}

export interface ProgressionSnapshot {
  hero: HeroId;
  suit: SuitVariantId;
  xp: number;
  level: number;
  totalScore: number;
  beaconsWon: number;
  bestTimeSec: number | null;
}

export class SpiderManWorldEngine {
  private container: HTMLElement;
  private onTelemetry: (t: HudTelemetry) => void;
  private onSuitEquipped: (suit: SuitVariantId) => void;
  private onProgressionSync: (snapshot: ProgressionSnapshot) => void;
  private onWebGlError: () => void;

  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private keyLight!: THREE.DirectionalLight;
  private hemiLight!: THREE.HemisphereLight;
  private textures!: CityTextures;
  private city!: CityWorld;
  private secretBase!: SecretBaseWorld;
  private spiderMan!: SpiderManRig;
  private audio = new GameAudio();
  private resizeObserver: ResizeObserver | null = null;

  private isSoftwareGl = false;
  private frameId = 0;
  private disposed = false;
  private lastTime = performance.now();

  // Game state
  private playing = false;
  private timeOfDay: TimeOfDay = 'golden';
  private challengeMode: ChallengeMode = 'freeroam';
  private rotatedLandscape = false;

  // Player physics state
  private pos = new THREE.Vector3(34, 112, 34);
  private vel = new THREE.Vector3(0, 0, 0);
  private yaw = Math.PI * 0.75;
  private pitch = 0.2;
  private playerFacingYaw = Math.PI * 0.75;
  private grounded = false;
  private groundY = 0;
  private wallRunning = false;
  private wallNormal = new THREE.Vector3();
  private flipTimer = 0;
  private trickStyle = 0;
  private landTimer = 0;
  private emoteTimer = 0;

  // Web swinging & zip state
  private isSwinging = false;
  private swingAnchor = new THREE.Vector3();
  private ropeLength = 40;
  private swingArm: 'left' | 'right' = 'right';
  private webShootAnim = 0;

  private isZipping = false;
  private zipStart = new THREE.Vector3();
  private zipTarget = new THREE.Vector3();
  private zipProgress = 0;
  private zipCooldown = 0;

  private webMesh!: THREE.Mesh;
  private zipWebMesh!: THREE.Mesh;
  private anchorSparkMesh!: THREE.Mesh;
  private sharedWebGeo!: THREE.CylinderGeometry;
  private sharedWebMat!: THREE.MeshStandardMaterial;

  // Online Multiplayer & Progression state
  private netClient: MidtownNetClient | null = null;
  private remoteAvatars = new Map<string, RemoteAvatar>();
  private connectionState: ConnectionState = 'connecting';
  private roomId: string;
  private playerName: string;
  private playerSuit: SuitVariantId;
  private playerHero: HeroId;
  private xp = 0;
  private level = 1;
  private totalProfileScore = 0;
  private swingXpAccum = 0;
  private localPlayerId: string | null = null;
  private localBeaconsSecured = 0;
  private pingMs: number | null = null;
  private netSendAccum = 0;
  private progressionSyncAccum = 0;
  private progressionDirty = false;
  private currentMotionMode: PlayerMotionMode = 'perching';
  private serverBeaconId = 0;
  private claimedBeaconId = -1;

  // Performance & Graphics Quality
  private graphicsQuality: GraphicsQuality = 'high';
  private fps = 60;
  private fpsFrames = 0;
  private fpsAccum = 0;

  // Collectibles, Rings, & Beacon
  private tokens: TokenItem[] = [];
  private tokensCollected = 0;
  private ringMeshes: THREE.Mesh[] = [];
  private activeRingIndex = 0;
  private challengeTimer = 0;
  private bestTimeSec: number | null = null;

  private beaconGroup!: THREE.Group;
  private beaconPos = new THREE.Vector3();
  private beaconActive = false;
  private beaconTimer = 0;
  private nextBeaconDelay = 5;

  // Score & Combo
  private score = 0;
  private combo = 0;
  private comboTimer = 0;
  private eventBanner: string | null = null;
  private bannerTimer = 0;

  // Input state
  private keys = new Set<string>();
  private pointerLocked = false;
  private isDraggingLook = false;
  private lastMouseX = 0;
  private lastMouseY = 0;
  private lookTouchId: number | null = null;
  private lastTouchX = 0;
  private lastTouchY = 0;

  private swingButtonHeld = false;
  private virtualDiveHeld = false;
  private virtualMoveX = 0;
  private virtualMoveY = 0;

  private currentSwingCandidate: AnchorCandidate | null = null;
  private currentZipCandidate: AnchorCandidate | null = null;
  private hudEmitAccum = 0;

  // Secret Base, Vehicles & Waypoint / Minimap state
  private inBase = false;
  private workbenchUsedThisVisit = false;
  private holoBlips: HoloBlipInput[] = [];
  private mapBuildings: MapBuildingBlip[] = [];
  private waypointGroup!: THREE.Group;
  private waypointPos: THREE.Vector3 | null = null;

  private lastSuitByHero: Record<HeroId, SuitVariantId> = {
    peter: 'classic',
    miles: 'miles_classic',
  };
  private localCarRig!: SpiderCarRig;
  private localJetRig!: SpiderJetRig;
  private vehicleMode: VehicleKind = 'none';
  private carInBase = true;
  private carPos = new THREE.Vector3();
  private carYaw = 0.35;
  private carSpeed = 0;
  private carSteerInput = 0;
  private carTeleportTimer: number | null = null;
  private lastTeleportTickSec = 4;

  private jetPos = new THREE.Vector3();
  private jetYaw = 0;
  private jetSpeed = 0;
  private jetVel = new THREE.Vector3();
  private jetBank = 0;
  private jetPitch = 0;

  constructor(
    container: HTMLElement,
    initialProfile: { room: string; name: string; suit: SuitVariantId; hero: HeroId; xp: number },
    onTelemetry: (t: HudTelemetry) => void,
    onSuitEquipped: (suit: SuitVariantId) => void,
    onProgressionSync: (snapshot: ProgressionSnapshot) => void,
    onWebGlError: () => void
  ) {
    this.container = container;
    this.roomId = initialProfile.room || 'midtown-1';
    this.playerName = initialProfile.name || 'Spider-1';
    this.playerHero = initialProfile.hero || 'peter';
    this.playerSuit = initialProfile.suit || getDefaultSuitForHero(this.playerHero);
    this.lastSuitByHero[this.playerHero] = this.playerSuit;
    this.xp = Math.max(0, Math.floor(initialProfile.xp || 0));
    this.level = getLevelProgress(this.xp).level;
    this.onTelemetry = onTelemetry;
    this.onSuitEquipped = onSuitEquipped;
    this.onProgressionSync = onProgressionSync;
    this.onWebGlError = onWebGlError;

    const savedBest = localStorage.getItem('midtown_ws_best_time');
    if (savedBest) {
      const parsed = parseFloat(savedBest);
      if (Number.isFinite(parsed)) this.bestTimeSec = parsed;
    }

    this.initScene();
    if (!this.renderer) return;

    this.bindEvents();
    this.spawnInitialPlayerOnRooftop();
    this.initMultiplayer();
    this.emitTelemetry();
    this.startLoop();
  }

  private getContainerSize(): { width: number; height: number } {
    const w = this.container.clientWidth || window.innerWidth || 1280;
    const h = this.container.clientHeight || window.innerHeight || 720;
    return { width: Math.max(1, w), height: Math.max(1, h) };
  }

  private initScene(): void {
    this.isSoftwareGl = detectSoftwareWebGL();
    try {
      this.renderer = new THREE.WebGLRenderer({
        antialias: !this.isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      this.onWebGlError();
      return;
    }

    const { width, height } = this.getContainerSize();
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.setPixelRatio(this.getTargetPixelRatio());
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl && this.graphicsQuality === 'high';
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const canvas = this.renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.touchAction = 'none';
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.onWebGlError();
    });
    this.container.appendChild(canvas);

    this.scene = new THREE.Scene();

    // Studio RoomEnvironment reflection map for glass/metal PBR
    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      pmrem.dispose();
    } catch {
      // Proceed gracefully if PMREM fails on restricted WebGL context
    }

    this.camera = new THREE.PerspectiveCamera(64, width / height, 0.25, 2800);

    // Outdoor Daylight Rig (Warm Sun + Cool Sky Hemisphere)
    this.hemiLight = new THREE.HemisphereLight(0x88b4e6, 0x3a2f2b, 0.85);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xffcf91, 2.6);
    this.keyLight.position.set(45, 75, -55);
    this.keyLight.castShadow = !this.isSoftwareGl;
    this.keyLight.shadow.mapSize.set(512, 512);
    this.keyLight.shadow.camera.near = 5;
    this.keyLight.shadow.camera.far = 160;
    const d = 18;
    this.keyLight.shadow.camera.left = -d;
    this.keyLight.shadow.camera.right = d;
    this.keyLight.shadow.camera.top = d;
    this.keyLight.shadow.camera.bottom = -d;
    this.keyLight.shadow.bias = -0.0005;
    this.keyLight.shadow.normalBias = 0.02;
    this.scene.add(this.keyLight);
    this.scene.add(this.keyLight.target);

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.textures = createCityTextures(maxAniso);

    this.city = createOpenWorldCity(this.textures, this.isSoftwareGl);
    this.scene.add(this.city.group);
    this.city.setTimeOfDay(this.timeOfDay, this.scene, this.keyLight, this.hemiLight);

    this.secretBase = createSecretBase(this.textures);
    this.city.group.add(this.secretBase.entranceGroup);
    this.scene.add(this.secretBase.interiorGroup);

    // Local Spider-Car (starts inside Mountain Base Hangar) & Spider-Jet (starts on Mountain Summit)
    this.localCarRig = new SpiderCarRig(this.textures);
    this.carInBase = true;
    this.carPos.copy(this.secretBase.carBayPos);
    this.carYaw = 0.35;
    this.localCarRig.root.position.copy(this.carPos);
    this.localCarRig.root.rotation.y = this.carYaw;
    this.localCarRig.root.visible = false; // inBase starts false
    this.scene.add(this.localCarRig.root);

    this.localJetRig = new SpiderJetRig(this.textures);
    this.jetPos.copy(MOUNTAIN_SUMMIT_POS).add(new THREE.Vector3(0, 0.08, 0));
    this.jetYaw = 0; // Points +Z south toward Midtown NYC skyline
    this.localJetRig.root.position.copy(this.jetPos);
    this.localJetRig.root.rotation.y = this.jetYaw;
    this.localJetRig.root.visible = true;
    this.scene.add(this.localJetRig.root);

    this.spiderMan = new SpiderManRig(this.textures, this.playerSuit, this.playerHero);
    this.scene.add(this.spiderMan.root);

    // Web Line Meshes
    this.sharedWebMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      emissive: 0xe2e8f0,
      emissiveIntensity: 0.45,
      roughness: 0.35,
    });
    this.sharedWebGeo = new THREE.CylinderGeometry(0.05, 0.034, 1, 6);
    this.sharedWebGeo.translate(0, 0.5, 0);
    this.webMesh = new THREE.Mesh(this.sharedWebGeo, this.sharedWebMat);
    this.webMesh.visible = false;
    this.webMesh.frustumCulled = false;
    this.scene.add(this.webMesh);

    this.zipWebMesh = new THREE.Mesh(this.sharedWebGeo, this.sharedWebMat);
    this.zipWebMesh.visible = false;
    this.zipWebMesh.frustumCulled = false;
    this.scene.add(this.zipWebMesh);

    this.anchorSparkMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.36, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0xffffff })
    );
    this.anchorSparkMesh.visible = false;
    this.scene.add(this.anchorSparkMesh);

    this.mapBuildings = this.city.buildings.map((b) => ({
      x: b.x,
      z: b.z,
      width: b.width,
      depth: b.depth,
      district: b.district,
    }));

    this.initTokens();
    this.initBeacon();
    this.initWaypoint();
  }

  private spawnInitialPlayerOnRooftop(): void {
    const overlook =
      this.city.buildings.find((b) => Math.hypot(b.x - 68, b.z - 68) < 28 && !b.hasSpire) ||
      this.city.buildings[0];
    if (overlook) {
      let roofTop = overlook.height;
      for (let i = 0; i < this.city.buildings.length; i++) {
        const b = this.city.buildings[i];
        if (
          overlook.x >= b.minX &&
          overlook.x <= b.maxX &&
          overlook.z >= b.minZ &&
          overlook.z <= b.maxZ &&
          b.height > roofTop
        ) {
          roofTop = b.height;
        }
      }
      this.pos.set(overlook.x, roofTop + 0.05, overlook.z);
      this.groundY = roofTop;
      this.grounded = true;
    } else {
      this.pos.set(34, 4, 34);
      this.groundY = 0;
      this.grounded = true;
    }
    this.vel.set(0, 0, 0);
    const toCenterYaw = Math.atan2(-this.pos.x, -this.pos.z);
    this.yaw = toCenterYaw;
    this.playerFacingYaw = toCenterYaw;
    this.spiderMan.root.position.copy(this.pos);
    this.spiderMan.root.rotation.y = this.playerFacingYaw;
    this.updateCamera(1);
  }

  private initTokens(): void {
    const tokenGeo = new THREE.OctahedronGeometry(1.15, 0);
    const tokenMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.9,
      roughness: 0.2,
      metalness: 0.85,
    });
    const haloGeo = new THREE.TorusGeometry(1.55, 0.08, 6, 20);
    const haloMat = new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.7 });

    const sorted = [...this.city.buildings].sort((a, b) => b.height - a.height);
    const step = Math.max(1, Math.floor(sorted.length / 22));
    for (let i = 0; i < sorted.length && this.tokens.length < 22; i += step) {
      const b = sorted[i];
      const topY = b.hasSpire && b.spireHeight ? b.spireHeight + 3 : b.height + 2.5;
      const g = new THREE.Group();
      const gem = new THREE.Mesh(tokenGeo, tokenMat);
      const halo = new THREE.Mesh(haloGeo, haloMat);
      halo.rotation.x = Math.PI / 2;
      g.add(gem, halo);
      const p = new THREE.Vector3(b.x, topY, b.z);
      g.position.copy(p);
      this.scene.add(g);
      this.tokens.push({ mesh: g, position: p, collected: false });
    }
    [new THREE.Vector3(0, 5.5, -136), new THREE.Vector3(-68, 5.5, -204)].forEach((p) => {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(tokenGeo, tokenMat), new THREE.Mesh(haloGeo, haloMat));
      g.position.copy(p);
      this.scene.add(g);
      this.tokens.push({ mesh: g, position: p, collected: false });
    });
  }

  private initBeacon(): void {
    this.beaconGroup = new THREE.Group();
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(1.2, 2.8, 240, 10, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0xef4444,
        transparent: true,
        opacity: 0.28,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    beam.position.y = 120;
    const core = new THREE.Mesh(
      new THREE.OctahedronGeometry(2.2, 0),
      new THREE.MeshStandardMaterial({
        color: 0xef4444,
        emissive: 0xff2222,
        emissiveIntensity: 1.8,
        roughness: 0.2,
      })
    );
    core.position.y = 3;
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(4.5, 0.22, 6, 24),
      new THREE.MeshBasicMaterial({ color: 0xfca5a5 })
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.6;
    this.beaconGroup.add(beam, core, ring);
    this.beaconGroup.visible = false;
    this.scene.add(this.beaconGroup);
  }

  private initWaypoint(): void {
    this.waypointGroup = new THREE.Group();
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.65, 1.4, 240, 10, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0x22d3ee,
        transparent: true,
        opacity: 0.24,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    beam.position.y = 120;
    const diamond = new THREE.Mesh(
      new THREE.OctahedronGeometry(1.7, 0),
      new THREE.MeshStandardMaterial({
        color: 0x22d3ee,
        emissive: 0x06b6d4,
        emissiveIntensity: 1.7,
        roughness: 0.2,
      })
    );
    diamond.position.y = 3.2;
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(3.2, 0.16, 6, 24),
      new THREE.MeshBasicMaterial({ color: 0x67e8f9 })
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.5;
    this.waypointGroup.add(beam, diamond, ring);
    this.waypointGroup.visible = false;
    this.scene.add(this.waypointGroup);
  }

  public getMapBuildings(): MapBuildingBlip[] {
    return this.mapBuildings;
  }

  public setWaypoint(x: number, z: number): void {
    const half = this.city.islandHalfSize;
    const cx = THREE.MathUtils.clamp(x, -half, half);
    const cz = THREE.MathUtils.clamp(z, -630, half);
    const surfaceY = this.getSurfaceHeightAt(cx, cz, 400);
    if (!this.waypointPos) {
      this.waypointPos = new THREE.Vector3(cx, surfaceY, cz);
    } else {
      this.waypointPos.set(cx, surfaceY, cz);
    }
    this.waypointGroup.position.copy(this.waypointPos);
    this.waypointGroup.visible = !this.inBase;
    this.audio.unlock();
    this.audio.playThwip();
    this.showBanner(`Waypoint Set (${Math.round(cx)}, ${Math.round(cz)})`);
    this.emitTelemetry();
  }

  public clearWaypoint(): void {
    this.waypointPos = null;
    this.waypointGroup.visible = false;
    this.showBanner('Waypoint Cleared');
    this.emitTelemetry();
  }

  public fastTravelTo(x: number, z: number): void {
    this.audio.unlock();
    if (this.vehicleMode === 'car') {
      this.exitSpiderCar(true);
    } else if (this.vehicleMode === 'jet') {
      this.ejectSpiderJet();
    }
    if (this.inBase) {
      this.inBase = false;
      this.secretBase.interiorGroup.visible = false;
      this.city.group.visible = true;
      this.tokens.forEach((t) => {
        if (!t.collected) t.mesh.visible = true;
      });
      if (this.beaconActive) this.beaconGroup.visible = true;
      this.city.setTimeOfDay(this.timeOfDay, this.scene, this.keyLight, this.hemiLight);
    }
    const half = this.city.islandHalfSize;
    const cx = THREE.MathUtils.clamp(x, -half, half);
    const cz = THREE.MathUtils.clamp(z, -630, half);
    const surfaceY = this.getSurfaceHeightAt(cx, cz, 400);
    this.isSwinging = false;
    this.isZipping = false;
    this.wallRunning = false;
    this.grounded = true;
    this.pos.set(cx, surfaceY + 0.12, cz);
    this.groundY = surfaceY;
    this.vel.set(0, 0, 0);
    this.landTimer = 0.35;
    if (this.waypointPos) {
      this.waypointGroup.visible = true;
    }
    this.audio.playZip();
    const label = cz < -410 ? 'Spider-Mountain' : this.city.getDistrictName(cx, cz);
    this.showBanner(`Web-Warped to ${label}`);
    this.updateCamera(1);
    this.netClient?.sendLocalState(this.buildLocalNetPayload());
    this.emitTelemetry();
  }

  public triggerEmote(): void {
    this.audio.unlock();
    if (!this.grounded && !this.wallRunning) {
      this.flipTimer = 0.55;
      this.trickStyle = (this.trickStyle + 1) % 3;
      this.spiderMan?.setVenomBurst(0.9);
      this.audio.playReleaseBoost();
      this.showBanner('Aerial Web Trick!');
      return;
    }
    this.emoteTimer = 1.65;
    this.spiderMan?.setVenomBurst(1.0);
    this.audio.playThwip();
    this.showBanner(`${HERO_DEFS[this.playerHero].shortName} · Spider Salute!`);
    this.emitTelemetry();
  }

  public triggerUseAction(): void {
    this.audio.unlock();
    if (this.getActiveBasePrompt()) {
      this.interactSecretBase();
      return;
    }
    if (this.findZipTarget()) {
      this.tryWebZip();
      return;
    }
    this.triggerEmote();
  }

  private spawnBeacon(): void {
    const candidates = this.city.buildings.filter((b) => {
      const dist = Math.hypot(b.x - this.pos.x, b.z - this.pos.z);
      return dist > 150 && dist < 340 && !b.hasSpire;
    });
    if (candidates.length === 0) return;
    const pick = candidates[Math.floor(Math.random() * candidates.length)];
    this.beaconPos.set(pick.x, pick.height, pick.z);
    this.beaconGroup.position.copy(this.beaconPos);
    this.beaconGroup.visible = true;
    this.beaconActive = true;
    this.beaconTimer = 45;
    this.showBanner('Rooftop Signal Alert Detected');
  }

  // Online Multiplayer Sync Methods
  private initMultiplayer(): void {
    this.netClient = new MidtownNetClient(
      this.roomId,
      this.playerName,
      this.playerSuit,
      this.playerHero,
      this.level,
      {
        onConnectionChange: (state, pingMs) => {
          this.connectionState = state;
          this.pingMs = pingMs;
        },
        onWelcome: (playerId, room, players, beacon) => {
          this.localPlayerId = playerId;
          this.roomId = room;
          this.syncRemoteRoster(players);
          this.applySharedBeacon(beacon);
          this.emitTelemetry();
        },
        onSnapshot: (room, players, beacon) => {
          if (room !== this.roomId) return;
          this.syncRemoteRoster(players);
          this.applySharedBeacon(beacon);
        },
        onPlayerJoined: (player) => {
          if (player.id === this.localPlayerId) return;
          this.upsertRemotePlayer(player);
          this.showBanner(`${player.name} joined Midtown`);
        },
        onPlayerLeft: (playerId, name) => {
          this.removeRemotePlayer(playerId);
          if (name) this.showBanner(`${name} left room`);
        },
        onBeaconUpdate: (beacon, winnerId, _winnerName, bonusPoints, banner) => {
          this.applySharedBeacon(beacon);
          if (winnerId && winnerId === this.localPlayerId && bonusPoints) {
            this.localBeaconsSecured++;
            this.audio.playToken();
            this.addScore(bonusPoints);
            this.awardXp(180);
          }
          if (banner) this.showBanner(banner);
        },
      }
    );
  }

  private upsertRemotePlayer(p: RemotePlayerState): void {
    if (p.id === this.localPlayerId) return;
    const remoteHero: HeroId = p.hero === 'miles' ? 'miles' : 'peter';
    let avatar = this.remoteAvatars.get(p.id);
    if (!avatar) {
      const rig = new SpiderManRig(this.textures, p.suit, remoteHero);
      rig.root.position.set(p.x, p.y, p.z);
      rig.root.rotation.y = p.yaw;
      this.scene.add(rig.root);

      const webMesh = new THREE.Mesh(this.sharedWebGeo, this.sharedWebMat);
      webMesh.visible = false;
      webMesh.frustumCulled = false;
      this.scene.add(webMesh);

      avatar = {
        state: p,
        rig,
        webMesh,
        smoothPos: new THREE.Vector3(p.x, p.y, p.z),
        smoothYaw: p.yaw,
        lastSnapshotMs: performance.now(),
      };
      this.remoteAvatars.set(p.id, avatar);
    } else {
      if (avatar.state.suit !== p.suit) {
        avatar.rig.setSuitVariant(p.suit);
      }
      if ((avatar.state.hero || 'peter') !== remoteHero) {
        avatar.rig.setHero(remoteHero);
      }
      avatar.state = p;
      avatar.lastSnapshotMs = performance.now();
    }
  }

  private removeRemotePlayer(playerId: string): void {
    const avatar = this.remoteAvatars.get(playerId);
    if (!avatar) return;
    this.scene.remove(avatar.rig.root);
    this.scene.remove(avatar.webMesh);
    avatar.rig.dispose();
    if (avatar.carRig) {
      this.scene.remove(avatar.carRig.root);
      avatar.carRig.dispose();
    }
    if (avatar.jetRig) {
      this.scene.remove(avatar.jetRig.root);
      avatar.jetRig.dispose();
    }
    this.remoteAvatars.delete(playerId);
  }

  private syncRemoteRoster(players: RemotePlayerState[]): void {
    const seen = new Set<string>();
    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      if (p.id === this.localPlayerId) continue;
      seen.add(p.id);
      this.upsertRemotePlayer(p);
    }
    for (const id of Array.from(this.remoteAvatars.keys())) {
      if (!seen.has(id)) {
        this.removeRemotePlayer(id);
      }
    }
  }

  private applySharedBeacon(beacon: SharedBeaconState): void {
    this.serverBeaconId = beacon.id;
    this.beaconActive = beacon.active;
    this.beaconTimer = beacon.remainingSec;
    if (beacon.active) {
      this.beaconPos.set(beacon.x, beacon.y, beacon.z);
      this.beaconGroup.position.copy(this.beaconPos);
      this.beaconGroup.visible = true;
    } else {
      this.beaconGroup.visible = false;
    }
  }

  private getSurfaceHeightAt(x: number, z: number, playerY: number): number {
    let highest = this.city.streetY;
    const mHeight = getMountainHeightAt(x, z);
    if (mHeight !== null && playerY >= mHeight - 3.0 && mHeight > highest) {
      highest = mHeight;
    }
    const buildings = this.city.buildings;
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ) {
        if (playerY >= b.height - 1.5 && b.height > highest) {
          highest = b.height;
        }
      }
    }
    return highest;
  }

  private updateRemotePlayers(dt: number): void {
    const now = performance.now();
    for (const avatar of this.remoteAvatars.values()) {
      const st = avatar.state;
      const sameZone = Boolean(st.inBase) === this.inBase;
      const rVehicle: VehicleKind = st.vehicle === 'car' || st.vehicle === 'jet' ? st.vehicle : 'none';

      if (!sameZone) {
        avatar.rig.root.visible = false;
        avatar.webMesh.visible = false;
        if (avatar.carRig) avatar.carRig.root.visible = false;
        if (avatar.jetRig) avatar.jetRig.root.visible = false;
        continue;
      }

      const extrap = Math.min(0.12, Math.max(0, (now - avatar.lastSnapshotMs) * 0.001));
      const targetX = st.x + st.vx * extrap;
      const targetY = st.y + st.vy * extrap;
      const targetZ = st.z + st.vz * extrap;

      avatar.smoothPos.x = THREE.MathUtils.damp(avatar.smoothPos.x, targetX, 16, dt);
      avatar.smoothPos.y = THREE.MathUtils.damp(avatar.smoothPos.y, targetY, 16, dt);
      avatar.smoothPos.z = THREE.MathUtils.damp(avatar.smoothPos.z, targetZ, 16, dt);

      let diffYaw = st.yaw - avatar.smoothYaw;
      while (diffYaw > Math.PI) diffYaw -= Math.PI * 2;
      while (diffYaw < -Math.PI) diffYaw += Math.PI * 2;
      avatar.smoothYaw += diffYaw * (1 - Math.exp(-16 * dt));

      const speed = Math.hypot(st.vx, st.vy, st.vz);
      const surfaceY = this.inBase
        ? this.secretBase.floorY
        : this.getSurfaceHeightAt(avatar.smoothPos.x, avatar.smoothPos.z, avatar.smoothPos.y);

      if (rVehicle === 'car') {
        avatar.rig.root.visible = false;
        avatar.webMesh.visible = false;
        if (avatar.jetRig) avatar.jetRig.root.visible = false;
        if (!avatar.carRig) {
          avatar.carRig = new SpiderCarRig(this.textures);
          this.scene.add(avatar.carRig.root);
        }
        avatar.carRig.root.visible = true;
        avatar.carRig.root.position.copy(avatar.smoothPos);
        avatar.carRig.root.rotation.y = avatar.smoothYaw;
        avatar.carRig.updateVisuals(dt, Math.hypot(st.vx, st.vz), 0, speed > 40, true);
        continue;
      }

      if (rVehicle === 'jet') {
        avatar.rig.root.visible = false;
        avatar.webMesh.visible = false;
        if (avatar.carRig) avatar.carRig.root.visible = false;
        if (!avatar.jetRig) {
          avatar.jetRig = new SpiderJetRig(this.textures);
          this.scene.add(avatar.jetRig.root);
        }
        avatar.jetRig.root.visible = true;
        avatar.jetRig.root.position.copy(avatar.smoothPos);
        avatar.jetRig.root.rotation.y = avatar.smoothYaw;
        avatar.jetRig.updateVisuals(dt, speed, 0, THREE.MathUtils.clamp(-st.vy * 0.015, -0.35, 0.35), speed > 55, true, surfaceY);
        continue;
      }

      if (avatar.carRig) avatar.carRig.root.visible = false;
      if (avatar.jetRig) avatar.jetRig.root.visible = false;
      avatar.rig.root.visible = true;
      avatar.rig.root.position.copy(avatar.smoothPos);
      avatar.rig.root.rotation.y = avatar.smoothYaw;

      _anchorLocal.set(0, 1, 0);
      if (st.swinging) {
        _anchorLocal
          .set(st.anchorX - avatar.smoothPos.x, st.anchorY - avatar.smoothPos.y, st.anchorZ - avatar.smoothPos.z)
          .normalize();
        _quat.setFromAxisAngle(_up, -avatar.smoothYaw);
        _anchorLocal.applyQuaternion(_quat);
      }

      avatar.rig.updatePose(dt, {
        mode: st.mode,
        speed,
        verticalVel: st.vy,
        swingArm: st.swingArm,
        anchorLocalDir: _anchorLocal,
        bankAngle: 0,
        flipTimer: 0,
        moveAmount: Math.hypot(st.vx, st.vz),
      });
      avatar.rig.updateContactShadow(surfaceY, avatar.smoothPos.y);

      if (st.swinging || st.zipping) {
        const wrist =
          st.zipping || st.swingArm === 'right'
            ? avatar.rig.rightWristAnchor
            : avatar.rig.leftWristAnchor;
        wrist.getWorldPosition(_v1);
        const tx = st.zipping ? st.zipX : st.anchorX;
        const ty = st.zipping ? st.zipY : st.anchorY;
        const tz = st.zipping ? st.zipZ : st.anchorZ;
        _v3.set(tx - _v1.x, ty - _v1.y, tz - _v1.z);
        const len = _v3.length();
        avatar.webMesh.visible = len > 0.25 && len < 220;
        if (avatar.webMesh.visible) {
          avatar.webMesh.position.copy(_v1);
          avatar.webMesh.scale.set(1, len, 1);
          _v3.divideScalar(len);
          avatar.webMesh.quaternion.setFromUnitVectors(_up, _v3);
        }
      } else {
        avatar.webMesh.visible = false;
      }
    }
  }

  private buildLocalNetPayload(): PlayerNetPayload {
    return {
      x: Number(this.pos.x.toFixed(2)),
      y: Number(this.pos.y.toFixed(2)),
      z: Number(this.pos.z.toFixed(2)),
      vx: Number(this.vel.x.toFixed(2)),
      vy: Number(this.vel.y.toFixed(2)),
      vz: Number(this.vel.z.toFixed(2)),
      yaw: Number(this.playerFacingYaw.toFixed(3)),
      mode: this.currentMotionMode,
      swingArm: this.swingArm,
      swinging: this.isSwinging,
      anchorX: Number(this.swingAnchor.x.toFixed(2)),
      anchorY: Number(this.swingAnchor.y.toFixed(2)),
      anchorZ: Number(this.swingAnchor.z.toFixed(2)),
      zipping: this.isZipping,
      zipX: Number(this.zipTarget.x.toFixed(2)),
      zipY: Number(this.zipTarget.y.toFixed(2)),
      zipZ: Number(this.zipTarget.z.toFixed(2)),
      score: this.score,
      tokens: this.tokensCollected,
      inBase: this.inBase,
      hero: this.playerHero,
      level: this.level,
      vehicle: this.vehicleMode,
    };
  }

  private getTargetPixelRatio(): number {
    if (this.isSoftwareGl) return 1;
    if (this.graphicsQuality === 'balanced') return 1;
    return Math.min(window.devicePixelRatio || 1, 1.65);
  }

  public setGraphicsQuality(quality: GraphicsQuality): void {
    this.graphicsQuality = quality;
    if (this.renderer) {
      this.renderer.setPixelRatio(this.getTargetPixelRatio());
      const { width, height } = this.getContainerSize();
      this.renderer.setSize(width, height);
      const shadowsOn = !this.isSoftwareGl && quality === 'high';
      this.renderer.shadowMap.enabled = shadowsOn;
      this.keyLight.castShadow = shadowsOn;
    }
    this.showBanner(quality === 'high' ? 'Reality Shaders: High Quality' : 'Graphics: High FPS Mode');
    this.emitTelemetry();
  }

  public switchHero(targetHero?: HeroId): void {
    const nextHero: HeroId = targetHero ?? (this.playerHero === 'peter' ? 'miles' : 'peter');
    if (nextHero === this.playerHero) return;

    // Remember current hero's suit and switch to the new hero's dedicated suit automatically
    this.lastSuitByHero[this.playerHero] = this.playerSuit;
    let nextSuit = this.lastSuitByHero[nextHero] ?? getDefaultSuitForHero(nextHero);
    if (nextSuit === this.playerSuit) {
      nextSuit = getDefaultSuitForHero(nextHero);
      if (nextSuit === this.playerSuit) {
        nextSuit = nextHero === 'miles' ? 'miles_classic' : 'classic';
      }
    }

    this.playerHero = nextHero;
    this.playerSuit = nextSuit;
    this.lastSuitByHero[nextHero] = nextSuit;

    this.spiderMan?.setHero(nextHero);
    this.spiderMan?.setSuitVariant(nextSuit);
    this.spiderMan?.setVenomBurst(1.0);
    this.onSuitEquipped(nextSuit);

    this.audio.unlock();
    this.audio.playHeroSwitch(nextHero);
    this.netClient?.updateProfileAndRoom(
      this.roomId,
      this.playerName,
      this.playerSuit,
      this.playerHero,
      this.level
    );
    this.progressionDirty = true;
    this.flushProgressionSync();
    this.showBanner(`Switched to ${HERO_DEFS[nextHero].shortName} · ${SUIT_VARIANTS[nextSuit].label}`);
    this.emitTelemetry();
  }

  public applyAccountProfile(profile: UserProfile): void {
    this.playerName = profile.username;
    this.playerHero = profile.hero;
    this.playerSuit = profile.suit;
    this.lastSuitByHero[this.playerHero] = this.playerSuit;
    this.xp = Math.max(this.xp, profile.xp);
    this.level = getLevelProgress(this.xp).level;
    this.totalProfileScore = Math.max(this.totalProfileScore, profile.totalScore);
    this.localBeaconsSecured = Math.max(this.localBeaconsSecured, profile.beaconsWon);
    if (profile.bestTimeSec !== null) {
      if (this.bestTimeSec === null || profile.bestTimeSec < this.bestTimeSec) {
        this.bestTimeSec = profile.bestTimeSec;
      }
    }
    this.spiderMan?.setSuitVariant(this.playerSuit);
    this.spiderMan?.setHero(this.playerHero);
    this.netClient?.updateProfileAndRoom(
      this.roomId,
      this.playerName,
      this.playerSuit,
      this.playerHero,
      this.level
    );
    this.emitTelemetry();
  }

  // Public API for HUD & Touch Controls
  public setOnlineProfile(
    room: string,
    name: string,
    suit: SuitVariantId,
    hero: HeroId = this.playerHero
  ): void {
    const cleanRoom = room.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'midtown-1';
    const roomChanged = cleanRoom !== this.roomId;
    const appearanceChanged = suit !== this.playerSuit || hero !== this.playerHero;
    this.roomId = cleanRoom;
    this.playerName = name.trim() || 'Spider-1';
    this.playerSuit = suit;
    this.playerHero = hero;
    this.lastSuitByHero[hero] = suit;
    this.spiderMan?.setSuitVariant(suit);
    this.spiderMan?.setHero(hero);

    if (roomChanged) {
      for (const id of Array.from(this.remoteAvatars.keys())) {
        this.removeRemotePlayer(id);
      }
    }
    this.netClient?.updateProfileAndRoom(
      this.roomId,
      this.playerName,
      this.playerSuit,
      this.playerHero,
      this.level
    );
    if (appearanceChanged) {
      this.progressionDirty = true;
      this.flushProgressionSync();
    }
    this.emitTelemetry();
  }

  public startGame(): void {
    this.playing = true;
    this.audio.unlock();
    this.netClient?.sendLocalState(this.buildLocalNetPayload());
    this.emitTelemetry();
  }

  private getActiveBasePrompt(): BasePrompt | null {
    if (this.vehicleMode === 'car') {
      return {
        label: this.carTeleportTimer !== null ? 'Cancel NYC Teleport & Exit Car (E)' : 'Exit Spider-Car (E)',
        action: 'enter_car',
      };
    }
    if (this.vehicleMode === 'jet') {
      return { label: 'Eject Spider-Jet (E)', action: 'board_jet' };
    }

    if (!this.inBase) {
      if (this.pos.distanceTo(this.jetPos) <= 7.8) {
        return { label: 'Fly Spider-Jet (E)', action: 'board_jet' };
      }
      if (!this.carInBase && this.pos.distanceTo(this.carPos) <= 5.6) {
        return { label: 'Drive Spider-Car (E)', action: 'enter_car' };
      }
      const dist = this.pos.distanceTo(this.secretBase.entrancePos);
      if (dist <= 13.0) {
        return { label: 'Enter Mountain Secret Base (E / B)', action: 'enter' };
      }
      const summitLiftDist = Math.hypot(this.pos.x - -12.5, this.pos.z - (MOUNTAIN_CENTER_Z + 7.5));
      if (summitLiftDist <= 4.8 && Math.abs(this.pos.y - MOUNTAIN_SUMMIT_POS.y) < 4.0) {
        return { label: 'Descend Sky-Lift to Base (E)', action: 'enter' };
      }
      return null;
    }

    if (this.carInBase && this.pos.distanceTo(this.carPos) <= 5.5) {
      return { label: 'Sit in Spider-Car · 3s NYC Teleport (E)', action: 'enter_car' };
    }

    if (this.pos.distanceTo(this.secretBase.exitPadPos) <= 4.5) {
      return { label: 'Sky-Lift to Mountain Top & Jet (E)', action: 'summit_lift' };
    }

    if (this.pos.distanceTo(this.secretBase.gateExitPos) <= 4.8) {
      return { label: 'Exit Mountain Base Gate (E)', action: 'gate_exit' };
    }

    for (let i = 0; i < this.secretBase.suitPods.length; i++) {
      const pod = this.secretBase.suitPods[i];
      if (
        Math.hypot(this.pos.x - pod.pos.x, this.pos.z - pod.pos.z) <= 3.1 &&
        Math.abs(this.pos.y - this.secretBase.floorY) < 2.2
      ) {
        const label =
          pod.suit === this.playerSuit
            ? `${SUIT_VARIANTS[pod.suit].label} Equipped`
            : `Equip ${SUIT_VARIANTS[pod.suit].label} (E)`;
        return { label, action: 'equip', suit: pod.suit };
      }
    }

    if (
      Math.hypot(this.pos.x - this.secretBase.workbenchPos.x, this.pos.z - this.secretBase.workbenchPos.z) <= 4.2 &&
      Math.abs(this.pos.y - this.secretBase.floorY) < 2.2
    ) {
      return { label: 'Overcharge Web-Shooters (E)', action: 'workbench' };
    }

    return null;
  }

  public toggleSecretBase(): void {
    this.audio.unlock();
    if (this.inBase) {
      this.exitToMountainSummit();
    } else {
      this.enterSecretBase();
    }
  }

  public interactSecretBase(): void {
    this.audio.unlock();
    const prompt = this.getActiveBasePrompt();
    if (!prompt) return;

    if (prompt.action === 'enter_car') {
      if (this.vehicleMode === 'car') {
        this.exitSpiderCar(false);
      } else {
        this.enterSpiderCar();
      }
      return;
    }

    if (prompt.action === 'board_jet') {
      if (this.vehicleMode === 'jet') {
        this.ejectSpiderJet();
      } else {
        this.boardSpiderJet();
      }
      return;
    }

    if (prompt.action === 'enter') {
      this.enterSecretBase();
    } else if (prompt.action === 'summit_lift' || prompt.action === 'exit') {
      this.exitToMountainSummit();
    } else if (prompt.action === 'gate_exit') {
      this.exitToMountainGate();
    } else if (prompt.action === 'equip' && prompt.suit) {
      if (this.playerSuit !== prompt.suit) {
        this.playerSuit = prompt.suit;
        this.lastSuitByHero[this.playerHero] = prompt.suit;
        this.spiderMan.setSuitVariant(prompt.suit);
        this.onSuitEquipped(prompt.suit);
        this.netClient?.updateProfileAndRoom(
          this.roomId,
          this.playerName,
          prompt.suit,
          this.playerHero,
          this.level
        );
        this.progressionDirty = true;
        this.flushProgressionSync();
        this.audio.playToken();
        this.showBanner(`Equipped ${SUIT_VARIANTS[prompt.suit].label} Suit`);
        this.emitTelemetry();
      }
    } else if (prompt.action === 'workbench') {
      this.zipCooldown = 0;
      this.audio.playZip();
      if (!this.workbenchUsedThisVisit) {
        this.workbenchUsedThisVisit = true;
        this.addScore(150, 'Web-Shooters Overcharged +150');
        this.awardXp(60);
      } else {
        this.showBanner('Web Fluid Refilled');
      }
      this.emitTelemetry();
    }
  }

  private enterSpiderCar(): void {
    if (this.vehicleMode !== 'none') return;
    this.vehicleMode = 'car';
    this.carSpeed = 0;
    this.isSwinging = false;
    this.isZipping = false;
    this.wallRunning = false;
    this.spiderMan.root.visible = false;
    this.audio.playEngineStart('car');

    if (this.inBase && this.carInBase) {
      this.carTeleportTimer = 3.0;
      this.lastTeleportTickSec = 4;
      this.pos.copy(this.carPos);
      this.yaw = this.carYaw + Math.PI;
      this.pitch = 0.2;
      this.showBanner('Seated in Spider-Car · NYC Teleport in 3s!');
    } else {
      this.carTeleportTimer = null;
      this.pos.copy(this.carPos);
      this.yaw = this.carYaw + Math.PI;
      this.pitch = 0.16;
      this.showBanner('Driving Spider-Car');
    }
    this.emitTelemetry();
  }

  private exitSpiderCar(silent = false): void {
    if (this.vehicleMode !== 'car') return;
    this.vehicleMode = 'none';
    this.carTeleportTimer = null;
    this.carSpeed = 0;
    this.spiderMan.root.visible = true;
    const sideX = Math.cos(this.carYaw) * 2.4;
    const sideZ = -Math.sin(this.carYaw) * 2.4;
    this.pos.set(this.carPos.x + sideX, this.carPos.y + 0.15, this.carPos.z + sideZ);
    this.vel.set(0, 0, 0);
    this.grounded = true;
    if (!silent) {
      this.showBanner('Exited Spider-Car');
    }
    this.emitTelemetry();
  }

  private boardSpiderJet(): void {
    if (this.inBase || this.vehicleMode !== 'none') return;
    this.vehicleMode = 'jet';
    this.isSwinging = false;
    this.isZipping = false;
    this.wallRunning = false;
    this.grounded = false;
    this.spiderMan.root.visible = false;
    this.jetSpeed = Math.max(this.jetSpeed, 22);
    this.jetVel.set(Math.sin(this.jetYaw) * 18, 8, Math.cos(this.jetYaw) * 18);
    this.jetPos.y += 1.2;
    this.pos.copy(this.jetPos);
    this.yaw = this.jetYaw + Math.PI;
    this.pitch = 0.12;
    this.audio.playEngineStart('jet');
    this.showBanner('Spider-Jet Airborne! W/Shift Boost · Space Climb · E Eject');
    this.emitTelemetry();
  }

  private ejectSpiderJet(): void {
    if (this.vehicleMode !== 'jet') return;
    this.vehicleMode = 'none';
    this.spiderMan.root.visible = true;
    this.pos.copy(this.jetPos).add(new THREE.Vector3(0, 2.2, 0));
    this.vel.copy(this.jetVel).multiplyScalar(0.55);
    this.vel.y = Math.max(this.vel.y + 18, 18);
    this.grounded = false;
    this.flipTimer = 0.55;
    // Set jet down gently if near ground, or leave hovering/auto-returned to summit if high
    if (this.jetPos.y > 140) {
      this.jetPos.copy(MOUNTAIN_SUMMIT_POS).add(new THREE.Vector3(0, 0.08, 0));
      this.jetYaw = 0;
      this.jetSpeed = 0;
      this.jetVel.set(0, 0, 0);
    } else {
      this.jetSpeed = 0;
      this.jetVel.set(0, 0, 0);
      this.jetPos.y = this.getSurfaceHeightAt(this.jetPos.x, this.jetPos.z, this.jetPos.y + 2) + 0.08;
    }
    this.audio.playReleaseBoost();
    this.showBanner('Ejected from Spider-Jet!');
    this.emitTelemetry();
  }

  private enterSecretBase(): void {
    if (this.inBase) return;
    if (this.vehicleMode === 'car') {
      this.exitSpiderCar(true);
    } else if (this.vehicleMode === 'jet') {
      this.ejectSpiderJet();
    }
    if (this.challengeMode !== 'freeroam') {
      this.setChallengeMode('freeroam');
    }
    this.inBase = true;
    this.workbenchUsedThisVisit = false;
    this.isSwinging = false;
    this.isZipping = false;
    this.wallRunning = false;
    this.grounded = true;

    // Reset Spider-Car into Mountain Base Hangar Bay for next 3-sec NYC Teleport
    this.carInBase = true;
    this.carPos.copy(this.secretBase.carBayPos);
    this.carYaw = 0.35;
    this.carSpeed = 0;
    this.carTeleportTimer = null;

    this.city.group.visible = false;
    this.secretBase.interiorGroup.visible = true;
    this.tokens.forEach((t) => {
      t.mesh.visible = false;
    });
    this.beaconGroup.visible = false;
    this.waypointGroup.visible = false;

    this.scene.background = new THREE.Color(0x0b101b);
    this.scene.fog = new THREE.FogExp2(0x0b101b, 0.008);
    this.keyLight.intensity = 1.1;
    this.hemiLight.intensity = 0.75;

    this.pos.copy(this.secretBase.spawnPos);
    this.groundY = this.secretBase.floorY;
    this.vel.set(0, 0, 0);
    this.yaw = 0; // Face north toward holo-table, Spider-Car bay, and Summit Sky-Lift
    this.pitch = 0.14;
    this.playerFacingYaw = Math.PI;

    this.audio.playZip();
    this.showBanner('Entered Spider-Mountain Secret Base');
    this.netClient?.sendLocalState(this.buildLocalNetPayload());
    this.emitTelemetry();
  }

  private restoreOutdoorEnvironment(): void {
    this.inBase = false;
    this.secretBase.interiorGroup.visible = false;
    this.city.group.visible = true;
    this.tokens.forEach((t) => {
      if (!t.collected) t.mesh.visible = true;
    });
    if (this.beaconActive) {
      this.beaconGroup.visible = true;
    }
    if (this.waypointPos) {
      this.waypointGroup.visible = true;
    }
    this.city.setTimeOfDay(this.timeOfDay, this.scene, this.keyLight, this.hemiLight);
  }

  private exitToMountainSummit(): void {
    if (!this.inBase) return;
    this.restoreOutdoorEnvironment();
    this.isSwinging = false;
    this.isZipping = false;
    this.wallRunning = false;
    this.grounded = true;

    // Reset Spider-Jet on summit deck if it's far away
    if (this.jetPos.distanceTo(MOUNTAIN_SUMMIT_POS) > 25 && this.vehicleMode !== 'jet') {
      this.jetPos.copy(MOUNTAIN_SUMMIT_POS).add(new THREE.Vector3(0, 0.08, 0));
      this.jetYaw = 0;
      this.jetSpeed = 0;
      this.jetVel.set(0, 0, 0);
    }

    this.pos.set(-10.5, MOUNTAIN_SUMMIT_POS.y + 0.12, MOUNTAIN_CENTER_Z + 6.5);
    this.groundY = MOUNTAIN_SUMMIT_POS.y;
    this.vel.set(0, 0, 0);
    this.yaw = Math.PI * 1.15;
    this.pitch = 0.14;
    this.playerFacingYaw = 0.35;

    this.audio.playZip();
    this.showBanner('Arrived at Mountain Summit · Board Spider-Jet (E)');
    this.netClient?.sendLocalState(this.buildLocalNetPayload());
    this.emitTelemetry();
  }

  private exitToMountainGate(): void {
    if (!this.inBase) return;
    this.restoreOutdoorEnvironment();
    this.isSwinging = false;
    this.isZipping = false;
    this.wallRunning = false;
    this.grounded = true;

    this.pos.copy(this.secretBase.entrancePos).add(new THREE.Vector3(0, 0.15, 4));
    this.groundY = 1.2;
    this.vel.set(0, 0, 0);
    this.yaw = Math.PI; // Look south along North Causeway toward Midtown NYC
    this.pitch = 0.14;
    this.playerFacingYaw = 0;

    this.audio.playZip();
    this.showBanner('Exited Mountain Base Gate');
    this.netClient?.sendLocalState(this.buildLocalNetPayload());
    this.emitTelemetry();
  }

  public setRotatedLandscape(rotated: boolean): void {
    this.rotatedLandscape = rotated;
    // Allow CSS layout to settle, then resize renderer
    requestAnimationFrame(() => this.onResize());
  }

  public setVirtualMove(x: number, y: number): void {
    this.virtualMoveX = THREE.MathUtils.clamp(x, -1, 1);
    this.virtualMoveY = THREE.MathUtils.clamp(y, -1, 1);
  }

  public setSwingHeld(held: boolean): void {
    this.audio.unlock();
    this.swingButtonHeld = held;
    if (held) {
      this.tryStartSwing();
    } else {
      this.releaseSwing(false);
    }
  }

  public triggerWebZip(): void {
    this.audio.unlock();
    this.tryWebZip();
  }

  public triggerJumpOrBoost(): void {
    this.audio.unlock();
    this.handleJumpOrRelease();
  }

  public setDiveHeld(held: boolean): void {
    this.virtualDiveHeld = held;
  }

  public togglePointerLock(): void {
    const canvas = this.renderer?.domElement;
    if (!canvas) return;
    if (document.pointerLockElement === canvas) {
      document.exitPointerLock?.();
    } else if (canvas.requestPointerLock) {
      try {
        const res = canvas.requestPointerLock() as unknown as Promise<void> | undefined;
        if (res && typeof res.catch === 'function') res.catch(() => {});
      } catch {
        // Drag look stays active
      }
    }
  }

  public setTimeOfDay(tod: TimeOfDay): void {
    this.timeOfDay = tod;
    if (!this.inBase) {
      this.city.setTimeOfDay(tod, this.scene, this.keyLight, this.hemiLight);
    }
  }

  public setMuted(muted: boolean): void {
    this.audio.setMuted(muted);
  }

  public setChallengeMode(mode: ChallengeMode): void {
    if (this.inBase && mode !== 'freeroam') {
      this.exitToMountainGate();
    }
    this.challengeMode = mode;
    this.clearRings();

    if (mode === 'freeroam') {
      this.challengeTimer = 0;
      this.activeRingIndex = 0;
      this.showBanner('Free Roam Midtown');
      this.emitTelemetry();
      return;
    }

    const course = mode === 'rings' ? MIDTOWN_RING_COURSE : TIMETRIAL_COURSE;
    const ringGeo = new THREE.TorusGeometry(6.2, 0.45, 8, 24);

    course.forEach((def, idx) => {
      const mat = new THREE.MeshStandardMaterial({
        color: idx === 0 ? 0x06b6d4 : 0x334155,
        emissive: idx === 0 ? 0x22d3ee : 0x0f172a,
        emissiveIntensity: idx === 0 ? 1.6 : 0.3,
        roughness: 0.2,
        metalness: 0.6,
        transparent: true,
        opacity: idx <= 1 ? 0.95 : 0.38,
      });
      const mesh = new THREE.Mesh(ringGeo, mat);
      mesh.position.copy(def.position);
      mesh.lookAt(def.lookAt);
      this.scene.add(mesh);
      this.ringMeshes.push(mesh);
    });

    this.activeRingIndex = 0;
    this.challengeTimer = 0;
    this.isSwinging = false;
    this.isZipping = false;

    const first = course[0];
    _v1.copy(first.lookAt).sub(first.position).normalize();
    this.pos.copy(first.position).addScaledVector(_v1, -28);
    this.pos.y += 4;
    this.vel.copy(_v1).multiplyScalar(22);
    this.grounded = false;
    this.yaw = Math.atan2(-_v1.x, -_v1.z);
    this.playerFacingYaw = this.yaw;

    this.showBanner(mode === 'rings' ? 'Midtown Sky Slalom Started' : 'Skyline Express Time Trial');
    this.emitTelemetry();
  }

  private clearRings(): void {
    this.ringMeshes.forEach((m) => {
      this.scene.remove(m);
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    });
    this.ringMeshes = [];
  }

  private showBanner(text: string): void {
    this.eventBanner = text;
    this.bannerTimer = 3.0;
  }

  private flushProgressionSync(): void {
    if (!this.progressionDirty) return;
    this.progressionDirty = false;
    this.onProgressionSync({
      hero: this.playerHero,
      suit: this.playerSuit,
      xp: this.xp,
      level: this.level,
      totalScore: Math.max(this.totalProfileScore, this.score),
      beaconsWon: this.localBeaconsSecured,
      bestTimeSec: this.bestTimeSec,
    });
  }

  private awardXp(amount: number): void {
    if (amount <= 0) return;
    const prevLevel = this.level;
    this.xp = Math.min(9_999_999, this.xp + Math.round(amount));
    const progress = getLevelProgress(this.xp);
    this.level = progress.level;
    this.progressionDirty = true;

    if (this.level > prevLevel) {
      this.audio.playLevelUp();
      this.spiderMan?.setVenomBurst(1.0);
      this.showBanner(`LEVEL UP! Level ${this.level} · ${progress.rankTitle}`);
      this.netClient?.updateProfileAndRoom(
        this.roomId,
        this.playerName,
        this.playerSuit,
        this.playerHero,
        this.level
      );
      this.flushProgressionSync();
    }
  }

  private addScore(points: number, reason?: string): void {
    this.combo = Math.min(25, this.combo + 1);
    this.comboTimer = 1.0;
    const gained = points * Math.max(1, Math.floor(1 + this.combo * 0.25));
    this.score += gained;
    this.totalProfileScore += gained;
    this.progressionDirty = true;
    if (reason) this.showBanner(reason);
  }

  private mapPointerDelta(dx: number, dy: number): { x: number; y: number } {
    if (!this.rotatedLandscape) return { x: dx, y: dy };
    // CSS rotate(90deg): visual +X is screen +Y, visual +Y is screen -X
    return { x: dy, y: -dx };
  }

  private bindEvents(): void {
    window.addEventListener('resize', this.onResize);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.onResize());
      this.resizeObserver.observe(this.container);
    }

    const canvas = this.renderer.domElement;
    canvas.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('mousemove', this.onMouseMove);
    canvas.addEventListener('contextmenu', this.onContextMenu);

    canvas.addEventListener('touchstart', this.onTouchStart, { passive: false });
    canvas.addEventListener('touchmove', this.onTouchMove, { passive: false });
    canvas.addEventListener('touchend', this.onTouchEnd);
    canvas.addEventListener('touchcancel', this.onTouchEnd);
    window.addEventListener('blur', this.onWindowBlur);
  }

  private onWindowBlur = () => {
    this.keys.clear();
    this.isDraggingLook = false;
    this.lookTouchId = null;
    this.swingButtonHeld = false;
    this.virtualDiveHeld = false;
    this.virtualMoveX = 0;
    this.virtualMoveY = 0;
  };

  private onContextMenu = (e: MouseEvent) => {
    e.preventDefault();
  };

  private onPointerLockChange = () => {
    this.pointerLocked = document.pointerLockElement === this.renderer.domElement;
    this.emitTelemetry();
  };

  private onResize = () => {
    if (this.disposed || !this.renderer) return;
    const { width, height } = this.getContainerSize();
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  };

  private onKeyDown = (e: KeyboardEvent) => {
    if (!this.playing) return;
    const targetTag = (e.target as HTMLElement | null)?.tagName;
    if (targetTag === 'INPUT' || targetTag === 'TEXTAREA') return;
    this.keys.add(e.code);

    if (e.code === 'KeyF' && !e.repeat) {
      this.setSwingHeld(true);
    } else if (e.code === 'KeyE' && !e.repeat) {
      this.triggerUseAction();
    } else if (e.code === 'KeyG' && !e.repeat) {
      this.triggerEmote();
    } else if (e.code === 'KeyB' && !e.repeat) {
      this.toggleSecretBase();
    } else if (e.code === 'KeyC' && !e.repeat) {
      this.switchHero();
    } else if (e.code === 'Space' && !e.repeat) {
      e.preventDefault();
      this.handleJumpOrRelease();
    } else if (e.code === 'KeyL' && !e.repeat) {
      this.togglePointerLock();
    }
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
    if (e.code === 'KeyF') {
      this.setSwingHeld(false);
    }
  };

  private onMouseDown = (e: MouseEvent) => {
    if (!this.playing) return;
    this.audio.unlock();

    if (e.button === 0) {
      this.isDraggingLook = true;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
      // When cursor is locked, left click swings; when unlocked, drag looks (and double/hold or Swing button/F swings, or click-hold swings while dragging!)
      if (this.pointerLocked) {
        this.setSwingHeld(true);
      }
    } else if (e.button === 2) {
      this.tryWebZip();
    }
  };

  private onMouseUp = (e: MouseEvent) => {
    if (e.button === 0) {
      this.isDraggingLook = false;
      if (this.pointerLocked) {
        this.setSwingHeld(false);
      }
    }
  };

  private onMouseMove = (e: MouseEvent) => {
    if (!this.playing) return;
    const sens = 0.0028;
    if (this.pointerLocked) {
      this.yaw -= e.movementX * sens;
      this.pitch = THREE.MathUtils.clamp(this.pitch + e.movementY * sens, -0.78, 1.05);
    } else if (this.isDraggingLook) {
      const rawDx = e.clientX - this.lastMouseX;
      const rawDy = e.clientY - this.lastMouseY;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
      const mapped = this.mapPointerDelta(rawDx, rawDy);
      this.yaw -= mapped.x * sens * 1.4;
      this.pitch = THREE.MathUtils.clamp(this.pitch + mapped.y * sens * 1.4, -0.78, 1.05);
    }
  };

  private onTouchStart = (e: TouchEvent) => {
    if (!this.playing) return;
    this.audio.unlock();
    if (this.lookTouchId === null && e.changedTouches.length > 0) {
      const t = e.changedTouches[0];
      this.lookTouchId = t.identifier;
      this.lastTouchX = t.clientX;
      this.lastTouchY = t.clientY;
    }
  };

  private onTouchMove = (e: TouchEvent) => {
    if (!this.playing || this.lookTouchId === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (t.identifier === this.lookTouchId) {
        e.preventDefault();
        const rawDx = t.clientX - this.lastTouchX;
        const rawDy = t.clientY - this.lastTouchY;
        this.lastTouchX = t.clientX;
        this.lastTouchY = t.clientY;
        const mapped = this.mapPointerDelta(rawDx, rawDy);
        const sens = 0.0042;
        this.yaw -= mapped.x * sens;
        this.pitch = THREE.MathUtils.clamp(this.pitch + mapped.y * sens, -0.78, 1.05);
        break;
      }
    }
  };

  private onTouchEnd = (e: TouchEvent) => {
    if (this.lookTouchId === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === this.lookTouchId) {
        this.lookTouchId = null;
        break;
      }
    }
  };

  private handleJumpOrRelease(): void {
    if (this.vehicleMode === 'jet') {
      this.jetPos.y = Math.min(340, this.jetPos.y + 4.5);
      return;
    }
    if (this.vehicleMode !== 'none') return;
    if (this.isSwinging) {
      this.releaseSwing(true);
      return;
    }
    if (this.wallRunning) {
      this.wallRunning = false;
      this.vel.addScaledVector(this.wallNormal, 16);
      this.vel.y = 20;
      this.flipTimer = 0.55;
      this.audio.playReleaseBoost();
      return;
    }
    if (this.grounded) {
      const perks = getHeroPerks(this.level);
      this.grounded = false;
      this.vel.y = 22 * perks.boostMultiplier;
      this.getCameraPlanarAxes();
      const sprinting = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.virtualDiveHeld;
      const boost = (sprinting ? 14 : 8) * perks.boostMultiplier;
      if (this.keys.has('KeyW') || this.virtualMoveY > 0.2) {
        this.vel.addScaledVector(_camForward, boost);
      }
      this.audio.playReleaseBoost();
    }
  }

  private getCameraPlanarAxes(): void {
    _camForward.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)).normalize();
    _camRight.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw)).normalize();
  }

  private findSwingAnchor(): AnchorCandidate | null {
    if (this.inBase) return null;
    this.getCameraPlanarAxes();
    const lookDir = _v1
      .set(
        -Math.sin(this.yaw) * Math.cos(this.pitch),
        -Math.sin(this.pitch) + 0.38,
        -Math.cos(this.yaw) * Math.cos(this.pitch)
      )
      .normalize();

    let best: AnchorCandidate | null = null;
    let bestScore = -Infinity;
    const minAnchorY = Math.max(this.pos.y + 8, 22);
    const buildings = this.city.buildings;

    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (b.height < minAnchorY) continue;

      const dx = b.x - this.pos.x;
      const dz = b.z - this.pos.z;
      const horizDist = Math.hypot(dx, dz);
      if (horizDist > 142 || horizDist < 8) continue;

      const cx = THREE.MathUtils.clamp(this.pos.x, b.minX, b.maxX);
      const cz = THREE.MathUtils.clamp(this.pos.z, b.minZ, b.maxZ);
      const cy = THREE.MathUtils.clamp(this.pos.y + 28, minAnchorY, b.height - 1);

      _v2.set(cx - this.pos.x, cy - this.pos.y, cz - this.pos.z);
      const dist = _v2.length();
      if (dist > 140 || dist < 10) continue;
      _v2.divideScalar(dist);

      const forwardAlign = _v2.dot(lookDir);
      if (forwardAlign < 0.08) continue;

      const distWeight = 1 - Math.abs(dist - 52) / 110;
      const score = forwardAlign * 2.2 + distWeight;
      if (score > bestScore) {
        bestScore = score;
        best = {
          point: new THREE.Vector3(cx, cy, cz),
          buildingId: b.id,
          score,
          isZipTarget: false,
        };
      }
    }

    if (
      !best &&
      Math.abs(this.pos.x) < this.city.islandHalfSize + 40 &&
      Math.abs(this.pos.z) < this.city.islandHalfSize + 40
    ) {
      const fallbackPoint = new THREE.Vector3(
        this.pos.x + _camForward.x * 36 + _camRight.x * (this.swingArm === 'left' ? -12 : 12),
        Math.max(this.pos.y + 28, 38),
        this.pos.z + _camForward.z * 36 + _camRight.z * (this.swingArm === 'left' ? -12 : 12)
      );
      best = { point: fallbackPoint, buildingId: -1, score: 0.1, isZipTarget: false };
    }

    return best;
  }

  private findZipTarget(): AnchorCandidate | null {
    if (this.inBase) return null;
    const rayDir = _v1
      .set(
        -Math.sin(this.yaw) * Math.cos(this.pitch),
        -Math.sin(this.pitch),
        -Math.cos(this.yaw) * Math.cos(this.pitch)
      )
      .normalize();

    let best: AnchorCandidate | null = null;
    let bestScore = -Infinity;

    for (let i = 0; i < this.city.buildings.length; i++) {
      const b = this.city.buildings[i];
      const ex = THREE.MathUtils.clamp(this.pos.x, b.minX + 1.5, b.maxX - 1.5);
      const ez = THREE.MathUtils.clamp(this.pos.z, b.minZ + 1.5, b.maxZ - 1.5);
      const ey = b.height;

      _v2.set(ex - this.pos.x, ey - this.pos.y, ez - this.pos.z);
      const dist = _v2.length();
      if (dist < 12 || dist > 135) continue;
      _v2.divideScalar(dist);

      const align = _v2.dot(rayDir);
      if (align < 0.7) continue;

      const score = align * 3 - dist * 0.008;
      if (score > bestScore) {
        bestScore = score;
        best = {
          point: new THREE.Vector3(ex, ey, ez),
          buildingId: b.id,
          score,
          isZipTarget: true,
        };
      }
    }
    return best;
  }

  private tryStartSwing(): void {
    if (this.vehicleMode !== 'none' || this.isSwinging || this.isZipping) return;
    const candidate = this.findSwingAnchor();
    if (!candidate) return;

    if (this.grounded) {
      this.grounded = false;
      this.pos.y += 1.2;
      this.vel.y = Math.max(this.vel.y, 14);
    }

    this.swingArm = this.swingArm === 'left' ? 'right' : 'left';
    this.isSwinging = true;
    this.wallRunning = false;
    this.swingAnchor.copy(candidate.point);
    this.ropeLength = THREE.MathUtils.clamp(this.pos.distanceTo(this.swingAnchor), 16, 115);
    this.webShootAnim = 0;

    this.getCameraPlanarAxes();
    const horizSpeed = Math.hypot(this.vel.x, this.vel.z);
    if (horizSpeed < 22) {
      this.vel.addScaledVector(_camForward, 15);
    }

    this.audio.playThwip();
  }

  private releaseSwing(withBoost: boolean): void {
    if (!this.isSwinging) return;
    this.isSwinging = false;

    const speed = this.vel.length();
    const perks = getHeroPerks(this.level);
    if (withBoost || this.vel.y > 4) {
      this.getCameraPlanarAxes();
      this.vel.addScaledVector(_camForward, (withBoost ? 14 : 6) * perks.boostMultiplier);
      this.vel.y = Math.max(this.vel.y + (withBoost ? 14 : 7) * perks.boostMultiplier, 12);
      this.flipTimer = 0.55;
      this.trickStyle = (this.trickStyle + 1) % 3;
      this.spiderMan?.setVenomBurst(0.85);
      this.audio.playReleaseBoost();
      if (speed > 26) {
        this.addScore(75);
        this.awardXp(18);
      }
    }
  }

  private tryWebZip(): void {
    if (this.vehicleMode !== 'none' || this.zipCooldown > 0 || this.isZipping) return;
    this.isSwinging = false;
    this.wallRunning = false;
    this.grounded = false;

    const target = this.findZipTarget();
    this.zipStart.copy(this.pos);

    if (target) {
      this.zipTarget.copy(target.point);
      this.zipTarget.y += 1.6;
    } else {
      _v1
        .set(
          -Math.sin(this.yaw) * Math.cos(this.pitch),
          THREE.MathUtils.clamp(-Math.sin(this.pitch) + 0.18, -0.2, 0.55),
          -Math.cos(this.yaw) * Math.cos(this.pitch)
        )
        .normalize();
      this.zipTarget.copy(this.pos).addScaledVector(_v1, this.inBase ? 18 : 46);
      this.zipTarget.y = this.inBase
        ? THREE.MathUtils.clamp(
            this.zipTarget.y,
            this.secretBase.floorY + 0.5,
            this.secretBase.ceilingY - 2.4
          )
        : Math.max(this.zipTarget.y, 4);
    }

    const perks = getHeroPerks(this.level);
    this.isZipping = true;
    this.zipProgress = 0;
    this.zipCooldown = 1.3 * perks.zipCooldownFactor;
    this.spiderMan?.setVenomBurst(1.0);
    this.audio.playZip();
    this.addScore(40);
    this.awardXp(12);
  }

  private stepPhysics(dt: number): void {
    if (this.vehicleMode === 'car') {
      this.stepCarPhysics(dt);
      this.updateOpenWorldObjectives(dt);
      return;
    }
    if (this.vehicleMode === 'jet') {
      this.stepJetPhysics(dt);
      this.updateOpenWorldObjectives(dt);
      return;
    }
    const subSteps = 2;
    const sdt = dt / subSteps;
    for (let s = 0; s < subSteps; s++) {
      this.stepPhysicsSub(sdt);
    }
    this.updateOpenWorldObjectives(dt);
  }

  private stepCarPhysics(dt: number): void {
    if (this.zipCooldown > 0) this.zipCooldown = Math.max(0, this.zipCooldown - dt);
    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) this.eventBanner = null;
    }

    // 3-Second Auto-Teleport Countdown while seated in the Spider-Car inside Mountain Base!
    if (this.inBase && this.carInBase) {
      if (this.carTeleportTimer !== null) {
        this.carTeleportTimer -= dt;
        const ceilSec = Math.ceil(this.carTeleportTimer);
        if (ceilSec < this.lastTeleportTickSec && ceilSec >= 1) {
          this.lastTeleportTickSec = ceilSec;
          this.audio.playTeleportTick(ceilSec);
        }
        if (this.carTeleportTimer <= 0) {
          this.carTeleportTimer = null;
          this.restoreOutdoorEnvironment();
          this.carInBase = false;
          this.carPos.copy(CAR_TELEPORT_NYC_POS);
          this.carYaw = 0; // Face south (+Z) down Midtown NYC avenue
          this.carSpeed = 20;
          this.pos.copy(this.carPos);
          this.vel.set(0, 0, 20);
          this.yaw = Math.PI; // Camera behind car looking +Z
          this.pitch = 0.16;
          this.playerFacingYaw = 0;
          this.audio.playTeleportWhoosh();
          this.showBanner('Spider-Car & Hero Teleported to Midtown NYC!');
          this.updateCamera(1);
          this.netClient?.sendLocalState(this.buildLocalNetPayload());
          return;
        }
      }
      this.pos.copy(this.carPos);
      this.vel.set(0, 0, 0);
      this.playerFacingYaw = this.carYaw;
      return;
    }

    // Driving Spider-Car in Midtown NYC & Causeway Bridge
    const throttle =
      (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) -
      (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0) +
      this.virtualMoveY;
    const steerRaw =
      (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) -
      (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0) +
      this.virtualMoveX;
    const clampedThrottle = THREE.MathUtils.clamp(throttle, -1, 1);
    const clampedSteer = THREE.MathUtils.clamp(steerRaw, -1, 1);
    this.carSteerInput = clampedSteer;

    const boosting = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.virtualDiveHeld;
    const maxFwd = boosting ? 74 : 52;
    const maxRev = -18;

    if (clampedThrottle > 0.08) {
      this.carSpeed += (boosting ? 56 : 36) * clampedThrottle * dt;
    } else if (clampedThrottle < -0.08) {
      this.carSpeed += 42 * clampedThrottle * dt;
    } else {
      this.carSpeed *= Math.pow(0.95, dt * 60);
      if (Math.abs(this.carSpeed) < 0.2) this.carSpeed = 0;
    }
    this.carSpeed = THREE.MathUtils.clamp(this.carSpeed, maxRev, maxFwd);

    const turnFactor = THREE.MathUtils.clamp(Math.abs(this.carSpeed) / 10, 0.25, 1.0);
    const dirSign = this.carSpeed >= -0.5 ? 1 : -1;
    this.carYaw -= clampedSteer * 2.15 * turnFactor * dirSign * dt;

    const fwdX = Math.sin(this.carYaw);
    const fwdZ = Math.cos(this.carYaw);
    this.carPos.x += fwdX * this.carSpeed * dt;
    this.carPos.z += fwdZ * this.carSpeed * dt;

    // Smooth camera yaw follow behind steering
    const targetCamYaw = this.carYaw + Math.PI;
    let dy = targetCamYaw - this.yaw;
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    if (!this.isDraggingLook && this.lookTouchId === null && !this.pointerLocked) {
      this.yaw += dy * (1 - Math.exp(-3.2 * dt));
    }

    // Building collision pushout for car
    const carRadius = 1.65;
    const buildings = this.city.buildings;
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      const eMinX = b.minX - carRadius;
      const eMaxX = b.maxX + carRadius;
      const eMinZ = b.minZ - carRadius;
      const eMaxZ = b.maxZ + carRadius;
      if (
        this.carPos.x > eMinX &&
        this.carPos.x < eMaxX &&
        this.carPos.z > eMinZ &&
        this.carPos.z < eMaxZ &&
        this.carPos.y < b.height - 1.0
      ) {
        const dL = Math.abs(this.carPos.x - eMinX);
        const dRight = Math.abs(eMaxX - this.carPos.x);
        const dF = Math.abs(this.carPos.z - eMinZ);
        const dB = Math.abs(eMaxZ - this.carPos.z);
        const minD = Math.min(dL, dRight, dF, dB);
        if (minD === dL) this.carPos.x = eMinX;
        else if (minD === dRight) this.carPos.x = eMaxX;
        else if (minD === dF) this.carPos.z = eMinZ;
        else this.carPos.z = eMaxZ;
        this.carSpeed *= 0.65;
      }
    }

    // Island + North Causeway bounds
    const half = this.city.islandHalfSize - 4;
    if (this.carPos.z < -384) {
      this.carPos.x = THREE.MathUtils.clamp(this.carPos.x, -8.0, 8.0);
      this.carPos.z = THREE.MathUtils.clamp(this.carPos.z, -460, 400);
    } else {
      this.carPos.x = THREE.MathUtils.clamp(this.carPos.x, -half, half);
      this.carPos.z = THREE.MathUtils.clamp(this.carPos.z, -half, half);
    }

    const groundH = this.getSurfaceHeightAt(this.carPos.x, this.carPos.z, this.carPos.y + 2.5);
    this.carPos.y = THREE.MathUtils.lerp(this.carPos.y, groundH + 0.04, 1 - Math.exp(-16 * dt));
    this.groundY = groundH;

    this.pos.copy(this.carPos);
    this.vel.set(fwdX * this.carSpeed, 0, fwdZ * this.carSpeed);
    this.playerFacingYaw = this.carYaw;
    this.grounded = true;
  }

  private stepJetPhysics(dt: number): void {
    const keyTurn = 1.8 * dt;
    if (this.keys.has('ArrowLeft')) this.yaw += keyTurn;
    if (this.keys.has('ArrowRight')) this.yaw -= keyTurn;
    if (this.keys.has('ArrowUp')) this.pitch = THREE.MathUtils.clamp(this.pitch - keyTurn * 0.6, -0.7, 0.85);
    if (this.keys.has('ArrowDown')) this.pitch = THREE.MathUtils.clamp(this.pitch + keyTurn * 0.6, -0.7, 0.85);

    const throttle =
      (this.keys.has('KeyW') ? 1 : 0) -
      (this.keys.has('KeyS') ? 1 : 0) +
      this.virtualMoveY;
    const steer =
      (this.keys.has('KeyD') ? 1 : 0) -
      (this.keys.has('KeyA') ? 1 : 0) +
      this.virtualMoveX;
    const boosting = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.virtualDiveHeld;
    const climbing = this.keys.has('Space');

    const targetSpeed = boosting ? 98 : throttle > 0.1 ? 56 : throttle < -0.1 ? 14 : 36;
    this.jetSpeed = THREE.MathUtils.lerp(this.jetSpeed, targetSpeed, 1 - Math.exp(-2.8 * dt));

    this.jetYaw -= THREE.MathUtils.clamp(steer, -1, 1) * 1.55 * dt;
    // Gently steer toward mouse look yaw when actively looking around
    if (this.pointerLocked || this.isDraggingLook || this.lookTouchId !== null) {
      const lookYaw = this.yaw + Math.PI;
      let diff = lookYaw - this.jetYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.jetYaw += diff * (1 - Math.exp(-3.2 * dt));
    }

    this.jetBank = THREE.MathUtils.clamp(-steer * 0.65, -0.75, 0.75);

    const climbVel = climbing ? 26 : THREE.MathUtils.clamp(-this.pitch * 32, -24, 24);
    this.jetPitch = THREE.MathUtils.clamp(-climbVel * 0.015, -0.45, 0.45);

    const fwdX = Math.sin(this.jetYaw);
    const fwdZ = Math.cos(this.jetYaw);
    this.jetVel.set(fwdX * this.jetSpeed, climbVel, fwdZ * this.jetSpeed);
    this.jetPos.addScaledVector(this.jetVel, dt);

    // Keep within extended airspace over NYC & Spider-Mountain
    this.jetPos.x = THREE.MathUtils.clamp(this.jetPos.x, -560, 560);
    this.jetPos.z = THREE.MathUtils.clamp(this.jetPos.z, -660, 560);
    this.jetPos.y = THREE.MathUtils.clamp(this.jetPos.y, 1.5, 340);

    const surfaceY = this.getSurfaceHeightAt(this.jetPos.x, this.jetPos.z, this.jetPos.y + 4);
    if (this.jetPos.y < surfaceY + 0.15) {
      this.jetPos.y = surfaceY + 0.15;
      if (this.jetVel.y < 0) this.jetVel.y = 0;
    }
    this.groundY = surfaceY;

    if (!this.isDraggingLook && this.lookTouchId === null && !this.pointerLocked) {
      const targetCamYaw = this.jetYaw + Math.PI;
      let dy = targetCamYaw - this.yaw;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      this.yaw += dy * (1 - Math.exp(-3.5 * dt));
    }

    this.pos.copy(this.jetPos);
    this.vel.copy(this.jetVel);
    this.playerFacingYaw = this.jetYaw;
    this.grounded = false;
  }

  private stepPhysicsSub(dt: number): void {
    this.getCameraPlanarAxes();

    if (this.zipCooldown > 0) this.zipCooldown = Math.max(0, this.zipCooldown - dt);
    if (this.flipTimer > 0) this.flipTimer = Math.max(0, this.flipTimer - dt);
    if (this.landTimer > 0) this.landTimer = Math.max(0, this.landTimer - dt);
    if (this.emoteTimer > 0) this.emoteTimer = Math.max(0, this.emoteTimer - dt);

    const keyTurn = 2.0 * dt;
    if (this.keys.has('ArrowLeft')) this.yaw += keyTurn;
    if (this.keys.has('ArrowRight')) this.yaw -= keyTurn;
    if (this.keys.has('ArrowUp')) this.pitch = THREE.MathUtils.clamp(this.pitch - keyTurn * 0.7, -0.78, 1.05);
    if (this.keys.has('ArrowDown')) this.pitch = THREE.MathUtils.clamp(this.pitch + keyTurn * 0.7, -0.78, 1.05);

    if (this.isZipping) {
      this.zipProgress += dt / 0.24;
      if (this.zipProgress >= 1) {
        this.isZipping = false;
        this.pos.copy(this.zipTarget);
        _v1.copy(this.zipTarget).sub(this.zipStart).normalize();
        this.vel.copy(_v1).multiplyScalar(28);
        this.vel.y = Math.max(this.vel.y, 11);
        this.flipTimer = 0.45;
      } else {
        const ease = 1 - Math.pow(1 - this.zipProgress, 3);
        this.pos.lerpVectors(this.zipStart, this.zipTarget, ease);
        this.vel.set(0, 0, 0);
      }
      return;
    }

    const kbForward = (this.keys.has('KeyW') ? 1 : 0) - (this.keys.has('KeyS') ? 1 : 0);
    const kbRight = (this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('KeyA') ? 1 : 0);
    const inputForward = THREE.MathUtils.clamp(kbForward + this.virtualMoveY, -1, 1);
    const inputRight = THREE.MathUtils.clamp(kbRight + this.virtualMoveX, -1, 1);
    const sprinting =
      this.keys.has('ShiftLeft') ||
      this.keys.has('ShiftRight') ||
      this.virtualDiveHeld ||
      Math.hypot(this.virtualMoveX, this.virtualMoveY) > 0.85;

    _v3.set(0, 0, 0);
    _v3.addScaledVector(_camForward, inputForward);
    _v3.addScaledVector(_camRight, inputRight);
    if (_v3.lengthSq() > 1) _v3.normalize();

    if (this.isSwinging) {
      this.vel.y -= 30 * dt;
      // Forward momentum pump while swinging (works automatically too when holding swing on touch!)
      const pumpFactor = inputForward > 0.1 ? inputForward : 0.45;
      this.vel.addScaledVector(_camForward, 24 * pumpFactor * dt);
      if (Math.abs(inputRight) > 0.05) {
        this.vel.addScaledVector(_camRight, inputRight * 19 * dt);
      }

      if (this.pos.y < 10 && this.ropeLength > 20) {
        this.ropeLength = Math.max(18, this.ropeLength - 18 * dt);
      }

      this.pos.addScaledVector(this.vel, dt);

      _v1.copy(this.pos).sub(this.swingAnchor);
      const dist = _v1.length();
      if (dist > this.ropeLength && dist > 0.001) {
        _v1.divideScalar(dist);
        this.pos.copy(this.swingAnchor).addScaledVector(_v1, this.ropeLength);
        const radialVel = this.vel.dot(_v1);
        if (radialVel > 0) {
          this.vel.addScaledVector(_v1, -radialVel);
        }
      }

      this.vel.multiplyScalar(Math.pow(0.986, dt * 60));
    } else if (this.wallRunning) {
      const perks = getHeroPerks(this.level);
      this.vel.y = inputForward >= 0 ? 24 + perks.sprintSpeedBonus * 0.7 : -14;
      _v2.crossVectors(_up, this.wallNormal).normalize();
      this.vel.x = _v2.x * inputRight * 12;
      this.vel.z = _v2.z * inputRight * 12;
      this.pos.addScaledVector(this.vel, dt);
      this.pos.addScaledVector(this.wallNormal, -0.05);
    } else if (this.grounded) {
      const perks = getHeroPerks(this.level);
      const targetSpeed = (sprinting ? 26 : 16) + perks.sprintSpeedBonus;
      const targetVx = _v3.x * targetSpeed;
      const targetVz = _v3.z * targetSpeed;
      const accel = 1 - Math.exp(-14 * dt);
      this.vel.x = THREE.MathUtils.lerp(this.vel.x, targetVx, accel);
      this.vel.z = THREE.MathUtils.lerp(this.vel.z, targetVz, accel);
      this.vel.y = 0;

      this.pos.x += this.vel.x * dt;
      this.pos.z += this.vel.z * dt;
    } else {
      const diving = (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.virtualDiveHeld) && this.vel.y < 8;
      this.vel.y -= (diving ? 48 : 30) * dt;
      if (diving) {
        this.vel.addScaledVector(_camForward, 14 * dt);
        this.vel.y = Math.max(this.vel.y, -72);
      } else {
        this.vel.addScaledVector(_v3, 18 * dt);
      }
      this.vel.x *= Math.pow(0.992, dt * 60);
      this.vel.z *= Math.pow(0.992, dt * 60);
      this.pos.addScaledVector(this.vel, dt);
    }

    this.resolveCollisions(inputForward > 0.15);
  }

  private resolveCollisions(holdingForward: boolean): void {
    if (this.inBase) {
      this.resolveBaseCollisions();
      return;
    }
    const radius = 0.55;
    let highestFloorUnder = this.city.streetY;
    let touchingWall = false;

    const buildings = this.city.buildings;
    // Pass 1: Determine highest walkable roof/floor/mountain beneath player feet
    const mountainH = getMountainHeightAt(this.pos.x, this.pos.z);
    if (mountainH !== null && this.pos.y >= mountainH - 2.6 && this.vel.y <= 3.0) {
      if (mountainH > highestFloorUnder) {
        highestFloorUnder = mountainH;
      }
    }
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (
        this.pos.x > b.minX - radius &&
        this.pos.x < b.maxX + radius &&
        this.pos.z > b.minZ - radius &&
        this.pos.z < b.maxZ + radius
      ) {
        if (this.pos.y >= b.height - 1.5 && this.vel.y <= 2.5) {
          if (b.height > highestFloorUnder) {
            highestFloorUnder = b.height;
          }
        }
      }
    }

    // Clamp onto roof/street before side-wall pushouts
    this.groundY = highestFloorUnder;
    const canLand = !this.isSwinging || (this.vel.y < -0.5 && this.pos.y <= highestFloorUnder + 0.05);
    if (canLand && this.pos.y <= highestFloorUnder && this.vel.y <= 0) {
      const wasAirborne = !this.grounded && this.vel.y < -6;
      const impactSpeed = Math.abs(this.vel.y);
      this.pos.y = highestFloorUnder;
      this.vel.y = 0;
      this.grounded = true;
      this.isSwinging = false;
      if (wasAirborne) {
        this.audio.playLand(impactSpeed);
        if (impactSpeed > 13) {
          this.landTimer = 0.36;
          this.emoteTimer = 0;
        }
      }
    } else if (this.pos.y > highestFloorUnder + 0.25) {
      this.grounded = false;
    }

    // Pass 2: Horizontal wall pushout for buildings rising above player feet
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      const expandedMinX = b.minX - radius;
      const expandedMaxX = b.maxX + radius;
      const expandedMinZ = b.minZ - radius;
      const expandedMaxZ = b.maxZ + radius;

      if (
        this.pos.x > expandedMinX &&
        this.pos.x < expandedMaxX &&
        this.pos.z > expandedMinZ &&
        this.pos.z < expandedMaxZ &&
        this.pos.y < b.height - 1.5
      ) {
        const dLeft = Math.abs(this.pos.x - expandedMinX);
        const dRight = Math.abs(expandedMaxX - this.pos.x);
        const dFront = Math.abs(this.pos.z - expandedMinZ);
        const dBack = Math.abs(expandedMaxZ - this.pos.z);
        const minD = Math.min(dLeft, dRight, dFront, dBack);

        if (minD === dLeft) {
          this.pos.x = expandedMinX;
          this.wallNormal.set(-1, 0, 0);
        } else if (minD === dRight) {
          this.pos.x = expandedMaxX;
          this.wallNormal.set(1, 0, 0);
        } else if (minD === dFront) {
          this.pos.z = expandedMinZ;
          this.wallNormal.set(0, 0, -1);
        } else {
          this.pos.z = expandedMaxZ;
          this.wallNormal.set(0, 0, 1);
        }

        const vn = this.vel.x * this.wallNormal.x + this.vel.z * this.wallNormal.z;
        if (vn < 0) {
          this.vel.x -= vn * this.wallNormal.x;
          this.vel.z -= vn * this.wallNormal.z;
        }

        if (!this.isSwinging && holdingForward && this.pos.y > 0.6) {
          touchingWall = true;
        }
      }
    }

    if (touchingWall) {
      this.wallRunning = true;
      this.grounded = false;
    } else if (this.wallRunning) {
      this.wallRunning = false;
      // Vault cleanly onto the rooftop just climbed
      this.vel.y = 10;
      this.vel.x = -this.wallNormal.x * 11;
      this.vel.z = -this.wallNormal.z * 11;
    }

    const maxBound = this.city.islandHalfSize + 45;
    const minNorthBound = -655;
    if (
      Math.abs(this.pos.x) > maxBound ||
      this.pos.z > maxBound ||
      this.pos.z < minNorthBound ||
      this.pos.y < -0.5
    ) {
      if (this.pos.y < 1.2) {
        _v1.set(-this.pos.x, 0, Math.min(0, -this.pos.z)).normalize();
        this.pos.y = 4;
        this.vel.set(_v1.x * 36, 28, _v1.z * 36);
        this.isSwinging = false;
        this.grounded = false;
        this.audio.playZip();
        this.showBanner('Harbor Boundary — Web Launch!');
      }
    }
  }

  private resolveBaseCollisions(): void {
    const radius = 0.55;
    const floorY = this.secretBase.floorY;
    const maxWall = this.secretBase.halfExtent - radius - 0.6;
    const maxCeil = this.secretBase.ceilingY - 2.1;

    let highestFloor = floorY;
    const colliders = this.secretBase.colliders;
    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      if (
        this.pos.x > c.minX - radius &&
        this.pos.x < c.maxX + radius &&
        this.pos.z > c.minZ - radius &&
        this.pos.z < c.maxZ + radius
      ) {
        if (this.pos.y >= c.topY - 1.2 && this.vel.y <= 2.5 && c.topY > highestFloor) {
          highestFloor = c.topY;
        }
      }
    }

    this.groundY = highestFloor;
    if (this.pos.y <= highestFloor && this.vel.y <= 0) {
      const wasAirborne = !this.grounded && this.vel.y < -6;
      const impactSpeed = Math.abs(this.vel.y);
      this.pos.y = highestFloor;
      this.vel.y = 0;
      this.grounded = true;
      if (wasAirborne) this.audio.playLand(impactSpeed);
    } else if (this.pos.y > highestFloor + 0.25) {
      this.grounded = false;
    }

    // Horizontal collision against base props
    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      const eMinX = c.minX - radius;
      const eMaxX = c.maxX + radius;
      const eMinZ = c.minZ - radius;
      const eMaxZ = c.maxZ + radius;
      if (
        this.pos.x > eMinX &&
        this.pos.x < eMaxX &&
        this.pos.z > eMinZ &&
        this.pos.z < eMaxZ &&
        this.pos.y < c.topY - 0.9 &&
        this.pos.y + 1.8 > c.bottomY
      ) {
        const dL = Math.abs(this.pos.x - eMinX);
        const dR = Math.abs(eMaxX - this.pos.x);
        const dF = Math.abs(this.pos.z - eMinZ);
        const dB = Math.abs(eMaxZ - this.pos.z);
        const minD = Math.min(dL, dR, dF, dB);
        if (minD === dL) {
          this.pos.x = eMinX;
          this.vel.x = Math.min(0, this.vel.x);
        } else if (minD === dR) {
          this.pos.x = eMaxX;
          this.vel.x = Math.max(0, this.vel.x);
        } else if (minD === dF) {
          this.pos.z = eMinZ;
          this.vel.z = Math.min(0, this.vel.z);
        } else {
          this.pos.z = eMaxZ;
          this.vel.z = Math.max(0, this.vel.z);
        }
      }
    }

    // Outer bunker walls & ceiling containment
    this.pos.x = THREE.MathUtils.clamp(this.pos.x, -maxWall, maxWall);
    this.pos.z = THREE.MathUtils.clamp(this.pos.z, -maxWall, maxWall);
    if (this.pos.y > maxCeil) {
      this.pos.y = maxCeil;
      if (this.vel.y > 0) this.vel.y = 0;
    }
    this.wallRunning = false;
  }

  private updateOpenWorldObjectives(dt: number): void {
    const tNow = performance.now() * 0.002;
    if (this.playing && (this.isSwinging || (!this.grounded && this.vel.lengthSq() > 400))) {
      this.swingXpAccum += dt;
      if (this.swingXpAccum >= 2.5) {
        this.swingXpAccum = 0;
        this.awardXp(8);
      }
    }

    for (let i = 0; i < this.tokens.length; i++) {
      const t = this.tokens[i];
      if (t.collected) continue;
      t.mesh.rotation.y = tNow + i;
      t.mesh.position.y = t.position.y + Math.sin(tNow * 1.5 + i) * 0.45;
      if (this.pos.distanceToSquared(t.position) < 28) {
        t.collected = true;
        t.mesh.visible = false;
        this.tokensCollected++;
        this.audio.playToken();
        this.addScore(250, `Spider Emblem ${this.tokensCollected}/${this.tokens.length}`);
        this.awardXp(85);
      }
    }

    if (this.challengeMode !== 'freeroam' && this.ringMeshes.length > 0) {
      this.challengeTimer += dt;
      const activeMesh = this.ringMeshes[this.activeRingIndex];
      if (activeMesh) {
        activeMesh.rotation.z += dt * 1.5;
        if (this.pos.distanceTo(activeMesh.position) < 8.8) {
          this.audio.playRing(this.combo);
          this.addScore(150);
          this.awardXp(35);
          activeMesh.visible = false;
          this.activeRingIndex++;

          if (this.activeRingIndex >= this.ringMeshes.length) {
            const finishSec = this.challengeTimer;
            if (this.challengeMode === 'timetrial') {
              if (this.bestTimeSec === null || finishSec < this.bestTimeSec) {
                this.bestTimeSec = finishSec;
                localStorage.setItem('midtown_ws_best_time', finishSec.toFixed(2));
              }
            }
            this.addScore(1000, `Course Complete in ${finishSec.toFixed(1)}s!`);
            this.awardXp(240);
            this.audio.playToken();
            this.setChallengeMode('freeroam');
          } else {
            const nextMesh = this.ringMeshes[this.activeRingIndex];
            const nextMat = nextMesh.material as THREE.MeshStandardMaterial;
            nextMat.color.setHex(0x06b6d4);
            nextMat.emissive.setHex(0x22d3ee);
            nextMat.emissiveIntensity = 1.6;
            nextMat.opacity = 0.96;

            if (this.activeRingIndex + 1 < this.ringMeshes.length) {
              const afterMat = this.ringMeshes[this.activeRingIndex + 1]
                .material as THREE.MeshStandardMaterial;
              afterMat.opacity = 0.65;
            }
          }
        }
      }
    }

    if (this.challengeMode === 'freeroam') {
      if (this.connectionState === 'connected') {
        if (this.beaconActive) {
          this.beaconTimer = Math.max(0, this.beaconTimer - dt);
          this.beaconGroup.children[1].rotation.y += dt * 2.5;
          if (
            this.playing &&
            this.claimedBeaconId !== this.serverBeaconId &&
            this.pos.distanceTo(this.beaconPos) < 11.5
          ) {
            this.claimedBeaconId = this.serverBeaconId;
            this.netClient?.claimBeacon(
              this.serverBeaconId,
              this.pos.x,
              this.pos.y,
              this.pos.z
            );
          }
        }
      } else {
        if (!this.beaconActive) {
          this.nextBeaconDelay -= dt;
          if (this.nextBeaconDelay <= 0 && this.playing) {
            this.spawnBeacon();
          }
        } else {
          this.beaconTimer -= dt;
          this.beaconGroup.children[1].rotation.y += dt * 2.5;
          if (this.pos.distanceTo(this.beaconPos) < 10.5) {
            this.beaconActive = false;
            this.beaconGroup.visible = false;
            this.nextBeaconDelay = 12;
            this.audio.playToken();
            this.addScore(500, 'Signal Secured +500');
            this.awardXp(180);
          } else if (this.beaconTimer <= 0) {
            this.beaconActive = false;
            this.beaconGroup.visible = false;
            this.nextBeaconDelay = 10;
            this.showBanner('Signal Lost');
          }
        }
      }
    }

    if (this.combo > 0) {
      this.comboTimer -= dt * 0.2;
      if (this.comboTimer <= 0) {
        this.combo = 0;
        this.comboTimer = 0;
      }
    }

    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) this.eventBanner = null;
    }
  }

  private updateVisuals(dt: number): void {
    // Sync parked/active Spider-Car & Spider-Jet visibility & animations
    this.localCarRig.root.visible = this.carInBase === this.inBase;
    this.localCarRig.root.position.copy(this.carPos);
    this.localCarRig.root.rotation.y = this.carYaw;
    const carBoosting =
      this.vehicleMode === 'car' &&
      (this.carTeleportTimer !== null ||
        this.keys.has('ShiftLeft') ||
        this.keys.has('ShiftRight') ||
        this.virtualDiveHeld);
    this.localCarRig.updateVisuals(
      dt,
      this.vehicleMode === 'car' ? this.carSpeed : 0,
      this.vehicleMode === 'car' ? this.carSteerInput : 0,
      carBoosting,
      this.vehicleMode === 'car'
    );

    this.localJetRig.root.visible = !this.inBase;
    this.localJetRig.root.position.copy(this.jetPos);
    this.localJetRig.root.rotation.y = this.jetYaw;
    const jetSurfaceY = this.getSurfaceHeightAt(this.jetPos.x, this.jetPos.z, this.jetPos.y + 4);
    const jetBoosting =
      this.vehicleMode === 'jet' &&
      (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.virtualDiveHeld);
    this.localJetRig.updateVisuals(
      dt,
      this.vehicleMode === 'jet' ? this.jetSpeed : 0,
      this.vehicleMode === 'jet' ? this.jetBank : 0,
      this.vehicleMode === 'jet' ? this.jetPitch : 0,
      jetBoosting,
      this.vehicleMode === 'jet',
      jetSurfaceY
    );

    if (this.vehicleMode !== 'none') {
      this.spiderMan.root.visible = false;
      this.webMesh.visible = false;
      this.zipWebMesh.visible = false;
      this.anchorSparkMesh.visible = false;
      this.currentMotionMode = 'grounded';
      if (this.keyLight.castShadow) {
        this.keyLight.position.set(this.pos.x + 28, this.pos.y + 52, this.pos.z - 34);
        this.keyLight.target.position.copy(this.pos);
      }
      this.audio.updateWind(this.vel.length(), this.playing);
      return;
    }

    this.spiderMan.root.visible = true;
    const horizSpeed = Math.hypot(this.vel.x, this.vel.z);
    if (this.wallRunning) {
      this.playerFacingYaw = Math.atan2(-this.wallNormal.x, -this.wallNormal.z);
    } else if (horizSpeed > 2.2) {
      const targetYaw = Math.atan2(this.vel.x, this.vel.z);
      let diff = targetYaw - this.playerFacingYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.playerFacingYaw += diff * (1 - Math.exp(-12 * dt));
    }

    this.spiderMan.root.position.copy(this.pos);
    this.spiderMan.root.rotation.y = this.playerFacingYaw;

    this.getCameraPlanarAxes();
    const lateralSpeed = this.vel.dot(_camRight);
    const bankAngle = this.isSwinging
      ? THREE.MathUtils.clamp(-lateralSpeed * 0.02, -0.55, 0.55)
      : 0;

    _anchorLocal.set(0, 1, 0);
    if (this.isSwinging) {
      _anchorLocal.copy(this.swingAnchor).sub(this.pos).normalize();
      _quat.setFromAxisAngle(_up, -this.playerFacingYaw);
      _anchorLocal.applyQuaternion(_quat);
    }

    const totalSpeed = this.vel.length();
    const sprinting =
      this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.virtualDiveHeld;

    let mode: PlayerMotionMode = 'grounded';
    if (this.isZipping) mode = 'zipping';
    else if (this.isSwinging) mode = 'swinging';
    else if (this.wallRunning) mode = 'wallrun';
    else if (!this.grounded) mode = sprinting && this.vel.y < -4 ? 'diving' : 'freefall';
    else if (horizSpeed > 1.5) mode = 'sprinting';
    else if (this.emoteTimer > 0) mode = 'emote';
    else if (this.pos.y > 12) mode = 'perching';
    this.currentMotionMode = mode;

    this.spiderMan.updatePose(dt, {
      mode,
      speed: totalSpeed,
      verticalVel: this.vel.y,
      swingArm: this.swingArm,
      anchorLocalDir: _anchorLocal,
      bankAngle,
      flipTimer: this.flipTimer,
      moveAmount: horizSpeed,
      landTimer: this.landTimer,
      trickStyle: this.trickStyle,
      emoteTimer: this.emoteTimer,
    });
    this.spiderMan.updateContactShadow(this.groundY, this.pos.y);

    if (this.isSwinging) {
      this.webShootAnim = Math.min(1, this.webShootAnim + dt * 16);
      const wrist =
        this.swingArm === 'left'
          ? this.spiderMan.leftWristAnchor
          : this.spiderMan.rightWristAnchor;
      wrist.getWorldPosition(_v1);
      _v2.lerpVectors(_v1, this.swingAnchor, this.webShootAnim);
      _v3.copy(_v2).sub(_v1);
      const len = _v3.length();

      this.webMesh.visible = len > 0.2;
      this.webMesh.position.copy(_v1);
      this.webMesh.scale.set(1, len, 1);
      _v3.normalize();
      this.webMesh.quaternion.setFromUnitVectors(_up, _v3);

      this.anchorSparkMesh.visible = this.webShootAnim > 0.9;
      this.anchorSparkMesh.position.copy(this.swingAnchor);
    } else {
      this.webMesh.visible = false;
      this.anchorSparkMesh.visible = false;
    }

    if (this.isZipping) {
      this.spiderMan.rightWristAnchor.getWorldPosition(_v1);
      _v3.copy(this.zipTarget).sub(_v1);
      const len = _v3.length();
      this.zipWebMesh.visible = len > 0.3;
      this.zipWebMesh.position.copy(_v1);
      this.zipWebMesh.scale.set(1.2, len, 1.2);
      _v3.normalize();
      this.zipWebMesh.quaternion.setFromUnitVectors(_up, _v3);
    } else {
      this.zipWebMesh.visible = false;
    }

    if (this.keyLight.castShadow) {
      this.keyLight.position.set(this.pos.x + 28, this.pos.y + 52, this.pos.z - 34);
      this.keyLight.target.position.copy(this.pos);
    }

    this.audio.updateWind(totalSpeed, this.playing);
  }

  private updateCamera(dt: number): void {
    const speed = this.vel.length();
    const targetFov =
      this.vehicleMode === 'jet'
        ? THREE.MathUtils.clamp(68 + (speed - 24) * 0.3, 68, 92)
        : this.vehicleMode === 'car'
        ? THREE.MathUtils.clamp(64 + (speed - 18) * 0.35, 64, 86)
        : THREE.MathUtils.clamp(62 + (speed - 12) * 0.45, 62, 86);
    const prevFov = this.camera.fov;
    this.camera.fov = THREE.MathUtils.damp(prevFov, targetFov, 6, dt);
    if (Math.abs(this.camera.fov - prevFov) > 0.02) {
      this.camera.updateProjectionMatrix();
    }

    const dist =
      this.vehicleMode === 'jet'
        ? 13.5
        : this.vehicleMode === 'car'
        ? 8.8
        : this.isSwinging
        ? 8.6
        : this.grounded
        ? 6.2
        : 7.8;
    const lookTargetY = this.pos.y + (this.vehicleMode === 'jet' ? 1.8 : 1.55);

    const camOffsetX = Math.sin(this.yaw) * Math.cos(this.pitch) * dist;
    const camOffsetY = Math.sin(this.pitch) * dist + (this.vehicleMode === 'jet' ? 2.6 : 1.6);
    const camOffsetZ = Math.cos(this.yaw) * Math.cos(this.pitch) * dist;

    _v1.set(
      this.pos.x + camOffsetX,
      this.inBase
        ? THREE.MathUtils.clamp(
            lookTargetY + camOffsetY,
            this.secretBase.floorY + 0.85,
            this.secretBase.ceilingY - 0.65
          )
        : Math.max(0.9, lookTargetY + camOffsetY),
      this.pos.z + camOffsetZ
    );

    if (this.inBase) {
      const camLimit = this.secretBase.halfExtent - 0.9;
      _v1.x = THREE.MathUtils.clamp(_v1.x, -camLimit, camLimit);
      _v1.z = THREE.MathUtils.clamp(_v1.z, -camLimit, camLimit);
    } else {
      // Resolve desired camera position out of buildings BEFORE damping to avoid wall-bounce jitter
      const buildings = this.city.buildings;
      for (let i = 0; i < buildings.length; i++) {
        const b = buildings[i];
        if (
          _v1.x > b.minX - 0.7 &&
          _v1.x < b.maxX + 0.7 &&
          _v1.z > b.minZ - 0.7 &&
          _v1.z < b.maxZ + 0.7 &&
          _v1.y < b.height + 0.85
        ) {
          if (b.height - _v1.y < 6.5) {
            _v1.y = b.height + 0.85;
          } else {
            // Pull desired camera target cleanly toward Spider-Man outside the wall
            _v1.lerp(_v2.set(this.pos.x, lookTargetY + 1.0, this.pos.z), 0.65);
          }
        }
      }
    }

    const dampLambda = dt >= 1 ? 100 : 14;
    this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, _v1.x, dampLambda, dt);
    this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, _v1.y, dampLambda, dt);
    this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, _v1.z, dampLambda, dt);

    this.getCameraPlanarAxes();
    _v2.set(this.pos.x + _camRight.x * 0.65, lookTargetY, this.pos.z + _camRight.z * 0.65);
    this.camera.lookAt(_v2);
  }

  private emitTelemetry(): void {
    const speedKmh = Math.round(this.vel.length() * 3.6);
    const altitudeM = this.inBase
      ? Math.max(0, Math.round(this.pos.y - this.secretBase.floorY))
      : Math.max(0, Math.round(this.pos.y));

    let stateLabel: HudTelemetry['stateLabel'] = 'Grounded';
    if (this.vehicleMode === 'car') stateLabel = 'Driving Spider-Car';
    else if (this.vehicleMode === 'jet') stateLabel = 'Flying Spider-Jet';
    else if (this.isZipping) stateLabel = 'Web-Zipping';
    else if (this.isSwinging) stateLabel = 'Swinging';
    else if (this.wallRunning) stateLabel = 'Wall Running';
    else if (!this.grounded) {
      const diving =
        (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.virtualDiveHeld) &&
        this.vel.y < -4;
      stateLabel = diving ? 'Diving' : 'Freefall';
    } else if (Math.hypot(this.vel.x, this.vel.z) > 1.5) stateLabel = 'Sprinting';
    else if (this.emoteTimer > 0) stateLabel = 'Hero Pose';
    else if (this.pos.y > 12) stateLabel = 'Perching';

    this.currentZipCandidate = this.vehicleMode === 'none' && !this.isZipping ? this.findZipTarget() : null;
    this.currentSwingCandidate = this.vehicleMode === 'none' && !this.isSwinging ? this.findSwingAnchor() : null;

    const reticleTarget = this.currentZipCandidate ?? this.currentSwingCandidate;
    let reticleScreen = { x: 0, y: 0, visible: false, isZip: false };

    const { width, height } = this.getContainerSize();
    if (reticleTarget && this.playing && this.vehicleMode === 'none') {
      _projVec.copy(reticleTarget.point).project(this.camera);
      if (_projVec.z < 1) {
        reticleScreen = {
          x: ((_projVec.x + 1) / 2) * width,
          y: ((-_projVec.y + 1) / 2) * height,
          visible: true,
          isZip: reticleTarget.isZipTarget,
        };
      }
    }

    const remoteLabels: RemoteNameplate[] = [];
    const minimapRemotes: HudTelemetry['minimap']['remotes'] = [];
    const roster: RosterEntry[] = [
      {
        id: this.localPlayerId || 'local',
        name: this.playerName,
        suit: this.playerSuit,
        hero: this.playerHero,
        level: this.level,
        score: this.score,
        beaconsSecured: this.localBeaconsSecured,
        isLocal: true,
        vehicle: this.vehicleMode,
        inBase: this.inBase,
      },
    ];

    for (const avatar of this.remoteAvatars.values()) {
      const st = avatar.state;
      const rHero: HeroId = st.hero === 'miles' ? 'miles' : 'peter';
      const rVehicle: VehicleKind = st.vehicle === 'car' || st.vehicle === 'jet' ? st.vehicle : 'none';
      roster.push({
        id: st.id,
        name: st.name,
        suit: st.suit,
        hero: rHero,
        level: st.level || 1,
        score: st.score,
        beaconsSecured: st.beaconsSecured,
        isLocal: false,
        vehicle: rVehicle,
        inBase: Boolean(st.inBase),
      });

      minimapRemotes.push({
        id: st.id,
        name: st.name,
        x: st.x,
        z: st.z,
        hero: rHero,
        inBase: Boolean(st.inBase),
        vehicle: rVehicle,
      });

      if (this.playing && Boolean(st.inBase) === this.inBase) {
        const distM = Math.round(this.pos.distanceTo(avatar.smoothPos));
        if (distM <= 360) {
          const yHead = rVehicle === 'jet' ? 3.2 : rVehicle === 'car' ? 2.5 : 2.35;
          _projVec.set(avatar.smoothPos.x, avatar.smoothPos.y + yHead, avatar.smoothPos.z).project(this.camera);
          if (_projVec.z > 0 && _projVec.z < 1) {
            const sx = ((_projVec.x + 1) / 2) * width;
            const sy = ((-_projVec.y + 1) / 2) * height;
            if (sx >= 16 && sx <= width - 16 && sy >= 16 && sy <= height - 16) {
              remoteLabels.push({
                id: st.id,
                name: st.name,
                suit: st.suit,
                hero: rHero,
                level: st.level || 1,
                x: Math.round(sx),
                y: Math.round(sy),
                distanceM: distM,
                isSwinging: st.swinging,
                vehicle: rVehicle,
              });
            }
          }
        }
      }
    }
    roster.sort((a, b) => b.score - a.score);

    const beaconDist = this.beaconActive ? Math.round(this.pos.distanceTo(this.beaconPos)) : 0;
    let beaconRelativeAngle = 0;
    if (this.beaconActive) {
      const toBeaconYaw = Math.atan2(-(this.beaconPos.x - this.pos.x), -(this.beaconPos.z - this.pos.z));
      beaconRelativeAngle = this.yaw - toBeaconYaw;
    }

    const levelProgress = getLevelProgress(this.xp);
    const perks = getHeroPerks(levelProgress.level);
    const maxZipCd = 1.3 * perks.zipCooldownFactor;

    const activeRingDef =
      this.challengeMode !== 'freeroam' && this.ringMeshes[this.activeRingIndex]
        ? this.ringMeshes[this.activeRingIndex].position
        : null;

    const waypointDistM = this.waypointPos
      ? Math.round(Math.hypot(this.waypointPos.x - this.pos.x, this.waypointPos.z - this.pos.z))
      : 0;

    if (this.waypointPos && !this.inBase && waypointDistM < 8) {
      this.waypointPos = null;
      this.waypointGroup.visible = false;
      this.audio.playToken();
      this.showBanner('Arrived at Waypoint!');
    }

    const districtLabel = this.inBase
      ? 'Spider-Mountain Secret Base'
      : this.pos.z < -410
      ? 'Spider-Mountain Summit'
      : this.city.getDistrictName(this.pos.x, this.pos.z);

    this.onTelemetry({
      speedKmh,
      altitudeM,
      score: this.score,
      combo: this.combo,
      comboTimer: this.comboTimer,
      stateLabel,
      districtName: districtLabel,
      tokensCollected: this.tokensCollected,
      tokensTotal: this.tokens.length,
      zipCooldown: maxZipCd > 0 ? this.zipCooldown / maxZipCd : 0,
      hasSwingTarget: Boolean(this.currentSwingCandidate),
      hasZipTarget: Boolean(this.currentZipCandidate),
      isSwinging: this.isSwinging,
      reticleScreen,
      activeChallenge: this.challengeMode,
      challengeProgress: this.activeRingIndex,
      challengeTotal: this.ringMeshes.length,
      challengeTimerSec: this.challengeTimer,
      bestTimeSec: this.bestTimeSec,
      beaconActive: this.beaconActive,
      beaconDistanceM: beaconDist,
      beaconTimerSec: Math.max(0, Math.ceil(this.beaconTimer)),
      beaconRelativeAngle,
      eventBanner: this.eventBanner,
      pointerLocked: this.pointerLocked,
      hero: this.playerHero,
      level: levelProgress.level,
      xp: this.xp,
      xpIntoLevel: levelProgress.xpIntoLevel,
      xpForNextLevel: levelProgress.xpForNextLevel,
      xpProgressRatio: levelProgress.progressRatio,
      rankTitle: levelProgress.rankTitle,
      graphicsQuality: this.graphicsQuality,
      fps: this.fps,
      connectionState: this.connectionState,
      roomId: this.roomId,
      localPlayerId: this.localPlayerId,
      pingMs: this.pingMs,
      playersOnline: roster.length,
      roster,
      remoteLabels,
      inBase: this.inBase,
      baseDistanceM: this.inBase ? 0 : Math.round(this.pos.distanceTo(this.secretBase.entrancePos)),
      basePrompt: this.playing ? this.getActiveBasePrompt() : null,
      vehicleMode: this.vehicleMode,
      carTeleportSec:
        this.vehicleMode === 'car' && this.carTeleportTimer !== null
          ? Number(Math.max(0, this.carTeleportTimer).toFixed(1))
          : null,
      minimap: {
        worldHalfSize: this.city.islandHalfSize,
        playerX: this.inBase ? this.secretBase.entrancePos.x : this.pos.x,
        playerZ: this.inBase ? this.secretBase.entrancePos.z : this.pos.z,
        playerYaw: this.yaw,
        secretBaseX: this.secretBase.entrancePos.x,
        secretBaseZ: this.secretBase.entrancePos.z,
        mountainSummitX: MOUNTAIN_SUMMIT_POS.x,
        mountainSummitZ: MOUNTAIN_SUMMIT_POS.z,
        carPos: this.carInBase === this.inBase ? { x: this.carPos.x, z: this.carPos.z } : null,
        jetPos: !this.inBase ? { x: this.jetPos.x, z: this.jetPos.z } : null,
        waypoint: this.waypointPos ? { x: this.waypointPos.x, z: this.waypointPos.z } : null,
        waypointDistM,
        activeRing: activeRingDef ? { x: activeRingDef.x, z: activeRingDef.z } : null,
        beacon: this.beaconActive ? { x: this.beaconPos.x, z: this.beaconPos.z } : null,
        tokens: this.tokens.filter((t) => !t.collected).map((t) => ({ x: t.position.x, z: t.position.z })),
        remotes: minimapRemotes,
      },
    });
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
    if (!sync) {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    gl.flush();
    let polls = 0;
    const poll = () => {
      if (this.disposed) return;
      polls++;
      const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED && polls < 6) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private startLoop(): void {
    const tick = () => {
      if (this.disposed) return;
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
      this.lastTime = now;

      this.city.updateTraffic(dt);
      this.updateRemotePlayers(dt);
      if (this.waypointGroup.visible) {
        this.waypointGroup.children[1].rotation.y += dt * 2.4;
      }

      // Update Secret Base animated crest & live Midtown holo-map blips
      this.holoBlips.length = 0;
      if (this.inBase) {
        if (this.beaconActive) {
          this.holoBlips.push({
            x: this.beaconPos.x,
            z: this.beaconPos.z,
            isLocal: false,
            isBeacon: true,
          });
        }
        for (const avatar of this.remoteAvatars.values()) {
          if (!avatar.state.inBase) {
            this.holoBlips.push({
              x: avatar.state.x,
              z: avatar.state.z,
              isLocal: false,
            });
          }
        }
      }
      this.secretBase.update(dt, this.holoBlips);

      if (this.playing) {
        if (this.swingButtonHeld && !this.isSwinging && !this.grounded && this.vel.y < 14) {
          this.tryStartSwing();
        }
        this.stepPhysics(dt);
        this.updateVisuals(dt);
        this.updateCamera(dt);

        this.netSendAccum += dt;
        if (this.netSendAccum >= 0.05) {
          this.netSendAccum = 0;
          this.netClient?.sendLocalState(this.buildLocalNetPayload());
        }
      } else {
        this.yaw += dt * 0.14;
        this.currentMotionMode = 'perching';
        this.spiderMan.updatePose(dt, {
          mode: 'perching',
          speed: 0,
          verticalVel: 0,
          swingArm: 'right',
          anchorLocalDir: _up,
          bankAngle: 0,
          flipTimer: 0,
          moveAmount: 0,
        });
        this.updateCamera(dt);
      }

      this.fpsFrames++;
      this.fpsAccum += dt;
      if (this.fpsAccum >= 0.5) {
        this.fps = Math.max(1, Math.round(this.fpsFrames / this.fpsAccum));
        this.fpsFrames = 0;
        this.fpsAccum = 0;
      }

      if (this.playing) {
        this.progressionSyncAccum += dt;
        if (this.progressionSyncAccum >= 4.0) {
          this.progressionSyncAccum = 0;
          this.flushProgressionSync();
        }
      }

      this.renderer.render(this.scene, this.camera);

      this.hudEmitAccum += dt;
      if (this.hudEmitAccum >= 0.085) {
        this.hudEmitAccum = 0;
        this.emitTelemetry();
      }

      if (this.isSoftwareGl) {
        this.afterDraw(tick);
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };

    if (this.isSoftwareGl) {
      this.renderer.render(this.scene, this.camera);
      this.afterDraw(tick);
    } else {
      this.frameId = requestAnimationFrame(tick);
    }
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);

    this.netClient?.dispose();
    this.netClient = null;
    for (const id of Array.from(this.remoteAvatars.keys())) {
      this.removeRemotePlayer(id);
    }

    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('blur', this.onWindowBlur);
    this.resizeObserver?.disconnect();

    if (this.renderer) {
      const canvas = this.renderer.domElement;
      canvas.removeEventListener('mousedown', this.onMouseDown);
      canvas.removeEventListener('contextmenu', this.onContextMenu);
      canvas.removeEventListener('touchstart', this.onTouchStart);
      canvas.removeEventListener('touchmove', this.onTouchMove);
      canvas.removeEventListener('touchend', this.onTouchEnd);
      canvas.removeEventListener('touchcancel', this.onTouchEnd);
      if (canvas.parentElement === this.container) {
        this.container.removeChild(canvas);
      }
      this.renderer.dispose();
    }

    this.secretBase?.dispose();
    this.localCarRig?.dispose();
    this.localJetRig?.dispose();
    this.spiderMan?.dispose();
    this.sharedWebGeo?.dispose();
    this.sharedWebMat?.dispose();
    this.clearRings();
    if (this.textures) disposeCityTextures(this.textures);
    this.audio.dispose();
  }
}
