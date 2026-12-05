import * as THREE from 'three';
import {
  applyAsphaltRealityShader,
  applyGlassRealityShader,
  applyWaterRealityShader,
  createRealityUniforms,
} from './shaders';
import { CityTextures } from './textures';
import { BuildingBox, DistrictKind, TimeOfDay } from './types';

export interface CityWorld {
  group: THREE.Group;
  buildings: BuildingBox[];
  streetY: number;
  islandHalfSize: number;
  updateTraffic: (dt: number) => void;
  setTimeOfDay: (
    tod: TimeOfDay,
    scene: THREE.Scene,
    keyLight: THREE.DirectionalLight,
    hemiLight: THREE.HemisphereLight
  ) => void;
  getDistrictName: (x: number, z: number) => string;
}

interface TrafficCar {
  x: number;
  z: number;
  axis: 'x' | 'z';
  dir: 1 | -1;
  speed: number;
  colorIndex: number;
}

interface BoxInstance {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  tint: number;
}

function seededRand(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

function buildInstancedBoxes(
  items: BoxInstance[],
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  receiveShadow: boolean,
  tintRange: [number, number] | null = null
): THREE.InstancedMesh | null {
  if (items.length === 0) return null;
  const mesh = new THREE.InstancedMesh(geo, mat, items.length);
  mesh.receiveShadow = receiveShadow;
  mesh.castShadow = false;
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();

  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    dummy.position.set(it.x, it.y, it.z);
    dummy.scale.set(it.w, it.h, it.d);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);

    if (tintRange) {
      const shade = tintRange[0] + it.tint * (tintRange[1] - tintRange[0]);
      color.setRGB(shade, shade, shade);
      mesh.setColorAt(i, color);
    }
  }
  mesh.computeBoundingSphere();
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  return mesh;
}

export function createOpenWorldCity(textures: CityTextures, isSoftwareGl: boolean): CityWorld {
  const group = new THREE.Group();
  const buildings: BuildingBox[] = [];
  const realityUniforms = createRealityUniforms();

  const blockSpan = 68;
  const gridHalf = 5; // 11x11 blocks (~750m x 750m playable Manhattan)
  const islandHalfSize = (gridHalf + 0.5) * blockSpan + 14;

  // 1. Extended River Water Surround (with Animated Wave & Sun-Path Reality Shader)
  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x0e2c44,
    roughness: 0.16,
    metalness: 0.72,
  });
  if (!isSoftwareGl) {
    applyWaterRealityShader(waterMat, realityUniforms);
  }
  const water = new THREE.Mesh(new THREE.PlaneGeometry(3600, 3600), waterMat);
  water.rotation.x = -Math.PI / 2;
  water.position.y = -2.2;
  group.add(water);

  // Island stone seawall base
  const islandBase = new THREE.Mesh(
    new THREE.BoxGeometry(islandHalfSize * 2, 2.4, islandHalfSize * 2),
    new THREE.MeshStandardMaterial({ color: 0x3b4048, roughness: 0.88, metalness: 0.08 })
  );
  islandBase.position.y = -1.22;
  islandBase.receiveShadow = true;
  group.add(islandBase);

  // Asphalt street surface (with micro-grain normal map + subtle damp sheen)
  const streetMat = new THREE.MeshStandardMaterial({
    map: textures.asphaltRoad,
    normalMap: textures.asphaltNormal,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughness: 0.78,
    metalness: 0.08,
  });
  if (!isSoftwareGl) {
    applyAsphaltRealityShader(streetMat, realityUniforms);
  }
  const streetPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(islandHalfSize * 2 - 6, islandHalfSize * 2 - 6),
    streetMat
  );
  streetPlane.rotation.x = -Math.PI / 2;
  streetPlane.position.y = 0.01;
  streetPlane.receiveShadow = true;
  group.add(streetPlane);

  // Shared PBR materials with linear normal maps & Glass Reality Shader
  const glassMat = new THREE.MeshStandardMaterial({
    map: textures.glassFacade,
    normalMap: textures.glassNormal,
    normalScale: new THREE.Vector2(0.55, 0.55),
    emissive: 0xffe4b5,
    emissiveMap: textures.glassNightEmissive,
    emissiveIntensity: 0.18,
    roughness: 0.18,
    metalness: 0.68,
  });
  if (!isSoftwareGl) {
    applyGlassRealityShader(glassMat, realityUniforms);
  }
  const stoneMat = new THREE.MeshStandardMaterial({
    map: textures.stoneFacade,
    normalMap: textures.stoneNormal,
    normalScale: new THREE.Vector2(0.65, 0.65),
    emissive: 0xffd7a0,
    emissiveMap: textures.glassNightEmissive,
    emissiveIntensity: 0.12,
    roughness: 0.68,
    metalness: 0.14,
  });
  const brickMat = new THREE.MeshStandardMaterial({
    map: textures.brickFacade,
    normalMap: textures.stoneNormal,
    normalScale: new THREE.Vector2(0.4, 0.4),
    emissive: 0xffc688,
    emissiveMap: textures.glassNightEmissive,
    emissiveIntensity: 0.14,
    roughness: 0.78,
    metalness: 0.06,
  });
  const roofMat = new THREE.MeshStandardMaterial({
    color: 0x2d323b,
    roughness: 0.88,
    metalness: 0.15,
  });
  const spireMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    roughness: 0.25,
    metalness: 0.85,
  });
  const beaconMat = new THREE.MeshStandardMaterial({
    color: 0xff3b30,
    emissive: 0xff2d20,
    emissiveIntensity: 1.8,
    roughness: 0.3,
  });
  const sidewalkMat = new THREE.MeshStandardMaterial({
    map: textures.sidewalkTile,
    roughness: 0.86,
    metalness: 0.04,
  });
  const grassMat = new THREE.MeshStandardMaterial({
    map: textures.parkGrass,
    roughness: 0.92,
    metalness: 0.02,
  });

  const glassBoxes: BoxInstance[] = [];
  const stoneBoxes: BoxInstance[] = [];
  const brickBoxes: BoxInstance[] = [];
  const roofCapBoxes: BoxInstance[] = [];
  const sidewalkBoxes: BoxInstance[] = [];
  const parkBoxes: BoxInstance[] = [];

  const waterTowerPositions: THREE.Vector3[] = [];
  const acUnitPositions: THREE.Vector3[] = [];
  const treePositions: { x: number; z: number; scale: number; tint: number }[] = [];
  const lampPositions: { x: number; z: number; rotY: number }[] = [];

  let nextId = 1;

  const isParkBlock = (gx: number, gz: number) =>
    (gx === -1 || gx === 0) && (gz === -2 || gz === -3);

  const getDistrict = (gx: number, gz: number): DistrictKind => {
    if (isParkBlock(gx, gz)) return 'park';
    if (gz >= 2) return 'financial';
    if (Math.abs(gx) >= 4) return 'waterfront';
    if (gz <= -3) return 'historic';
    return 'midtown';
  };

  for (let gx = -gridHalf; gx <= gridHalf; gx++) {
    for (let gz = -gridHalf; gz <= gridHalf; gz++) {
      const cx = gx * blockSpan;
      const cz = gz * blockSpan;
      const district = getDistrict(gx, gz);
      const padSize = blockSpan - 18;

      if (district === 'park') {
        parkBoxes.push({ x: cx, y: 0.12, z: cz, w: padSize, h: 0.24, d: padSize, tint: 0.95 });
      } else {
        sidewalkBoxes.push({ x: cx, y: 0.12, z: cz, w: padSize, h: 0.24, d: padSize, tint: 0.95 });
      }

      if ((gx + gz) % 2 === 0) {
        lampPositions.push(
          { x: cx - padSize * 0.48, z: cz - padSize * 0.48, rotY: Math.PI * 0.25 },
          { x: cx + padSize * 0.48, z: cz + padSize * 0.48, rotY: -Math.PI * 0.75 }
        );
      }

      if (district === 'park') {
        if (gx === 0 && gz === -2) {
          const pond = new THREE.Mesh(
            new THREE.CylinderGeometry(16, 16, 0.08, 24),
            new THREE.MeshStandardMaterial({ color: 0x1d4d6b, roughness: 0.12, metalness: 0.75 })
          );
          pond.position.set(cx, 0.26, cz);
          group.add(pond);
        }
        for (let t = 0; t < 11; t++) {
          const rx = (seededRand(gx * 31 + gz * 17 + t * 7) - 0.5) * (padSize - 10);
          const rz = (seededRand(gx * 53 + gz * 29 + t * 13) - 0.5) * (padSize - 10);
          if (gx === 0 && gz === -2 && Math.hypot(rx, rz) < 18) continue;
          if (gx === -1 && gz === -3 && Math.hypot(rx, rz) < 14) continue;
          treePositions.push({
            x: cx + rx,
            z: cz + rz,
            scale: 0.85 + seededRand(t * 97 + gx) * 0.35,
            tint: seededRand(t * 43 + gz),
          });
        }
        continue;
      }

      // Hero Landmark Spire at Midtown Center (0, 0)
      if (gx === 0 && gz === 0) {
        const baseW = 36;
        const baseH = 95;
        const midW = 24;
        const midH = 148;
        const crownH = 178;
        const spireH = 212;

        stoneBoxes.push({ x: cx, y: baseH * 0.5, z: cz, w: baseW, h: baseH, d: baseW, tint: 0.9 });
        glassBoxes.push({
          x: cx,
          y: baseH + (midH - baseH) * 0.5,
          z: cz,
          w: midW,
          h: midH - baseH,
          d: midW,
          tint: 0.95,
        });

        const crownMesh = new THREE.Mesh(new THREE.BoxGeometry(14, crownH - midH, 14), spireMat);
        crownMesh.position.set(cx, midH + (crownH - midH) * 0.5, cz);
        group.add(crownMesh);

        const spireMesh = new THREE.Mesh(
          new THREE.CylinderGeometry(0.35, 1.8, spireH - crownH, 10),
          spireMat
        );
        spireMesh.position.set(cx, crownH + (spireH - crownH) * 0.5, cz);
        group.add(spireMesh);

        const beacon = new THREE.Mesh(new THREE.SphereGeometry(1.4, 12, 12), beaconMat);
        beacon.position.set(cx, spireH + 1, cz);
        group.add(beacon);

        buildings.push({
          id: nextId++,
          x: cx,
          z: cz,
          width: baseW,
          depth: baseW,
          height: baseH,
          minX: cx - baseW / 2,
          maxX: cx + baseW / 2,
          minZ: cz - baseW / 2,
          maxZ: cz + baseW / 2,
          district: 'midtown',
        });
        buildings.push({
          id: nextId++,
          x: cx,
          z: cz,
          width: midW,
          depth: midW,
          height: crownH,
          minX: cx - midW / 2,
          maxX: cx + midW / 2,
          minZ: cz - midW / 2,
          maxZ: cz + midW / 2,
          district: 'midtown',
          hasSpire: true,
          spireHeight: spireH,
        });
        continue;
      }

      const seed = gx * 71 + gz * 139;
      const singleTower =
        district === 'financial' || (district === 'midtown' && seededRand(seed) > 0.4);

      if (singleTower) {
        const w = 28 + seededRand(seed + 1) * 14;
        const d = 28 + seededRand(seed + 2) * 14;
        const h =
          district === 'financial'
            ? 75 + seededRand(seed + 3) * 75
            : 58 + seededRand(seed + 3) * 78;
        const isGlass = seededRand(seed + 4) > 0.38;
        const tint = seededRand(seed + 11);

        (isGlass ? glassBoxes : stoneBoxes).push({
          x: cx,
          y: (h - 0.6) * 0.5,
          z: cz,
          w,
          h: h - 0.6,
          d,
          tint,
        });
        roofCapBoxes.push({ x: cx, y: h - 0.3, z: cz, w: w + 0.8, h: 0.6, d: d + 0.8, tint: 0.9 });

        if (h > 92 && seededRand(seed + 5) > 0.35) {
          const upperH = 18 + seededRand(seed + 6) * 24;
          const uw = w * 0.64;
          const ud = d * 0.64;
          (isGlass ? glassBoxes : stoneBoxes).push({
            x: cx,
            y: h + upperH * 0.5,
            z: cz,
            w: uw,
            h: upperH,
            d: ud,
            tint,
          });
          buildings.push({
            id: nextId++,
            x: cx,
            z: cz,
            width: uw,
            depth: ud,
            height: h + upperH,
            minX: cx - uw / 2,
            maxX: cx + uw / 2,
            minZ: cz - ud / 2,
            maxZ: cz + ud / 2,
            district,
          });
          acUnitPositions.push(new THREE.Vector3(cx + uw * 0.18, h + upperH + 0.9, cz));
        } else {
          acUnitPositions.push(new THREE.Vector3(cx - w * 0.2, h + 0.9, cz + d * 0.15));
          if (seededRand(seed + 9) > 0.5) {
            waterTowerPositions.push(new THREE.Vector3(cx + w * 0.22, h, cz - d * 0.2));
          }
        }

        buildings.push({
          id: nextId++,
          x: cx,
          z: cz,
          width: w,
          depth: d,
          height: h,
          minX: cx - w / 2,
          maxX: cx + w / 2,
          minZ: cz - d / 2,
          maxZ: cz + d / 2,
          district,
        });
      } else {
        const splitX = seededRand(seed + 10) > 0.5;
        for (let b = 0; b < 2; b++) {
          const offset = (b === 0 ? -1 : 1) * 12.5;
          const bx = splitX ? cx + offset : cx;
          const bz = splitX ? cz : cz + offset;
          const w = splitX
            ? 19 + seededRand(seed + b * 7 + 1) * 4
            : 36 + seededRand(seed + b * 7 + 2) * 8;
          const d = splitX
            ? 36 + seededRand(seed + b * 7 + 3) * 8
            : 19 + seededRand(seed + b * 7 + 4) * 4;
          const baseH = district === 'historic' || district === 'waterfront' ? 28 : 42;
          const h = baseH + seededRand(seed + b * 11 + 5) * 42;

          const matPick = seededRand(seed + b * 13);
          const targetArr =
            matPick > 0.62 ? glassBoxes : matPick > 0.3 ? stoneBoxes : brickBoxes;
          targetArr.push({
            x: bx,
            y: (h - 0.5) * 0.5,
            z: bz,
            w,
            h: h - 0.5,
            d,
            tint: seededRand(seed + b * 23),
          });
          roofCapBoxes.push({ x: bx, y: h - 0.25, z: bz, w: w + 0.6, h: 0.5, d: d + 0.6, tint: 0.9 });

          if (seededRand(seed + b * 17) > 0.48) {
            waterTowerPositions.push(new THREE.Vector3(bx, h, bz));
          } else {
            acUnitPositions.push(new THREE.Vector3(bx, h + 0.9, bz));
          }

          buildings.push({
            id: nextId++,
            x: bx,
            z: bz,
            width: w,
            depth: d,
            height: h,
            minX: bx - w / 2,
            maxX: bx + w / 2,
            minZ: bz - d / 2,
            maxZ: bz + d / 2,
            district,
          });
        }
      }
    }
  }

  // Batch all static geometry into 6 InstancedMeshes!
  const unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
  const glassMesh = buildInstancedBoxes(glassBoxes, unitBoxGeo, glassMat, false, [0.8, 1.0]);
  const stoneMesh = buildInstancedBoxes(stoneBoxes, unitBoxGeo, stoneMat, false, [0.85, 1.05]);
  const brickMesh = buildInstancedBoxes(brickBoxes, unitBoxGeo, brickMat, false, [0.82, 1.02]);
  const capMesh = buildInstancedBoxes(roofCapBoxes, unitBoxGeo, roofMat, false);
  const walkMesh = buildInstancedBoxes(sidewalkBoxes, unitBoxGeo, sidewalkMat, true);
  const parkMesh = buildInstancedBoxes(parkBoxes, unitBoxGeo, grassMat, true);
  [glassMesh, stoneMesh, brickMesh, capMesh, walkMesh, parkMesh].forEach((m) => {
    if (m) group.add(m);
  });

  // 2. Instanced Rooftop Water Towers
  if (waterTowerPositions.length > 0) {
    const tankGeo = new THREE.CylinderGeometry(2.1, 2.1, 3.2, 10);
    const tankMat = new THREE.MeshStandardMaterial({ color: 0x6e472b, roughness: 0.85 });
    const coneGeo = new THREE.ConeGeometry(2.35, 1.3, 10);
    const coneMat = new THREE.MeshStandardMaterial({ color: 0x3b3f47, roughness: 0.7 });
    const legsGeo = new THREE.CylinderGeometry(1.7, 2.0, 2.2, 4, 1, true);
    const legsMat = new THREE.MeshStandardMaterial({
      color: 0x22262e,
      roughness: 0.5,
      metalness: 0.7,
      wireframe: true,
    });

    const tanks = new THREE.InstancedMesh(tankGeo, tankMat, waterTowerPositions.length);
    const cones = new THREE.InstancedMesh(coneGeo, coneMat, waterTowerPositions.length);
    const legs = new THREE.InstancedMesh(legsGeo, legsMat, waterTowerPositions.length);
    const dummy = new THREE.Object3D();

    waterTowerPositions.forEach((p, idx) => {
      dummy.position.set(p.x, p.y + 1.1, p.z);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      legs.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(p.x, p.y + 3.4, p.z);
      dummy.updateMatrix();
      tanks.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(p.x, p.y + 5.65, p.z);
      dummy.updateMatrix();
      cones.setMatrixAt(idx, dummy.matrix);
    });
    tanks.computeBoundingSphere();
    cones.computeBoundingSphere();
    legs.computeBoundingSphere();
    group.add(legs, tanks, cones);
  }

  // 3. Instanced Rooftop HVAC Units
  if (acUnitPositions.length > 0) {
    const acGeo = new THREE.BoxGeometry(3.2, 1.8, 2.4);
    const acMat = new THREE.MeshStandardMaterial({ color: 0x8b95a5, roughness: 0.55, metalness: 0.45 });
    const acs = new THREE.InstancedMesh(acGeo, acMat, acUnitPositions.length);
    const dummy = new THREE.Object3D();
    acUnitPositions.forEach((p, idx) => {
      dummy.position.copy(p);
      dummy.updateMatrix();
      acs.setMatrixAt(idx, dummy.matrix);
    });
    acs.computeBoundingSphere();
    group.add(acs);
  }

  // 4. Instanced Park Trees
  if (treePositions.length > 0) {
    const trunkGeo = new THREE.CylinderGeometry(0.32, 0.46, 4.2, 6);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4b3621, roughness: 0.92 });
    const crownGeo = new THREE.DodecahedronGeometry(3.1, 1);
    const crownMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 });

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treePositions.length);
    const crowns = new THREE.InstancedMesh(crownGeo, crownMat, treePositions.length);
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    treePositions.forEach((t, idx) => {
      dummy.position.set(t.x, 2.3 * t.scale, t.z);
      dummy.scale.set(t.scale, t.scale, t.scale);
      dummy.rotation.y = t.tint * Math.PI * 2;
      dummy.updateMatrix();
      trunks.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(t.x, 5.4 * t.scale, t.z);
      dummy.scale.set(t.scale * 1.05, t.scale * 1.15, t.scale * 1.05);
      dummy.updateMatrix();
      crowns.setMatrixAt(idx, dummy.matrix);

      color.setHSL(0.27 + t.tint * 0.08, 0.46, 0.28 + t.tint * 0.14);
      crowns.setColorAt(idx, color);
    });
    trunks.computeBoundingSphere();
    crowns.computeBoundingSphere();
    if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;
    group.add(trunks, crowns);
  }

  // 5. Instanced Street Lamps
  const bulbMat = new THREE.MeshStandardMaterial({
    color: 0xfff3d1,
    emissive: 0xffd27d,
    emissiveIntensity: 1.4,
    roughness: 0.2,
  });
  if (lampPositions.length > 0) {
    const poleGeo = new THREE.CylinderGeometry(0.12, 0.18, 6.2, 6);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x22262f, roughness: 0.4, metalness: 0.8 });
    const bulbGeo = new THREE.SphereGeometry(0.32, 6, 6);
    const poles = new THREE.InstancedMesh(poleGeo, poleMat, lampPositions.length);
    const bulbs = new THREE.InstancedMesh(bulbGeo, bulbMat, lampPositions.length);
    const dummy = new THREE.Object3D();
    lampPositions.forEach((lp, idx) => {
      dummy.position.set(lp.x, 3.2, lp.z);
      dummy.rotation.set(0, lp.rotY, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      poles.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(lp.x, 6.4, lp.z);
      dummy.updateMatrix();
      bulbs.setMatrixAt(idx, dummy.matrix);
    });
    poles.computeBoundingSphere();
    bulbs.computeBoundingSphere();
    group.add(poles, bulbs);
  }

  // 6. Distant Jersey/Brooklyn Silhouette Skyline
  const outerMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.85,
    metalness: 0.1,
  });
  const outerCount = 96;
  const outerCity = new THREE.InstancedMesh(unitBoxGeo, outerMat, outerCount);
  const oDummy = new THREE.Object3D();
  for (let i = 0; i < outerCount; i++) {
    const angle = (i / outerCount) * Math.PI * 2;
    const dist = islandHalfSize + 190 + seededRand(i * 19) * 260;
    const h = 25 + seededRand(i * 37) * 95;
    const w = 22 + seededRand(i * 53) * 26;
    oDummy.position.set(Math.cos(angle) * dist, h * 0.5 - 2, Math.sin(angle) * dist);
    oDummy.scale.set(w, h, w);
    oDummy.rotation.y = seededRand(i * 71) * 0.4;
    oDummy.updateMatrix();
    outerCity.setMatrixAt(i, oDummy.matrix);
  }
  outerCity.computeBoundingSphere();
  group.add(outerCity);

  // 7. East River Suspension Bridge Landmark
  const bridgeGroup = new THREE.Group();
  const bridgeZ = 102;
  const bridgeDeck = new THREE.Mesh(
    new THREE.BoxGeometry(420, 2.2, 16),
    new THREE.MeshStandardMaterial({ color: 0x374151, roughness: 0.8 })
  );
  bridgeDeck.position.set(islandHalfSize + 185, 16, bridgeZ);
  bridgeGroup.add(bridgeDeck);

  const bridgeTowerMat = new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.48, metalness: 0.5 });
  [-85, 85].forEach((offsetX) => {
    const tx = islandHalfSize + 185 + offsetX;
    [-6.5, 6.5].forEach((tz) => {
      const pylon = new THREE.Mesh(new THREE.BoxGeometry(4.2, 68, 4.2), bridgeTowerMat);
      pylon.position.set(tx, 32, bridgeZ + tz);
      bridgeGroup.add(pylon);
    });
    const crossbar = new THREE.Mesh(new THREE.BoxGeometry(3.8, 3.8, 16), bridgeTowerMat);
    crossbar.position.set(tx, 54, bridgeZ);
    bridgeGroup.add(crossbar);
  });
  group.add(bridgeGroup);

  // 8. Animated City Traffic
  const cars: TrafficCar[] = [];
  for (let i = -gridHalf; i <= gridHalf; i++) {
    const avenuePos = (i + 0.5) * blockSpan;
    if (Math.abs(avenuePos) > islandHalfSize - 24) continue;
    for (let c = 0; c < 4; c++) {
      const dir: 1 | -1 = c % 2 === 0 ? 1 : -1;
      const laneOffset = dir * 3.4;
      cars.push({
        x: i % 2 === 0 ? avenuePos + laneOffset : (seededRand(i * 11 + c * 23) - 0.5) * 600,
        z: i % 2 === 0 ? (seededRand(i * 17 + c * 31) - 0.5) * 600 : avenuePos + laneOffset,
        axis: i % 2 === 0 ? 'z' : 'x',
        dir,
        speed: 14 + seededRand(i * 41 + c) * 9,
        colorIndex: c % 3,
      });
    }
  }

  const carBodyGeo = new THREE.BoxGeometry(2.1, 1.05, 4.4);
  const carCabGeo = new THREE.BoxGeometry(1.75, 0.72, 2.2);
  const carBodyMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, metalness: 0.55 });
  const carCabMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.18, metalness: 0.85 });

  const carBodies = new THREE.InstancedMesh(carBodyGeo, carBodyMat, cars.length);
  const carCabs = new THREE.InstancedMesh(carCabGeo, carCabMat, cars.length);
  carBodies.frustumCulled = false;
  carCabs.frustumCulled = false;

  const carColors = [new THREE.Color(0xf5b700), new THREE.Color(0xe2e8f0), new THREE.Color(0x334155)];
  cars.forEach((car, idx) => {
    carBodies.setColorAt(idx, carColors[car.colorIndex]);
  });
  if (carBodies.instanceColor) carBodies.instanceColor.needsUpdate = true;
  group.add(carBodies, carCabs);

  const carDummy = new THREE.Object3D();
  const limit = islandHalfSize - 18;

  const updateTraffic = (dt: number) => {
    realityUniforms.uTime.value += dt;
    for (let i = 0; i < cars.length; i++) {
      const car = cars[i];
      if (car.axis === 'z') {
        car.z += car.dir * car.speed * dt;
        if (car.z > limit) car.z = -limit;
        if (car.z < -limit) car.z = limit;
        carDummy.rotation.y = car.dir > 0 ? 0 : Math.PI;
      } else {
        car.x += car.dir * car.speed * dt;
        if (car.x > limit) car.x = -limit;
        if (car.x < -limit) car.x = limit;
        carDummy.rotation.y = car.dir > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
      }
      carDummy.position.set(car.x, 0.6, car.z);
      carDummy.updateMatrix();
      carBodies.setMatrixAt(i, carDummy.matrix);

      carDummy.position.set(car.x, 1.38, car.z);
      carDummy.updateMatrix();
      carCabs.setMatrixAt(i, carDummy.matrix);
    }
    carBodies.instanceMatrix.needsUpdate = true;
    carCabs.instanceMatrix.needsUpdate = true;
  };
  updateTraffic(0);

  // 9. Atmospheric Scattering Sky Dome with Drifting Procedural Clouds, Sun Halo & Stars
  const skyUniforms = {
    topColor: { value: realityUniforms.uSkyTopColor.value },
    horizonColor: { value: realityUniforms.uHorizonColor.value },
    sunDirection: { value: realityUniforms.uSunDir.value },
    sunColor: { value: realityUniforms.uSunColor.value },
    uTime: realityUniforms.uTime,
    uNightFactor: realityUniforms.uNightFactor,
  };
  const skyGeo = new THREE.SphereGeometry(2200, 24, 16);
  const skyMat = new THREE.ShaderMaterial({
    uniforms: skyUniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 horizonColor;
      uniform vec3 sunDirection;
      uniform vec3 sunColor;
      uniform float uTime;
      uniform float uNightFactor;
      varying vec3 vWorldPos;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float noise2(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 3; i++) {
          v += a * noise2(p);
          p *= 2.04;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 dir = normalize(vWorldPos);
        float h = clamp(dir.y, 0.0, 1.0);
        vec3 col = mix(horizonColor, topColor, pow(h, 0.52));

        // Atmospheric Mie horizon scatter toward the sun
        float sunAmt = max(dot(dir, sunDirection), 0.0);
        float horizonMie = pow(1.0 - h, 3.0) * pow(sunAmt, 3.0);
        col += sunColor * horizonMie * 0.42;

        // Soft drifting clouds projected on upper sky plane
        if (dir.y > 0.03) {
          vec2 cloudUv = dir.xz / (dir.y + 0.18) * 1.45 + vec2(uTime * 0.018, uTime * 0.009);
          float n = fbm(cloudUv);
          float cloudMask = smoothstep(0.46, 0.78, n) * smoothstep(0.03, 0.24, dir.y);
          vec3 cloudCol = mix(vec3(0.95, 0.96, 1.0), sunColor, 0.38 + 0.42 * pow(sunAmt, 4.0));
          cloudCol = mix(cloudCol, topColor * 1.35 + vec3(0.06), uNightFactor * 0.78);
          col = mix(col, cloudCol, cloudMask * 0.55);
        }

        // Crisp twinkling stars at night
        if (uNightFactor > 0.05 && dir.y > 0.08) {
          vec2 starCell = floor(dir.xz / max(0.15, dir.y + 0.35) * 140.0);
          float starSeed = hash21(starCell);
          if (starSeed > 0.992) {
            float twinkle = 0.65 + 0.35 * sin(uTime * 3.0 + starSeed * 90.0);
            col += vec3(0.85, 0.92, 1.0) * uNightFactor * twinkle * smoothstep(0.08, 0.45, dir.y);
          }
        }

        // Sun / Moon glow + crisp disc
        col += sunColor * pow(sunAmt, 24.0) * 0.45;
        col += sunColor * pow(sunAmt, 160.0) * 0.65;
        col += sunColor * smoothstep(0.9972, 0.9994, sunAmt) * 1.45;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  group.add(skyDome);

  const setTimeOfDay = (
    tod: TimeOfDay,
    scene: THREE.Scene,
    keyLight: THREE.DirectionalLight,
    hemiLight: THREE.HemisphereLight
  ) => {
    if (tod === 'golden') {
      realityUniforms.uSkyTopColor.value.setHex(0x1f4b85);
      realityUniforms.uHorizonColor.value.setHex(0xf3a36d);
      realityUniforms.uSunColor.value.setHex(0xffdf9e);
      realityUniforms.uSunDir.value.set(0.55, 0.34, -0.75).normalize();
      realityUniforms.uNightFactor.value = 0.0;

      scene.background = new THREE.Color(0xf3a36d);
      scene.fog = new THREE.FogExp2(0xe69f73, 0.00138);

      keyLight.color.setHex(0xffcf91);
      keyLight.intensity = 2.65;
      hemiLight.color.setHex(0x88b4e6);
      hemiLight.groundColor.setHex(0x3a2f2b);
      hemiLight.intensity = 0.88;

      glassMat.emissiveIntensity = 0.24;
      stoneMat.emissiveIntensity = 0.16;
      brickMat.emissiveIntensity = 0.2;
      bulbMat.emissiveIntensity = 1.2;
      waterMat.color.setHex(0x143854);
    } else if (tod === 'noon') {
      realityUniforms.uSkyTopColor.value.setHex(0x2874c9);
      realityUniforms.uHorizonColor.value.setHex(0xb9dcf7);
      realityUniforms.uSunColor.value.setHex(0xfff8e7);
      realityUniforms.uSunDir.value.set(0.45, 0.82, 0.35).normalize();
      realityUniforms.uNightFactor.value = 0.0;

      scene.background = new THREE.Color(0xb9dcf7);
      scene.fog = new THREE.FogExp2(0xb9dcf7, 0.00105);

      keyLight.color.setHex(0xfff6e5);
      keyLight.intensity = 2.85;
      hemiLight.color.setHex(0x9fd3ff);
      hemiLight.groundColor.setHex(0x4b5563);
      hemiLight.intensity = 1.08;

      glassMat.emissiveIntensity = 0.04;
      stoneMat.emissiveIntensity = 0.03;
      brickMat.emissiveIntensity = 0.04;
      bulbMat.emissiveIntensity = 0.2;
      waterMat.color.setHex(0x144f7a);
    } else {
      realityUniforms.uSkyTopColor.value.setHex(0x060b18);
      realityUniforms.uHorizonColor.value.setHex(0x162447);
      realityUniforms.uSunColor.value.setHex(0xa5b4fc);
      realityUniforms.uSunDir.value.set(-0.4, 0.5, -0.7).normalize();
      realityUniforms.uNightFactor.value = 1.0;

      scene.background = new THREE.Color(0x0e1830);
      scene.fog = new THREE.FogExp2(0x101c36, 0.00155);

      keyLight.color.setHex(0x93c5fd);
      keyLight.intensity = 1.4;
      hemiLight.color.setHex(0x3b5998);
      hemiLight.groundColor.setHex(0x111827);
      hemiLight.intensity = 0.74;

      glassMat.emissiveIntensity = 1.18;
      stoneMat.emissiveIntensity = 0.86;
      brickMat.emissiveIntensity = 0.94;
      bulbMat.emissiveIntensity = 2.5;
      waterMat.color.setHex(0x091a2c);
    }
  };

  const getDistrictName = (x: number, z: number): string => {
    const gx = Math.round(x / blockSpan);
    const gz = Math.round(z / blockSpan);
    if (Math.abs(x) > islandHalfSize || Math.abs(z) > islandHalfSize) {
      return x > 0 ? 'East River' : 'Hudson River';
    }
    const d = getDistrict(gx, gz);
    if (d === 'park') return 'Central Park';
    if (d === 'financial') return 'Financial District';
    if (d === 'historic') return 'Upper West Side';
    if (d === 'waterfront') return 'Harborfront';
    return 'Midtown Core';
  };

  return {
    group,
    buildings,
    streetY: 0.02,
    islandHalfSize,
    updateTraffic,
    setTimeOfDay,
    getDistrictName,
  };
}
