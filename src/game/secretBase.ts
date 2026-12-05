import * as THREE from 'three';
import { SUIT_VARIANTS, SuitVariantId } from '../shared/multiplayer';
import { SpiderManRig } from './spiderman';
import { CityTextures } from './textures';

export interface BaseBoxCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  topY: number;
  bottomY: number;
}

export interface SuitPodStation {
  suit: SuitVariantId;
  pos: THREE.Vector3;
}

export interface HoloBlipInput {
  x: number;
  z: number;
  isLocal: boolean;
  isBeacon?: boolean;
}

export interface SecretBaseWorld {
  entrancePos: THREE.Vector3;
  summitPos: THREE.Vector3;
  carBayPos: THREE.Vector3;
  gateExitPos: THREE.Vector3;
  entranceGroup: THREE.Group; // Mountain + Causeway + Cavern Gate + Summit Helipad
  interiorGroup: THREE.Group;
  floorY: number;
  ceilingY: number;
  halfExtent: number;
  spawnPos: THREE.Vector3;
  exitPadPos: THREE.Vector3;
  workbenchPos: THREE.Vector3;
  holoTablePos: THREE.Vector3;
  suitPods: SuitPodStation[];
  colliders: BaseBoxCollider[];
  update: (dt: number, blips: HoloBlipInput[]) => void;
  dispose: () => void;
}

export const MOUNTAIN_CENTER_X = 0;
export const MOUNTAIN_CENTER_Z = -530;
export const MOUNTAIN_SUMMIT_Y = 84.5;
export const MOUNTAIN_SUMMIT_RADIUS = 18.5;
export const MOUNTAIN_BASE_RADIUS = 96;

export const SECRET_BASE_ENTRANCE_POS = new THREE.Vector3(0, 1.2, -454);
export const MOUNTAIN_SUMMIT_POS = new THREE.Vector3(0, MOUNTAIN_SUMMIT_Y, MOUNTAIN_CENTER_Z);
export const CAR_TELEPORT_NYC_POS = new THREE.Vector3(0, 0.08, -136);
export const SECRET_BASE_FLOOR_Y = -120;

/**
 * Analytical surface height for Spider-Mountain slopes, Summit Jet Pad,
 * South Cavern Entry Apron, and North Causeway Bridge connecting Midtown NYC to the Mountain.
 */
export function getMountainHeightAt(x: number, z: number): number | null {
  // 1. North Causeway Bridge connecting Midtown (z=-384) to Mountain Entry Plaza (z=-464)
  if (Math.abs(x) <= 9.6 && z <= -384 && z >= -468) {
    if (z > -394) {
      // Smooth ramp from NYC street level (y=0) at z=-384 up to bridge deck (y=1.2) at z=-394
      const t = THREE.MathUtils.clamp((-384 - z) / 10, 0, 1);
      return t * 1.2;
    }
    return 1.2;
  }

  // 2. Flat Cavern Hangar Entry Plaza carved into South face of Spider-Mountain
  if (Math.abs(x) <= 14.5 && z >= -472 && z <= -442) {
    return 1.2;
  }

  // 3. Spider-Mountain Massif & Summit Launch Deck
  const dx = x - MOUNTAIN_CENTER_X;
  const dz = z - MOUNTAIN_CENTER_Z;
  const dist = Math.hypot(dx, dz);
  if (dist <= MOUNTAIN_SUMMIT_RADIUS) {
    return MOUNTAIN_SUMMIT_Y;
  }
  if (dist <= MOUNTAIN_BASE_RADIUS) {
    const t = 1 - (dist - MOUNTAIN_SUMMIT_RADIUS) / (MOUNTAIN_BASE_RADIUS - MOUNTAIN_SUMMIT_RADIUS);
    return Math.max(0.2, MOUNTAIN_SUMMIT_Y * Math.pow(Math.max(0, t), 1.15));
  }

  return null;
}

export function createSecretBase(textures: CityTextures): SecretBaseWorld {
  const disposables: { dispose: () => void }[] = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  // =========================================================================
  // 1. SPIDER-MOUNTAIN EXTERIOR, NORTH CAUSEWAY, CAVERN GATE & SUMMIT JET PAD
  // =========================================================================
  const entranceGroup = new THREE.Group();

  const concreteMat = track(
    new THREE.MeshStandardMaterial({ color: 0x333942, roughness: 0.88, metalness: 0.12 })
  );
  const roadMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.asphaltRoad,
      normalMap: textures.asphaltNormal,
      roughness: 0.85,
      metalness: 0.08,
    })
  );
  const rockDarkMat = track(
    new THREE.MeshStandardMaterial({ color: 0x3b424c, roughness: 0.92, metalness: 0.06 })
  );
  const rockSnowMat = track(
    new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.78, metalness: 0.08 })
  );
  const foliageMat = track(
    new THREE.MeshStandardMaterial({ color: 0x1e462a, roughness: 0.86, metalness: 0.04 })
  );
  const steelMat = track(
    new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.28, metalness: 0.86 })
  );
  const darkMetalMat = track(
    new THREE.MeshStandardMaterial({ color: 0x141821, roughness: 0.42, metalness: 0.74 })
  );
  const cyanGlowMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x22d3ee,
      emissive: 0x06b6d4,
      emissiveIntensity: 1.7,
      roughness: 0.2,
    })
  );
  const redGlowMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xf87171,
      emissive: 0xef4444,
      emissiveIntensity: 1.6,
      roughness: 0.22,
    })
  );

  // North Causeway Bridge (z = -388 to -464)
  const bridgeDeck = new THREE.Mesh(track(new THREE.BoxGeometry(18.5, 1.4, 78)), roadMat);
  bridgeDeck.position.set(0, 0.5, -427);
  bridgeDeck.receiveShadow = true;
  entranceGroup.add(bridgeDeck);

  const railBeamGeo = track(new THREE.BoxGeometry(0.55, 0.95, 76));
  const railL = new THREE.Mesh(railBeamGeo, steelMat);
  railL.position.set(-9.1, 1.55, -427);
  const railR = new THREE.Mesh(railBeamGeo, steelMat);
  railR.position.set(9.1, 1.55, -427);
  entranceGroup.add(railL, railR);

  // Bridge Cyan Guide Strips
  const bridgeStripGeo = track(new THREE.BoxGeometry(0.22, 0.1, 74));
  const stripL = new THREE.Mesh(bridgeStripGeo, cyanGlowMat);
  stripL.position.set(-8.2, 1.24, -427);
  const stripR = new THREE.Mesh(bridgeStripGeo, cyanGlowMat);
  stripR.position.set(8.2, 1.24, -427);
  entranceGroup.add(stripL, stripR);

  // Mountain Base Island Skirt & Granite Massif at (0, 0, -530)
  const mountainGroup = new THREE.Group();
  mountainGroup.position.set(MOUNTAIN_CENTER_X, 0, MOUNTAIN_CENTER_Z);
  entranceGroup.add(mountainGroup);

  const islandBase = new THREE.Mesh(track(new THREE.CylinderGeometry(102, 108, 3.2, 24)), rockDarkMat);
  islandBase.position.y = -0.6;
  islandBase.receiveShadow = true;
  mountainGroup.add(islandBase);

  // Main Sculpted Mountain Cone matching analytical height curve
  const mountainSlope = new THREE.Mesh(
    track(new THREE.CylinderGeometry(MOUNTAIN_SUMMIT_RADIUS, MOUNTAIN_BASE_RADIUS, MOUNTAIN_SUMMIT_Y, 20, 1)),
    rockDarkMat
  );
  mountainSlope.position.y = MOUNTAIN_SUMMIT_Y * 0.5;
  mountainSlope.receiveShadow = true;
  mountainSlope.castShadow = true;
  mountainGroup.add(mountainSlope);

  // Upper Ridge Crags & Snow-Frosted Rock Buttresses (kept outside south gate corridor)
  const ridgeGeo = track(new THREE.DodecahedronGeometry(1, 0));
  for (let i = 0; i < 16; i++) {
    const angle = (i / 16) * Math.PI * 2;
    // Leave South Gate channel clear around angle = +PI/2 in sin -> z > 0 side (angle near PI/2? wait: sin(angle) = z)
    const dirZ = Math.sin(angle);
    const dirX = Math.cos(angle);
    if (dirZ > 0.65 && Math.abs(dirX) < 0.55) continue;

    const rDist = 66 + (i % 3) * 10;
    const scaleY = 18 + (i % 4) * 7;
    const crag = new THREE.Mesh(ridgeGeo, i % 3 === 0 ? rockSnowMat : rockDarkMat);
    crag.position.set(dirX * rDist, scaleY * 0.65, dirZ * rDist);
    crag.scale.set(14 + (i % 3) * 4, scaleY, 13 + (i % 2) * 5);
    crag.rotation.y = angle + 0.4;
    crag.receiveShadow = true;
    mountainGroup.add(crag);

    // Alpine Pines along lower slopes
    if (i % 2 === 0) {
      const pine = new THREE.Mesh(track(new THREE.ConeGeometry(3.2, 11, 7)), foliageMat);
      pine.position.set(dirX * (rDist + 16), 9, dirZ * (rDist + 16));
      mountainGroup.add(pine);
    }
  }

  // =========================================================================
  // MOUNTAIN TOP: SPIDER-JET LAUNCH DECK (0, 84.5, -530)
  // =========================================================================
  const summitDeck = new THREE.Mesh(
    track(new THREE.CylinderGeometry(MOUNTAIN_SUMMIT_RADIUS + 0.6, MOUNTAIN_SUMMIT_RADIUS + 1.8, 1.4, 24)),
    concreteMat
  );
  summitDeck.position.y = MOUNTAIN_SUMMIT_Y - 0.68;
  summitDeck.receiveShadow = true;
  mountainGroup.add(summitDeck);

  const summitPadSurface = new THREE.Mesh(
    track(new THREE.CylinderGeometry(14.5, 14.5, 0.14, 24)),
    darkMetalMat
  );
  summitPadSurface.position.y = MOUNTAIN_SUMMIT_Y + 0.05;
  summitPadSurface.receiveShadow = true;
  mountainGroup.add(summitPadSurface);

  const summitRingOuter = new THREE.Mesh(track(new THREE.TorusGeometry(13.6, 0.24, 8, 36)), cyanGlowMat);
  summitRingOuter.rotation.x = Math.PI / 2;
  summitRingOuter.position.y = MOUNTAIN_SUMMIT_Y + 0.16;
  mountainGroup.add(summitRingOuter);

  const summitRingInner = new THREE.Mesh(track(new THREE.TorusGeometry(7.5, 0.16, 8, 28)), redGlowMat);
  summitRingInner.rotation.x = Math.PI / 2;
  summitRingInner.position.y = MOUNTAIN_SUMMIT_Y + 0.16;
  mountainGroup.add(summitRingInner);

  // Sky-Lift Elevator Pad on Summit edge (so players can drop back down into the base)
  const summitLiftPad = new THREE.Mesh(track(new THREE.CylinderGeometry(2.5, 2.8, 0.28, 16)), steelMat);
  summitLiftPad.position.set(-12.5, MOUNTAIN_SUMMIT_Y + 0.14, 7.5);
  const summitLiftRing = new THREE.Mesh(track(new THREE.TorusGeometry(2.3, 0.12, 6, 20)), redGlowMat);
  summitLiftRing.rotation.x = Math.PI / 2;
  summitLiftRing.position.set(-12.5, MOUNTAIN_SUMMIT_Y + 0.3, 7.5);
  mountainGroup.add(summitLiftPad, summitLiftRing);

  // Rotating Summit Radar Beacon
  const summitCrest = new THREE.Mesh(track(new THREE.OctahedronGeometry(0.95, 0)), cyanGlowMat);
  summitCrest.position.set(14, MOUNTAIN_SUMMIT_Y + 4.5, -10);
  summitCrest.scale.set(0.85, 1.4, 0.45);
  mountainGroup.add(summitCrest);

  // =========================================================================
  // SOUTH CAVERN HANGAR BLAST DOOR AT MOUNTAIN BASE (0, 1.2, -454)
  // =========================================================================
  const gateGroup = new THREE.Group();
  gateGroup.position.copy(SECRET_BASE_ENTRANCE_POS);
  entranceGroup.add(gateGroup);

  const gateApron = new THREE.Mesh(track(new THREE.BoxGeometry(28, 1.3, 28)), concreteMat);
  gateApron.position.set(0, -0.62, -2);
  gateApron.receiveShadow = true;
  gateGroup.add(gateApron);

  // Armored Mountain Cavern Archway
  const archFrameL = new THREE.Mesh(track(new THREE.BoxGeometry(2.4, 9.5, 5.5)), steelMat);
  archFrameL.position.set(-7.6, 4.75, -5.5);
  const archFrameR = new THREE.Mesh(track(new THREE.BoxGeometry(2.4, 9.5, 5.5)), steelMat);
  archFrameR.position.set(7.6, 4.75, -5.5);
  const archLintel = new THREE.Mesh(track(new THREE.BoxGeometry(17.8, 2.8, 6.0)), darkMetalMat);
  archLintel.position.set(0, 9.6, -5.5);
  gateGroup.add(archFrameL, archFrameR, archLintel);

  // Glowing Blast Door Threshold & Spider Crest Sign
  const blastDoor = new THREE.Mesh(track(new THREE.BoxGeometry(12.8, 8.2, 0.8)), darkMetalMat);
  blastDoor.position.set(0, 4.1, -6.2);
  const doorSeam = new THREE.Mesh(track(new THREE.BoxGeometry(0.28, 7.8, 0.9)), cyanGlowMat);
  doorSeam.position.set(0, 4.1, -6.15);
  const doorPadRing = new THREE.Mesh(track(new THREE.TorusGeometry(4.4, 0.14, 8, 28)), cyanGlowMat);
  doorPadRing.rotation.x = Math.PI / 2;
  doorPadRing.position.set(0, 0.12, 0.5);
  gateGroup.add(blastDoor, doorSeam, doorPadRing);

  const gateCrest = new THREE.Mesh(track(new THREE.OctahedronGeometry(1.15, 0)), redGlowMat);
  gateCrest.scale.set(0.9, 1.45, 0.35);
  gateCrest.position.set(0, 6.2, -5.2);
  gateGroup.add(gateCrest);

  // =========================================================================
  // 2. MOUNTAIN CAVERN SPIDER-LAIR INTERIOR (0, -120, 0)
  // =========================================================================
  const floorY = SECRET_BASE_FLOOR_Y;
  const ceilingY = floorY + 17.5;
  const halfExtent = 27;

  const interiorGroup = new THREE.Group();
  interiorGroup.position.set(0, floorY, 0);
  interiorGroup.visible = false;

  const colliders: BaseBoxCollider[] = [];
  const addCollider = (cx: number, cz: number, w: number, d: number, bottomLocalY: number, topLocalY: number) => {
    colliders.push({
      minX: cx - w / 2,
      maxX: cx + w / 2,
      minZ: cz - d / 2,
      maxZ: cz + d / 2,
      bottomY: floorY + bottomLocalY,
      topY: floorY + topLocalY,
    });
  };

  const floorMat = track(
    new THREE.MeshStandardMaterial({ color: 0x161b24, roughness: 0.78, metalness: 0.25 })
  );
  const wallMat = track(
    new THREE.MeshStandardMaterial({ color: 0x262d38, roughness: 0.84, metalness: 0.18 })
  );
  const trimMat = track(
    new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.38, metalness: 0.8 })
  );
  const amberGlowMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.5,
      roughness: 0.25,
    })
  );

  // Cavern Hangar Floor (58x58)
  const mainFloor = new THREE.Mesh(track(new THREE.BoxGeometry(58, 1, 58)), floorMat);
  mainFloor.position.y = -0.5;
  interiorGroup.add(mainFloor);

  const floorRingMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x0ea5e9,
      emissive: 0x0284c7,
      emissiveIntensity: 0.7,
      roughness: 0.35,
    })
  );
  const outerRing = new THREE.Mesh(track(new THREE.RingGeometry(9.8, 10.1, 48)), floorRingMat);
  outerRing.rotation.x = -Math.PI / 2;
  outerRing.position.y = 0.025;
  interiorGroup.add(outerRing);

  // Mountain Cavern Rock Ceiling Vault
  const ceilingSlab = new THREE.Mesh(track(new THREE.BoxGeometry(58, 1.4, 58)), wallMat);
  ceilingSlab.position.y = 18.2;
  interiorGroup.add(ceilingSlab);

  const skylightRing = new THREE.Mesh(track(new THREE.TorusGeometry(11.5, 0.38, 8, 36)), cyanGlowMat);
  skylightRing.rotation.x = Math.PI / 2;
  skylightRing.position.y = 17.35;
  interiorGroup.add(skylightRing);

  // Perimeter Cavern Walls (58x18)
  const wallGeoNS = track(new THREE.BoxGeometry(58, 18.5, 1.8));
  const wallN = new THREE.Mesh(wallGeoNS, wallMat);
  wallN.position.set(0, 9.25, -28.4);
  const wallS = new THREE.Mesh(wallGeoNS, wallMat);
  wallS.position.set(0, 9.25, 28.4);

  const wallGeoEW = track(new THREE.BoxGeometry(1.8, 18.5, 58));
  const wallW = new THREE.Mesh(wallGeoEW, wallMat);
  wallW.position.set(-28.4, 9.25, 0);
  const wallE = new THREE.Mesh(wallGeoEW, wallMat);
  wallE.position.set(28.4, 9.25, 0);
  interiorGroup.add(wallN, wallS, wallW, wallE);

  // Carved Mountain Cavern Rock Buttresses & Illuminated Tech Ribs
  const ribGeo = track(new THREE.BoxGeometry(2.1, 17.5, 2.4));
  const lightBarGeo = track(new THREE.BoxGeometry(0.35, 12, 0.28));
  const ribCoords: [number, number, number][] = [
    [-26.5, -18, 0],
    [-26.5, 18, 0],
    [26.5, -18, 0],
    [26.5, 18, 0],
    [-18, -26.5, Math.PI / 2],
    [18, -26.5, Math.PI / 2],
    [-18, 26.5, Math.PI / 2],
    [18, 26.5, Math.PI / 2],
  ];
  ribCoords.forEach(([rx, rz, rot]) => {
    const rib = new THREE.Mesh(ribGeo, rockDarkMat);
    rib.position.set(rx, 8.75, rz);
    rib.rotation.y = rot;
    const strip = new THREE.Mesh(lightBarGeo, cyanGlowMat);
    strip.position.set(rx - Math.sign(rx) * 0.65, 8.5, rz - Math.sign(rz) * 0.65);
    strip.rotation.y = rot;
    interiorGroup.add(rib, strip);
  });

  // =========================================================================
  // ZONE 1: CENTRAL HOLOGRAPHIC MIDTOWN + MOUNTAIN COMMAND TABLE (0, 0)
  // =========================================================================
  const holoTablePos = new THREE.Vector3(0, floorY + 0.4, 0);
  const dais = new THREE.Mesh(track(new THREE.CylinderGeometry(5.2, 5.8, 0.4, 8)), trimMat);
  dais.position.y = 0.2;
  interiorGroup.add(dais);
  addCollider(0, 0, 9.4, 9.4, 0, 0.4);

  const tablePedestal = new THREE.Mesh(track(new THREE.CylinderGeometry(2.4, 2.8, 1.0, 16)), darkMetalMat);
  tablePedestal.position.y = 0.9;
  const tableRim = new THREE.Mesh(track(new THREE.TorusGeometry(2.5, 0.16, 8, 24)), steelMat);
  tableRim.rotation.x = Math.PI / 2;
  tableRim.position.y = 1.42;
  interiorGroup.add(tablePedestal, tableRim);
  addCollider(0, 0, 4.4, 4.4, 0.4, 1.55);

  const holoDiscMat = track(
    new THREE.MeshBasicMaterial({
      color: 0x06b6d4,
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  const holoDisc = new THREE.Mesh(track(new THREE.CircleGeometry(2.3, 24)), holoDiscMat);
  holoDisc.rotation.x = -Math.PI / 2;
  holoDisc.position.y = 1.48;
  interiorGroup.add(holoDisc);

  const holoGroup = new THREE.Group();
  holoGroup.position.y = 1.52;
  const miniSpire = new THREE.Mesh(track(new THREE.ConeGeometry(0.14, 1.25, 6)), cyanGlowMat);
  miniSpire.position.y = 0.65;
  holoGroup.add(miniSpire);

  const miniBlockGeo = track(new THREE.BoxGeometry(0.15, 1, 0.15));
  for (let gx = -2; gx <= 2; gx++) {
    for (let gz = -2; gz <= 2; gz++) {
      if (gx === 0 && gz === 0) continue;
      const h = 0.24 + ((Math.abs(gx * 7 + gz * 13) % 5) * 0.12);
      const b = new THREE.Mesh(miniBlockGeo, holoDiscMat);
      b.scale.y = h;
      b.position.set(gx * 0.34, h * 0.5, gz * 0.34);
      holoGroup.add(b);
    }
  }
  const holoRing = new THREE.Mesh(track(new THREE.TorusGeometry(2.15, 0.03, 6, 32)), cyanGlowMat);
  holoRing.rotation.x = Math.PI / 2;
  holoRing.position.y = 0.2;
  holoGroup.add(holoRing);
  interiorGroup.add(holoGroup);

  const blipGeo = track(new THREE.SphereGeometry(0.08, 8, 8));
  const localBlipMat = track(new THREE.MeshBasicMaterial({ color: 0xfef08a }));
  const remoteBlipMat = track(new THREE.MeshBasicMaterial({ color: 0x34d399 }));
  const beaconBlipMat = track(new THREE.MeshBasicMaterial({ color: 0xef4444 }));
  const blipPool: THREE.Mesh[] = [];
  for (let i = 0; i < 16; i++) {
    const m = new THREE.Mesh(blipGeo, remoteBlipMat);
    m.visible = false;
    holoGroup.add(m);
    blipPool.push(m);
  }

  // =========================================================================
  // ZONE 2: 10 SUIT ARMORY PODS (5 West Wall + 5 East Wall, incl. Miles suits)
  // =========================================================================
  const suitPods: SuitPodStation[] = [];
  const suitRigs: SpiderManRig[] = [];
  const podLayout: { suit: SuitVariantId; px: number; pz: number; facingYaw: number; standOffsetX: number }[] = [
    { suit: 'classic', px: -22.5, pz: -13.0, facingYaw: Math.PI * 0.5, standOffsetX: 2.3 },
    { suit: 'symbiote', px: -22.5, pz: -6.5, facingYaw: Math.PI * 0.5, standOffsetX: 2.3 },
    { suit: 'scarlet', px: -22.5, pz: 0.0, facingYaw: Math.PI * 0.5, standOffsetX: 2.3 },
    { suit: 'noir', px: -22.5, pz: 6.5, facingYaw: Math.PI * 0.5, standOffsetX: 2.3 },
    { suit: 'miles_classic', px: -22.5, pz: 13.0, facingYaw: Math.PI * 0.5, standOffsetX: 2.3 },
    { suit: 'spider2099', px: 22.5, pz: -15.5, facingYaw: -Math.PI * 0.5, standOffsetX: -2.3 },
    { suit: 'mk4', px: 22.5, pz: -10.5, facingYaw: -Math.PI * 0.5, standOffsetX: -2.3 },
    { suit: 'antiock', px: 22.5, pz: 6.5, facingYaw: -Math.PI * 0.5, standOffsetX: -2.3 },
    { suit: 'bigtime', px: 22.5, pz: 11.5, facingYaw: -Math.PI * 0.5, standOffsetX: -2.3 },
    { suit: 'miles_2020', px: 22.5, pz: 16.5, facingYaw: -Math.PI * 0.5, standOffsetX: -2.3 },
  ];

  const podPlinthGeo = track(new THREE.CylinderGeometry(1.4, 1.6, 0.35, 16));
  const podCanopyGeo = track(new THREE.CylinderGeometry(1.2, 1.2, 0.2, 16));
  const podPillarGeo = track(new THREE.BoxGeometry(0.24, 3.4, 0.4));
  const glassCylGeo = track(new THREE.CylinderGeometry(1.12, 1.12, 2.9, 16, 1, true));
  const podGlassMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0xbae6fd,
      transparent: true,
      opacity: 0.18,
      roughness: 0.1,
      metalness: 0.1,
      depthWrite: false,
    })
  );

  podLayout.forEach((slot) => {
    const { suit: suitId, px, pz, facingYaw, standOffsetX } = slot;
    const podGroup = new THREE.Group();
    podGroup.position.set(px, 0, pz);

    const plinth = new THREE.Mesh(podPlinthGeo, darkMetalMat);
    plinth.position.y = 0.18;

    const ringColor = track(
      new THREE.MeshStandardMaterial({
        color: SUIT_VARIANTS[suitId].eyeHex,
        emissive: SUIT_VARIANTS[suitId].eyeHex,
        emissiveIntensity: 0.95,
        roughness: 0.25,
      })
    );
    const padRing = new THREE.Mesh(track(new THREE.TorusGeometry(1.36, 0.06, 6, 20)), ringColor);
    padRing.rotation.x = Math.PI / 2;
    padRing.position.y = 0.36;

    const backPillar = new THREE.Mesh(podPillarGeo, steelMat);
    backPillar.position.set(px < 0 ? -1.32 : 1.32, 1.8, 0);

    const canopy = new THREE.Mesh(podCanopyGeo, darkMetalMat);
    canopy.position.y = 3.4;

    const glassShell = new THREE.Mesh(glassCylGeo, podGlassMat);
    glassShell.position.y = 1.85;
    glassShell.renderOrder = 2;

    const heroForPod = SUIT_VARIANTS[suitId].heroTag ?? 'peter';
    const mannequin = new SpiderManRig(textures, suitId, heroForPod);
    mannequin.root.position.set(0, 0.36, 0);
    mannequin.root.rotation.y = facingYaw;
    mannequin.contactShadow.visible = false;
    mannequin.updatePose(1, {
      mode: 'grounded',
      speed: 0,
      verticalVel: 0,
      swingArm: 'right',
      anchorLocalDir: new THREE.Vector3(0, 1, 0),
      bankAngle: 0,
      flipTimer: 0,
      moveAmount: 0,
    });
    suitRigs.push(mannequin);

    podGroup.add(plinth, padRing, backPillar, canopy, glassShell, mannequin.root);
    interiorGroup.add(podGroup);

    addCollider(px, pz, 2.2, 2.2, 0, 3.5);
    suitPods.push({
      suit: suitId,
      pos: new THREE.Vector3(px + standOffsetX, floorY, pz),
    });
  });

  // =========================================================================
  // ZONE 3: SPIDER-CAR HANGAR BAY (-10.5, floorY, -3) — 3s TELEPORT TO NYC!
  // =========================================================================
  const carBayPos = new THREE.Vector3(-10.5, floorY, -3.0);
  const carTurntable = new THREE.Mesh(track(new THREE.CylinderGeometry(4.6, 5.0, 0.16, 28)), darkMetalMat);
  carTurntable.position.set(-10.5, 0.08, -3.0);
  const carBayRingOuter = new THREE.Mesh(track(new THREE.TorusGeometry(4.45, 0.12, 8, 32)), redGlowMat);
  carBayRingOuter.rotation.x = Math.PI / 2;
  carBayRingOuter.position.set(-10.5, 0.18, -3.0);
  const carBayRingInner = new THREE.Mesh(track(new THREE.TorusGeometry(3.4, 0.08, 6, 28)), cyanGlowMat);
  carBayRingInner.rotation.x = Math.PI / 2;
  carBayRingInner.position.set(-10.5, 0.18, -3.0);

  // Teleport Halo Frame above the Spider-Car Bay
  const carPortalArch = new THREE.Mesh(track(new THREE.TorusGeometry(4.1, 0.16, 8, 28, Math.PI)), cyanGlowMat);
  carPortalArch.position.set(-10.5, 0.2, -3.0);
  carPortalArch.rotation.y = Math.PI * 0.22;
  interiorGroup.add(carTurntable, carBayRingOuter, carBayRingInner, carPortalArch);

  // =========================================================================
  // ZONE 4: TECH WORKBENCH (East Wall x = 20.5, z = -2)
  // =========================================================================
  const workbenchPos = new THREE.Vector3(16.8, floorY, -2);
  const benchGroup = new THREE.Group();
  benchGroup.position.set(20.5, 0, -2);

  const benchBase = new THREE.Mesh(track(new THREE.BoxGeometry(2.6, 1.05, 8.2)), darkMetalMat);
  benchBase.position.y = 0.525;
  const benchTop = new THREE.Mesh(track(new THREE.BoxGeometry(2.9, 0.14, 8.6)), steelMat);
  benchTop.position.y = 1.1;

  const monitorGeo = track(new THREE.BoxGeometry(0.14, 1.5, 2.4));
  const monCenter = new THREE.Mesh(monitorGeo, cyanGlowMat);
  monCenter.position.set(0.75, 2.2, 0);
  const monLeft = new THREE.Mesh(monitorGeo, cyanGlowMat);
  monLeft.position.set(0.42, 2.2, -2.55);
  monLeft.rotation.y = -0.35;
  const monRight = new THREE.Mesh(monitorGeo, cyanGlowMat);
  monRight.position.set(0.42, 2.2, 2.55);
  monRight.rotation.y = 0.35;

  const canisterGeo = track(new THREE.CylinderGeometry(0.16, 0.16, 0.55, 10));
  for (let c = 0; c < 4; c++) {
    const canister = new THREE.Mesh(canisterGeo, amberGlowMat);
    canister.position.set(-0.6, 1.45, -2.4 + c * 0.65);
    benchGroup.add(canister);
  }
  benchGroup.add(benchBase, benchTop, monCenter, monLeft, monRight);
  interiorGroup.add(benchGroup);
  addCollider(20.5, -2, 2.9, 8.6, 0, 1.25);

  // =========================================================================
  // ZONE 5: NORTH SUMMIT SKY-LIFT TUBE (x = 0, z = -21) -> MOUNTAIN TOP JET!
  // =========================================================================
  const exitPadPos = new THREE.Vector3(0, floorY, -21);
  const tubeGroup = new THREE.Group();
  tubeGroup.position.set(0, 0, -21);

  const launchPlinth = new THREE.Mesh(track(new THREE.CylinderGeometry(3.2, 3.6, 0.32, 24)), trimMat);
  launchPlinth.position.y = 0.16;
  const launchPadGlow = new THREE.Mesh(track(new THREE.RingGeometry(2.1, 2.85, 24)), redGlowMat);
  launchPadGlow.rotation.x = -Math.PI / 2;
  launchPadGlow.position.y = 0.34;
  const upperPortalRing = new THREE.Mesh(track(new THREE.TorusGeometry(2.95, 0.22, 8, 28)), redGlowMat);
  upperPortalRing.rotation.x = Math.PI / 2;
  upperPortalRing.position.y = 15.8;
  const tubeGlass = new THREE.Mesh(
    track(new THREE.CylinderGeometry(2.9, 2.9, 15.6, 24, 1, true)),
    podGlassMat
  );
  tubeGlass.position.y = 8.0;
  tubeGlass.renderOrder = 2;
  const launchBeam = new THREE.Mesh(
    track(new THREE.CylinderGeometry(1.1, 1.8, 16.0, 16, 1, true)),
    track(
      new THREE.MeshBasicMaterial({
        color: 0xef4444,
        transparent: true,
        opacity: 0.16,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    )
  );
  launchBeam.position.y = 8.1;
  tubeGroup.add(launchPlinth, launchPadGlow, upperPortalRing, tubeGlass, launchBeam);
  interiorGroup.add(tubeGroup);

  // =========================================================================
  // ZONE 6: SOUTH CAVERN GATE EXIT (x = 0, z = 22) -> MOUNTAIN BASE CAUSEWAY
  // =========================================================================
  const gateExitPos = new THREE.Vector3(0, floorY, 22);
  const southGate = new THREE.Group();
  southGate.position.set(0, 0, 25.5);
  const sDoor = new THREE.Mesh(track(new THREE.BoxGeometry(8.6, 6.2, 0.8)), darkMetalMat);
  sDoor.position.y = 3.1;
  const sFrame = new THREE.Mesh(track(new THREE.BoxGeometry(9.6, 6.8, 1.1)), steelMat);
  sFrame.position.set(0, 3.4, 0.45);
  const sPad = new THREE.Mesh(track(new THREE.RingGeometry(2.0, 2.65, 24)), cyanGlowMat);
  sPad.rotation.x = -Math.PI / 2;
  sPad.position.set(0, 0.04, -3.5);
  southGate.add(sDoor, sFrame, sPad);
  interiorGroup.add(southGate);

  // 4-Point Interior Cavern Lighting
  const centerLight = new THREE.PointLight(0x38bdf8, 48, 56, 1.35);
  centerLight.position.set(0, 12, 0);
  const bayLight = new THREE.PointLight(0xef4444, 34, 30, 1.4);
  bayLight.position.set(-10.5, 7.5, -3);
  const benchLight = new THREE.PointLight(0xf59e0b, 30, 30, 1.45);
  benchLight.position.set(17, 7, -2);
  const exitLight = new THREE.PointLight(0x22d3ee, 32, 32, 1.45);
  exitLight.position.set(0, 7, -19);
  interiorGroup.add(centerLight, bayLight, benchLight, exitLight);

  let animTime = 0;

  const update = (dt: number, blips: HoloBlipInput[]) => {
    animTime += dt;
    gateCrest.rotation.y = animTime * 1.4;
    gateCrest.position.y = 6.2 + Math.sin(animTime * 2.2) * 0.24;
    summitCrest.rotation.y = animTime * 1.8;
    summitCrest.position.y = MOUNTAIN_SUMMIT_Y + 4.5 + Math.sin(animTime * 2.0) * 0.3;

    if (!interiorGroup.visible) return;

    holoRing.rotation.z = animTime * 0.8;
    miniSpire.rotation.y = animTime * 0.5;
    carPortalArch.rotation.y = Math.PI * 0.22 + Math.sin(animTime * 0.6) * 0.12;

    for (let i = 0; i < suitRigs.length; i++) {
      const baseYaw = i < 5 ? Math.PI * 0.5 : -Math.PI * 0.5;
      suitRigs[i].root.rotation.y = baseYaw + Math.sin(animTime * 0.8 + i) * 0.32;
    }

    // Map Midtown (-400..400m) and Mountain North (-600) onto holo-table radius (2.1m)
    const mapScale = 2.0 / 560;
    for (let i = 0; i < blipPool.length; i++) {
      const m = blipPool[i];
      if (i < blips.length) {
        const b = blips[i];
        m.visible = true;
        m.material = b.isBeacon ? beaconBlipMat : b.isLocal ? localBlipMat : remoteBlipMat;
        m.position.set(
          THREE.MathUtils.clamp(b.x * mapScale, -2.1, 2.1),
          b.isBeacon ? 0.55 + Math.sin(animTime * 5) * 0.12 : 0.25,
          THREE.MathUtils.clamp((b.z + 100) * mapScale, -2.1, 2.1)
        );
      } else {
        m.visible = false;
      }
    }
  };

  const dispose = () => {
    suitRigs.forEach((r) => r.dispose());
    disposables.forEach((d) => d.dispose());
  };

  return {
    entrancePos: SECRET_BASE_ENTRANCE_POS.clone(),
    summitPos: MOUNTAIN_SUMMIT_POS.clone(),
    carBayPos,
    gateExitPos,
    entranceGroup,
    interiorGroup,
    floorY,
    ceilingY,
    halfExtent,
    spawnPos: new THREE.Vector3(0, floorY + 0.05, 11),
    exitPadPos,
    workbenchPos,
    holoTablePos,
    suitPods,
    colliders,
    update,
    dispose,
  };
}
